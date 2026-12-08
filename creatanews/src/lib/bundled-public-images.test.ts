import {expect,test} from 'bun:test'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import config from '../../next.config'
import {isBundledPublicImage} from './bundled-public-images'

const expected=[
 '/images/home/creata-human-hero-v1.png',
 '/images/home/creata-maker-v1.png',
 '/images/home/stories/demo-project-v1.png',
 '/images/home/stories/hong-kong-fintech-v2.jpg',
 '/images/home/stories/kenya-ai-v1.jpg',
 '/images/home/stories/opin-summit-v1.jpg',
 '/images/home/stories/tokyo-humanoids-v1.jpg',
 '/images/home/stories/ucode-v1.jpg',
]

test('the public image optimizer admits exact versioned bundled files, not a media directory or query',()=>{
 const patterns=config.images?.localPatterns
 expect(patterns?.map(pattern=>pattern.pathname).sort()).toEqual(expected)
 for(const path of expected){
  expect(patterns?.find(pattern=>pattern.pathname===path)?.search).toBe('')
  expect(existsSync(resolve(import.meta.dir,'../../public',path.slice(1)))).toBe(true)
  expect(isBundledPublicImage(path)).toBe(true)
 }
 expect(config.images?.remotePatterns??[]).toEqual([])
})

test('private, revision-controlled, remote and variant-looking paths remain original media',()=>{
 for(const src of [
  undefined,'','/media/launch-private/photo.jpg','/news/photos/c35.jpg',
  '/newspaper/issues/01/cover.png','/api/legacy-media/news/photos/c35.jpg',
  '/demo-media/news/photos/c35.jpg','/images/home/stories/not-a-bundle.jpg',
  '/images/home/stories/ucode-v1.jpg?revision=2','/images/home/stories/../creata-maker-v1.png',
  'https://example.org/images/home/stories/ucode-v1.jpg',
 ])expect(isBundledPublicImage(src)).toBe(false)
})
