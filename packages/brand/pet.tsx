'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { PET_POSES, petBounds, clampPet, startPetPosition, planPetActivity, petFrame, readPetPreferences, type PetBounds, type PetPosition, type PetPose, type PetPreferences } from './pet-model'

import { advancePetSwing, createPetSwing, samplePetSwing, petHeldFrame, type PetSwing } from './pet-swing'

const STORAGE_KEY = 'creata-pet-preferences-v1'
const OPEN_PLAY_EVENT = 'creata:pet-open-play'
const PREFERENCES_EVENT = 'creata:pet-preferences'
const copy = {
  ru: { pet: 'Креати — питомец Creata News. Нажмите, чтобы погладить, или перетащите. Стрелки перемещают питомца.', menu: 'Настройки Креати', pause: 'Приостановить', resume: 'Продолжить', hide: 'Спрятать', show: 'Показать Креати', play: 'Поиграть с Креати', playTitle: 'Игровой режим Креати', return: 'Вернуться к странице' },
  kk: { pet: 'Creati — Creata News үй жануары. Сипау үшін басыңыз немесе сүйреңіз. Көрсеткілермен жылжытыңыз.', menu: 'Creati баптаулары', pause: 'Кідірту', resume: 'Жалғастыру', hide: 'Жасыру', show: 'Creati көрсету', play: 'Creati-мен ойнау', playTitle: 'Creati ойын режимі', return: 'Бетке оралу' },
  en: { pet: 'Creati, the Creata News pet. Click to pet, drag or use arrow keys to move.', menu: 'Creati settings', pause: 'Pause', resume: 'Resume', hide: 'Hide', show: 'Show Creati', play: 'Play with Creati', playTitle: 'Creati play mode', return: 'Return to the page' },
}
type Locale = keyof typeof copy
type Drag = { id: number; pointer: PetPosition; origin: PetPosition; moved: boolean }
const localeOf = (lang: string): Locale => lang === 'en' || lang === 'kk' ? lang : 'ru'
const clickPoses: PetPose[] = ['happy', 'excited', 'shy', 'reach']

