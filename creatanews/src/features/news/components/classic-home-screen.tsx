'use client'

// Existing data adapters, links, carousel interactions and opportunities remain
// owned here; the presentation follows the requested editorial reference.
import { ArrowRight,ArrowUpRight,ChevronRight,Globe2,Minus,Plus } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect,useId,useRef,useState } from 'react'
import {useDemoArticles} from '@/demo/use-pipeline'
import type { Article,Category,Locale,Opportunity } from '@/lib/models'
import { copy,formatDate,localePath } from '@/lib/i18n'
import {publicArticles} from '@/lib/content'
import { CarouselActions } from '@/shared/components/carousel-actions'
import { useCarousel } from '@/shared/hooks/use-carousel'
import { StateMessage } from '@/components/state-message'
import { ArticleCard } from '@/components/cards'
import {CreataBrand} from '@creata/brand/logo'
import {homeStoryImage} from '../home-story-images'
import {isBundledPublicImage} from '@/lib/bundled-public-images'
import { OpportunitiesBand } from '@/features/opportunities/opportunities-band'
import { adaptArticleForHome,type HomeStory } from '../home-adapter'
import {articleTopics,topics,topicLabel,topicDescription,type Topic} from '@/lib/topics'
import {homeEaseOutCss} from '../use-home-motion'
import type {NewspaperIssue} from '@/features/newspaper/catalog'
import {ClassicHomeFeatures} from './classic-home-features'
import {regionalCopy} from '../regional-copy'
import {groupNewsRegions} from '../news-geography'
import styles from './classic-home-screen.module.css'

const homeCopy={
  ru:{spotlight:'В центре внимания',lead:'Главные истории',more:'Ещё истории',latest:'Последние новости',expand:'Развернуть подборку',collapse:'Свернуть подборку'},
  kk:{spotlight:'Назарда',lead:'Басты оқиғалар',more:'Тағы оқиғалар',latest:'Соңғы жаңалықтар',expand:'Топтаманы ашу',collapse:'Топтаманы жинау'},
  en:{spotlight:'In the spotlight',lead:'Top stories',more:'More stories',latest:'Latest news',expand:'Expand collection',collapse:'Collapse collection'},
}

