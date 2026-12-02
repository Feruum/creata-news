/** Isolated integration/browser runner. Never targets the working API/database. */
import {spawn,spawnSync,type ChildProcess} from 'node:child_process'
import {resolve} from 'node:path'
import {createWriteStream,existsSync,mkdirSync,rmSync,readFileSync,writeFileSync,statSync,cpSync,symlinkSync} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {allocatePorts} from './local-ports'
import {startPostizFixture} from './postiz-fixture'
import {fixtureDatabase,fixtureEnvironment,fixtureMode,fixtureOwnsResponse,runVerificationStages,type VerificationResult} from './pipeline-fixture-config'

const root=resolve(import.meta.dirname,'..'),dsn=fixtureDatabase(process.env.CREATA_TEST_DATABASE_URL)
const {mode,editorialOnly,publicOnly,homeCount,performance}=fixtureMode(process.argv.slice(2))
const publicScope=!!publicOnly||!!homeCount||!!performance
const schema='verify_'+randomBytes(8).toString('hex'),runRoot=resolve(root,'.runtime/prd-verify',schema)
mkdirSync(runRoot,{recursive:true})
const reportPath=resolve(runRoot,'report.json'), startedAt=new Date().toISOString(),results:VerificationResult[]=[]
function record(result:VerificationResult){results.push(result);console.log(`[${result.status}] ${result.name}${result.detail?`: ${result.detail}`:''}`);saveReport()}
let metadata:Record<string,unknown>={}
function saveReport(){writeFileSync(reportPath,JSON.stringify({schema,mode,editorialOnly,publicOnly:!!publicOnly,homeCount,performance:!!performance,startedAt,...metadata,results},null,2)+'\n')}
const p0=mode==='p0'
const ports=await allocatePorts({CREATA_API_PORT:process.env.CREATA_VERIFY_API_PORT,CREATA_WEB_PORT:process.env.CREATA_VERIFY_WEB_PORT,CREATA_EDITORIAL_PORT:process.env.CREATA_VERIFY_EDITORIAL_PORT,CREATA_HERMES_PORT:process.env.CREATA_VERIFY_HERMES_PORT})
const api=`http://127.0.0.1:${ports.api}`,web=`http://127.0.0.1:${ports.web}`,editorial=`http://127.0.0.1:${ports.editorial}`,hermes=`http://127.0.0.1:${ports.hermes}`
const seedPath=resolve(runRoot,'seed.json'),screenshots=resolve(runRoot,'screenshots'),webRoot=resolve(runRoot,'web-source'),adminRoot=resolve(runRoot,'admin-source')
mkdirSync(screenshots,{recursive:true})
const env={...fixtureEnvironment(process.env),CREATA_TEST_DATABASE_URL:dsn,DATABASE_URL:dsn,CREATA_ENV:'test',CREATA_S3_ENDPOINT:'',CREATA_S3_BUCKET:'',CREATA_S3_ACCESS_KEY:'',CREATA_S3_SECRET_KEY:'',TELEGRAM_BOT_TOKEN:'',CREATA_WORKER_STATE_DIR:resolve(runRoot,'hermes-state'),CREATA_DEV_AUTH:'1',CREATA_ALLOW_PRIVATE_SOURCES:'1',CREATA_ADDRESS:`127.0.0.1:${ports.api}`,CREATA_API_URL:api,CREATA_API_ORIGIN:api,CREATA_PUBLIC_URL:web,CREATA_ORIGINS:[web,editorial,hermes].join(','),CREATA_SESSION_SECRET:randomBytes(32).toString('hex'),CREATA_WORKER_TOKEN:randomBytes(32).toString('hex'),CREATA_BOT_SERVICE_TOKEN:randomBytes(32).toString('hex'),CREATA_TELEGRAM_CHANNEL_ID:'-100123456',CREATA_TELEGRAM_CHANNEL_ONLY:'0',CREATA_P0_RELEASE_MODE:p0?'1':'0',CREATA_P0_DELIVERY_ADMISSION:'disabled',CREATA_P0_TEST_MODE:p0?'1':'0',CREATA_STORY_DEVELOPMENT:'0',VITE_WEB_URL:web,VITE_EDITORIAL_URL:editorial,VITE_HERMES_ADMIN_URL:hermes,CREATA_WEB_URL:web,CREATA_WEB_TEST_URL:web,CREATA_EDITORIAL_TEST_URL:editorial,CREATA_HERMES_TEST_URL:hermes,CREATA_TEST_API_ORIGIN:api,CREATA_TEST_BROWSER_ORIGIN:editorial,CREATA_NEWSPAPER_WEB_URL:web,CREATA_MEDIA_DIR:resolve(runRoot,'media'),CREATA_TEST_SCREENSHOT_DIR:screenshots,GOCACHE:process.env.GOCACHE||resolve(root,'.runtime/go-cache'),GOMODCACHE:process.env.GOMODCACHE||resolve(root,'.runtime/go-mod'),CREATA_BUILD_DIR:`.next-${schema}`,NEXT_PUBLIC_CREATA_DEMO_MODE:'0',VITE_CREATA_DEMO_MODE:'0'}
const browserCache=resolve(root,'.runtime/browsers')
if(existsSync(browserCache)&&!env.PLAYWRIGHT_BROWSERS_PATH)env.PLAYWRIGHT_BROWSERS_PATH=browserCache
function git(args:string[]){const r=spawnSync('git',args,{cwd:root,env:fixtureEnvironment(process.env),encoding:'utf8'});return r.status===0?r.stdout:''}
function sourceHash(){
 const digest=createHash('sha256')
 const paths=git(['ls-files','-co','--exclude-standard','-z']).split('\0').filter(p=>/^(backend\/|creatanews\/|events-admin\/|agent-admin\/|hermes-worker\/|telegram-bot\/|packages\/|scripts\/|docs\/|package\.json$|bun\.lock$)/.test(p)&&!/(^|\/)\.env(?:\.|$)/.test(p)).sort()
 if(!paths.length)return null
 for(const path of new Set(paths)){const full=resolve(root,path);if(existsSync(full)&&statSync(full).isFile())digest.update(path+'\0').update(readFileSync(full))}
 return digest.digest('hex')
}
const initialSourceHash=sourceHash()
metadata={head:git(['rev-parse','HEAD']).trim()||null,dirty:!!git(['status','--porcelain']),sourceHash:initialSourceHash,prdHash:existsSync(resolve(root,'docs/PRD.md'))?createHash('sha256').update(readFileSync(resolve(root,'docs/PRD.md'))).digest('hex'):null,bun:Bun.version,node:process.version,ports,storyDevelopment:false,fixtureOnly:true,buildDir:env.CREATA_BUILD_DIR}
saveReport()
console.log(`Isolated verification evidence: ${runRoot}`)

