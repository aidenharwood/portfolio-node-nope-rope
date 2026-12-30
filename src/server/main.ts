import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { isCode, makeCode } from '../shared/lobbyCode.ts'
import { TICK } from '../shared/snake.ts'
import type { ServerMessage } from '../shared/protocol.ts'
import { Lobby } from './lobby.ts'
import { parseMessage } from './messages.ts'

const PORT = Number(process.env.PORT ?? 7480)
const MAX_LOBBIES = Number(process.env.MAX_LOBBIES ?? 12)
const DIST = fileURLToPath(new URL('../../dist', import.meta.url))
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp', '.png': 'image/png',
}

const http = createServer(async (request, response) => {
  const path = decodePath(request.url ?? '/')
  if (path === '/healthz') { response.end('ok'); return }
  const file = path && normalize(join(DIST, path === '/' ? 'index.html' : path))
  if (!file || !file.startsWith(DIST + sep) || (request.method !== 'GET' && request.method !== 'HEAD')) { response.writeHead(404).end(); return }
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) { response.writeHead(404).end('Not found'); return }
  response.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  })
  if (request.method === 'HEAD') { response.end(); return }
  createReadStream(file).on('error', () => response.destroy()).pipe(response)
})

function decodePath(url: string): string | null {
  try { return decodeURIComponent(url.split('?')[0]!) } catch { return null }
}

const lobbies = new Map<string, Lobby>()
const sockets = new WebSocketServer({ server: http, path: '/ws', maxPayload: 8 * 1024 })

sockets.on('connection', (socket) => {
  let lobby: Lobby | null = null
  let id = -1
  let alive = true
  // Messages allowed right now, topped up every second. Playing takes about 80 a second with voice.
  let budget = 300
  let misses = 0
  const refill = setInterval(() => { budget = Math.min(300, budget + 150) }, 1000)
  const heartbeat = setInterval(() => {
    if (!alive) { socket.terminate(); return }
    alive = false
    socket.ping()
  }, 15000)
  const send = (message: ServerMessage) => socket.send(JSON.stringify(message))
  const leave = () => { lobby?.leave(id); lobby = null }

  socket.on('pong', () => { alive = true })
  socket.on('error', () => socket.terminate())
  socket.on('close', () => { clearInterval(refill); clearInterval(heartbeat); leave() })
  socket.on('message', (data, binary) => {
    if (--budget < 0) return
    const bytes = data as Buffer
    if (binary) {
      if (bytes.length > 1 && bytes.length < 1500) lobby?.voice(id, bytes)
      return
    }
    const message = parseMessage(bytes.toString())
    if (!message) return
    if (message.t === 'leave') { leave(); return }
    if (message.t === 'create') {
      if (lobbies.size >= MAX_LOBBIES) { send({ t: 'error', text: 'Every house is full of snakes tonight. Try again in a few minutes.' }); return }
      leave()
      let code = makeCode()
      while (lobbies.has(code)) code = makeCode()
      lobby = new Lobby(code)
      lobbies.set(code, lobby)
      id = lobby.join(socket, message.name, message.skin)
      return
    }
    if (message.t === 'join') {
      const found = isCode(message.code) ? lobbies.get(message.code) : undefined
      if (!found) {
        // Slows down anyone trying codes until one works
        if (++misses > 20) { socket.close(); return }
        send({ t: 'error', text: `There’s no nest with the code ${message.code || 'you typed'}. Check it with whoever sent it.` })
        return
      }
      if (found !== lobby && found.full) { send({ t: 'error', text: 'That nest is full. There are only six tanks.' }); return }
      leave()
      lobby = found
      id = found.join(socket, message.name, message.skin)
      return
    }
    lobby?.handle(id, message)
  })
})

let due = performance.now()
setInterval(() => {
  const now = performance.now()
  // After a long stall, carry on from now rather than racing to catch up
  if (now - due > 250) due = now - TICK * 1000
  while (due <= now) {
    due += TICK * 1000
    for (const [code, lobby] of lobbies) {
      try {
        lobby.step()
      } catch (error) {
        console.error(`Lobby ${code} failed`, error)
        lobbies.delete(code)
        continue
      }
      if (lobby.finished) { lobby.dispose(); lobbies.delete(code) }
    }
  }
}, 4)

http.listen(PORT, () => console.log(`Nope Rope is on http://localhost:${PORT}`))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => {
  for (const client of sockets.clients) client.close(1012)
  http.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 1000).unref()
})
