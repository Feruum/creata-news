/** Targeted P0 backend/transport checks. This is not the entire G0 matrix. */
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdirSync,writeFileSync,createWriteStream} from 'node:fs'
import {resolve} from 'node:path'
import {fixtureDatabase,fixtureEnvironment,runVerificationStages,type VerificationResult} from './pipeline-fixture-config'

const root=resolve(import.meta.dirname,'..'),dsn=fixtureDatabase(process.env.CREATA_TEST_DATABASE_URL)
const run=resolve(root,'.runtime/prd-p0-safety','safety_'+randomBytes(8).toString('hex'))
mkdirSync(run,{recursive:true})
const env={...fixtureEnvironment(process.env),CREATA_ENV:'test',CREATA_TEST_DATABASE_URL:dsn,CREATA_LOCAL_TELEGRAM_FIXTURE:'1',CREATA_WORKER_STATE_DIR:resolve(run,'hermes-state')}
const report=resolve(run,'report.json'),startedAt=new Date().toISOString(),results:VerificationResult[]=[]
let seq=0
function save(overall='IN PROGRESS'){writeFileSync(report,JSON.stringify({profile:'p0-safety',scope:'Targeted local backend and transports; not full G0',startedAt,overall,results},null,2)+'\n')}
function runCommand(cmd:string,args:string[],cwd=root){
 return new Promise<void>((ok,reject)=>{
  const log=createWriteStream(resolve(run,`${++seq}-${cmd==='go'?'go':'bun'}.log`))
  const child=spawn(cmd,args,{cwd,env,stdio:['ignore','pipe','pipe']})
  child.stdout?.on('data',d=>{process.stdout.write(d);log.write(d)})
  child.stderr?.on('data',d=>{process.stderr.write(d);log.write(d)})
  child.once('error',err=>{log.end();reject(err)})
  child.once('close',code=>{log.end();code===0?ok():reject(new Error(`${cmd==='go'?'go':'bun'} exited ${code}`))})
 })
}
save()
await runVerificationStages([
 {name:'P0 backend and local Telegram/Postiz HTTP fixtures',run:()=>runCommand('go',['test','-race','./internal/news','-run','^(TestP0|TestAIAttribution|TestAIHandoff|TestReaderEventV2|TestReaderMetricsV2|TestConfirmedOpportunity|TestOpportunityVerificationFreshness|TestBankManualClassification|TestSourceTrustAndRegion|TestPublishedArticleHistoricalAlias|TestVerificationInstanceHeader)','-skip','^TestP0LocalLoadProfile$','-v','-count=1'],resolve(root,'backend/creata'))},
 {name:'Telegram worker protocol',run:()=>runCommand(process.execPath,['--no-env-file','test','telegram-bot/src/creata'])},
 {name:'Hermes paid-handoff recovery',run:()=>runCommand(process.execPath,['--no-env-file','scripts/local-hermes.ts','-m','unittest','discover','-s','hermes-worker/tests','-p','test_accounting_recovery.py','-v'])},
],result=>{results.push(result);save();console.log(`[${result.status}] ${result.name}`)})
const failed=results.some(r=>r.status!=='PASS')
save(failed?'FAIL':'PASS');console.log('P0 safety evidence: '+report);console.log('Full P0 browser/release matrix is not certified by this profile.')
if(failed)process.exitCode=1
