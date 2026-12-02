import {isIP} from 'node:net'

/** Validate without connecting or exposing the supplied database URL in an error. */
export function fixtureDatabase(raw: string | undefined): string {
 const error=()=>new Error('CREATA_TEST_DATABASE_URL must name an isolated loopback test database')
 if(!raw)throw error()
 let url:URL
 try{url=new URL(raw)}catch{throw error()}
 const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,'')
 const loopback=host==='localhost'||host==='::1'||(isIP(host)===4&&host.startsWith('127.'))
 if(!['postgres:','postgresql:'].includes(url.protocol)||!loopback||!url.pathname.includes('test')||url.hash)throw error()
 // Require a single explicit database target; connection routing belongs to this URL, not auxiliary settings.
 const allowedQuery=new Set(['sslmode','connect_timeout','application_name'])
 for(const key of url.searchParams.keys())if(!allowedQuery.has(key)||url.searchParams.getAll(key).length!==1)throw error()
 return raw
}

const forwarded=new Set(['PATH','HOME','USER','LOGNAME','SHELL','TMPDIR','TMP','TEMP','LANG','LANGUAGE','TZ','SYSTEMROOT','SystemRoot','WINDIR','ComSpec','PATHEXT','USERPROFILE','LOCALAPPDATA','APPDATA','XDG_CACHE_HOME','XDG_RUNTIME_DIR','GOCACHE','GOMODCACHE','GOROOT','GOPATH','PLAYWRIGHT_BROWSERS_PATH','PLAYWRIGHT_CHANNEL','CREATA_BROWSER_EXECUTABLE','CREATA_PYTHON','CI','NO_COLOR','FORCE_COLOR','TERM'])
export function fixtureEnvironment(source: NodeJS.ProcessEnv): Record<string,string>{
 return Object.fromEntries(Object.entries(source).filter(([key,value])=>typeof value==='string'&&(forwarded.has(key)||key.startsWith('LC_')))) as Record<string,string>
}

export function fixtureMode(args:readonly string[]):{mode:'legacy'|'p0';editorialOnly:boolean;publicOnly?:true;performance?:true;homeCount?:'0'|'1'|'multi'}{
 let mode:'legacy'|'p0'='legacy',specified=false,editorialOnly=false,publicOnly=false,performance=false;let homeCount:'0'|'1'|'multi'|undefined
 for(const arg of args){
  if(arg==='--performance'){if(performance)throw Error('Duplicate performance argument');performance=true;continue}
  if(arg==='--public-only'){if(publicOnly)throw Error('Duplicate public-only argument');publicOnly=true;continue}
  if(arg.startsWith('--home-count=')){const value=arg.slice(13);if(homeCount||!['0','1','multi'].includes(value))throw Error('Invalid or duplicate home count');homeCount=value as '0'|'1'|'multi';continue}
  if(arg==='--editorial-only'){editorialOnly=true;continue}
  if(arg.startsWith('--mode=')){
   const value=arg.slice(7)
   if(specified||!['legacy','p0'].includes(value))throw Error('Invalid or duplicate verification mode; choose legacy or p0')
   mode=value as 'legacy'|'p0';specified=true;continue
  }
  throw Error('Unknown verification argument')
 }
 if((publicOnly||homeCount||performance)&&(editorialOnly||mode!=='p0'||[publicOnly,!!homeCount,performance].filter(Boolean).length>1))throw Error('Public fixture scope requires P0 mode and must not be combined with another scope')
 return {mode,editorialOnly,...(publicOnly?{publicOnly:true as const}:{}),...(performance?{performance:true as const}:{}),...(homeCount?{homeCount}:{})}
}

export type VerificationResult={name:string;status:'PASS'|'FAIL'|'NOT RUN';detail?:string}
export type VerificationStage={name:string;run:()=>Promise<void>|void}|{name:string;reason:string}
export async function runVerificationStages(stages:readonly VerificationStage[],onResult?:(result:VerificationResult)=>void):Promise<VerificationResult[]>{
 const results:VerificationResult[]=[]
 for(const stage of stages){
  let result:VerificationResult
  if('reason'in stage)result={name:stage.name,status:'NOT RUN',detail:stage.reason}
  else try{await stage.run();result={name:stage.name,status:'PASS'}}catch(error){result={name:stage.name,status:'FAIL',detail:error instanceof Error?error.message:String(error)}}
  results.push(result);onResult?.(result)
 }
 return results
}

/** A 2xx response is never readiness evidence unless it came from our isolated API. */
export function fixtureOwnsResponse(response: Pick<Response,'ok'|'headers'>, instance: string): boolean {
 return response.ok && instance.startsWith('verify_') && response.headers.get('X-Creata-Verify-Instance')===instance
}
