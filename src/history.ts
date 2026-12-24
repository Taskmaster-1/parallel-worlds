import { C, DAY, Engine, EVENT, HORIZON, P, PEOPLE, PERSON, World, type Choice, type Difference } from './engine'

const STEP = 90
type Snap = { tick: number; data: Int32Array }

/** Both futures, already lived to the end, so any moment is one short replay away. */
export class History {
  fork = -1
  choice: Choice | null = null
  series: { tick: number; diff: Difference }[] = []
  private snapsA: Snap[] = []
  private snapsB: Snap[] = []

  constructor(readonly engine: Engine, readonly seed: number) {
    const { a } = engine
    engine.build(a, seed)
    this.snapsA = this.live(a)
  }
  private live(w: World, each?: (tick: number) => void): Snap[] {
    const snaps = [{ tick: w.tick, data: w.save() }]
    while (w.tick < HORIZON) {
      this.engine.run(w, STEP - (w.tick % STEP))
      snaps.push({ tick: w.tick, data: w.save() })
      each?.(w.tick)
    }
    return snaps
  }
  private static seek(engine: Engine, w: World, snaps: Snap[], tick: number) {
    // Playing forwards only needs the next few steps.
    if (w.tick > tick || tick - w.tick > STEP) {
      let i = snaps.length - 1
      while (i > 0 && snaps[i].tick > tick) i--
      w.load(snaps[i].data)
    }
    engine.run(w, tick - w.tick)
  }
  seek(tick: number) {
    History.seek(this.engine, this.engine.a, this.snapsA, tick)
    if (this.split(tick)) History.seek(this.engine, this.engine.b, this.snapsB, tick)
  }
  split(tick: number) { return this.fork >= 0 && tick >= this.fork }

  /** Changes one thing at `tick`. Returns false if that choice makes no sense there. */
  change(tick: number, choice: Choice): boolean {
    const { engine } = this, { a, b } = engine
    this.seekOriginal(tick)
    b.load(a.save())
    b.events.set(a.events)
    engine.paths(b)
    if (!engine.choose(b, choice)) return false
    this.fork = tick
    this.choice = choice
    this.series = [{ tick, diff: { displaced: 0, lives: 0, places: 0 } }]
    this.snapsB = this.live(b, (t) => {
      a.load(this.snapsA[t / STEP].data)
      this.series.push({ tick: t, diff: engine.compare() })
    })
    this.seek(tick)
    return true
  }
  /** True once nothing differs between the worlds, now or later. */
  healedBy(tick: number) {
    const last = this.series.findLastIndex(({ diff }) => diff.lives + diff.places + diff.displaced > 0)
    const end = this.series[last + 1]?.tick ?? HORIZON
    return last < this.series.length - 1 && tick >= Math.max(end, this.fork + 90)
  }
  /** The final count of one statistic in both worlds. */
  ending(stat: number) {
    const last = (snaps: Snap[]) => snaps[snaps.length - 1]?.data[stat] ?? 0
    return { original: last(this.snapsA), changed: last(this.snapsB) }
  }
  undo() {
    this.fork = -1
    this.choice = null
    this.series = []
    this.snapsB = []
  }
  private seekOriginal(tick: number) { History.seek(this.engine, this.engine.a, this.snapsA, tick) }

  /** The next moment when plenty of people are out, because a delay only matters to someone on the move. */
  nextBusy(tick: number) {
    const { a } = this.engine
    for (let t = tick; t < Math.min(HORIZON, tick + DAY * 3); t += 10) {
      this.seekOriginal(t)
      let out = 0
      for (let i = 0; i < PEOPLE; i++) out += 1 - a.people[i * PERSON + P.inside]
      if (out >= 45) return t
    }
    return tick
  }
  /** What the butterfly search needs: this moment, and how the original story ends. */
  moment(tick: number) {
    this.seekOriginal(tick)
    return { now: this.engine.a.save(), end: this.snapsA[this.snapsA.length - 1].data }
  }
  static eventsUntil(w: World): number[][] {
    const out: number[][] = []
    for (let i = 0; i < w.clock[C.events]; i++) out.push(Array.from(w.events.subarray(i * EVENT, (i + 1) * EVENT)))
    return out
  }
}
