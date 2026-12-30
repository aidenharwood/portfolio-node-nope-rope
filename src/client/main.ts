import '@fontsource/bagel-fat-one/latin-400.css'
import '@fontsource/rubik/latin-400.css'
import '@fontsource/rubik/latin-500.css'
import './style.css'
import { cleanCode, isCode } from '../shared/lobbyCode.ts'
import { FREE, HELD, type GameEvent, type Results, type RoomInfo, type ServerMessage } from '../shared/protocol.ts'
import { PERKS, SHOUTS, SKINS, has, puffOf, type TaskKind } from '../shared/rules.ts'
import { KEY } from '../shared/snake.ts'
import { Sound } from './audio.ts'
import { Game } from './game.ts'
import { Controls, type Action } from './input.ts'
import { Net } from './net.ts'
import { Voice } from './voice.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

type Props = Partial<{ id: string; className: string; textContent: string; type: string; name: string; value: string; min: string; max: string; step: string; checked: boolean; disabled: boolean }>
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  Object.assign(node, props)
  node.append(...children)
  return node
}

interface Prefs { name: string; skin: number; volume: number; sensitivity: number }
const prefs: Prefs = { name: '', skin: Math.floor(Math.random() * SKINS.length), volume: 0.8, sensitivity: 1 }
try { Object.assign(prefs, JSON.parse(localStorage.getItem('nope-rope') ?? '{}')) } catch { /* start fresh */ }
const savePrefs = () => { try { localStorage.setItem('nope-rope', JSON.stringify(prefs)) } catch { /* private window */ } }

const canvas = $<HTMLCanvasElement>('view')
const net = new Net()
const controls = new Controls(canvas, $('stick'))
const sound = new Sound()
const voice = new Voice(sound, (packet) => net.sendVoice(packet))
const game = new Game(canvas, $('labels'), net, controls, sound, voice)
sound.volume = prefs.volume
controls.sensitivity = prefs.sensitivity

let room: RoomInfo | null = null
let results: Results | null = null
let micProblem = ''
let copied = false

const setTouch = (touch: boolean) => {
  document.body.classList.toggle('touch', touch)
  // Not until the finger is up again, or the button under it would be gone before it was pressed
  setTimeout(() => { if (room && !$('panel').hidden) drawPanel() }, 400)
}
controls.onTouchMode = setTouch
setTouch(controls.touch)
// Safari's own pinch would zoom the page out from under somebody's thumbs
document.addEventListener('gesturestart', (e) => e.preventDefault())

// ---- Signing on ----

const nameBox = $<HTMLInputElement>('name'), codeBox = $<HTMLInputElement>('code'), errorLine = $('error')
nameBox.value = prefs.name
const paintSkin = (node: HTMLElement, skin: number) => { node.style.setProperty('--c', SKINS[skin]!.base); node.style.setProperty('--m', SKINS[skin]!.mark) }
SKINS.forEach((skin, i) => {
  const radio = el('input', { type: 'radio', name: 'skin', value: String(i), checked: i === prefs.skin })
  radio.setAttribute('aria-label', skin.name)
  const swatch = el('i')
  paintSkin(swatch, i)
  $('skins').append(el('label', {}, radio, swatch))
})

function readInvite() {
  const code = cleanCode(/code=/.test(location.hash) ? location.hash : '')
  if (!isCode(code)) return
  codeBox.value = code
  $('sign-on').classList.add('invited')
  $('join').classList.add('main')
  $('join').textContent = `Join ${code}`
  $('create').classList.remove('main')
}
readInvite()
window.addEventListener('hashchange', () => { if (!room) readInvite() })
codeBox.addEventListener('input', () => { codeBox.value = cleanCode(codeBox.value) })
codeBox.addEventListener('paste', (e) => { e.preventDefault(); codeBox.value = cleanCode(e.clipboardData?.getData('text') ?? '') })
// Enter in the code box means join, whatever the first button is
codeBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('join').click() } })
nameBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && controls.touch) { e.preventDefault(); nameBox.blur() } })

$('sign-on').addEventListener('submit', async (e) => {
  e.preventDefault()
  const joining = (e.submitter as HTMLButtonElement | null)?.value === 'join'
  errorLine.textContent = ''
  if (joining && !isCode(codeBox.value)) {
    errorLine.textContent = 'A code is four letters. Ask whoever started the nest for theirs.'
    codeBox.focus()
    return
  }
  prefs.name = nameBox.value.trim()
  prefs.skin = Number(document.querySelector<HTMLInputElement>('#skins input:checked')?.value ?? 0)
  savePrefs()
  void sound.context.resume()
  const who = { name: prefs.name, skin: prefs.skin }
  const buttons = [$<HTMLButtonElement>('create'), $<HTMLButtonElement>('join')]
  buttons.forEach((b) => { b.disabled = true })
  try {
    await net.open()
    net.send(joining ? { t: 'join', code: codeBox.value, ...who } : { t: 'create', ...who })
  } catch (error) {
    errorLine.textContent = (error as Error).message
  }
  buttons.forEach((b) => { b.disabled = false })
})