function spriteStyle(pose: PetPose): CSSProperties {
  const index = PET_POSES.indexOf(pose)
  return {
    backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 100 / 3}%`,
  }
}

/** A real navigation control. The character never floats above ordinary work. */
export function CreataPetDock({ locale = 'ru', className = '' }: { locale?: Locale; className?: string }) {
  const [hidden, setHidden] = useState(false)
  const t = copy[locale]
  useEffect(() => {
    const sync = () => {
      try { setHidden(readPetPreferences(localStorage.getItem(STORAGE_KEY)).hidden) } catch {}
    }
    const preferencesChanged = (event: Event) => setHidden((event as CustomEvent<PetPreferences>).detail.hidden)
    sync()
    window.addEventListener('storage', sync)
    window.addEventListener(PREFERENCES_EVENT, preferencesChanged)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(PREFERENCES_EVENT, preferencesChanged)
    }
  }, [])
  const label = hidden ? t.show : t.play
  return <button type="button" data-testid="creati-dock" className={`creati-dock ${className}`.trim()}
    aria-label={label} title={label} aria-haspopup="dialog"
    onClick={event => window.dispatchEvent(new CustomEvent(OPEN_PLAY_EVENT, { detail: event.currentTarget }))}>
    <span className="creati-sprite" style={spriteStyle(hidden ? 'sleepy' : 'neutral')} aria-hidden="true"/>
  </button>
}

export function CreataPet({ locale, publicSite = false }: { locale?: Locale; publicSite?: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const cat = useRef<HTMLButtonElement>(null)
  const position = useRef<PetPosition | null>(null)
  const bounds = useRef<PetBounds>(petBounds(0, 0, 0))
  const drag = useRef<Drag | null>(null)
  const swingSprite = useRef<HTMLSpanElement>(null)
  const swingState = useRef<PetSwing | null>(null)
  const swingFrame = useRef<number | null>(null)
  const swingClock = useRef(0)
  const firstWalk = useRef(true)
  const lastTap = useRef(-Infinity)
  const reactionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [preferences, setPreferences] = useState<PetPreferences>({ hidden: false, paused: false })
  const [language, setLanguage] = useState<Locale>(locale ?? 'ru')
  const [reduced, setReduced] = useState(false)
  const [visible, setVisible] = useState(true)
  const [hovered, setHovered] = useState(false)
  const [held, setHeld] = useState(false)
  const [menu, setMenu] = useState(false)
  const [menuAlign, setMenuAlign] = useState<'start' | 'end'>('end')
  const [menuSide, setMenuSide] = useState<'above' | 'below'>('above')
  const [reaction, setReaction] = useState<PetPose | null>(null)
  const [autoPose, setAutoPose] = useState<PetPose>('neutral')
  const [facingRight, setFacingRight] = useState(false)
  const t = copy[locale ?? language]
  const { hidden, paused } = preferences

  const place = useCallback((next: PetPosition) => {
    const clamped = clampPet(next, bounds.current)
    position.current = clamped
    if (root.current) root.current.style.transform = `translate3d(${Math.round(clamped.x)}px, ${Math.round(clamped.y)}px, 0)`
  }, [])

  const stopSwing = useCallback(() => {
    if (swingFrame.current !== null) cancelAnimationFrame(swingFrame.current)
    swingFrame.current = null
    swingState.current = null
    if (swingSprite.current) {
      swingSprite.current.style.removeProperty('transform')
      swingSprite.current.dataset.heldFrame = 'still'
      swingSprite.current.dataset.shaking = 'false'
    }
  }, [])

  const closePlay = useCallback(() => {
    if (!dialog.current?.open && !opener.current) return
    const active = drag.current
    drag.current = null
    if (active && cat.current?.hasPointerCapture(active.id)) cat.current.releasePointerCapture(active.id)
    stopSwing()
    clearTimeout(reactionTimer.current)
    setHeld(false)
    setMenu(false)
    setHovered(false)
    setReaction(null)
    if (dialog.current?.open) dialog.current.close()
    setPlaying(false)
    const target = opener.current
    opener.current = null
    queueMicrotask(() => {
      const dock = target?.isConnected && target.getClientRects().length
        ? target
        : Array.from(document.querySelectorAll<HTMLButtonElement>('.creati-dock')).find(button => button.getClientRects().length)
      dock?.focus({ preventScroll: true })
    })
  }, [stopSwing])

  function drawSwing(now: number) {
    const sprite = swingSprite.current
    const state = swingState.current
    if (!sprite || !state) return
    const moving = !reduced && (Math.abs(state.angle) > 0.15 || Math.abs(state.stretch) > 0.001)
    sprite.style.transform = moving
      ? `rotate(${state.angle.toFixed(2)}deg) scale(${(1 - state.stretch * 0.55).toFixed(3)}, ${(1 + state.stretch).toFixed(3)})`
      : ''
    const frame = petHeldFrame(state, now)
    const shaking = String(!!drag.current && now < state.shakeUntil)
    if (sprite.dataset.heldFrame !== frame) sprite.dataset.heldFrame = frame
    if (sprite.dataset.shaking !== shaking) sprite.dataset.shaking = shaking
  }

  function startSwing() {
    if (reduced || swingFrame.current !== null || !swingState.current) return
    swingClock.current = performance.now()
    const tick = (now: number) => {
      const state = swingState.current
      if (!state) { stopSwing(); return }
      const active = !!drag.current
      swingState.current = advancePetSwing(state, now - swingClock.current, now, active)
      swingClock.current = now
      drawSwing(now)
      if (!active && Math.abs(swingState.current.angle) < 0.15 && Math.abs(swingState.current.angularVelocity) < 1
        && Math.abs(swingState.current.stretch) < 0.001 && Math.abs(swingState.current.stretchVelocity) < 0.01) {
        stopSwing()
        return
      }
      swingFrame.current = requestAnimationFrame(tick)
    }
    swingFrame.current = requestAnimationFrame(tick)
  }

  useEffect(() => {
    if (reduced) stopSwing()
  }, [reduced, stopSwing])

  useEffect(() => {
    const resize = () => {
      bounds.current = petBounds(window.innerWidth, window.innerHeight, publicSite && window.innerWidth < 900 ? 88 : 0, 64)
      place(position.current ?? startPetPosition(bounds.current))
    }
    resize()
    try { setPreferences(readPetPreferences(localStorage.getItem(STORAGE_KEY))) } catch {}
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const motionChanged = () => setReduced(media.matches)
    const visibilityChanged = () => setVisible(!document.hidden)
    const preferencesChanged = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      const next = readPetPreferences(event.newValue)
      setPreferences(next)
      if (next.hidden && dialog.current?.open) closePlay()
    }
    const langChanged = () => setLanguage(localeOf(document.documentElement.lang))
    const observer = new MutationObserver(langChanged)
    motionChanged()
    visibilityChanged()
    langChanged()
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    media.addEventListener('change', motionChanged)
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('resize', resize)
    window.addEventListener('storage', preferencesChanged)
    setReady(true)
    return () => {
      observer.disconnect()
      media.removeEventListener('change', motionChanged)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('resize', resize)
      window.removeEventListener('storage', preferencesChanged)
      clearTimeout(reactionTimer.current)
      stopSwing()
    }
  }, [place, publicSite, stopSwing, closePlay])

  useEffect(() => {
    const openPlay = (event: Event) => {
      if (dialog.current?.open) return
      const target = (event as CustomEvent<HTMLElement>).detail
      if (!(target instanceof HTMLElement) || !target.isConnected) return
      opener.current = target
      firstWalk.current = true
      lastTap.current = -Infinity
      if (preferences.hidden) {
        const next = { ...preferences, hidden: false }
        setPreferences(next)
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
      }
      setPlaying(true)
    }
    window.addEventListener(OPEN_PLAY_EVENT, openPlay)
    return () => window.removeEventListener(OPEN_PLAY_EVENT, openPlay)
  }, [preferences])

  useEffect(() => {
    if (ready) window.dispatchEvent(new CustomEvent(PREFERENCES_EVENT, { detail: preferences }))
  }, [preferences, ready])

  // Native modal isolation protects the underlying task controls even while the
  // user deliberately drags the character across the viewport.
  useLayoutEffect(() => {
    if (!playing || !ready || !dialog.current) return
    const element = dialog.current
    const overflow = document.body.style.overflow
    try { element.showModal() } catch { closePlay(); return }
    document.body.style.overflow = 'hidden'
    place(startPetPosition(bounds.current))
    cat.current?.focus({ preventScroll: true })
    return () => {
      if (element.open) element.close()
      document.body.style.overflow = overflow
    }
  }, [playing, ready, place, closePlay])

  useEffect(() => {
    if (!playing) return
    const closeWhenHidden = () => { if (document.hidden) closePlay() }
    const openedUrl = window.location.href
    const navigation = new MutationObserver(() => {
      if (window.location.href !== openedUrl || !opener.current?.isConnected) closePlay()
    })
    navigation.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', closePlay)
    window.addEventListener('popstate', closePlay)
    window.addEventListener('hashchange', closePlay)
    document.addEventListener('visibilitychange', closeWhenHidden)
    return () => {
      window.removeEventListener('resize', closePlay)
      window.removeEventListener('popstate', closePlay)
      window.removeEventListener('hashchange', closePlay)
      document.removeEventListener('visibilitychange', closeWhenHidden)
      navigation.disconnect()
    }
  }, [playing, closePlay])

  // A timeout waits between activities. Only an active walk needs a frame loop;
  // pose changes are discrete, so the rest of the app does not animate or render.
  useEffect(() => {
    setAutoPose('neutral')
    if (!playing || !ready || hidden || paused || reduced || !visible || hovered || held || menu || reaction) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame: number | undefined
    let cancelled = false

    const wait = (delay: number) => { timer = setTimeout(start, delay) }
    const start = () => {
      const from = position.current
      if (!from || cancelled) return
      const initial = firstWalk.current
      firstWalk.current = false
      let rolls = 0
      const activity = planPetActivity(from, bounds.current, initial ? () => rolls++ === 0 ? 0.1 : Math.random() : Math.random)
      if (activity.kind === 'walk') setFacingRight(activity.target.x > from.x)
      const started = performance.now()
      let lastPose: PetPose | undefined
      const tick = (now: number) => {
        if (cancelled || drag.current) return
        const elapsed = Math.min(activity.duration, now - started)
        if (activity.kind === 'walk') {
          const progress = elapsed / activity.duration
          place({ x: from.x + (activity.target.x - from.x) * progress, y: from.y + (activity.target.y - from.y) * progress })
        }
        const pose = petFrame(activity, elapsed)
        if (pose !== lastPose) { setAutoPose(pose); lastPose = pose }
        if (elapsed >= activity.duration) wait(3500 + Math.random() * 6500)
        else if (activity.kind === 'walk') frame = requestAnimationFrame(tick)
        else timer = setTimeout(() => tick(performance.now()), 180)
      }
      tick(started)
    }
    wait(firstWalk.current ? 2200 : 3500 + Math.random() * 4000)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [playing, ready, hidden, paused, reduced, visible, hovered, held, menu, reaction, place])

  useEffect(() => {
    if (!menu) return
    const closeOutside = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setMenu(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
    }
  }, [menu])

  function react(pose?: PetPose) {
    clearTimeout(reactionTimer.current)
    const now = performance.now()
    const next = pose ?? (now - lastTap.current < 500 ? 'grumpy' : clickPoses[Math.floor(Math.random() * clickPoses.length)])
    if (!pose) lastTap.current = now
    setReaction(next)
    reactionTimer.current = setTimeout(() => setReaction(null), 1350)
  }

  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || drag.current || !position.current) return
    // Prevent native text/image dragging from cancelling the captured pointer.
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    drag.current = { id: event.pointerId, pointer: { x: event.clientX, y: event.clientY }, origin: { ...position.current }, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
    const now = performance.now()
    swingState.current = createPetSwing({ x: event.clientX, y: event.clientY }, now, swingState.current ?? undefined)
    drawSwing(now)
    startSwing()
    setMenu(false)
    setHeld(true)
    setReaction(null)
    clearTimeout(reactionTimer.current)
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    const dx = event.clientX - active.pointer.x
    const dy = event.clientY - active.pointer.y
    if (!active.moved && Math.hypot(dx, dy) < 4) return
    active.moved = true
    place({ x: active.origin.x + dx, y: active.origin.y + dy })
    if (swingState.current) {
      const now = performance.now()
      swingState.current = samplePetSwing(swingState.current, { x: event.clientX, y: event.clientY }, now)
      if (reduced) drawSwing(now)
      else startSwing()
    }
  }

  function pointerEnd(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    if (!cancelled) pointerMove(event)
    const shaken = swingState.current?.shaken
    drag.current = null
    setHeld(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (reduced) stopSwing()
    else startSwing()
    if (!cancelled) react(active.moved ? shaken ? 'surprised' : 'happy' : undefined)
  }

  function keyboardMove(event: KeyboardEvent<HTMLButtonElement>) {
    const offsets: Record<string, PetPosition> = {
      ArrowLeft: { x: -24, y: 0 }, ArrowRight: { x: 24, y: 0 },
      ArrowUp: { x: 0, y: -24 }, ArrowDown: { x: 0, y: 24 },
    }
    const delta = offsets[event.key]
    if (!delta || !position.current) return
    event.preventDefault()
    if (delta.x) setFacingRight(delta.x > 0)
    place({ x: position.current.x + delta.x, y: position.current.y + delta.y })
    react('curious')
  }

  function toggleMenu() {
    if (position.current) {
      setMenuAlign(position.current.x + 156 > window.innerWidth ? 'end' : 'start')
      setMenuSide(position.current.y > 125 ? 'above' : 'below')
    }
    setMenu(open => !open)
  }

  function updatePreferences(next: PetPreferences) {
    setMenu(false)
    setHovered(false)
    setPreferences(next)
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)) } catch {}
    if (next.hidden) closePlay()
  }

  const pose: PetPose = held ? 'held' : reaction ?? (hovered ? 'curious' : autoPose)
  if (!playing) return null
  return <dialog ref={dialog} className="creati-play-dialog" data-testid="creati-play-dialog" aria-label={t.playTitle}
    onCancel={event => {
      event.preventDefault()
      if (menu) { setMenu(false); cat.current?.focus() }
      else closePlay()
    }}
    onClick={event => { if (event.target === event.currentTarget) closePlay() }}>
    <div className="creati-play-toolbar">
      <span>{t.playTitle}</span>
      <button type="button" className="creati-play-return" onClick={closePlay}>{t.return}</button>
    </div>
    <div ref={root} className="creati-pet" data-testid="creati-pet" data-ready={ready} data-public={publicSite} data-held={held} data-open={menu} data-menu-align={menuAlign} data-menu-side={menuSide}
    onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }} onPointerLeave={() => setHovered(false)}>
      <button ref={cat} className="creati-cat" data-testid="creati-cat" data-pose={pose} type="button" draggable={false} aria-label={t.pet} onDragStart={event => event.preventDefault()}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event => pointerEnd(event)}
        onPointerCancel={event => pointerEnd(event, true)} onLostPointerCapture={event => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) pointerEnd(event, true) }}
        onClick={event => { if (event.detail === 0) react() }} onKeyDown={keyboardMove}
        onContextMenu={event => { event.preventDefault(); toggleMenu() }}>
        <span ref={swingSprite} className="creati-swing" aria-hidden="true">
          <span className="creati-sprite" data-facing={facingRight ? 'right' : 'left'} style={spriteStyle(pose)}/>
          <span className="creati-held-sprite"/>
        </span>
      </button>
      <button type="button" className="creati-options" aria-label={t.menu} title={t.menu} aria-expanded={menu} onClick={toggleMenu}>⋯</button>
      {menu && <div className="creati-menu">
        <button type="button" onClick={() => updatePreferences({ ...preferences, paused: !paused })}>{paused ? t.resume : t.pause}</button>
        <button type="button" onClick={() => updatePreferences({ ...preferences, hidden: true })}>{t.hide}</button>
      </div>}
    </div>
  </dialog>
}