let binary='',interrupted=false,sequence=0,cleanupFailed=false
const live=new Set<ChildProcess>()
const services=new Map<string,ChildProcess>()
function start(command:string,args:string[],cwd=root,extra:Record<string,string>={}){
 const log=createWriteStream(resolve(runRoot,`${String(++sequence).padStart(2,'0')}-${command===process.execPath?'bun':command.split(/[\\/]/).pop()}.log`),{flags:'a'})
 const child=spawn(command,command===process.execPath?['--no-env-file',...args]:args,{cwd,env:{...env,...extra},stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'})
 live.add(child)
 child.stdout?.on('data',data=>{process.stdout.write(data);log.write(data)})
 child.stderr?.on('data',data=>{process.stderr.write(data);log.write(data)})
 child.once('close',()=>{live.delete(child);log.end()})
 child.once('error',()=>{live.delete(child);log.end()})
 return child
}
async function command(cmd:string,args:string[],cwd=root,extra:Record<string,string>={}){const child=start(cmd,args,cwd,extra);await new Promise<void>((ok,reject)=>{child.once('error',reject);child.once('close',code=>code===0?ok():reject(Error(`${cmd===process.execPath?'bun':cmd.split(/[\\/]/).pop()} failed (${code??'signal'})`)))})}
function assertChild(child:ChildProcess|undefined,url:string){if(!child||!live.has(child)||child.exitCode!==null||child.signalCode!==null)throw Error(`Owned service exited before verification: ${url}`)}
async function ready(url:string,child:ChildProcess|undefined=services.get(new URL(url).origin),identityURL?:string){
 const identity=identityURL||new URL('/api/creata/v1/auth/me',url).href
 for(let attempt=0;attempt<180&&!interrupted;attempt++){
  assertChild(child,url)
  let response:Response|undefined
  try{response=await fetch(identity,{redirect:'manual',signal:AbortSignal.timeout(2000)})}catch{}
  if(response?.ok){
   const owned=fixtureOwnsResponse(response,schema);await response.body?.cancel()
   if(!owned)throw Error(`Service identity mismatch: ${identity}; refusing fixture operations`)
   if(identity===url){assertChild(child,url);return}
   try{const page=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(2000)});const ok=page.ok;await page.body?.cancel();if(ok){assertChild(child,url);return}}catch{}
  }else await response?.body?.cancel()
  await Bun.sleep(500)
 }
 throw Error(`Owned service not ready: ${url}`)
}
function signalOwned(child:ChildProcess,signal:NodeJS.Signals='SIGTERM'){
 if(!child.pid)return
 try{if(process.platform==='win32')child.kill(signal);else process.kill(-child.pid,signal)}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error}
}
async function stop(){
 const pending=[...live].map(child=>new Promise<void>(done=>{child.once('close',()=>done());child.once('error',()=>done());signalOwned(child)}))
 if(!pending.length)return
 await Promise.race([Promise.all(pending),Bun.sleep(8000)])
 if(live.size){for(const child of live)signalOwned(child,'SIGKILL');await Promise.race([Promise.all(pending),Bun.sleep(3000)])}
 if(live.size)throw Error('Verification services did not stop; test schema was preserved')
}
const interrupt=()=>{interrupted=true;for(const child of live)signalOwned(child)}
for(const sig of ['SIGINT','SIGTERM'] as const)process.on(sig,interrupt)
const postiz=publicScope||p0?undefined:startPostizFixture(web)
if(postiz)Object.assign(env,postiz.env)
const stageNames=[...(p0?['P0 safety profile']:[]),'seed and build API','API startup','Hermes live fixture','Telegram fixture','public web startup','editorial services startup','public browser suite','public home suite','editorial browser suite','Postiz fixture',...(performance?['mobile lab performance','mobile lab thresholds']:[])]
async function prerequisite(name:string,run:()=>Promise<void>){try{if(interrupted)throw Error('verification interrupted');await run();record({name,status:'PASS'})}catch(error){record({name,status:'FAIL',detail:error instanceof Error?error.message:String(error)});throw error}}
let failed=false
try{
 await prerequisite('seed and build API',async()=>{
  await command(process.execPath,['scripts/dev-seed.ts',`--output=${seedPath}`])
  const seed=await Bun.file(seedPath).json() as {articles:{publishedAt:string}[];opportunities:{deadline:string}[]}
  if(homeCount==='0'||homeCount==='1')seed.articles=seed.articles.slice(0,Number(homeCount))
  if(p0)for(const [index,article] of seed.articles.entries())article.publishedAt=new Date(Date.now()-(index===0?3_600_000:(index+3)*86_400_000)).toISOString()
  const firstDeadline=Date.now()+7*86_400_000
  for(const [index,opportunity] of [...seed.opportunities].sort((a,b)=>Date.parse(a.deadline)-Date.parse(b.deadline)).entries())opportunity.deadline=new Date(firstDeadline+index*86_400_000).toISOString()
  await Bun.write(seedPath,JSON.stringify(seed))
  binary=resolve(runRoot,process.platform==='win32'?'creata-verify-api.exe':'creata-verify-api')
  await command('go',['build','-o',binary,'./cmd/server'],resolve(root,'backend/creata'))
 })
 await prerequisite('API startup',async()=>{const service=start(binary,['--test-schema',schema,'--seed',seedPath,'--import-content',resolve(root,'backend/creata/content')]);services.set(api,service);await ready(api+'/health',service,api+'/health')})
 // Seed ranking only in this disposable API, so live multi-card discovery
 // does not depend on browser activity or hard-coded demo story IDs.
 const catalog=await fetch(api+'/api/creata/v1/public/articles?locale=ru');if(!catalog.ok)throw Error('Test public catalog is unavailable')
 const ranked=(await catalog.json() as {items:{id:string}[]}).items.slice(0,6)
 if(homeCount==='0'||homeCount==='1'){if(ranked.length!==Number(homeCount))throw Error('Live fixture has unexpected published story count')}
 else if(ranked.length<3)throw Error('Live fixture requires at least three published stories')
 for(const [index,article]of ranked.entries())for(let n=0;n<ranked.length-index;n++){
  const response=await fetch(api+'/api/creata/v1/public/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'view',targetId:article.id,eventId:`fixture-ranking-${index}-${n}`})});if(!response.ok)throw Error('Could not seed disposable public ranking')
 }

 if(publicScope){
  for(const name of ['P0 safety profile','Hermes live fixture','Telegram fixture'])record({name,status:'NOT RUN',detail:'Public-only isolated fixture'})
 }else if(p0){
  await prerequisite('P0 safety profile',()=>command(process.execPath,['scripts/verify-p0-safety.ts']))
  await prerequisite('Hermes live fixture',()=>command(process.execPath,['scripts/test-live-pipeline.ts']))
  record({name:'Telegram fixture',status:'PASS',detail:'Actual local P0 HTTP fixture included in P0 safety profile; no real provider'})
 }else{
  await prerequisite('Hermes live fixture',()=>command(process.execPath,['scripts/test-live-pipeline.ts']))
  await prerequisite('Telegram fixture',()=>command(process.execPath,['scripts/test-telegram-pipeline.ts']))
 }
 await prerequisite('public web startup',async()=>{
  // Next rewrites next-env.d.ts and tsconfig includes during build/dev. Keep
  // those generated changes isolated instead of touching the user's checkout.
  const webSource=resolve(root,'creatanews')
  cpSync(webSource,webRoot,{recursive:true,filter:(source)=>{
    const name=source.split(/[\\/]/).pop()||''
    return !['node_modules','test-results','playwright-report','.runtime'].includes(name)&&!name.startsWith('.next')&&!name.startsWith('.env')&&!name.endsWith('.tsbuildinfo')
  }})
  const webModules=resolve(webSource,'node_modules')
  if(existsSync(webModules))symlinkSync(webModules,resolve(webRoot,'node_modules'),process.platform==='win32'?'junction':'dir')
  if((editorialOnly||!!homeCount)&&!performance)services.set(web,start(process.execPath,['run','--no-orphans','dev','--hostname','127.0.0.1','--port',String(ports.web)],webRoot))
  else {await command(process.execPath,['run','build'],webRoot);services.set(web,start(process.execPath,['run','--no-orphans','start','--hostname','127.0.0.1','--port',String(ports.web)],webRoot))}
  await ready(web+'/ru')
 })
 if(publicScope)record({name:'editorial services startup',status:'NOT RUN',detail:'Public-only isolated fixture'})
 else await prerequisite('editorial services startup',async()=>{
  // Browser evidence must run a frozen bundle. Vite dev's dynamic module
  // fetches and shared optimize-deps cache caused intermittent false runs.
  // Copy both sibling admin apps (Hermes shares editorial components) and
  // build/preview each in this disposable run, not in the working checkout.
  mkdirSync(adminRoot,{recursive:true})
  symlinkSync(webRoot,resolve(adminRoot,'creatanews'),process.platform==='win32'?'junction':'dir')
  for(const folder of ['events-admin','agent-admin']){
   const source=resolve(root,folder),target=resolve(adminRoot,folder)
   cpSync(source,target,{recursive:true,filter:(path)=>{
    const name=path.split(/[\\/]/).pop()||''
    return !['node_modules','dist','test-results','playwright-report','.runtime'].includes(name)&&!name.startsWith('.env')&&!name.endsWith('.tsbuildinfo')
   }})
   const modules=resolve(source,'node_modules')
   if(existsSync(modules))symlinkSync(modules,resolve(target,'node_modules'),process.platform==='win32'?'junction':'dir')
  }
  for(const [folder,port]of [['events-admin',ports.editorial],['agent-admin',ports.hermes]] as const){
   const target=resolve(adminRoot,folder)
   await command(process.execPath,['run','build'],target)
   services.set(`http://127.0.0.1:${port}`,start(process.execPath,['run','--no-orphans','preview','--configLoader','runner','--port',String(port),'--strictPort'],target))
  }
  await Promise.all([ready(editorial),ready(hermes)])
 })
 const assertServices=async()=>{await ready(api+'/health',services.get(api),api+'/health');await ready(web+'/ru');if(!publicScope)await Promise.all([ready(editorial),ready(hermes)])}
 const browserResults=await runVerificationStages([
  (editorialOnly||homeCount||performance)?{name:'public browser suite',reason:'Separate scoped profile'}:p0?{name:'public browser suite',run:()=>command(process.execPath,['x','playwright','test','e2e/p0-public.spec.ts',`--output=${resolve(runRoot,'public-test-results')}`],resolve(root,'creatanews'))}:{name:'public browser suite',run:()=>command(process.execPath,['x','playwright','test',`--output=${resolve(runRoot,'public-test-results')}`],resolve(root,'creatanews'))},
  editorialOnly||publicOnly||performance?{name:'public home suite',reason:'Separate scoped profile'}:p0?{name:'public home suite',run:()=>command(process.execPath,['x','playwright','test','e2e/p0-home-live.spec.ts',`--output=${resolve(runRoot,'home-test-results')}`],resolve(root,'creatanews'),{CREATA_HOME_COUNT:homeCount||'multi',CREATA_HOME_TEST_URL:web})}:{name:'public home suite',run:()=>command(process.execPath,['x','playwright','test','e2e/approved-home.spec.ts','e2e/brand-wordmark.spec.ts','e2e/home-images.spec.ts','e2e/public-audit.spec.ts','e2e/classic-home-interaction.spec.ts','e2e/home-motion.spec.ts','e2e/home-variants.spec.ts','e2e/home-refinement.spec.ts','e2e/site-menu.spec.ts','e2e/creati-pet.spec.ts',`--output=${resolve(runRoot,'home-test-results')}`],resolve(root,'creatanews'),{CREATA_HOME_TEST_URL:web})},
  publicScope?{name:'editorial browser suite',reason:'Public-only isolated fixture'}:{name:'editorial browser suite',run:async()=>{if(interrupted)throw Error('verification interrupted');await ready(editorial);await command(process.execPath,['x','playwright','test','--config','playwright.creata.config.ts',...(p0?['e2e-creata/p0-release.spec.ts','e2e-creata/full-editorial-flow.spec.ts','e2e-creata/permissions.spec.ts','e2e-creata/workflow.spec.ts','e2e-creata/graphics.spec.ts','e2e-creata/content.spec.ts','e2e-creata/launch-submissions.spec.ts','e2e-creata/newspaper.spec.ts','e2e-creata/pipeline.spec.ts']:[]),`--output=${resolve(runRoot,'editorial-test-results')}`],resolve(root,'events-admin'))}},
  ...(performance?[{name:'mobile lab performance',run:()=>command(process.execPath,['x','playwright','test','e2e/p0-performance.spec.ts',`--output=${resolve(runRoot,'performance-test-results')}`],resolve(root,'creatanews'),{CREATA_LAB_PERFORMANCE:'1',CREATA_LAB_REPORT:resolve(runRoot,'mobile-lab.json')})},{name:'mobile lab thresholds',run:async()=>{const report=await Bun.file(resolve(runRoot,'mobile-lab.json')).json() as {labThresholds?:string;sampleCollection?:string};metadata={...metadata,labThresholds:report.labThresholds||'NOT_MEASURED',labSampleCollection:report.sampleCollection||'PARTIAL'};saveReport();if(report.labThresholds!=='PASS')throw Error(`Local mobile target status: ${report.labThresholds||'NOT_MEASURED'}; see mobile-lab.json (not production RUM)`)}}]:[]),
  p0?{name:'Postiz fixture',reason:'P0 safety profile verifies local admitted Postiz and recall; this web profile keeps admission disabled'}:{name:'Postiz fixture',run:()=>postiz!.verify()},
 ].map(stage=>'run'in stage?{...stage,run:async()=>{await assertServices();await stage.run()}}:stage),record)
 failed=browserResults.some(result=>result.status==='FAIL')
}catch(error){failed=true;console.error(error instanceof Error?error.message:'Verification failed')}
finally{
 for(const name of stageNames)if(!results.some(result=>result.name===name))record({name,status:'NOT RUN',detail:'A required earlier stage failed or the run was interrupted'})
 try{
  await stop()
  if(binary&&existsSync(binary))await command(binary,['--drop-test-schema',schema])
  if(existsSync(webRoot))rmSync(webRoot,{recursive:true,force:true})
  if(existsSync(adminRoot))rmSync(adminRoot,{recursive:true,force:true})
  record({name:'cleanup',status:'PASS'})
 }catch(error){cleanupFailed=true;record({name:'cleanup',status:'FAIL',detail:error instanceof Error?error.message:'Cleanup failed'})}
 finally{rmSync(seedPath,{force:true});await postiz?.stop();for(const sig of ['SIGINT','SIGTERM'] as const)process.removeListener(sig,interrupt)}
 const finalSourceHash=sourceHash(),sourceStable=!!initialSourceHash&&initialSourceHash===finalSourceHash
 metadata={...metadata,sourceHashAtEnd:finalSourceHash,sourceStable,finishedAt:new Date().toISOString()}
 if(!sourceStable){failed=true;record({name:'source consistency',status:'FAIL',detail:'Source fingerprint changed during the run; evidence may be mixed-time'})}
 else record({name:'source consistency',status:'PASS'})
 metadata={...metadata,overall:failed||cleanupFailed||interrupted?'FAIL':'PASS',profileOutcome:failed||cleanupFailed||interrupted?'FAIL':'PASS'};saveReport()
}
if(p0){
 record({name:'Full P0 release matrix',status:'NOT RUN',detail:'Scoped P0 verification is not full G0; aggregate separate reports for live home counts, public actions, pipeline, load, and operations'})
 metadata={...metadata,overall:failed||cleanupFailed||interrupted?'FAIL':'PARTIAL',fullG0:false,releaseGate:'NOT_ACCEPTED'};saveReport()
 if(failed||cleanupFailed||interrupted)process.exitCode=1
 console.log('Targeted P0 profile evidence: '+reportPath)
}else if(failed||cleanupFailed||interrupted){console.error('Verification failed; evidence: '+reportPath);process.exitCode=1}
else console.log(`${editorialOnly?'Editorial':'Full'} legacy fixture verification passed; evidence: ${reportPath}`)
