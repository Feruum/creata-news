"""Durable paid-response outbox; accounting retries never require another AI call."""
from bisect import bisect_right
import hashlib
import json
import logging
import os
import tempfile
import time
from pathlib import Path

class UnknownAfterHandoff(RuntimeError):
    def __init__(self,reservation_id):
        super().__init__('Paid AI handoff outcome requires reconciliation')
        self.reservation_id=reservation_id

def pending_handoff(record):
    return bool(record and record.get('state') in ('reserving','reserved','handoff_started','unknown'))

def refresh_handoff(api,record,strict=True):
    """Return a recoverable prehandoff marker, never retry a handed-off spend.
    Unknown records do not block unrelated jobs; only manual server evidence
    can release a local marker after a transport ambiguity."""
    if record.get('state')=='reserving':return record
    reservation_id=record['reservationId']
    try:status=api.get('/internal/ai/'+reservation_id+'/status')
    except Exception as error:
        if strict:raise UnknownAfterHandoff(reservation_id) from error
        return record
    if status.get('resolvedAt'):
        if isinstance(record.get('output'),dict):
            record['usage']={'reservationId':reservation_id,'costUsd':status['costUsd'],'inputTokens':status['inputTokens'],'outputTokens':status['outputTokens']}
            record['accounted']=True;record.pop('state',None);save_record(record)
            return record
        clear_record(record['jobId'],record['phase'])
        return None
    if record.get('state')=='reserved' and status.get('outcome')=='reserved':return record
    if status.get('outcome')=='known_rejected' and record.get('state')=='reserved':
        clear_record(record['jobId'],record['phase']);return None
    if strict:raise UnknownAfterHandoff(reservation_id)
    return record

def retry_transport(operation,attempts=3):
    for attempt in range(attempts):
        try:return operation()
        except Exception as error:
            status=getattr(error,'status',getattr(error,'code',None))
            retryable=status in (429,502,503,504) if status is not None else isinstance(error,(OSError,TimeoutError))
            if not retryable or attempt==attempts-1:raise
            time.sleep(0.05*(attempt+1))

def state_dir():return Path(os.getenv('CREATA_WORKER_STATE_DIR',str(Path.cwd()/'.hermes-state')))
def record_path(job_id,phase):return state_dir()/(hashlib.sha256((job_id+':'+phase).encode()).hexdigest()+'.json')
def load_record(job_id,phase):
    path=record_path(job_id,phase)
    try:return json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:return None

def save_record(record):
    directory=state_dir();directory.mkdir(parents=True,exist_ok=True)
    fd,temporary=tempfile.mkstemp(prefix='pending-',suffix='.tmp',dir=directory)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as file:
            json.dump(record,file,ensure_ascii=False);file.flush();os.fsync(file.fileno())
        os.replace(temporary,record_path(record['jobId'],record['phase']))
        if hasattr(os,'O_DIRECTORY'):
            directory_fd=os.open(directory,os.O_RDONLY|os.O_DIRECTORY)
            try:os.fsync(directory_fd)
            finally:os.close(directory_fd)
    finally:
        try:os.unlink(temporary)
        except FileNotFoundError:pass

def clear_record(job_id,phase):
    try:record_path(job_id,phase).unlink()
    except FileNotFoundError:pass

def commit_usage(api,usage):
    seen=set()
    for item in usage:
        if item['reservationId'] in seen:continue
        retry_transport(lambda:api.post('/internal/ai/commit',item));seen.add(item['reservationId'])

def reconcile_phase(api,job_id,phase,usage=(),completed=False):
    record=load_record(job_id,phase) if job_id else None
    if pending_handoff(record):
        record=refresh_handoff(api,record)
        if pending_handoff(record):return
    combined=list(usage)
    if record and not record.get('accounted') and record.get('usage'):combined.append(record['usage'])
    commit_usage(api,combined)
    if record:
        record['accounted']=True
        if completed or record.get('rejected'):clear_record(job_id,phase)
        else:save_record(record)

def reconcile_outbox(api, *, after='', limit=None):
    directory = state_dir()
    paths = sorted(directory.glob('*.json'))
    if not paths:
        return ''
    if limit is not None:
        start = bisect_right([path.name for path in paths], after)
        paths = (paths[start:] + paths[:start])[:limit]
    for path in paths:
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
            if pending_handoff(record):
                refresh_handoff(api, record, strict=False)
            else:
                reconcile_phase(api, record['jobId'], record['phase'], completed=record.get('checkpointed', False))
        except Exception as error:
            # Keep the receipt intact for the next reconciliation or operator review.
            logging.getLogger(__name__).warning(
                'Deferred AI receipt %r (%s)', path.name, type(error).__name__,
            )
    return paths[-1].name if paths else after
