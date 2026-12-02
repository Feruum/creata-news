import { test, expect } from 'bun:test'
import { fixtureDatabase, fixtureEnvironment, fixtureMode, fixtureOwnsResponse, runVerificationStages } from './pipeline-fixture-config'

test('only explicit loopback PostgreSQL test database URLs are accepted', () => {
 for(const url of ['postgres://qa:fixture@localhost:5432/creata_test','postgresql://qa:fixture@127.0.0.1:5432/creata_test?sslmode=disable','postgres://qa:fixture@[::1]:5432/test'])expect(fixtureDatabase(url)).toBe(url)
 for(const url of [undefined,'','not a url','https://localhost/test','postgres://qa@localhost/creata','postgres://qa@example.invalid/creata_test','postgres://qa@localhost/TEST'])expect(()=>fixtureDatabase(url)).toThrow('isolated loopback test database')
})

test('database connection options cannot redirect the isolated target',()=>{
 for(const query of ['host=example.invalid','dbname=creata','search_path=public','application_name=one&application_name=two'])expect(()=>fixtureDatabase('postgres://qa@127.0.0.1/creata_test?'+query)).toThrow('isolated loopback test database')
})

test('fixture environment does not inherit providers, database, demo or application credentials',()=>{
 const input={PATH:'/usr/bin',HOME:'/home/example',GOCACHE:'/tmp/go-cache',CREATA_BROWSER_EXECUTABLE:'/usr/bin/chrome',CREATA_PYTHON:'python3',CREATA_GOOGLE_CLIENT_SECRET:'fixture-do-not-copy',DATABASE_URL:'production',CREATA_POSTIZ_API_KEY:'live',TELEGRAM_BOT_TOKEN:'live',CREATA_HOME_TEST_URL:'https://example.invalid',CREATA_DEMO_TEST_URL:'https://example.invalid',NEXT_PUBLIC_CREATA_DEMO_MODE:'1',VITE_CREATA_DEMO_MODE:'1',CREATA_OPPORTUNITY_METRICS_SINCE:'2026-01-01'}
 expect(fixtureEnvironment(input)).toEqual({PATH:'/usr/bin',HOME:'/home/example',GOCACHE:'/tmp/go-cache',CREATA_BROWSER_EXECUTABLE:'/usr/bin/chrome',CREATA_PYTHON:'python3'})
})

test('verification mode is explicit and rejects unsupported or malformed arguments',()=>{
 expect(fixtureMode([])).toEqual({mode:'legacy',editorialOnly:false})
 expect(fixtureMode(['--mode=p0'])).toEqual({mode:'p0',editorialOnly:false})
 expect(fixtureMode(['--mode=legacy','--editorial-only'])).toEqual({mode:'legacy',editorialOnly:true})
 expect(()=>fixtureMode(['--mode=wrong'])).toThrow('mode')
 expect(()=>fixtureMode(['--mode=p0','--mode=legacy'])).toThrow('mode')
 expect(fixtureMode(['--mode=p0','--home-count=0'])).toEqual({mode:'p0',editorialOnly:false,homeCount:'0'})
 expect(fixtureMode(['--mode=p0','--performance'])).toEqual({mode:'p0',editorialOnly:false,performance:true})
 expect(()=>fixtureMode(['--mode=p0','--performance','--public-only'])).toThrow()
 expect(fixtureMode(['--mode=p0','--public-only'])).toEqual({mode:'p0',editorialOnly:false,publicOnly:true})
 for(const args of [['--home-count=1'],['--mode=p0','--home-count=2'],['--mode=p0','--public-only','--editorial-only'],['--mode=p0','--public-only','--home-count=multi']])expect(()=>fixtureMode(args)).toThrow()
 expect(()=>fixtureMode(['--unknown'])).toThrow('argument')
})

test('independent stages record failures and continue, unavailable prerequisite records not run',async()=>{
 const called:string[]=[]
 const results=await runVerificationStages([
  {name:'public',run:async()=>{called.push('public');throw Error('assertion failed')}},
  {name:'editorial',run:async()=>{called.push('editorial')}},
  {name:'deliberate',reason:'editorial only'},
 ])
 expect(called).toEqual(['public','editorial'])
 expect(results).toEqual([{name:'public',status:'FAIL',detail:'assertion failed'},{name:'editorial',status:'PASS'},{name:'deliberate',status:'NOT RUN',detail:'editorial only'}])
})

test('readiness requires matching isolated instance, not merely a healthy port',()=>{
 const instance='verify_0011223344556677'
 expect(fixtureOwnsResponse(new Response(null,{status:200,headers:{'X-Creata-Verify-Instance':instance}}),instance)).toBe(true)
 expect(fixtureOwnsResponse(new Response(null,{status:200}),instance)).toBe(false)
 expect(fixtureOwnsResponse(new Response(null,{status:200,headers:{'X-Creata-Verify-Instance':'verify_ffff'}}),instance)).toBe(false)
 expect(fixtureOwnsResponse(new Response(null,{status:503,headers:{'X-Creata-Verify-Instance':instance}}),instance)).toBe(false)
})