// ---- The connection ----

net.onMessage = (m: ServerMessage) => {
  switch (m.t) {
    case 'joined': game.me = m.you; break
    case 'room': enter(m.room); break
    case 'props': game.setProps(m.props, m.rows); break
    case 'snap': game.applySnapshot(m); break
    case 'results': results = m.results; morning(); break
    case 'error': errorLine.textContent = m.text; break
  }
}
net.onVoice = (from, level, packet) => voice.receive(from, level, packet)
net.onClose = () => {
  if (!room) return
  const { code } = room
  backToTitle()
  codeBox.value = code
  errorLine.textContent = 'The connection dropped. Join again to carry on, if they’re still going.'
}

function enter(next: RoomInfo) {
  const before = room
  room = next
  game.setRoom(next)
  if (!before) {
    $('title').hidden = true
    $('hud').hidden = false
    history.replaceState(null, '', `#code=${next.code}`)
  } else {
    for (const p of next.players) if (!before.players.some((q) => q.id === p.id)) say(`${p.name} slithered in`)
    for (const p of before.players) if (!next.players.some((q) => q.id === p.id)) say(`${p.name} left`)
    if (before.phase === 'den' && next.phase === 'night') { say(`Night ${next.night}`, 'grave'); if (controls.touch) void controls.capture() }
  }
  if (next.phase !== 'results') $('results').hidden = true
  else if (results && before?.phase === 'results') drawResults()
  if (next.phase === 'results') $('panel').hidden = true
  else if (!before || !controls.playing) $('panel').hidden = false
  if (!$('panel').hidden) drawPanel()
  drawCrew()
  drawTasks()
}

function backToTitle() {
  room = results = null
  controls.release()
  voice.stop()
  game.leave()
  for (const id of ['hud', 'panel', 'results']) $(id).hidden = true
  $('title').hidden = false
  history.replaceState(null, '', location.pathname + location.search)
}

const isHost = () => room?.host === game.me
const nameOf = (id: number) => (id === game.me ? 'You' : room?.players.find((p) => p.id === id)?.name ?? 'Someone')

// ---- The nest sheet: up whenever you aren't playing ----

let awake: WakeLockSentinel | null = null
controls.onPlaying = (playing) => {
  $('panel').hidden = playing || !room || room.phase === 'results'
  $('shouts').hidden = true
  $('hud').classList.toggle('idle', !playing)
  if (!playing) drawPanel()
  // Phones dim a screen nobody has tapped for a while
  if (playing && 'wakeLock' in navigator) navigator.wakeLock.request('screen').then((lock) => { void awake?.release(); awake = lock }).catch(() => {})
  if (!playing) { void awake?.release(); awake = null }
}
const play = () => { sound.click(); void sound.context.resume(); void controls.capture() }

const TOUCH_KEYS: [string, string][] = [
  ['Left thumb', 'slither. Push further to dart, pull back to back up'], ['Right thumb', 'look round. Look up and your head follows'],
  ['Bite', 'grab with your mouth. Again to let go'], ['Tail', 'grab with your tail'], ['Up', 'hold to rear up and climb onto things'], ['Stiff', 'hold to go rigid. Good for bridges and trips'],
  ['Gulp', 'swallow a snack, or cough it up'], ['Hiss', 'send Keith the wrong way'],
]
const DESK_KEYS: [string, string][] = [
  ['W A S D', 'slither. S backs up and heaves'], ['Mouse', 'steer. Look up to rear up and climb'], ['Shift', 'dart'], ['Left click', 'grab with your mouth, or let go'], ['Right click', 'grab with your tail'],
  ['E', 'swallow it, or cough it up'], ['Space', 'go stiff. Good for bridges and trips'], ['F', 'lunge'], ['Q', 'hiss, and send Keith the wrong way'], ['1 to 4', SHOUTS.map((s) => s.replace(/!$/, '')).join(', ')], ['V', 'mute yourself'],
]

