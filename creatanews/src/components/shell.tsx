'use client'
// Restored from the original shared/components/shell.tsx: compact site-header,
// three-item PrimaryNavigation, original language control and desktop/bottom
// responsive navigation. News/account data now use explicit locale + API props.
import { ArrowUpRight,Compass,House,Menu,Search,UserRound,X } from 'lucide-react'
import Link from 'next/link'
import { usePathname,useRouter } from 'next/navigation'
import { useCallback,useEffect,useRef,useState,type ReactNode } from 'react'
import { animate,useReducedMotion } from 'motion/react'
import type { Article,Category,Locale } from '@/lib/models'
import { PopularStories } from '@/features/news/components/popular-stories'
import { copy,localePath,switchLocale } from '@/lib/i18n'
import { topics,topicLabel,regionLabel,centralAsiaRegion,centralAsianCountries } from '@/lib/topics'
import { AuthProvider } from './auth-context'
import {InterestOnboardingProvider} from './profile-interests'
import { CreataBrand } from '@creata/brand/logo'
import { CreataPetDock } from '@creata/brand/pet'
import { TextRoll } from './skiper'
import { ThemeToggle } from '@/shared/components/theme-toggle'
import {regionalCopy} from '@/features/news/regional-copy'
import {QuickSearch} from './quick-search'
import { newspaperCopy } from '@/features/newspaper/catalog'
import { launchCopy } from '@/features/launches/copy'
import {demoMode} from '@/demo/config'
import {DemoNavigation} from '@/demo/navigation'
import {homeLabels} from '@/features/news/home-copy'
import {useHomeMotion} from '@/features/news/use-home-motion'
import {homeStoryImage} from '@/features/news/home-story-images'
import {ClassicHomeFooter} from '@/features/news/components/classic-home-footer'

