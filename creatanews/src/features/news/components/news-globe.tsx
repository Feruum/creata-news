'use client'

import {ArrowUpRight, MapPin, MoveHorizontal} from 'lucide-react'
import Link from 'next/link'
import {animate} from 'motion/react'
import {memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent} from 'react'
import {MediaImage} from '@/components/media-image'
import {StateMessage} from '@/components/state-message'
import {copy, formatDate, localePath} from '@/lib/i18n'
import type {Locale} from '@/lib/models'
import {regionLabel} from '@/lib/topics'
import type {HomeStory} from '../home-adapter'
import {groupNewsRegions, interpolateGlobe, rotateGlobe, type GlobePoint} from '../news-geography'
import {globeCoordinates, globeMid, globePaths, globeRadius, globeSize, spreadGlobePins} from '../globe-geometry'
import {regionalCopy} from '../regional-copy'
import {homeEaseOut} from '../use-home-motion'
import styles from './news-globe.module.css'

type RegionGroup = ReturnType<typeof groupNewsRegions<HomeStory>>[number] & {center: GlobePoint}
type Drag = {pointer: number; x: number; y: number; center: GlobePoint; scale: number}
type PinTap = {pointer: number; region: string; x: number; y: number}

function storyLink(story: HomeStory, locale: Locale) {
  const section = story.canReadChart ? 'charts' : 'articles'
  return localePath(locale, `/${section}/${story.slug}`)
}

export function NewsGlobe({stories, locale, initialRegion}: {
  stories: HomeStory[]
  locale: Locale
  initialRegion?: string
}) {
  const groups = useMemo(() => groupNewsRegions(stories)
    .filter((group): group is RegionGroup => group.center !== undefined), [stories])
  const first = groups.find(group => group.key === initialRegion) ?? groups[0]
  if (!first) return <StateMessage locale={locale}/>

  return <GlobeExplorer key={`${locale}:${first.key}`} groups={groups} first={first} locale={locale}/>
}

