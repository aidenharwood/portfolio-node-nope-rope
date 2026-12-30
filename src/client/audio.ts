import type { Vec } from '../shared/protocol.ts'

/** Every sound in the game, made on the spot. Speech goes through the same rooms: see voice.ts. */
export class Sound {
  readonly context: AudioContext
  readonly master: GainNode
  private readonly noise: AudioBuffer
  private readonly rustle: GainNode
  private readonly music: GainNode
  private beat = 0
  private step = 0
  private tension = 0
  /** Whether a straight line from the listener to a place is clear of walls */
  clear: (x: number, y: number, z: number) => boolean = () => true

  constructor() {
    // Opus speech is 48 kHz, so nothing needs resampling
    this.context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    const c = this.context
    this.master = c.createGain()
    const limit = c.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.ratio.value = 8
    this.master.connect(limit).connect(c.destination)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1

    // Your own scales on the carpet
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = 2600
    f.Q.value = 0.8
    this.rustle = c.createGain()
    this.rustle.gain.value = 0
    s.connect(f).connect(this.rustle).connect(this.master)
    s.start()
    this.music = c.createGain()
    this.music.gain.value = 0.5
    this.music.connect(this.master)
  }

  set volume(v: number) { this.master.gain.value = v * v }

  listen(x: number, y: number, z: number, yaw: number) {
    const l = this.context.listener, t = this.context.currentTime
    if (l.positionX) {
      l.positionX.setTargetAtTime(x, t, 0.02)
      l.positionY.setTargetAtTime(y, t, 0.02)
      l.positionZ.setTargetAtTime(z, t, 0.02)
      l.forwardX.setTargetAtTime(-Math.sin(yaw), t, 0.02)
      l.forwardZ.setTargetAtTime(-Math.cos(yaw), t, 0.02)
      l.forwardY.value = 0
      l.upY.value = 1
    } else {
      l.setPosition(x, y, z)
      l.setOrientation(-Math.sin(yaw), 0, -Math.cos(yaw), 0, 1, 0)
    }
  }

  slither(speed: number) { this.rustle.gain.setTargetAtTime(Math.min(0.05, speed * 0.016), this.context.currentTime, 0.06) }

  /** Somewhere for a sound to come from. Walls muffle it. */
  place(at: Vec | null, far = 1.6): AudioNode {
    if (!at) return this.master
    const c = this.context, panner = c.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = far
    panner.rolloffFactor = 1.3
    panner.positionX.value = at[0]
    panner.positionY.value = at[1]
    panner.positionZ.value = at[2]
    const wall = c.createBiquadFilter()
    wall.type = 'lowpass'
    wall.frequency.value = this.clear(at[0], at[1], at[2]) ? 18000 : 800
    wall.connect(panner).connect(this.master)
    return wall
  }

  /** Clears up once a sound is over, so panners don't pile up */
  private finish(source: AudioScheduledSourceNode, out: AudioNode, seconds: number) {
    source.stop(this.context.currentTime + seconds)
    if (out !== this.master && out !== this.music) source.onended = () => setTimeout(() => out.disconnect(), 200)
  }

