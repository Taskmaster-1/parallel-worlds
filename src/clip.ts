import { HORIZON } from './engine'

const TYPES = ['video/mp4;codecs=avc1.4d0028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
export const canRecord = () => typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && TYPES.some((t) => MediaRecorder.isTypeSupported(t))

const HOLD = 1.6, RUN = 9, END = 2.2
export const LENGTH = HOLD + RUN + END

/** Where the story is, `t` seconds into the clip. Lingers on the split, then races to the end. */
export function clipTime(t: number, fork: number) {
  const k = Math.min(1, Math.max(0, (t - HOLD) / RUN))
  return fork + (HORIZON - fork) * k ** 1.6
}

export type Caption = { title: string; when: string; count: string; label: string }

/** Copies each finished frame onto a video-sized canvas, with the words drawn over it. */
export class Clip {
  private canvas = document.createElement('canvas')
  private draw: CanvasRenderingContext2D
  private recorder: MediaRecorder
  private parts: Blob[] = []
  private type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))!

  constructor(private source: HTMLCanvasElement) {
    const tall = innerHeight > innerWidth
    this.canvas.width = tall ? 1080 : 1920
    this.canvas.height = tall ? 1920 : 1080
    this.draw = this.canvas.getContext('2d')!
    this.recorder = new MediaRecorder(this.canvas.captureStream(60), { mimeType: this.type, videoBitsPerSecond: 5_000_000 })
    this.recorder.ondataavailable = (e) => { if (e.data.size) this.parts.push(e.data) }
  }
  start() { this.recorder.start(500) }
  frame(c: Caption) {
    const { draw: g, canvas, source } = this, w = canvas.width, h = canvas.height
    const scale = Math.max(w / source.width, h / source.height)
    const sw = w / scale, sh = h / scale
    g.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, w, h)
    const font = (size: number, weight = 700) => { g.font = `${weight} ${size}px 'Familjen Grotesk Variable', system-ui, sans-serif` }
    const m = 64
    g.textBaseline = 'alphabetic'
    // Words sit on paper, because the sky behind them runs from midnight to noon.
    const card = (x: number, y: number, width: number, height: number) => { g.fillStyle = '#fbf6ea'; g.beginPath(); g.roundRect(x, y, width, height, 24); g.fill() }
    font(46)
    const lines = this.wrap(c.title, w - m * 2 - 72)
    const wide = Math.max(...lines.map((l) => g.measureText(l).width))
    card(m, m, wide + 72, lines.length * 60 + 104)
    g.fillStyle = '#26283a'
    lines.forEach((l, i) => g.fillText(l, m + 36, m + 74 + i * 60))
    font(32, 500); g.fillStyle = '#666474'
    g.fillText(c.when, m + 36, m + 74 + lines.length * 60 - 4)
    font(150); const number = g.measureText(c.count).width
    font(46); const label = g.measureText(c.label).width
    card(m, h - m - 176, number + label + 96, 176)
    // Where to play it, unless there is no room beside the count.
    font(32); const address = `${location.host}${location.pathname}`.replace(/\/$/, ''), room = g.measureText(address).width + 56
    if (room + number + label + 96 + m * 3 < w) { card(w - m - room, h - m - 76, room, 76); g.fillStyle = '#26283a'; g.fillText(address, w - m - room + 28, h - m - 27) }
    font(150); g.fillStyle = '#c42c10'; g.fillText(c.count, m + 36, h - m - 40)
    font(46); g.fillStyle = '#26283a'; g.fillText(c.label, m + 60 + number, h - m - 40)
  }
  private wrap(text: string, max: number) {
    const lines = ['']
    for (const word of text.split(' ')) {
      const next = `${lines[lines.length - 1]} ${word}`.trim()
      if (this.draw.measureText(next).width > max) lines.push(word); else lines[lines.length - 1] = next
    }
    return lines
  }
  finish(): Promise<File> {
    return new Promise((resolve, reject) => {
      this.recorder.onerror = () => reject(new Error('The browser stopped recording.'))
      this.recorder.onstop = () => {
        const type = this.type.split(';')[0]
        if (!this.parts.length) reject(new Error('The recording came out empty.'))
        else resolve(new File(this.parts, `parallel-worlds.${type.endsWith('mp4') ? 'mp4' : 'webm'}`, { type }))
      }
      this.recorder.stop()
    })
  }
  cancel() { if (this.recorder.state !== 'inactive') this.recorder.stop() }
}