function StoryArtwork({story,hero=false,eager=false,thumbnailCount}:{story:HomeStory;hero?:boolean;eager?:boolean;thumbnailCount?:number}){
  const[failedImage,setFailedImage]=useState<string>(),[failedDerivative,setFailedDerivative]=useState<string>()
  const image=story.imageUrl
  const thumbnail=thumbnailCount!==undefined
  const optimize=thumbnail&&isBundledPublicImage(image)&&failedDerivative!==image
  const sizes=thumbnail
    ?`(max-width: 699px) ${Math.ceil(100/thumbnailCount)}vw, (max-width: 1099px) ${Math.ceil(65/thumbnailCount)}vw, ${Math.ceil(650/thumbnailCount)}px`
    :hero?'(min-width: 1100px) 650px, (min-width: 700px) 65vw, 100vw':'(min-width: 900px) 340px, 85vw'
  return image&&image!==failedImage?<Image src={image} alt={thumbnail?'':story.imageAlt} fill unoptimized={!optimize} sizes={sizes} loading={hero||eager?'eager':'lazy'} className={story.format==='graphic'?styles.graphicArtwork:undefined} style={story.format==='graphic'?{objectFit:'contain',backgroundColor:'var(--soft)'}:undefined} onError={()=>optimize?setFailedDerivative(image):setFailedImage(image)}/>:<span className={styles.artworkFallback} aria-hidden='true'><CreataBrand/></span>
}
function Byline({story,locale}:{story:HomeStory;locale:Locale}){const t=copy[locale];return <div className={styles.byline}><span>{t.by} {story.authorId?<Link href={localePath(locale,`/authors/${story.authorId}`)}>{story.authorName||t.authorUnknown}</Link>:story.authorName||t.authorUnknown}</span><span>{story.readMinutes} {t.minRead}</span></div>}
type SpotlightPreview={id:string;source:'pointer'|'keyboard'}
function Spotlight({stories,locale}:{stories:HomeStory[];locale:Locale}){
  const t=copy[locale],text=homeCopy[locale],candidates=stories.slice(0,5)
  const [committedId,setCommittedId]=useState<string>(),[preview,setPreview]=useState<SpotlightPreview>()
  const committed=candidates.find(item=>item.id===committedId)||candidates[0]
  const story=candidates.find(item=>item.id===preview?.id)||committed
  const panelId=useId(),panel=useRef<HTMLDivElement>(null),animation=useRef<Animation|null>(null),motionRequest=useRef<string|null>(null),startOpacity=useRef(.72)
  useEffect(()=>{
    const preference=window.matchMedia('(prefers-reduced-motion: reduce)')
    const stopMotion=()=>{if(preference.matches){animation.current?.cancel();motionRequest.current=null}}
    preference.addEventListener('change',stopMotion)
    return()=>preference.removeEventListener('change',stopMotion)
  },[])

  // Only pointer-initiated changes receive motion. Content and links update
  // together, without waiting for an animation or mounting hidden hero images.
  useEffect(()=>{
    const requested=motionRequest.current===story?.id
    motionRequest.current=null
    if(!requested||window.matchMedia('(prefers-reduced-motion: reduce)').matches||!panel.current)return
    const next=panel.current.animate([{opacity:startOpacity.current},{opacity:1}],{duration:180,easing:homeEaseOutCss})
    animation.current=next
    next.onfinish=()=>{if(animation.current===next)animation.current=null}
    return()=>{next.cancel();if(animation.current===next)animation.current=null}
  },[story?.id])

  function prepare(nextId:string|undefined,pointer:boolean){
    if(story?.id===nextId&&pointer)return
    startOpacity.current=animation.current&&panel.current?Number(getComputedStyle(panel.current).opacity):.72
    animation.current?.cancel()
    motionRequest.current=pointer&&nextId!==story?.id?nextId??null:null
  }
  function previewStory(id:string,source:SpotlightPreview['source']){
    prepare(id,source==='pointer');setPreview({id,source})
  }
  function clearPreview(source:SpotlightPreview['source']){
    if(preview?.source!==source)return
    prepare(committed?.id,source==='pointer');setPreview(undefined)
  }
  function selectStory(id:string,pointer:boolean){
    prepare(id,pointer);setCommittedId(id);setPreview(undefined)
  }

  return <article className={`home-spotlight ${styles.lead}`} aria-labelledby='home-spotlight-title' data-testid='home-lead'>
    {candidates.length>1&&<div className={styles.picker} role='group' aria-label={text.lead} data-testid='home-spotlight-picker'
      onPointerLeave={()=>clearPreview('pointer')}
      onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))clearPreview('keyboard')}}>
      <div className={styles.pickerHeading}><span>{text.lead}</span><span aria-hidden='true'>{String(candidates.findIndex(item=>item.id===story?.id)+1).padStart(2,'0')} <span>/</span> {String(candidates.length).padStart(2,'0')}</span></div>
      <div className={styles.pickerChoices}>{candidates.map((item,index)=><button key={item.id} type='button' aria-label={item.title} title={item.title}
        aria-controls={panelId} aria-pressed={item.id===committed?.id} data-story-id={item.id} data-active={item.id===story?.id||undefined}
        onPointerEnter={event=>{if(event.pointerType==='mouse'&&window.matchMedia('(hover: hover) and (pointer: fine)').matches)previewStory(item.id,'pointer')}}
        onFocus={event=>{if(event.currentTarget.matches(':focus-visible'))previewStory(item.id,'keyboard')}}
        onClick={event=>selectStory(item.id,event.detail>0)}>
        <span className={styles.thumbnail} aria-hidden='true'><StoryArtwork story={item} thumbnailCount={candidates.length}/></span>
        <span className={styles.thumbnailIndex} aria-hidden='true'>{String(index+1).padStart(2,'0')}</span>
      </button>)}</div>
    </div>}
    <div id={panelId} ref={panel} data-testid='home-spotlight-transition'>
      {story&&<><Link href={localePath(locale,`/articles/${story.slug}`)} className={styles.leadImage} aria-label={story.title} tabIndex={-1}><StoryArtwork key={story.id} story={story} hero/></Link>{story.imageCredit&&<p className={styles.credit}>{story.imageCredit}</p>}<Link className={styles.kicker} href={`${localePath(locale,'/latest')}?category=${encodeURIComponent(story.categoryId)}`}>{story.layer==='eco'?t.ecosystem:story.categoryName||t.world}</Link></>}
      <h1 id='home-spotlight-title'>{story?<Link href={localePath(locale,`/articles/${story.slug}`)}>{story.title}</Link>:t.tagline}</h1>
      <p className={styles.deck}>{story?.lead||t.intro}</p>
      {story&&<><Byline story={story} locale={locale}/><Link className={styles.readStory} href={localePath(locale,`/${story.canReadChart?'charts':'articles'}/${story.slug}`)}>{t.readStory}<ArrowRight size={16} aria-hidden='true'/></Link></>}
    </div>
  </article>
}
function LatestRail({stories,locale}:{stories:HomeStory[];locale:Locale}){const t=copy[locale],text=homeCopy[locale];return <aside className={styles.latestRail} aria-labelledby='home-latest-heading' data-testid='home-latest'><h2 id='home-latest-heading'>{text.latest}</h2><ol>{stories.slice(0,8).map(story=><li key={story.id}><Link href={localePath(locale,`/articles/${story.slug}`)}>{story.title}</Link><p><time dateTime={story.publishedAt}>{formatDate(story.publishedAt,locale)}</time><span>{story.readMinutes} {t.minRead}</span></p></li>)}</ol><Link className={styles.allLatest} href={localePath(locale,'/latest')}>{t.allStories}<ArrowRight size={15}/></Link></aside>}
function SecondaryStories({stories,locale}:{stories:HomeStory[];locale:Locale}){const t=copy[locale];return <aside className={styles.secondaryStories} aria-label={homeCopy[locale].more} data-testid='home-secondary'>{stories.map(story=><article key={story.id}><Link href={localePath(locale,`/articles/${story.slug}`)} className={styles.secondaryImage} aria-label={story.title} tabIndex={-1}><StoryArtwork story={story}/></Link><span className={styles.kicker}>{story.categoryName||t.world}</span><h2><Link href={localePath(locale,`/articles/${story.slug}`)}>{story.title}</Link></h2><Byline story={story} locale={locale}/></article>)}</aside>}
function PosterCard({story,featured=false,locale}:{story:HomeStory;featured?:boolean;locale:Locale}){
  const t=copy[locale]
  return <article className={styles.poster}><Link href={localePath(locale,`/articles/${story.slug}`)} className={styles.posterLink}>
    <div className={styles.posterArtwork}><StoryArtwork story={story} eager={featured}/></div><span className={styles.posterCategory}>{story.layer==='eco'?t.ecosystem:story.categoryName||t.world}</span>
    <div className={styles.posterCopy}><time dateTime={story.publishedAt}>{formatDate(story.publishedAt,locale,true)} · {story.readMinutes} {t.minRead}</time><h3>{story.title}</h3>{story.lead&&<p>{story.lead}</p>}<div className={styles.hosts}>{story.authorName||t.authorUnknown}</div></div><span className={styles.posterArrow} aria-hidden='true'><ArrowRight size={17}/></span>
  </Link></article>
}
function TopicCollection({topic,items,categories,locale}:{topic:Topic;items:Article[];categories:Category[];locale:Locale}){
  const [expanded,setExpanded]=useState(false),panelId=useId(),headingId=useId()
  const t=copy[locale],text=homeCopy[locale],label=topicLabel(topic,locale),href=`${localePath(locale,'/latest')}?section=${topic.id}`
  return <section className='original-news-section' aria-labelledby={headingId} data-testid='home-topic-collection'>
    <div className='section-heading'><h2 id={headingId}><Link href={href}>{label} <ArrowRight size={23}/></Link></h2><Link href={href}>{t.seeAll}<ChevronRight size={14}/></Link></div>
    <div className={styles.collectionTools}><button type='button' aria-label={`${expanded?text.collapse:text.expand}: ${label}`} aria-expanded={expanded} aria-controls={panelId} onClick={()=>setExpanded(value=>!value)}>{expanded?<Minus size={16} aria-hidden='true'/>:<Plus size={16} aria-hidden='true'/>}{expanded?text.collapse:text.expand}</button>{items.length>3&&<span aria-hidden='true'>{expanded?items.length:3} / {items.length}</span>}</div>
    <div id={panelId}>
      {expanded&&<p className={styles.collectionDescription}>{topicDescription(topic,locale)}</p>}
      <div className={`story-grid ${styles.collectionGrid}`}>{(expanded?items:items.slice(0,3)).map(article=><ArticleCard key={article.id} article={article} locale={locale} categories={categories} imageSrc={homeStoryImage(article)} showLead={expanded}/>)}</div>
    </div>
  </section>
}
export function ClassicHomeScreen({articles:initialArticles,categories,opportunities,locale,issues=[],error=false,opportunitiesError=false}:{articles:Article[];categories:Category[];opportunities:Opportunity[];locale:Locale;issues?:NewspaperIssue[];error?:boolean;opportunitiesError?:boolean}){
  const loadedArticles=useDemoArticles(initialArticles),articles=error?[]:publicArticles(loadedArticles,locale)
  const t=copy[locale],text=homeCopy[locale],stories=articles.map(article=>adaptArticleForHome(article,locale,categories)),carousel=useCarousel(stories.length),railId=useId()
  const eco=articles.filter(article=>article.layer==='eco'),world=articles.filter(article=>article.layer==='world')
  const sections=topics.map(topic=>({topic,items:world.filter(article=>articleTopics(article,categories).some(item=>item.id===topic.id))})).filter(section=>section.items.length)
  return <div className={styles.home} data-testid='classic-home-screen'>
    <div className={styles.frontpage} data-testid='home-frontpage'><Spotlight key={locale} stories={stories} locale={locale}/>{stories.length>0&&<><LatestRail stories={stories} locale={locale}/><SecondaryStories stories={stories.slice(1,3)} locale={locale}/></>}</div>
    {error?<StateMessage locale={locale} error/>:stories.length===0?<StateMessage locale={locale}/>:<section aria-label={text.spotlight}>
      <div className={`home-spotlight-actions ${styles.spotlightActions}`}><h2>{text.spotlight}</h2><CarouselActions title={text.spotlight} trackId={railId} canScroll={carousel.canScroll} scroll={carousel.scroll} locale={locale}><Link href={localePath(locale,'/latest')}>{t.allStories}<ChevronRight size={14}/></Link></CarouselActions></div>
      <div id={railId} ref={carousel.viewport} className={styles.spotlightViewport} tabIndex={0} onKeyDown={carousel.keyboard} aria-label={text.spotlight} role='group' aria-roledescription='carousel' data-current-index={carousel.selected} data-snap-count={carousel.snapCount}><div data-testid='home-story-rail' ref={carousel.track} className={styles.spotlightRail}>{stories.map((story,index)=><PosterCard key={story.id} story={story} featured={index===0} locale={locale}/>)}</div></div>
    </section>}
    {groupNewsRegions(stories).some(group=>group.center)&&<Link
      className={styles.regionEntry}
      href={localePath(locale,'/regions')}
      aria-label={`${regionalCopy[locale].eyebrow} ${regionalCopy[locale].title} ${regionalCopy[locale].open}`}
      data-testid='regions-explorer-entry'
    >
      <div className={styles.regionEntryIcon} aria-hidden='true'><Globe2 size={29}/></div>
      <div><p>{regionalCopy[locale].eyebrow}</p><h2>{regionalCopy[locale].title}</h2></div>
      <span className={styles.regionEntryAction}><span className={styles.regionEntryActionLabel}>{regionalCopy[locale].open}</span><ArrowUpRight size={17} aria-hidden='true'/></span>
    </Link>}
    {sections.map(({topic,items})=><TopicCollection key={topic.id} topic={topic} items={items} categories={categories} locale={locale}/>)}
    {eco.length>0&&<section className='original-news-section'><div className='section-heading'><h2>{t.ecosystem}</h2><Link href={localePath(locale,'/ecosystem')}>{t.seeAll}<ChevronRight size={14}/></Link></div><div className='story-grid'>{eco.slice(0,3).map(article=><ArticleCard key={article.id} article={article} locale={locale} categories={categories} imageSrc={homeStoryImage(article)}/>)}</div></section>}
    <OpportunitiesBand opportunities={opportunities} locale={locale} error={opportunitiesError}/>
    <ClassicHomeFeatures articles={articles} categories={categories} locale={locale} issues={issues}/>
  </div>
}