function drawPanel() {
  if (!room) return
  const r = room, den = r.phase === 'den', panel = $('panel'), focused = document.activeElement?.id, scrolled = panel.scrollTop
  const link = new URL(`#code=${r.code}`, document.baseURI).href
  const copy = el('button', { id: 'copy', type: 'button', textContent: copied ? 'Copied' : 'Invite friends' })
  copy.onclick = async () => {
    if (controls.touch && typeof navigator.share === 'function') { try { await navigator.share({ title: 'Nope Rope', text: `Be a snake with me. The code is ${r.code}.`, url: link }) } catch { /* changed their mind */ } return }
    try { await navigator.clipboard.writeText(link); copied = true } catch { prompt('Copy this link', link) }
    drawPanel()
    setTimeout(() => { copied = false; if (!panel.hidden) drawPanel() }, 1800)
  }
  const crew = el('ul', { className: 'people' }, ...r.players.map((p) => {
    const li = el('li', {}, p.name, el('small', { textContent: [p.id === game.me ? 'you' : '', p.id === r.host ? 'in charge' : ''].filter(Boolean).join(', ') }))
    paintSkin(li, p.skin)
    return li
  }))
  const mic = el('button', { id: 'mic', type: 'button', textContent: voice.state === 'off' ? 'Turn on microphone' : 'Turn off microphone' })
  mic.onclick = async () => { await toggleMic(); drawPanel() }
  const slider = (id: string, label: string, min: number, max: number, value: number, set: (v: number) => void) => {
    const input = el('input', { id, type: 'range', min: String(min), max: String(max), step: '0.05', value: String(value) })
    input.oninput = () => { set(Number(input.value)); savePrefs() }
    return el('label', {}, label, input)
  }
  const go = el('button', { id: 'go', type: 'button', className: 'main', textContent: den ? 'Have a slither' : 'Back to it' })
  go.onclick = play
  const buttons = el('div', { className: 'row wide' })
  if (den && isHost()) {
    const start = el('button', { id: 'start', type: 'button', className: 'main', textContent: r.night > 1 ? `Lights out, night ${r.night}` : 'Lights out' })
    start.onclick = () => { net.send({ t: 'start' }); play() }
    go.className = ''
    buttons.append(start)
  }
  const leave = el('button', { id: 'leave', type: 'button', textContent: 'Leave' })
  leave.onclick = () => { net.send({ t: 'leave' }); backToTitle() }
  buttons.append(go, leave)

  const list = el('dl', { className: 'keys' }, ...(controls.touch ? TOUCH_KEYS : DESK_KEYS).flatMap<HTMLElement>(([k, does]) => [el('dt', { textContent: k }), el('dd', { textContent: does })]))
  const left = el('div', { className: 'stack' }, el('div', {}, el('h3', { textContent: 'The nest' }), crew), mic,
    ...(micProblem ? [el('p', { className: 'problem', textContent: micProblem })] : []),
    slider('volume', 'Volume', 0, 1, prefs.volume, (v) => { prefs.volume = v; sound.volume = v }),
    slider('mouse', 'Look speed', 0.2, 3, prefs.sensitivity, (v) => { prefs.sensitivity = v; controls.sensitivity = v }))
  const brief = el('p', { className: 'wide', textContent: 'Get the front door open and get out before sunrise. If Keith looks your way, keep still: he may take you for a draught excluder. He can’t hear you talk, but he can hear things break.' })
  const parts: Node[] = [el('header', {}, el('h2', { textContent: den ? `Night ${r.night}` : `Night ${r.night}, still out` }), el('div', { className: 'invite' }, el('b', { textContent: r.code }), copy))]
  if (den) { const picker = shed(); if (picker) parts.push(picker) }
  parts.push(brief, left, el('div', {}, el('h3', { textContent: 'How to snake' }), list))
  if (den && !isHost()) parts.push(el('p', { className: 'wide', textContent: `Waiting for ${nameOf(r.host)} to turn the lights out.` }))
  panel.replaceChildren(...parts, buttons)
  panel.scrollTop = scrolled
  if (focused) document.getElementById(focused)?.focus()
}

async function toggleMic() {
  micProblem = ''
  if (voice.state === 'off') await voice.start().catch((e: Error) => { micProblem = e.message })
  else voice.stop()
  drawCrew()
}

/** Three things to choose from, when there's a skin to shed */
function shed(): HTMLElement | null {
  const me = room?.players.find((p) => p.id === game.me)
  if (!me?.owed) return null
  return el('div', { className: 'wide' }, el('h3', { textContent: me.owed > 1 ? `Shed your skin. ${me.owed} to pick` : 'Shed your skin and pick one' }), el('div', { className: 'perks' }, ...me.offer.map((kind) => {
    const { name, does } = PERKS[kind], had = has(me.perks, kind)
    const b = el('button', { type: 'button' }, el('b', { textContent: had ? `${name} ×${had + 1}` : name }), el('span', { textContent: does }))
    b.onclick = () => { net.send({ t: 'pick', kind }); sound.pop() }
    return b
  })))
}

