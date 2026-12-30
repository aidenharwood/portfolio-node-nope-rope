import type { Vec } from '../shared/protocol.ts'
import type { Sound } from './audio.ts'

const RATE = 48000
/** Frames in one packet: 40 ms */
const PACKET = 1920
const OPEN_ABOVE = 0.012
const HANG_PACKETS = 8

const WORKLET = `registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.buffer = new Float32Array(${PACKET}); this.at = 0 }
  process([input]) {
    const samples = input[0]
    if (samples) for (let i = 0; i < samples.length; i++) {
      this.buffer[this.at++] = samples[i]
      if (this.at === this.buffer.length) { this.port.postMessage(this.buffer.slice()); this.at = 0 }
    }
    return true
  }
})`

interface Speaker { decoder: AudioDecoder; wall: BiquadFilterNode; panner: PannerNode; next: number; stamp: number; level: number; heardAt: number }

/**
 * Proximity chat. Speech is Opus over the game's own connection, so it needs no other service, nobody
 * learns anybody's address, and the server knows how loud people are.
 */
export class Voice {
  /** What our own microphone is picking up, 0 to 1 */
  level = 0
  state: 'off' | 'on' | 'muted' = 'off'
  private readonly sound: Sound
  private readonly send: (packet: Uint8Array<ArrayBuffer>) => void
  private readonly speakers = new Map<number, Speaker>()
  private encoder: AudioEncoder | null = null
  private stream: MediaStream | null = null
  private node: AudioWorkletNode | null = null
  private hang = 0
  private clock = 0
  private levels: number[] = []

  constructor(sound: Sound, send: (packet: Uint8Array<ArrayBuffer>) => void) {
    this.sound = sound
    this.send = send
  }

  static supported() { return typeof AudioEncoder !== 'undefined' && typeof AudioDecoder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia }

  /** Asks for the microphone. Throws with something worth showing if it can't have it. */
  async start() {
    if (this.stream) return
    if (!Voice.supported()) throw new Error('This browser can’t do voice chat. The ready-made shouts still work.')
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError'
      throw new Error(denied ? 'The browser blocked the microphone. Allow it in the address bar, then try again.' : 'No microphone was found.')
    }
    try {
      const { context } = this.sound
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
      await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
      this.encoder = new AudioEncoder({
        output: (chunk) => {
          const packet = new Uint8Array(chunk.byteLength + 1)
          packet[0] = Math.round((this.levels.shift() ?? 0) * 255)
          chunk.copyTo(packet.subarray(1))
          this.send(packet)
        },
        error: (error) => { console.error('Voice encoder stopped', error); this.stop() },
      })
      this.encoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 24000, opus: { frameDuration: 40000, application: 'voip' } } as AudioEncoderConfig)
      this.node = new AudioWorkletNode(context, 'mic', { numberOfOutputs: 0 })
      this.node.port.onmessage = ({ data }) => this.heard(data as Float32Array<ArrayBuffer>)
      context.createMediaStreamSource(this.stream).connect(this.node)
      this.state = 'on'
    } catch (error) {
      console.error('Voice chat failed to start', error)
      this.stop()
      throw new Error('Voice chat couldn’t start in this browser. The ready-made shouts still work.')
    }
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop())
    this.node?.disconnect()
    if (this.encoder && this.encoder.state !== 'closed') this.encoder.close()
    this.stream = this.node = this.encoder = null
    this.levels = []
    this.level = 0
    this.state = 'off'
  }

  toggleMute() {
    if (this.state === 'off') return
    this.state = this.state === 'on' ? 'muted' : 'on'
    this.level = 0
  }

  private heard(samples: Float32Array<ArrayBuffer>) {
    if (this.state !== 'on' || this.encoder?.state !== 'configured') return
    let sum = 0
    for (const s of samples) sum += s * s
    const rms = Math.sqrt(sum / samples.length)
    this.level = Math.min(1, rms * 5)
    this.hang = rms > OPEN_ABOVE ? HANG_PACKETS : this.hang - 1
    if (this.hang <= 0) return
    this.levels.push(this.level)
    const data = new AudioData({ format: 'f32', sampleRate: RATE, numberOfFrames: samples.length, numberOfChannels: 1, timestamp: this.clock, data: samples })
    this.clock += (samples.length / RATE) * 1e6
    this.encoder.encode(data)
    data.close()
  }

  receive(from: number, level: number, packet: Uint8Array) {
    if (typeof AudioDecoder === 'undefined') return
    let s = this.speakers.get(from)
    if (!s || s.decoder.state === 'closed') this.speakers.set(from, (s = this.speaker()))
    s.level = level
    s.heardAt = performance.now()
    s.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: s.stamp, data: packet }))
    s.stamp += 40000
  }

  private speaker(): Speaker {
    const { context, master } = this.sound
    const panner = context.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = 2.2
    panner.rolloffFactor = 1.5
    const wall = context.createBiquadFilter()
    wall.type = 'lowpass'
    wall.frequency.value = 18000
    wall.connect(panner).connect(master)
    const speaker: Speaker = {
      wall, panner, next: 0, stamp: 0, level: 0, heardAt: 0,
      decoder: new AudioDecoder({
        output: (data) => {
          const buffer = context.createBuffer(1, data.numberOfFrames, data.sampleRate)
          data.copyTo(buffer.getChannelData(0), { planeIndex: 0, format: 'f32-planar' })
          data.close()
          const now = context.currentTime
          // A little in hand to ride out the network's unevenness, and never more than a third of a second
          if (speaker.next < now + 0.01) speaker.next = now + 0.09
          if (speaker.next > now + 0.33) return
          const source = context.createBufferSource()
          source.buffer = buffer
          source.connect(wall)
          source.start(speaker.next)
          speaker.next += buffer.duration
        },
        error: (error) => console.error('Voice decoder stopped', error),
      }),
    }
    speaker.decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 })
    return speaker
  }

  /** How open someone's mouth should be */
  mouth(id: number): number {
    const s = this.speakers.get(id)
    return s && performance.now() - s.heardAt < 160 ? Math.min(1, 0.15 + s.level * 1.6) : 0
  }

  move(id: number, at: Vec) {
    const s = this.speakers.get(id)
    if (!s) return
    const t = this.sound.context.currentTime
    s.panner.positionX.setTargetAtTime(at[0], t, 0.05)
    s.panner.positionY.setTargetAtTime(at[1], t, 0.05)
    s.panner.positionZ.setTargetAtTime(at[2], t, 0.05)
    s.wall.frequency.setTargetAtTime(this.sound.clear(at[0], at[1], at[2]) ? 18000 : 900, t, 0.08)
  }

  forget(id: number) {
    const s = this.speakers.get(id)
    if (!s) return
    if (s.decoder.state !== 'closed') s.decoder.close()
    s.panner.disconnect()
    this.speakers.delete(id)
  }
}
