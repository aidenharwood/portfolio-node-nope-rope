import { KEY } from '../shared/snake.ts'

const KEYS: Record<string, number> = {
  KeyW: KEY.forward, ArrowUp: KEY.forward, KeyS: KEY.back, ArrowDown: KEY.back, KeyA: KEY.left, ArrowLeft: KEY.left, KeyD: KEY.right, ArrowRight: KEY.right,
  ShiftLeft: KEY.dart, ShiftRight: KEY.dart, Space: KEY.stiff,
}
export type Action = 'mouth' | 'tail' | 'gulp' | 'lunge' | 'hiss' | 'mute' | 'shout0' | 'shout1' | 'shout2' | 'shout3'
const ACTIONS: Record<string, Action> = { KeyE: 'gulp', KeyF: 'lunge', KeyQ: 'hiss', KeyV: 'mute', KeyC: 'tail', Digit1: 'shout0', Digit2: 'shout1', Digit3: 'shout2', Digit4: 'shout3' }

/** How far a thumb moves for full speed, and how far for a dart, in CSS pixels */
const STICK = 46, STICK_DART = 74

/**
 * Keyboard and mouse, or two thumbs. With a mouse it only counts while the pointer is captured; with
 * thumbs, while no panel is up. Whichever was used last decides which of the two it is.
 */
export class Controls {
  yaw = 0
  pitch = -0.12
  sensitivity = 1
  touch = matchMedia('(hover: none) and (pointer: coarse)').matches
  onAction: (a: Action) => void = () => {}
  /** Playing has started or stopped */
  onPlaying: (playing: boolean) => void = () => {}
  onTouchMode: (touch: boolean) => void = () => {}
  private held = 0
  private rear = false
  private thumbs = false
  private stickId = -1
  private lookId = -1
  private stick = { x: 0, y: 0, x0: 0, y0: 0 }
  private lookAt = { x: 0, y: 0 }
  private readonly canvas: HTMLElement
  private readonly pad: HTMLElement
  private readonly knob: HTMLElement

