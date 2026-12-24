import { C, Engine, HORIZON, PEOPLE } from './engine'

export type Task = { url: string; now: Int32Array; end: Int32Array; kind: number; part: number; parts: number }
export type Result = { person: number; lives: number; places: number; infected: number }

onmessage = async ({ data }: MessageEvent<Task>) => {
  const engine = await Engine.open(data.url)
  const { a, b } = engine
  a.load(data.end)
  b.load(data.now)
  engine.paths(b)
  for (let person = data.part; person < PEOPLE; person += data.parts) {
    b.load(data.now)
    engine.choose(b, { kind: data.kind, target: person, amount: 5 })
    engine.run(b, HORIZON - b.tick)
    const { lives, places } = engine.compare()
    postMessage({ person, lives, places, infected: b.clock[C.infected] } satisfies Result)
  }
}
