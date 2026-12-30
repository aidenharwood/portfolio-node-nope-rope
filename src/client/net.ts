import type { ClientMessage, ServerMessage } from '../shared/protocol.ts'

/** The connection to the game server. Addresses are relative because the portal serves the game in a folder. */
export class Net {
  onMessage: (m: ServerMessage) => void = () => {}
  onVoice: (from: number, level: number, packet: Uint8Array) => void = () => {}
  onClose: () => void = () => {}
  private socket: WebSocket | null = null

  async open(): Promise<void> {
    if (this.socket?.readyState === WebSocket.OPEN) return
    const url = new URL('ws', document.baseURI)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve()
      socket.onerror = () => reject(new Error('The game server isn’t answering. Try again in a minute.'))
    })
    this.socket = socket
    socket.onmessage = ({ data }) => {
      if (typeof data === 'string') { this.onMessage(JSON.parse(data)); return }
      const bytes = new Uint8Array(data as ArrayBuffer)
      this.onVoice(bytes[0]!, bytes[1]! / 255, bytes.subarray(2))
    }
    socket.onclose = () => { this.socket = null; this.onClose() }
  }

  send(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  sendVoice(packet: Uint8Array<ArrayBuffer>) {
    if (this.socket?.readyState === WebSocket.OPEN && this.socket.bufferedAmount < 20000) this.socket.send(packet)
  }
}