function GlobeExplorer({groups, first, locale}: {groups: RegionGroup[]; first: RegionGroup; locale: Locale}) {
  const text = regionalCopy[locale]
  const panelId = useId()
  const regionPickerId = useId()
  const gradientId = useId()
  const keyboardHintId = useId()
  const [region, setRegion] = useState(first.key)
  const [storyId, setStoryId] = useState<string>()
  const [center, setCenter] = useState(first.center)
  const [dragging, setDragging] = useState(false)
  const [stageWidth, setStageWidth] = useState(440)
  const stageRef = useRef<HTMLDivElement>(null)
  const current = groups.find(group => group.key === region) ?? first
  const story = current.stories.find(item => item.id === storyId) ?? current.stories[0]
  const currentLabel = regionLabel(current.key, locale)
  const orientation = useRef(center)
  const frame = useRef<number | null>(null)
  const rotation = useRef<{stop: () => void} | null>(null)
  const gesture = useRef<Drag | null>(null)
  const pinTap = useRef<PinTap | null>(null)
  const lastTouchSelection = useRef<{region: string; at: number} | null>(null)
  const geometry = useMemo(() => globePaths(center), [center])
  const pins = useMemo(() => {
    const visible = groups.map(group => ({group, anchor: globeCoordinates(group.center, center)}))
      .filter(pin => pin.anchor.visible)
    const selected = visible.findIndex(pin => pin.group.key === region)
    const positions = spreadGlobePins(visible.map(pin => pin.anchor), 33 * globeSize / stageWidth, selected)
    return visible.map((pin, index) => ({...pin, point: positions[index]}))
  }, [groups, center, region, stageWidth])
  const total = groups.reduce((count, group) => count + group.stories.length, 0)

  function setOrientation(next: GlobePoint, coalesce = false) {
    orientation.current = next
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    if (coalesce) {
      frame.current = requestAnimationFrame(() => {
        setCenter(orientation.current)
        frame.current = null
      })
    } else {
      setCenter(next)
    }
  }

  function stopRotation() {
    rotation.current?.stop()
    rotation.current = null
  }

  function rotateTo(target: GlobePoint, pointer: boolean) {
    stopRotation()
    const start = orientation.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!pointer || reduced || (start[0] === target[0] && start[1] === target[1])) {
      setOrientation(target)
      return
    }
    rotation.current = animate(0, 1, {
      duration: .48,
      ease: homeEaseOut,
      onUpdate: progress => setOrientation(interpolateGlobe(start, target, progress)),
      onComplete: () => {
        rotation.current = null
        setOrientation(target)
      },
    })
  }

  useEffect(() => () => {
    rotation.current?.stop()
    if (frame.current !== null) cancelAnimationFrame(frame.current)
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setStageWidth(entry.contentRect.width)
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  function pickRegion(group: RegionGroup, pointer: boolean) {
    setRegion(group.key)
    setStoryId(undefined)
    const url = new URL(window.location.href)
    url.searchParams.set('region', group.key)
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    rotateTo(group.center, pointer)
  }

  function startPinTap(event: PointerEvent<HTMLButtonElement>, region: string) {
    if (event.pointerType !== 'touch' || !event.isPrimary) return
    pinTap.current = {pointer: event.pointerId, region, x: event.clientX, y: event.clientY}
  }

  function finishPinTap(event: PointerEvent<HTMLButtonElement>, group: RegionGroup) {
    const tap = pinTap.current
    if (tap?.pointer !== event.pointerId) return
    pinTap.current = null
    if (tap.region !== group.key || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 10) return
    // A browser can suppress the synthesized click immediately after a globe swipe.
    lastTouchSelection.current = {region: group.key, at: performance.now()}
    pickRegion(group, true)
  }

  function activatePin(event: MouseEvent<HTMLButtonElement>, group: RegionGroup) {
    const touch = lastTouchSelection.current
    if (event.detail > 0 && touch?.region === group.key && performance.now() - touch.at < 500) return
    pickRegion(group, event.detail > 0)
  }

  function rotateWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return
    let next: GlobePoint
    switch (event.key) {
      case 'ArrowLeft': next = rotateGlobe(orientation.current, 24, 0); break
      case 'ArrowRight': next = rotateGlobe(orientation.current, -24, 0); break
      case 'ArrowUp': next = rotateGlobe(orientation.current, 0, 18); break
      case 'ArrowDown': next = rotateGlobe(orientation.current, 0, -18); break
      case 'Home': next = current.center; break
      default: return
    }
    event.preventDefault()
    rotateTo(next, false)
  }

  function startDrag(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || gesture.current) return
    stopRotation()
    const {width} = event.currentTarget.getBoundingClientRect()
    gesture.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      center: orientation.current,
      scale: 180 / Math.max(width, 1),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function moveDrag(event: PointerEvent<SVGSVGElement>) {
    const drag = gesture.current
    if (!drag || drag.pointer !== event.pointerId) return
    const longitude = (event.clientX - drag.x) * drag.scale
    const latitude = (event.clientY - drag.y) * drag.scale
    setOrientation(rotateGlobe(drag.center, longitude, latitude), true)
  }

  function endDrag(event: PointerEvent<SVGSVGElement>) {
    if (gesture.current?.pointer !== event.pointerId) return
    gesture.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return <>
    <section className={styles.explorer} aria-label={text.eyebrow} data-testid='news-globe'>
      <div className={styles.map}>
        <p id={keyboardHintId} className='sr-only'>{text.keyboard}</p>
        <div
          ref={stageRef}
          className={styles.stage}
          role='group'
          tabIndex={0}
          aria-label={text.globe}
          aria-describedby={keyboardHintId}
          data-testid='news-globe-stage'
          data-orientation={center.join(',')}
          data-dragging={dragging || undefined}
          onKeyDown={rotateWithKeyboard}
        >
          <svg
            viewBox={`0 0 ${globeSize} ${globeSize}`}
            className={styles.sphere}
            aria-hidden='true'
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
          >
            <defs>
              <radialGradient id={gradientId} cx='43%' cy='33%' r='68%'>
                <stop stopColor='#36334f'/>
                <stop offset='.73' stopColor='#232030'/>
                <stop offset='1' stopColor='#14131d'/>
              </radialGradient>
            </defs>
            <circle cx={globeMid} cy={globeMid} r={globeRadius + 13} fill='none' stroke='#77718e' strokeDasharray='1 5' opacity='.75'/>
            <circle cx={globeMid} cy={globeMid} r={globeRadius} fill={`url(#${gradientId})`} stroke='#8e89ac' strokeWidth='.8'/>
            <path d={geometry.grid} fill='none' stroke='#aaa4cf' strokeWidth='.5' opacity='.22'/>
            <path d={geometry.dots} stroke='#c3bfff' strokeWidth='2.1' strokeLinecap='round' fill='none' opacity='.84'/>
            {pins.filter(({anchor, point}) => Math.hypot(anchor.x - point.x, anchor.y - point.y) > 2)
              .map(({group, anchor, point}) => <g key={group.key} stroke='#c7beff' opacity='.72'>
                <line x1={anchor.x} y1={anchor.y} x2={point.x} y2={point.y} strokeWidth='.8'/>
                <circle cx={anchor.x} cy={anchor.y} r='1.8' fill='#c7beff' stroke='none'/>
              </g>)}
          </svg>
          {pins.map(({group, point}) => {
            const label = regionLabel(group.key, locale)
            return <button
              type='button'
              key={group.key}
              className={styles.pin}
              style={{left: `${point.x / globeSize * 100}%`, top: `${point.y / globeSize * 100}%`}}
              aria-label={label}
              aria-pressed={group.key === current.key}
              aria-controls={panelId}
              data-region={group.key}
              data-testid='news-globe-pin'
              onPointerDown={event => startPinTap(event, group.key)}
              onPointerUp={event => finishPinTap(event, group)}
              onPointerCancel={() => {pinTap.current = null}}
              onClick={event => activatePin(event, group)}
            >
              <span className={styles.pinDot} aria-hidden='true'/>
              <span className={styles.pinLabel} aria-hidden='true' data-side={point.x > globeMid ? 'left' : 'right'}>
                {label}
              </span>
            </button>
          })}
          <span className={styles.axis} aria-hidden='true'>N</span>
        </div>
        <div className={styles.mapStats}>
          <div><strong>{groups.length}</strong><span>{text.regions}</span></div>
          <div><strong>{total}</strong><span>{text.stories}</span></div>
          <p><MoveHorizontal size={17} aria-hidden='true'/>{text.drag}</p>
        </div>
        <div className={styles.regionPicker}>
          <label htmlFor={regionPickerId}>{text.open}</label>
          <select id={regionPickerId} value={current.key} aria-controls={panelId} onChange={event=>{
            const group=groups.find(item=>item.key===event.target.value)
            if(group)pickRegion(group,false)
          }}>
            {groups.map(group=><option key={group.key} value={group.key}>{regionLabel(group.key,locale)}</option>)}
          </select>
        </div>
      </div>
      <aside className={styles.selection} id={panelId} aria-label={text.archive}>
        <div className={styles.regionHead}>
          <div>
            <p>{text.archive}</p>
            <h2 aria-live='polite'><MapPin size={21} aria-hidden='true'/>{currentLabel}</h2>
          </div>
          <span className={styles.count}>{current.stories.length} <small>{text.stories}</small></span>
        </div>
        <StoryPreview key={story.id} story={story} locale={locale}/>
        {current.stories.length > 1 && <div className={styles.storyChoices} role='group' aria-label={text.pick} data-testid='news-globe-story-choices'>
          {current.stories.map(item => <button
            key={item.id}
            type='button'
            aria-pressed={story.id === item.id}
            data-story-id={item.id}
            onClick={() => setStoryId(item.id)}
          >
            <span>{item.title}</span><ArrowUpRight size={14} aria-hidden='true'/>
          </button>)}
        </div>}
      </aside>
    </section>
    <RegionArchive group={current} locale={locale}/>
  </>
}

const StoryPreview = memo(function StoryPreview({story, locale}: {story: HomeStory; locale: Locale}) {
  const href = storyLink(story, locale)
  return <article className={styles.preview} data-testid='news-globe-preview' data-story-id={story.id}>
    <Link href={href} className={styles.previewImage} data-format={story.format}
      aria-label={story.title} tabIndex={-1} prefetch={false}>
      <MediaImage src={story.imageUrl} alt=''/>
    </Link>
    {story.imageCredit && <p className={styles.imageCredit}>{story.imageCredit}</p>}
    <div className={styles.previewCopy}>
      <StoryMeta story={story} locale={locale}/>
      <h3><Link href={href} prefetch={false}>{story.title}</Link></h3>
      {story.lead && <p className={styles.previewLead}>{story.lead}</p>}
      <Link className={styles.read} href={href} prefetch={false}>
        {copy[locale].readStory}<ArrowUpRight size={16} aria-hidden='true'/>
      </Link>
    </div>
  </article>
})

function StoryMeta({story, locale}: {story: HomeStory; locale: Locale}) {
  return <p className={styles.storyMeta}>
    {story.categoryName || copy[locale].world} <span>·</span> <time dateTime={story.publishedAt}>{formatDate(story.publishedAt, locale, true)}</time>
  </p>
}

const RegionArchive = memo(function RegionArchive({group, locale}: {group: RegionGroup; locale: Locale}) {
  const headingId = useId()
  const text = regionalCopy[locale]
  return <section className={styles.archive} aria-labelledby={headingId} data-testid='region-archive' data-region={group.key}>
    <div className={styles.archiveHeading}>
      <h2 id={headingId}>{regionLabel(group.key, locale)}</h2>
      <span>{group.stories.length} <small>{text.stories}</small></span>
    </div>
    <div className={styles.archiveGrid}>
      {group.stories.map(item => {
        const href = storyLink(item, locale)
        return <article className={styles.archiveCard} data-story-id={item.id} key={item.id}>
          <Link className={styles.archiveImage} href={href} tabIndex={-1}
            aria-label={item.title} data-format={item.format} prefetch={false}>
            <MediaImage src={item.imageUrl} alt=''/>
          </Link>
          {item.imageCredit && <p className={styles.imageCredit}>{item.imageCredit}</p>}
          <StoryMeta story={item} locale={locale}/>
          <h3><Link href={href} prefetch={false}>{item.title}</Link></h3>
          {item.lead && <p className={styles.archiveLead}>{item.lead}</p>}
          <Link className={styles.read} href={href} prefetch={false}>
            {copy[locale].readStory}<ArrowUpRight size={15} aria-hidden='true'/>
          </Link>
        </article>
      })}
    </div>
  </section>
})