  constructor(canvas: HTMLElement, pad: HTMLElement) {
    this.canvas = canvas
    this.pad = pad
    this.knob = pad.firstElementChild as HTMLElement
    document.addEventListener('pointerlockchange', () => {
      if (!this.captured) this.letGo()
      if (!this.touch) this.onPlaying(this.captured)
    })
    window.addEventListener('blur', () => this.letGo())
    window.addEventListener('keydown', (e) => {
      if (!this.playing) return
      const key = KEYS[e.code]
      if (key !== undefined) { this.held |= key; e.preventDefault() }
      if (e.code === 'KeyR') this.rear = true
      if (e.repeat) return
      const action = ACTIONS[e.code]
      if (action) { e.preventDefault(); this.onAction(action) }
    })
    window.addEventListener('keyup', (e) => { this.held &= ~(KEYS[e.code] ?? 0); if (e.code === 'KeyR') this.rear = false })
    document.addEventListener('mousemove', (e) => {
      // Some browsers report one enormous jump just after capture
      if (!this.captured || Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return
      this.look(e.movementX * 0.0022, e.movementY * 0.0022)
    })
    document.addEventListener('mousedown', (e) => {
      if (!this.captured) return
      if (e.button === 0) this.onAction('mouth')
      if (e.button === 2) this.onAction('tail')
    })
    document.addEventListener('contextmenu', (e) => { if (this.playing) e.preventDefault() })

    // Thumbs: the left half of the screen steers from wherever it's touched, the right half looks round
    window.addEventListener('pointerdown', (e) => {
      const touch = e.pointerType === 'touch'
      if (touch !== this.touch && (touch || e.pointerType === 'mouse')) { this.touch = touch; this.onTouchMode(touch) }
    }, { capture: true })
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || !this.thumbs) return
      e.preventDefault()
      canvas.setPointerCapture(e.pointerId)
      if (e.clientX < window.innerWidth * 0.45 && this.stickId < 0) {
        this.stickId = e.pointerId
        this.stick = { x: 0, y: 0, x0: e.clientX, y0: e.clientY }
        this.drawStick()
      } else if (this.lookId < 0) {
        this.lookId = e.pointerId
        this.lookAt = { x: e.clientX, y: e.clientY }
      }
    })
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) {
        this.stick.x = e.clientX - this.stick.x0
        this.stick.y = e.clientY - this.stick.y0
        // Dragged past the edge, the stick comes too
        const d = Math.hypot(this.stick.x, this.stick.y), most = STICK_DART + 14
        if (d > most) { const k = 1 - most / d; this.stick.x0 += this.stick.x * k; this.stick.y0 += this.stick.y * k; this.stick.x -= this.stick.x * k; this.stick.y -= this.stick.y * k }
        this.drawStick()
      } else if (e.pointerId === this.lookId) {
        this.look((e.clientX - this.lookAt.x) * 0.0068, (e.clientY - this.lookAt.y) * 0.0058)
        this.lookAt = { x: e.clientX, y: e.clientY }
      }
    })
    const lift = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) { this.stickId = -1; this.stick.x = this.stick.y = 0; this.drawStick() }
      if (e.pointerId === this.lookId) this.lookId = -1
    }
    canvas.addEventListener('pointerup', lift)
    canvas.addEventListener('pointercancel', lift)
  }

  private look(dx: number, dy: number) {
    this.yaw = (this.yaw - dx * this.sensitivity) % (Math.PI * 2)
    this.pitch = Math.max(-1.45, Math.min(1.35, this.pitch - dy * this.sensitivity))
  }

  private drawStick() {
    this.pad.classList.toggle('held', this.stickId >= 0)
    if (this.stickId < 0) { this.pad.style.translate = ''; this.knob.style.translate = ''; this.pad.classList.remove('dart'); return }
    this.pad.style.translate = `${this.stick.x0}px ${this.stick.y0}px`
    this.knob.style.translate = `${this.stick.x}px ${this.stick.y}px`
    this.pad.classList.toggle('dart', Math.hypot(this.stick.x, this.stick.y) > STICK_DART)
  }

  /** Ties an on-screen button to a held key, or to rearing up */
  holdButton(button: HTMLElement, what: number | 'rear') {
    const set = (down: boolean) => {
      button.classList.toggle('down', down)
      if (what === 'rear') this.rear = down
      else if (down) this.held |= what
      else this.held &= ~what
    }
    button.addEventListener('pointerdown', (e) => { e.preventDefault(); button.setPointerCapture(e.pointerId); set(true) })
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(end, () => set(false))
  }
  tapButton(button: HTMLElement, action: Action) {
    button.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onAction(action); button.classList.add('down'); setTimeout(() => button.classList.remove('down'), 120) })
  }

  get captured() { return document.pointerLockElement === this.canvas }
  get playing() { return this.touch ? this.thumbs : this.captured }

  async capture() {
    if (this.touch) { this.thumbs = true; this.onPlaying(true); return }
    // Refused for a moment after Escape; the panel stays up, so the player just clicks again
    try { await this.canvas.requestPointerLock() } catch { /* still on the panel */ }
  }
  release() {
    if (this.captured) document.exitPointerLock()
    if (this.thumbs) { this.thumbs = false; this.letGo(); this.onPlaying(false) }
  }

  private letGo() {
    this.held = 0
    this.rear = false
    this.stickId = this.lookId = -1
    this.stick.x = this.stick.y = 0
    this.drawStick()
  }

  /** What to send for one step */
  read(dt: number): { keys: number; yaw: number; pitch: number } {
    let keys = this.held, yaw = this.yaw, pitch = this.pitch
    const d = Math.hypot(this.stick.x, this.stick.y)
    if (d > 9) {
      // 0 is straight up the screen
      const turn = Math.atan2(-this.stick.x, -this.stick.y)
      if (Math.abs(turn) > 2.45) keys |= KEY.back
      else {
        keys |= KEY.forward
        yaw += turn
        // The camera comes round after it, so one thumb is enough to get about
        if (this.lookId < 0) this.yaw = (this.yaw + Math.sin(turn) * Math.min(1, d / STICK) * 1.7 * dt) % (Math.PI * 2)
      }
      if (d > STICK_DART) keys |= KEY.dart
    }
    if (this.rear) { pitch = 1.15; if (!(keys & KEY.back)) keys |= KEY.forward }
    return { keys, yaw: Math.round((yaw % (Math.PI * 2)) * 1e4) / 1e4, pitch: Math.round(pitch * 1e4) / 1e4 }
  }
}
