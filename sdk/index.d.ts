type Callback = () => void | Promise<void>
type Json = null | number | string | boolean | Json[] | { [key: string]: Json }
type Subscription = Promise<() => Promise<void>>
type VideoEvent = 'play' | 'pause' | 'ended' | 'ratechange' | 'videoChanged'
  | 'loadedmetadata' | 'playing' | 'waiting' | 'timeupdate' | 'seeking' | 'seeked'
  | 'volumechange' | 'durationchange' | 'progress' | 'canplay' | 'resize'
  | 'enterpictureinpicture' | 'leavepictureinpicture'

interface HomeVideo {
  bvid: string
  title: string
  author: string
  cover: string
  views: number
  danmaku?: number
  pubdate?: number
  duration: number
}
type HomeAction = {action: string} | {bvid: string} | {closed: true}
interface HomeButtonAnimation {
  keyframes: Array<{
    rotate?: `${number}deg`
    scale?: number
    opacity?: number
    offset?: number
  }>
  duration: number
  easing?: string
}
interface HomeButton {
  tooltip?: string
  animation?: HomeButtonAnimation
  label: string
  position?: 'above-refresh' | 'below-refresh' | 'header'
  /** SVG path data in a 24 × 24 viewBox. */
  icon?: string
  iconOnly?: boolean
}
interface HomeListStyle {
  layout?: 'native' | 'grid' | 'list'
  fields?: Array<'views' | 'duration' | 'danmaku' | 'author' | 'pubdate'>
  gap?: number
  minWidth?: number
  radius?: number
  lines?: number
  hover?: boolean
}
interface HomeView {
  style?: HomeListStyle
  closeOnRefresh?: boolean
  title: string
  closeLabel?: string
  actions?: Array<{id: string; label: string; disabled?: boolean}>
}
interface BetterBiliResolution { width: number; height: number }
interface BetterBiliPlaybackStats {
  progress: number
  playedFraction: number
  remainingSeconds: number
  remainingAtSpeed: number
  bufferedSeconds: number
  bufferedAhead: number
  playedSeconds: number
}
interface BetterBiliPlayerState extends BetterBiliResolution {
  time: number
  duration: number
  speed: number
  volume: number
  muted: boolean
  paused: boolean
  playing: boolean
  ended: boolean
  seeking: boolean
  readyState: number
}
interface BetterBiliOption { id: string; label: string; selected?: boolean }
interface BetterBiliNumberInput {
  title: string
  min: number
  max: number
  step: number
  value: number
  hint?: string
  notice?: { below: number; text: string }
}
interface BetterBiliAppInfo {
  version: string
  sdkVersion: string
  apiLevel: number
  clientVersion: string
  permissions: string[]
}
interface BetterBiliDataSize { bytes: number; keys: number; limit: number }

declare const plugin: {
  onLoad(fn: Callback): void
  onUnload(fn: Callback): void
  onConfig(fn: (config: Record<string, Json>) => void | Promise<void>): void
  getConfig<T extends Json>(key: string, fallback: T): Json
  getConfig(key: string): Json | undefined
  setConfig(key: string, value: Json): Promise<void>
  log(...messages: unknown[]): Promise<void>
}

declare const bili: {
  player: {
    on(event: VideoEvent, callback: (state: BetterBiliPlayerState) => void | Promise<void>): Subscription
    getState(): Promise<BetterBiliPlayerState>
    getStats(): Promise<BetterBiliPlaybackStats>
    getProgress(): Promise<number>
    getRemainingTime(): Promise<number>
    getBufferedAhead(): Promise<number>
    getPlayedDuration(): Promise<number>
    getCompletionRate(): Promise<number>
    getBuffered(): Promise<Array<{start: number; end: number}>>
    getResolution(): Promise<BetterBiliResolution>
    isPlaying(): Promise<boolean>
    isPaused(): Promise<boolean>
    getVolume(): Promise<number>
    setVolume(volume: number): Promise<void>
    isMuted(): Promise<boolean>
    setMuted(muted: boolean): Promise<void>
    toggleMute(): Promise<boolean>
    seekBy(deltaSeconds: number): Promise<void>
    play(): Promise<void>
    pause(): Promise<void>
    seek(seconds: number): Promise<void>
    getTime(): Promise<number>
    getDuration(): Promise<number>
    getSpeed(): Promise<number>
    setSpeed(rate: number): Promise<void>
    holdClock(nominal: number): Promise<number>
    stepClock(token: number, seconds: number): Promise<boolean>
    releaseClock(token: number): Promise<void>
    toggleMirror(): Promise<boolean>
    togglePiP(): Promise<void>
    setLoop(start: number, end: number): Promise<void>
    clearLoop(): Promise<void>
  }
  home: {
    getRecommendations(): Promise<HomeVideo[]>
    onRefresh(fn: (items: HomeVideo[]) => void | Promise<void>): Subscription
    addButton(options: string | HomeButton, fn: Callback): Subscription
    showRecommendations(items: HomeVideo[], options: HomeView, fn: (event: HomeAction) => void | Promise<void>): Subscription
    restore(): Promise<void>
  }
  video: { open(bvid: string): Promise<boolean>; getInfo(): Promise<{title: string; duration: number}> }
  danmaku: { setVisible(visible: boolean): Promise<void> }
  ui: {
    openView(options: {title: string; data?: Json}, fn: (event: {message: Json} | {closed: true}) => void | Promise<void>): Subscription
    updateView(data: Json): Promise<void>
    menu(definition: {target: string; columns?: number; options: BetterBiliOption[]}, fn: (id: string) => void | Promise<void>): Subscription
    updateMenu(target: string, options: BetterBiliOption[]): Promise<void>
    numberInput(options: BetterBiliNumberInput): Promise<number | null>
    toast(message: string): Promise<void>
    addButton(label: string, fn: Callback): Subscription
  }
  hotkey: { register(key: string, fn: Callback): Subscription }
  storage: {
    get<T extends Json>(key: string, fallback: T): Json
    get(key: string): Json | undefined
    set(key: string, value: Json): Promise<void>
    remove(key: string): Promise<void>
    keys(): string[]
    clear(): Promise<void>
  }
  data: {
    get<T extends Json>(key: string, fallback: T): Promise<Json>
    get(key: string, fallback?: Json): Promise<Json | undefined>
    set(key: string, value: Json): Promise<boolean>
    remove(key: string): Promise<boolean>
    keys(): Promise<string[]>
    clear(): Promise<boolean>
    size(): Promise<BetterBiliDataSize>
  }
  app: { getInfo(): Promise<BetterBiliAppInfo> }
}
