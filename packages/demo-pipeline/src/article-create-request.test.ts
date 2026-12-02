import { expect, test } from 'bun:test'
import { createPipelineDemo } from './index'
import type { Article } from '@creata/contracts'

const seed = {articles: [], categories: [{ id: 'ai', slug: 'ai', name: {ru:'AI',kk:'AI',en:'AI'} }], opportunities: []}
const create = (demo: ReturnType<typeof createPipelineDemo>, body: object) => demo.request<Article>('/admin/articles', {method:'POST',body:JSON.stringify(body)})

test('prepared batch draft retries return the original article even after reload', async () => {
 const storage = new Map<string,string>()
 const input = {clientRequestId:'batch-draft-1',categoryId:'ai',title:{ru:'Черновик',kk:'',en:''}}
 const first = await create(createPipelineDemo(seed, storage), input)
 const restarted = createPipelineDemo(seed, storage)
 const second = await create(restarted, input)
 expect(second.id).toBe(first.id)
 expect(restarted.getSnapshot().articles).toHaveLength(1)
 await expect(create(restarted,{...input,title:{ru:'Другой текст',kk:'',en:''}})).rejects.toMatchObject({status:409})
 await expect(create(restarted,{...input,clientRequestId:123})).rejects.toMatchObject({status:400})
})
