/** Teaches the game by playing it: one thing is lit, and the tour moves on once you have clicked it. */
export type Spot = { x: number; y: number; r: number }
export type Step = {
  text: string | (() => string)
  /** The control to light up. Everything else is switched off until the step is done. */
  target?: string
  /** Something in the city to light up, which can be clicked. */
  spot?: () => Spot
  onSpot?: () => void
  /** Leave the picture bright, for steps where you watch. */
  watch?: boolean
  button?: string
  onButton?: () => void
  enter?: () => void
  done?: () => boolean
}

const SEEN = 'parallel-worlds:tour'
export const tourSeen = () => { try { return localStorage.getItem(SEEN) !== null } catch { return true } }

export class Tour {
  private at = -1
  private ring = document.createElement('button')
  private card = document.createElement('section')
  private lit: Element | null = null
  constructor(private steps: Step[], private finished: (skipped: boolean) => void) {
    this.ring.id = 'ring'
    this.card.id = 'coach'
    this.card.innerHTML = '<small></small><p aria-live="polite"></p><div><button data-do="next"></button><button data-do="skip">Skip tour</button></div>'
    this.ring.onclick = () => this.step?.onSpot?.()
    this.card.onclick = (e) => {
      const what = (e.target as HTMLElement).dataset.do
      if (what === 'skip') this.end(true)
      if (what === 'next') { if (this.step?.onButton) this.step.onButton(); else this.next() }
    }
    document.body.append(this.ring, this.card)
    document.body.classList.add('touring')
    document.addEventListener('click', this.guard, true)
    try { localStorage.setItem(SEEN, '1') } catch { /* Private windows may refuse; the tour just shows again. */ }
    this.next()
  }
  private get step(): Step | undefined { return this.steps[this.at] }
  /** The keyboard can still reach buttons that the mouse cannot. */
  private guard = (e: Event) => {
    const at = e.target as Element
    if (this.ring.contains(at) || this.card.contains(at) || this.lit?.contains(at)) return
    e.preventDefault()
    e.stopPropagation()
  }
  private next() {
    this.at++
    const { step } = this
    if (!step) return this.end(false)
    step.enter?.()
    this.light(null)
    this.card.querySelector('small')!.textContent = `${this.at + 1} of ${this.steps.length}`
    const button = this.card.querySelector<HTMLElement>('[data-do=next]')!
    button.hidden = !step.button
    button.textContent = step.button ?? ''
    this.card.querySelector<HTMLElement>('[data-do=skip]')!.hidden = this.at === this.steps.length - 1
    this.ring.classList.toggle('watch', !!step.watch)
    this.ring.style.pointerEvents = step.onSpot ? 'auto' : 'none'
    this.ring.tabIndex = step.onSpot ? 0 : -1
    this.ring.setAttribute('aria-label', step.onSpot ? 'Click this person' : '')
  }
  private light(e: Element | null) {
    if (e === this.lit) return
    this.lit?.classList.remove('lit')
    this.lit = e
    e?.classList.add('lit')
    e?.scrollIntoView({ block: 'center' })
  }
  end(skipped: boolean) {
    this.light(null)
    document.removeEventListener('click', this.guard, true)
    this.ring.remove()
    this.card.remove()
    document.body.classList.remove('touring')
    this.finished(skipped)
  }
  /** Runs every frame, because the city moves and the panel redraws itself. */
  frame() {
    if (this.step?.done?.()) this.next()
    const { step } = this
    if (!step || !this.card.isConnected) return
    const text = typeof step.text === 'string' ? step.text : step.text(), p = this.card.querySelector('p')!
    if (p.textContent !== text) p.textContent = text
    if (step.target) this.light(document.querySelector(step.target))
    let box = { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }
    if (step.spot) { const s = step.spot(); box = { left: s.x - s.r, top: s.y - s.r, width: s.r * 2, height: s.r * 2 } }
    else if (this.lit) { const r = this.lit.getBoundingClientRect(); box = { left: r.left - 6, top: r.top - 4, width: r.width + 12, height: r.height + 8 } }
    this.ring.hidden = !step.spot && !this.lit
    this.ring.classList.toggle('round', !!step.spot)
    Object.assign(this.ring.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` })
    // Beside the lit thing if there is room, otherwise below or above it.
    const { offsetWidth: w, offsetHeight: h } = this.card, gap = 16
    const right = box.left + box.width + gap, below = box.top + box.height + gap
    let x = right, y = box.top + box.height / 2 - h / 2
    if (right + w > innerWidth - 12) {
      x = box.left + box.width / 2 - w / 2
      y = below + h < innerHeight - 12 ? below : box.top - gap - h
    }
    this.card.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, x))}px`
    this.card.style.top = `${Math.max(12, Math.min(innerHeight - h - 12, y))}px`
  }
}