// ---- While playing ----

const act = (a: Action) => {
  if (a === 'mute') { voice.toggleMute(); drawCrew() }
  else if (a.startsWith('shout')) net.send({ t: 'shout', n: Number(a.slice(-1)) })
  else game.act(a as 'mouth')
}
controls.onAction = act
for (const b of document.querySelectorAll<HTMLElement>('[data-tap]')) controls.tapButton(b, b.dataset.tap as Action)
for (const b of document.querySelectorAll<HTMLElement>('[data-hold]')) controls.holdButton(b, b.dataset.hold === 'rear' ? 'rear' : KEY.stiff)
$('menu').onclick = () => controls.release()
$('mute').onclick = async () => {
  if (voice.state === 'off') { await toggleMic(); if (micProblem) say(micProblem, 'bad') } else voice.toggleMute()
  drawCrew()
}
$('say').onclick = () => { $('shouts').hidden = !$('shouts').hidden }
SHOUTS.forEach((text, n) => {
  const b = el('button', { type: 'button', textContent: text })
  b.onclick = () => { net.send({ t: 'shout', n }); $('shouts').hidden = true }
  $('shouts').append(b)
})

function say(text: string, tone: '' | 'good' | 'bad' | 'grave' = '') {
  const line = el('li', { textContent: text, className: tone })
  line.addEventListener('animationend', () => line.remove())
  $('feed').append(line)
  while ($('feed').children.length > (controls.touch ? 2 : 4)) $('feed').firstElementChild!.remove()
}

const DONE: Record<TaskKind, string> = { bolt: 'The bolt’s back', wires: 'That’s the alarm, and the lights', key: 'Unlocked' }
game.onEvent = (e: GameEvent) => {
  const mine = 'who' in e && e.who === game.me, they = 'who' in e && typeof e.who === 'number' ? nameOf(e.who) : ''
  switch (e.e) {
    case 'task': say(DONE[e.task], 'good'); break
    case 'free': say('The front door’s open!', 'grave'); break
    case 'spotted': say(mine ? 'He’s seen you!' : `He’s after ${they}`, 'bad'); break
    case 'fooled': say(mine ? 'He bought it' : `${they}: officially a rope`, 'good'); break
    case 'caught': say(mine ? 'Got you' : `He’s got ${they}. Trip him up!`, 'bad'); break
    case 'boxed': say(mine ? 'Back in the box. Push!' : `${they} is back in the box. Slide the glass for them`, 'bad'); break
    case 'trip': say(mine ? 'Timber!' : `${they} brought him down`, 'good'); break
    case 'out': say(mine ? 'You’re out!' : `${they} got out`, 'good'); break
    case 'zap': say('Bzzzt', 'grave'); break
    case 'meow': if (mine) say('Susan has your tail. Play dead', 'bad'); break
  }
}

function drawCrew() {
  if (!room) return
  $('crew').replaceChildren(...room.players.map((p) => { const li = el('li', { textContent: p.name }); li.dataset.id = String(p.id); paintSkin(li, p.skin); return li }))
  $('mute').textContent = { off: 'Mic off', muted: 'Muted', on: 'Mic on' }[voice.state]
  $('mute').classList.toggle('on', voice.state === 'on')
}

const TASKS: Record<TaskKind, string> = { bolt: 'Pull back the bolt', wires: 'Join the bare wires', key: 'Bring the key to the lock' }
function drawTasks() {
  if (!room) return
  $('tasks').replaceChildren(...(room.phase === 'night' ? [...room.tasks.map((t) => el('li', { textContent: TASKS[t] })), el('li', { id: 'snacks' })] : []))
}
const cells = Array.from({ length: 8 }, (_, i) => { const c = el('i'); c.style.setProperty('--c', ['#5a7bff', '#3fb0ff', '#3fd8b8', '#7be04a', '#d8e63f', '#ffc53a', '#ff8a3a', '#ff4f3a'][i]!); return c })
$('cells').append(...cells)

const setText = (id: string, text: string) => { const n = $(id); if (n.textContent !== text) n.textContent = text }
let offerWas = ''