export function Brand({small=false}:{small?:boolean}){return <CreataBrand className={small?'brand-mark-small':''}/>} 
function PrimaryNavigation({className,locale,dock=false}:{className:string;locale:Locale;dock?:boolean}){
  const t=copy[locale],path=usePathname()
  return <nav className={className} aria-label={t.sections}>{[{href:'',title:t.home,icon:House},{href:'/latest',title:t.latest,icon:Compass},{href:'/profile',title:t.profile,icon:UserRound}].map(({href,title,icon:Icon})=>{const destination=localePath(locale,href);const active=href?path.startsWith(destination):path===destination;return <Link href={destination} key={href} aria-label={title} aria-current={active?'page':undefined}><Icon aria-hidden='true' size={20}/><span><TextRoll>{title}</TextRoll></span></Link>})}{dock&&<CreataPetDock locale={locale} className='bottom-pet-dock'/>}</nav>
}
function MenuLink({href,label,onNavigate}:{href:string;label:string;onNavigate:()=>void}){
  return <Link href={href} aria-label={label} onNavigate={onNavigate}>
    <span className='menu-label'>{label}</span>
    <span className='menu-label-roll' aria-hidden='true'><TextRoll>{label}</TextRoll></span>
  </Link>
}
// The locale layout can remount the header. Carry only the transient focus
// destination across that navigation (not persisted UI or URL state).
let localeFocus: {href:string;fromMenu:boolean}|undefined
function SiteHeader({locale,categories,popularArticles}:{locale:Locale;categories:Category[];popularArticles:Article[]}){
  const t=copy[locale],path=usePathname(),router=useRouter(),dialog=useRef<HTMLDialogElement>(null),[open,setOpen]=useState(false),reduced=useReducedMotion(),bodyOverflow=useRef<string|undefined>(undefined)
  const headerRef=useRef<HTMLElement>(null),menuTrigger=useRef<HTMLButtonElement>(null)
  const home=path===localePath(locale,'/v2'),classic=path===localePath(locale),l=homeLabels[locale]
  const restorePageScroll=useCallback(()=>{
    if(bodyOverflow.current===undefined)return
    document.body.style.overflow=bodyOverflow.current
    bodyOverflow.current=undefined
  },[])
  const closeMenu=useCallback(()=>{
    const node=dialog.current
    if(node?.open){
      node.close()
      node.dataset.state='closed'
    }
    restorePageScroll()
    setOpen(false)
  },[restorePageScroll])
  // Skiper 38's staggered mega-menu direction, composed with the existing native
  // dialog and free Skiper 58 TextRoll. Native focus containment remains intact.
  useEffect(()=>{
    const node=dialog.current
    if(!node)return
    let cancelled=false
    const controls:{stop:()=>void}[]=[]
    const items:HTMLElement[]=[]
    if(open){
      if(bodyOverflow.current===undefined)bodyOverflow.current=document.body.style.overflow
      document.body.style.overflow='hidden'
      if(!node.open){
        node.showModal()
        node.scrollTop=0
      }
      // A zero-duration Motion animation still schedules work for every menu
      // item. Reduced-motion users get native dialog state immediately.
      if(reduced){node.dataset.state='open';return}
      items.push(...node.querySelectorAll<HTMLElement>('.menu-explore-grid h2,.menu-explore-grid h3,.menu-explore-grid nav>a,.menu-bottom-row'))
      node.dataset.state='opening'
      const panel=animate(node,{opacity:[0,1],transform:['translateY(-24px)','translateY(0px)']},{duration:.28,ease:[.23,1,.32,1]})
      controls.push(panel)
      items.forEach((item,index)=>controls.push(animate(item,{opacity:[0,1],transform:['translateY(10px)','translateY(0px)']},{duration:.2,delay:.025+Math.min(index,7)*.016,ease:[.23,1,.32,1]})))
      void panel.then(()=>{if(!cancelled)node.dataset.state='open'})
    }else if(node.open){
      if(reduced){closeMenu();return}
      node.dataset.state='closing'
      const exit=animate(node,{opacity:0,transform:'translateY(-18px)'},{duration:.18,ease:[.23,1,.32,1]})
      controls.push(exit)
      void exit.then(()=>{if(!cancelled)closeMenu()})
    }
    return()=>{
      cancelled=true
      controls.forEach(control=>control.stop())
      for(const item of [node,...items]){
        item.style.removeProperty('opacity')
        item.style.removeProperty('transform')
      }
    }
  },[open,reduced,closeMenu])
  useEffect(()=>{
    window.addEventListener('popstate',closeMenu)
    return()=>{
      window.removeEventListener('popstate',closeMenu)
      restorePageScroll()
    }
  },[closeMenu,restorePageScroll])
  useEffect(()=>{
    const focus=localeFocus
    if(!focus||window.location.pathname+window.location.search+window.location.hash!==focus.href)return
    localeFocus=undefined
    // Respect a user who has already focused a task or fragment while the
    // translated page was loading.
    if(document.activeElement!==document.body)return
    const target=focus.fromMenu?menuTrigger.current:headerRef.current?.querySelector<HTMLButtonElement>('.language-switch button[aria-pressed=true]')
    target?.focus({preventScroll:true})
  },[locale,path])
  const quickLinks=[{path:'/about',title:t.about},{path:'/latest',title:t.latest}]
  const links=[
    {path:'',title:t.home},
    {path:'/gazeta',title:newspaperCopy[locale].title},
    {path:'/opportunities',title:t.opportunities},
    {path:'/launches',title:launchCopy[locale].title},
  ]
  const learnLinks=[{path:'/about',title:t.about},{path:'/authors',title:t.authors},{path:'/profile',title:t.profile},{path:'/saved',title:t.saved}]
  function changeLanguage(language:Locale,fromMenu:boolean){
    const {pathname,search,hash}=window.location
    closeMenu()
    if(language===locale)return
    const href=switchLocale(pathname+search+hash,language)
    localeFocus={href,fromMenu}
    router.push(href)
  }
  const languages=(fromMenu=false)=><fieldset className='language-switch locale-options' aria-label={t.language}>{(['ru','en','kk'] as const).map(language=><button type='button' key={language} aria-pressed={locale===language} onClick={()=>changeLanguage(language,fromMenu)}>{language==='kk'?'ҚАЗ':language.toUpperCase()}</button>)}</fieldset>
  return <><header className='site-header' ref={headerRef}>
    {classic?<>
      <nav className='classic-home-utility' aria-label={t.quickLinks}>{quickLinks.map(link=><Link key={link.path} href={localePath(locale,link.path)}>{link.title}</Link>)}</nav>
      <div className='classic-home-masthead'>
        <nav className='classic-home-masthead-topics' aria-label={t.topics}>{topics.slice(0,2).map(topic=><Link key={topic.id} href={localePath(locale,'/latest')+'?section='+topic.id}>{topicLabel(topic,locale)}</Link>)}</nav>
        <Link href={localePath(locale)} aria-label='Creata News' className='brand brand-link'><Brand/></Link>
        <nav className='classic-home-masthead-topics' aria-label={t.sections}><Link href={localePath(locale,'/gazeta')}>{newspaperCopy[locale].title}</Link><Link href={localePath(locale,'/opportunities')}>{t.opportunities}</Link></nav>
      </div>
    </>:<><Link href={localePath(locale,home?'/v2':'')} aria-label='Creata News' className='brand brand-link'><Brand/></Link>{home?<nav className='home-header-nav' aria-label={t.sections}><Link href={localePath(locale,'/latest')}>{l.materials}</Link><Link href={localePath(locale,'/opportunities')}>{l.opportunities}</Link><Link href={localePath(locale,'/authors')}>{l.peopleNav}</Link><Link href={localePath(locale,'/about')}>{l.about}</Link></nav>:<PrimaryNavigation className='desktop-nav' locale={locale}/>}</>}
    <div className='header-controls'><QuickSearch locale={locale} articles={popularArticles} showTrigger={!home}/>{classic&&<Link className='classic-home-profile-link' href={localePath(locale,'/profile')}>{t.profile}</Link>}{home&&<><Link className='home-search-link' href={localePath(locale,'/search')} aria-label={t.search}><Search size={19} aria-hidden='true'/></Link><Link className='home-paper-link' href={localePath(locale,'/gazeta')} aria-label={l.readPaper}><span className='home-paper-full'>{l.readPaper}</span><span className='home-paper-short'>{newspaperCopy[locale].title}</span><ArrowUpRight size={15} aria-hidden='true'/></Link></>}{!home&&<ThemeToggle locale={locale}/>} {!home&&languages()}<CreataPetDock locale={locale} className='header-pet-dock'/><button ref={menuTrigger} className='original-menu-trigger' aria-label={t.menu} aria-expanded={open} aria-controls='creata-menu' onClick={()=>setOpen(true)}><Menu size={21}/></button></div>
  </header>
  <dialog ref={dialog} id='creata-menu' className='original-menu-dialog' aria-labelledby='menu-heading' onCancel={event=>{event.preventDefault();setOpen(false)}} onClick={event=>{if(event.target===event.currentTarget)setOpen(false)}}>
    <div className='original-menu-panel'>
      <header className='menu-top-row'>
        <nav aria-label={t.quickLinks}>{quickLinks.map(link=><Link key={link.path} href={localePath(locale,link.path)} onNavigate={closeMenu}>{link.title}</Link>)}</nav>
        <form action={localePath(locale,'/search')} onSubmit={closeMenu} className='search-box'><label htmlFor='menu-query' className='sr-only'>{t.search}</label><input id='menu-query' name='q' placeholder={t.search} autoFocus/><button type='submit' aria-label={t.search}><Search size={23} aria-hidden='true'/></button></form>
        <button className='menu-close' aria-label={t.close} onClick={()=>setOpen(false)}><X size={28} aria-hidden='true'/></button>
      </header>
      <div className='menu-explore-grid'>
        <h2 id='menu-heading'>{t.explore}</h2>
        <nav aria-label={t.topics}><h3>{t.topics}</h3>{topics.map(topic=><MenuLink key={topic.id} href={`${localePath(locale,'/latest')}?section=${topic.id}`} onNavigate={closeMenu} label={topicLabel(topic,locale)}/>)}</nav>
        <nav aria-label={t.regions}><h3>{t.regions}</h3><Link href={localePath(locale,'/regions')} onNavigate={closeMenu}>{regionalCopy[locale].title}</Link>{[centralAsiaRegion,...centralAsianCountries].map(region=><Link key={region} href={`${localePath(locale,'/latest')}?region=${region}`} onNavigate={closeMenu}>{regionLabel(region,locale)}</Link>)}</nav>
        <nav aria-label={t.sections}><h3>{t.sections}</h3>{links.map(link=><MenuLink key={link.path} href={localePath(locale,link.path)} onNavigate={closeMenu} label={link.title}/>)}</nav>
      </div>
      <div className='menu-bottom-row'><span className='eyebrow'>{t.learnMore}</span><nav aria-label={t.learnMore}>{learnLinks.map(link=><Link key={link.path} href={localePath(locale,link.path)} onNavigate={closeMenu}>{link.title}</Link>)}</nav></div>
      {home&&<details className='home-menu-popular'><summary>{l.popular}<ArrowUpRight size={16} aria-hidden='true'/></summary><PopularStories locale={locale} articles={popularArticles} categories={categories} imageForArticle={homeStoryImage} onNavigate={closeMenu}/></details>}
      <div className='menu-bottom-row menu-preferences'><Brand small/><p>{t.newsForAction}</p><div className='menu-preference-controls'>{languages(true)}<ThemeToggle locale={locale}/></div></div>
    </div>
  </dialog></>
}
function HomeFooter({locale}:{locale:Locale}){
 const t=copy[locale],l=homeLabels[locale]
 return <footer className='home-footer'><div className='home-footer-inner'><Link className='home-footer-brand' href={localePath(locale,'/v2')} aria-label='Creata News'><Brand/></Link><div className='home-footer-grid'>
  <div className='home-footer-subscribe'><p>{l.footer}</p><Link href={localePath(locale,'/profile#digest')}><span>{t.subscribe}</span><ArrowUpRight size={18} aria-hidden='true'/></Link></div>
  <nav aria-label={l.learn}><strong>{l.learn}</strong><Link href={localePath(locale,'/latest')}>{t.allStories}</Link><Link href={localePath(locale,'/gazeta')}>{newspaperCopy[locale].title}</Link></nav>
  <nav aria-label={l.act}><strong>{l.act}</strong><Link href={localePath(locale,'/opportunities')}>{t.opportunities}</Link><Link href={localePath(locale,'/saved')}>{t.saved}</Link><Link href={localePath(locale,'/profile')}>{t.profile}</Link></nav>
  <nav aria-label={t.learnMore}><strong>Creata News</strong><Link href={localePath(locale,'/about')}>{t.about}</Link><Link href={localePath(locale,'/authors')}>{t.authors}</Link></nav>
 </div><div className='home-footer-bottom'><span>© 2026 Creata News</span><span>{t.publicNote}</span></div></div></footer>
}
export function Shell({locale,categories,popularArticles,children}:{locale:Locale;categories:Category[];popularArticles:Article[];children:ReactNode}){
  const path=usePathname(),home=path===localePath(locale,'/v2'),classic=path===localePath(locale)
  useHomeMotion(home)
  useEffect(()=>{document.documentElement.lang=locale},[locale])
  return <AuthProvider><InterestOnboardingProvider locale={locale} categories={categories}><div className={`app-shell ${home?'home-shell':classic?'catalog-shell classic-home-shell':'catalog-shell'}`}><a href='#main-content' className='skip-link'>{copy[locale].skip}</a>{demoMode&&<DemoNavigation locale={locale}/> }<SiteHeader locale={locale} categories={categories} popularArticles={popularArticles}/><main id='main-content' tabIndex={-1}>{children}{!home&&<PopularStories locale={locale} articles={popularArticles} categories={categories} imageForArticle={classic?homeStoryImage:undefined}/>}</main>{!home&&!classic&&<footer className='original-site-footer'><Brand small/><span>{copy[locale].newsForAction}</span></footer>}{!home&&<PrimaryNavigation className='bottom-nav' locale={locale} dock/>}</div>{home&&<HomeFooter locale={locale}/>} {classic&&<ClassicHomeFooter locale={locale}/>}</InterestOnboardingProvider></AuthProvider>
}