  private hiss_(out: AudioNode, type: BiquadFilterType, f0: number, f1: number, gain: number, seconds: number, delay = 0, q = 1, attack = 0.004) {
    const c = this.context, t = c.currentTime + delay
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = type
    f.Q.value = q
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(f1, t + seconds)
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds)
    s.connect(f).connect(g).connect(out)
    s.start(t, Math.random())
    this.finish(s, out, delay + seconds + 0.05)
  }

  private tone(out: AudioNode, type: OscillatorType, f0: number, f1: number, gain: number, seconds: number, delay = 0, attack = 0.005) {
    const c = this.context, t = c.currentTime + delay
    const o = c.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(f1, t + seconds)
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds)
    o.connect(g).connect(out)
    o.start(t)
    this.finish(o, out, delay + seconds + 0.05)
  }

  knock(at: Vec, mass: number, hard: number) {
    const out = this.place(at), loud = Math.min(1, hard / 5), pitch = 420 / Math.sqrt(1 + mass * 3)
    this.tone(out, 'triangle', pitch * 1.6, pitch * 0.7, 0.7 * loud, 0.12)
    this.hiss_(out, 'lowpass', 2400, 300, 0.4 * loud, 0.08)
  }
  smash(at: Vec) {
    const out = this.place(at, 2.6)
    this.hiss_(out, 'highpass', 3000, 1500, 0.8, 0.3)
    for (let i = 0; i < 14; i++) this.tone(out, 'triangle', 1800 + Math.random() * 4200, 1500 + Math.random() * 3000, 0.15, 0.1 + Math.random() * 0.2, Math.random() * 0.35)
  }
  thud(at: Vec | null, hard: number) { const out = this.place(at, 1.4); this.tone(out, 'sine', 190, 60, Math.min(0.8, hard * 0.18), 0.16); this.tone(out, 'square', 480, 150, 0.05, 0.14) }
  bite(at: Vec | null) { const out = this.place(at); this.hiss_(out, 'bandpass', 1800, 900, 0.5, 0.05); this.tone(out, 'square', 700, 260, 0.1, 0.06, 0.02) }
  miss() { this.tone(this.master, 'square', 260, 180, 0.05, 0.07) }
  gulp(at: Vec | null) { const out = this.place(at, 2); this.tone(out, 'sine', 160, 520, 0.6, 0.11); this.tone(out, 'sine', 420, 90, 0.7, 0.2, 0.12) }
  cough(at: Vec | null) { const out = this.place(at, 2); this.hiss_(out, 'bandpass', 500, 1500, 0.8, 0.16, 0, 2); this.tone(out, 'sawtooth', 130, 330, 0.25, 0.13); this.tone(out, 'sine', 600, 200, 0.4, 0.1, 0.14) }
  whoosh(at: Vec | null) { const out = this.place(at); this.hiss_(out, 'bandpass', 600, 2600, 0.35, 0.18, 0, 1.4); this.tone(out, 'triangle', 220, 700, 0.12, 0.16) }
  hiss(at: Vec | null, rattle: boolean) {
    const out = this.place(at, 3)
    this.hiss_(out, 'highpass', 3800, 5200, 0.42, 0.75, 0, 0.7, 0.05)
    if (rattle) for (let i = 0; i < 22; i++) this.hiss_(out, 'bandpass', 5200, 4200, 0.35, 0.03, i * 0.036, 3)
  }
  glass(at: Vec) { const out = this.place(at, 1.6); this.tone(out, 'sine', 880, 1320, 0.14, 0.3, 0, 0.08); this.hiss_(out, 'bandpass', 900, 2200, 0.25, 0.3, 0, 3) }
  door(at: Vec) { const out = this.place(at, 2.2); for (let i = 0; i < 6; i++) this.tone(out, 'sawtooth', 190 + i * 26 + Math.random() * 20, 230 + i * 30, 0.06, 0.12, i * 0.09, 0.02); this.tone(out, 'sine', 110, 60, 0.4, 0.12, 0.6) }
  task() { for (const [f, t] of [[523, 0], [659, 0.09], [784, 0.18], [1047, 0.27]] as const) this.tone(this.master, 'triangle', f, f, 0.2, 0.3, t) }
  free() { for (const [f, t] of [[392, 0], [523, 0.12], [659, 0.24], [784, 0.36], [1047, 0.52], [1319, 0.52]] as const) this.tone(this.master, 'triangle', f, f, 0.2, 0.5, t) }
  zap(at: Vec) { const out = this.place(at, 4); for (let i = 0; i < 9; i++) this.tone(out, 'sawtooth', 90 + Math.random() * 60, 60 + Math.random() * 700, 0.4, 0.07, i * 0.055); this.hiss_(out, 'highpass', 3000, 6000, 0.5, 0.5); this.tone(this.master, 'sine', 120, 28, 0.6, 0.9, 0.5) }
  sting() { for (const f of [466, 494, 698, 740]) this.tone(this.master, 'sawtooth', f, f * 1.03, 0.07, 0.5) }
  phew() { for (const [f, t] of [[784, 0], [659, 0.1], [523, 0.2]] as const) this.tone(this.master, 'sine', f, f * 0.97, 0.18, 0.22, t) }
  crash(at: Vec) { const out = this.place(at, 5); this.tone(out, 'sine', 95, 30, 1, 0.5); this.hiss_(out, 'lowpass', 900, 90, 0.9, 0.4); for (let i = 0; i < 5; i++) this.tone(out, 'triangle', 300 - i * 30, 90, 0.3, 0.14, 0.12 + i * 0.09) }
  meow(at: Vec) { const out = this.place(at, 3), c = this.context, t = c.currentTime; const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(520, t); o.frequency.linearRampToValueAtTime(880, t + 0.16); o.frequency.linearRampToValueAtTime(430, t + 0.6); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(2300, t + 0.2); f.frequency.linearRampToValueAtTime(800, t + 0.6); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6); o.connect(f).connect(g).connect(out); o.start(t); this.finish(o, out, 0.65) }
  slipper(at: Vec) { const out = this.place(at, 2.4); this.tone(out, 'sine', 105, 48, 0.5, 0.11); this.hiss_(out, 'lowpass', 700, 200, 0.22, 0.13, 0.03) }

  /** Keith's side of the conversation, more or less */
  mumble(at: Vec, text: string, loud: boolean) {
    const out = this.place(at, loud ? 5 : 3), c = this.context
    const beats = Math.min(12, Math.max(2, Math.round(text.length / 3.4)))
    for (let i = 0; i < beats; i++) {
      const t = c.currentTime + i * 0.115, o = c.createOscillator(), g = c.createGain()
      o.type = 'sawtooth'
      const base = (loud ? 150 : 104) * (1 + ((text.charCodeAt(i * 3 % text.length) % 9) - 4) * 0.035) * (text.endsWith('?') ? 1 + i / beats * 0.4 : 1.1 - i / beats * 0.2)
      o.frequency.setValueAtTime(base, t)
      o.frequency.linearRampToValueAtTime(base * 0.92, t + 0.1)
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(loud ? 0.9 : 0.55, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.105)
      const vowel = text.charCodeAt(i * 5 % text.length) % 4
      for (const f of [[320, 900], [560, 1500], [420, 2000], [680, 1150]][vowel]!) { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 6; o.connect(b).connect(g) }
      g.connect(out)
      o.start(t)
      this.finish(o, out, i * 0.115 + 0.15)
    }
  }
  /** Four ready-made hisses with words in, one voice each */
  shout(at: Vec | null, n: number, who: number) {
    const out = this.place(at, 3), base = [300, 390, 250, 460, 340, 280][who % 6]!
    for (const [i, k] of ([[1, 1.4], [1.5, 1.2, 1.5], [1.6, 1.1], [1, 1.1, 0.85]][n] ?? [1]).entries()) this.tone(out, 'square', base * k, base * k * (n === 2 ? 0.7 : 1.12), 0.13, 0.13, i * 0.14)
    this.hiss_(out, 'highpass', 4500, 6000, 0.16, 0.35, 0.1)
  }
  click() { this.tone(this.master, 'square', 900, 600, 0.05, 0.04) }
  pop() { this.tone(this.master, 'sine', 300, 900, 0.3, 0.09) }

  /** Tiptoe music: plucks that hurry up as Keith gets closer. Call every frame. */
  tiptoe(tension: number, chased: boolean, on: boolean) {
    const c = this.context
    this.tension += (tension - this.tension) * 0.03
    this.music.gain.setTargetAtTime(on ? 0.16 + this.tension * 0.3 : 0, c.currentTime, 0.4)
    if (!on || c.state !== 'running') { this.beat = c.currentTime + 0.1; return }
    while (this.beat < c.currentTime + 0.12) {
      const gap = chased ? 0.13 : 0.3 - this.tension * 0.1
      const s = this.step++ % 16, bar = (this.step >> 4) % 4
      const root = [98, 98, 116.5, 87.3][bar]!, delay = Math.max(0, this.beat - c.currentTime)
      const line = [0, null, 7, null, 3, null, 7, 6, 0, null, 7, null, 10, 8, 7, 3][s]
      if (line !== null && line !== undefined) this.tone(this.music, 'triangle', root * 2 ** (line / 12) * (s % 4 ? 2 : 1), root * 2 ** (line / 12) * (s % 4 ? 2 : 1) * 0.995, 0.6, 0.16, delay)
      if (s % 4 === 2 || (chased && s % 2)) this.hiss_(this.music, 'highpass', 7000, 6000, 0.12, 0.03, delay)
      this.beat += gap
    }
  }
}
