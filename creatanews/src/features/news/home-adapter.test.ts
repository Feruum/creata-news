import {describe,expect,test} from 'bun:test'
import type {Article,Category} from '@/lib/models'
import fixture from '../../demo/content.json'
import {adaptArticleForHome} from './home-adapter'

const data=fixture as unknown as {articles:Article[];categories:Category[]}

describe('home story artwork',()=>{
 test('curated homepage photographs keep the credit for the displayed image, not the original map',()=>{
  const article=data.articles.find(item=>item.slug==='w-ucode')!
  const story=adaptArticleForHome(article,'en',data.categories)
  expect(story.imageUrl).toBe('/images/home/stories/ucode-v1.jpg')
  expect(story.imageCredit).toBe('Sobir Muhammad / Digital Business')
 })
 test('published photos retain the original credit',()=>{
  const article=data.articles.find(item=>item.slug==='vahta-airankol')!
  const story=adaptArticleForHome(article,'en',data.categories)
  expect(story.imageUrl).toBe(article.media?.url)
  expect(story.imageCredit).toBe('Фото: Карлыгаш Нуржан / Forbes.kz')
 })
 test('graphic artwork is marked for uncropped presentation and links to a valid chart page',()=>{
  const article=data.articles.find(item=>item.slug==='demo-creative-teams')!
  const story=adaptArticleForHome(article,'en',data.categories)
  expect(story.format).toBe('graphic')
  expect(story.canReadChart).toBe(true)
  expect(adaptArticleForHome({...article,graphic:undefined},'en',data.categories).canReadChart).toBe(false)
 })
})
