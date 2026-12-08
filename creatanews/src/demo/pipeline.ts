import {storyDevelopmentVisible} from '@creata/contracts'
import type {createPipelineDemo,DemoSeed,DemoStorage} from '@creata/demo-pipeline'

type Engine=Promise<ReturnType<typeof createPipelineDemo>>
const importSeed=()=>Promise.all([import('@creata/demo-pipeline'),import('./content.json')])
let resources:ReturnType<typeof importSeed>|undefined
let publicEngine:Engine|undefined

/** Share lazy seed data, not an account adapter's storage fallback mode. */
export function createDemoPipeline(storage?:DemoStorage,storyEnabled=storyDevelopmentVisible):Engine{
 if(!resources){
  const pending=importSeed();resources=pending
  void pending.catch(()=>{if(resources===pending)resources=undefined})
 }
 return resources.then(([module,seed])=>module.createPipelineDemo(seed.default as unknown as DemoSeed,storage,undefined,storyEnabled))
}

/** Public page projections retain their existing shared engine lifetime. */
export function getDemoPipeline(){
 if(!publicEngine){
  const pending=createDemoPipeline();publicEngine=pending
  void pending.catch(()=>{if(publicEngine===pending)publicEngine=undefined})
 }
 return publicEngine
}
