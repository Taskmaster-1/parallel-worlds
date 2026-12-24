// The bridge to the Blood engine. Layouts here mirror engine/types.blood.
export const WIDTH = 36, CELLS = WIDTH * WIDTH, PEOPLE = 420, DAY = 720
export const HORIZON = DAY * 14
const EVENTS = 4096, DIST = 512 * 512
export const TILE = 10, PERSON = 14, EVENT = 4

export const Kind = { grass: 0, road: 1, water: 2, home: 3, office: 4, shop: 5, park: 6, station: 7, bridge: 8, shutBridge: 9, lot: 10, rubble: 11, shutShop: 12 } as const
export const T = { kind: 0, level: 1, money: 2, fire: 3, help: 4 } as const
export const P = { cell: 0, prev: 1, inside: 2, goal: 3, home: 4, work: 5, shop: 6, friend: 7, flu: 8, mood: 9, wait: 10 } as const
export const C = { tick: 0, events: 2, burned: 3, shut: 4, built: 5, friends: 6, infected: 7, saved: 9 } as const
export const Ev = { fire: 1, spotted: 2, saved: 3, burned: 4, friends: 5, flu: 6, shopShut: 7, shopGrew: 8, built: 9, moved: 10, lostJob: 11, choice: 12 } as const
export const Do = { delay: 1, stayHome: 2, bridge: 3, fire: 4, park: 5 } as const

export type Choice = { kind: number; target: number; amount: number }
export type Difference = { displaced: number; lives: number; places: number }
type Fn = (...args: number[]) => number

export class World {
  readonly clock: Int32Array
  readonly tiles: Int32Array
  readonly people: Int32Array
  readonly events: Int32Array
  constructor(memory: WebAssembly.Memory, readonly at: number[]) {
    this.clock = new Int32Array(memory.buffer, at[0], 10)
    this.tiles = new Int32Array(memory.buffer, at[1], CELLS * TILE)
    this.people = new Int32Array(memory.buffer, at[2], PEOPLE * PERSON)
    this.events = new Int32Array(memory.buffer, at[3], EVENTS * EVENT)
  }
  get tick() { return this.clock[C.tick] }
  save(): Int32Array {
    const s = new Int32Array(10 + this.tiles.length + this.people.length)
    s.set(this.clock); s.set(this.tiles, 10); s.set(this.people, 10 + this.tiles.length)
    return s
  }
  load(s: Int32Array) {
    const people = 10 + this.tiles.length
    this.clock.set(s.subarray(0, 10)); this.tiles.set(s.subarray(10, people)); this.people.set(s.subarray(people))
  }
}

export class Engine {
  readonly a: World
  readonly b: World
  readonly marks: Int32Array
  private out: Int32Array
  private queue: number
  private e: Record<string, Fn> & { memory: WebAssembly.Memory }

  static async open(url: string) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not load the city engine (${response.status}).`)
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
    return new Engine(instance)
  }
  private constructor(instance: WebAssembly.Instance) {
    this.e = instance.exports as typeof this.e
    this.e.__wasm_call_ctors?.()
    const alloc = (n: number) => {
      const p = this.e.blood_alloc(n, 16) >>> 0
      if (!p) throw new Error('The city engine ran out of memory.')
      return p
    }
    const world = () => [40, CELLS * TILE * 4, PEOPLE * PERSON * 4, EVENTS * EVENT * 4, DIST * 2].map(alloc)
    // Allocate everything first: growing the memory would detach the views made below.
    const a = world(), b = world(), marks = alloc(PEOPLE * 4), out = alloc(12)
    this.queue = alloc(CELLS * 4)
    this.a = new World(this.e.memory, a)
    this.b = new World(this.e.memory, b)
    this.marks = new Int32Array(this.e.memory.buffer, marks, PEOPLE)
    this.out = new Int32Array(this.e.memory.buffer, out, 3)
  }
  build(w: World, seed: number) {
    this.e.pw_build(w.at[0], w.at[1], CELLS, w.at[2], PEOPLE, seed)
    this.paths(w)
  }
  paths(w: World) { this.e.pw_paths(w.at[1], CELLS, w.at[4], DIST, this.queue, CELLS) }
  run(w: World, ticks: number) {
    if (ticks > 0) this.e.pw_run(w.at[0], w.at[1], CELLS, w.at[2], PEOPLE, w.at[3], EVENTS, w.at[4], DIST, ticks)
  }
  choose(w: World, c: Choice): boolean {
    const ok = this.e.pw_choose(w.at[0], w.at[1], CELLS, w.at[2], PEOPLE, w.at[3], EVENTS, c.kind, c.target, c.amount) === 1
    if (ok && c.kind === Do.bridge) this.paths(w)
    return ok
  }
  compare(): Difference {
    const { a, b } = this
    this.e.pw_compare(a.at[1], CELLS, a.at[2], PEOPLE, b.at[1], CELLS, b.at[2], PEOPLE, this.marks.byteOffset, PEOPLE, this.out.byteOffset)
    return { displaced: this.out[0], lives: this.out[1], places: this.out[2] }
  }
}