function drawHud() {
  const s = game.latest
  if (!room) return
  const night = room.phase === 'night' && !!s
  $('job').hidden = !night
  if (night) {
    const left = Math.ceil(s.l), full = room.night >= 3 ? 390 : 330
    setText('clock', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`)
    // Warms up from cold blue as the sun gets nearer
    cells.forEach((c, i) => c.classList.toggle('on', i <= Math.floor((1 - s.l / full) * 8)))
    $('strip').classList.toggle('late', left <= 45)
    ;[...$('tasks').children].forEach((li, i) => {
      const done = li.id === 'snacks' ? s.f / room!.goal : s.w[i] ?? 0
      ;(li as HTMLElement).style.setProperty('--p', String(Math.min(100, done * 100)))
      li.classList.toggle('done', done >= 1)
    })
    setText('snacks', `Snacks for a bonus: ${s.f} of ${room.goal}`)
  }
  for (const li of $('crew').querySelectorAll<HTMLElement>('[data-id]')) {
    const id = Number(li.dataset.id), row = s?.s.find((r) => r[0] === id)
    li.classList.toggle('talking', id === game.me ? voice.level > 0.06 : voice.mouth(id) > 0)
    li.classList.toggle('held', row?.[1] === HELD)
  }
  const mine = s?.s.find((r) => r[0] === game.me), sus = night && game.mode === FREE ? mine?.[2] ?? 0 : 0
  $('eye').hidden = sus < 4
  $('eye').style.setProperty('--p', String(sus))
  $('eye').classList.toggle('sure', sus >= 60)
  setText('hint', controls.playing ? game.hint() : '')
  const { mouth, tail, gulp } = game.offer
  const key = `${mouth}|${tail}|${gulp}|${controls.touch}`
  if (key !== offerWas) {
    offerWas = key
    const words = controls.touch ? ['Bite', 'Tail', 'Gulp'] : ['Click', 'Right click', 'E']
    const bits = [mouth, tail, gulp].flatMap((what, i) => (what && !(controls.touch && what === 'Let go') ? [el('b', { textContent: words[i]! }), ` ${what}  `] : []))
    $('offer').replaceChildren(...bits)
    const pad = (a: string) => document.querySelector<HTMLElement>(`[data-tap=${a}]`)!
    pad('mouth').textContent = mouth === 'Let go' ? 'Let go' : 'Bite'
    pad('tail').textContent = tail === 'Let go' ? 'Let go' : 'Tail'
    pad('tail').classList.toggle('can', !!tail)
    pad('gulp').classList.toggle('can', !!gulp)
    pad('gulp').classList.toggle('off', !gulp)
  }
  const me = room.players.find((p) => p.id === game.me), puff = me && s ? s.m.puff / puffOf(me.perks) : 1
  ;($('puff').firstElementChild as HTMLElement).style.width = `${puff * 100}%`
  $('puff').classList.toggle('full', puff > 0.98)
}

// ---- Afterwards ----

function morning() {
  controls.release()
  $('panel').hidden = true
  drawResults()
  $('results').hidden = false
  $('results').scrollTop = 0
  if (results?.passed) sound.free()
  else sound.sting()
}

function drawResults() {
  if (!results || !room) return
  const r = results, box = $('results')
  box.classList.toggle('lost', !r.passed)
  const next = el('button', { type: 'button', className: 'main', textContent: r.passed ? 'Next night' : 'Start again from night 1' })
  next.onclick = () => net.send({ t: 'next' })
  const names = r.out.map((id) => (id === game.me ? 'you' : nameOf(id)))
  const picker = shed()
  box.replaceChildren(
    el('div', {}, el('h2', { textContent: r.passed ? (r.out.length === room.players.length ? 'Clean getaway' : 'Got away, mostly') : 'Busted' }), el('p', { textContent: r.reason })),
    el('ul', { className: 'tally' },
      el('li', {}, 'Out', el('b', { textContent: names.length ? names.join(', ') : 'nobody' })),
      el('li', {}, 'Snacks', el('b', { textContent: r.snacks >= r.goal ? `${r.snacks}, bonus earned` : `${r.snacks} of the ${r.goal} for a bonus` })),
      ...(r.passed ? [el('li', {}, 'Skins to shed', el('b', { textContent: r.out.length > 1 ? `${r.sheds} each` : String(r.sheds) }))] : [])),
    ...(r.awards.length ? [el('ul', { className: 'awards' }, ...r.awards.map((a) => el('li', {}, el('b', { textContent: a.title }), `: ${nameOf(a.who)}, ${a.detail}`)))] : []),
    ...(picker ? [picker] : []),
    isHost() ? next : el('p', { textContent: `Waiting for ${nameOf(room.host)}.` }),
  )
}

let last = performance.now()
function frame(now: number) {
  requestAnimationFrame(frame)
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  game.frame(dt, controls.playing)
  if (room) drawHud()
}
requestAnimationFrame(frame)

if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) Object.assign(window, { game, controls, voice, net })
