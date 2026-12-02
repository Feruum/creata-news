import argparse
import json
import os
import signal
import threading
import time
import uuid
import urllib.error
from .api import API, APIError
from .ai import NotConfigured
from .pipeline import Pipeline
from .accounting import reconcile_outbox, UnknownAfterHandoff
from .photos import enrich_editorial_result

stop=threading.Event()

def run_job(api,job):
    lease=job['leaseToken'];done=threading.Event();lost=threading.Event()
    def heartbeat():
        while not done.wait(20):
            try:api.post('/internal/jobs/'+job['id']+'/heartbeat',{'leaseToken':lease})
            except Exception:lost.set();return
    thread=threading.Thread(target=heartbeat,daemon=True);thread.start()
    try:
        result=Pipeline(api).process(job)
        if not lost.is_set():result=enrich_editorial_result(job,result)
        if lost.is_set():raise RuntimeError('Job lease was lost; result not committed')
        api.post('/internal/jobs/'+job['id']+'/complete',{'leaseToken':lease,'result':result})
        print(json.dumps({'job':job['id'],'status':'succeeded'}),flush=True)
    except Exception as err:
        configured=isinstance(err,NotConfigured)
        retryable=isinstance(err,(OSError,TimeoutError)) or (isinstance(err,APIError) and err.status in (429,502,503,504))
        if isinstance(err,UnknownAfterHandoff):error_class='unknown_after_handoff';retryable=False
        elif configured:error_class='not_configured'
        elif isinstance(err,APIError) and err.status==429:error_class='budget'
        elif isinstance(err,urllib.error.HTTPError):error_class='provider'
        elif isinstance(err,ValueError):error_class='validation'
        elif isinstance(err,(OSError,TimeoutError,APIError)):error_class='transport'
        else:error_class='unknown'

        try:api.post('/internal/jobs/'+job['id']+'/fail',{'leaseToken':lease,'error':str(err)[:1000],'retryable':retryable,'notConfigured':configured,'errorClass':error_class,**({'reservationId':err.reservation_id} if isinstance(err,UnknownAfterHandoff) else {})})
        except Exception:pass
        print(json.dumps({'job':job['id'],'status':'not_configured' if configured else 'failed','error':str(err)[:500]}),flush=True)
    finally:done.set();thread.join(timeout=1)

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--once',action='store_true');args=parser.parse_args()
    token=os.getenv('CREATA_WORKER_TOKEN','')
    if len(token)<32:raise SystemExit('CREATA_WORKER_TOKEN must contain at least 32 characters')
    origin=os.getenv('CREATA_API_ORIGIN','http://localhost:5555')
    api=API(origin,token)
    recovery_api=API(origin,token,timeout=2)
    worker_id=os.getenv('CREATA_WORKER_ID') or 'hermes-'+str(uuid.uuid4())[:8]
    for sig in (signal.SIGINT,signal.SIGTERM):signal.signal(sig,lambda *_:stop.set())
    next_reconciliation = 0.0
    last_receipt = ''
    while not stop.is_set():
        if time.monotonic() >= next_reconciliation:
            try:
                last_receipt = reconcile_outbox(recovery_api, after=last_receipt, limit=1)
            except Exception as error:
                print(json.dumps({'status': 'accounting_unavailable', 'errorClass': type(error).__name__}), flush=True)
            next_reconciliation = time.monotonic() + 30
        try:
            job=api.post('/internal/jobs/claim',{'workerId':worker_id,'sourceDiscovery':True}).get('job')
            if job:run_job(api,job)
            elif not args.once:stop.wait(3)
        except Exception as err:
            print(json.dumps({'status':'api_unavailable','error':str(err)[:300]}),flush=True)
            if not args.once:stop.wait(5)
        if args.once:break

if __name__=='__main__':main()
