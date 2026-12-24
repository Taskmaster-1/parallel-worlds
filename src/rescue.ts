import { C, DAY, Engine, HORIZON } from './engine'

/** A new city every day, the same for everyone: a bad outbreak, and one change to stop it with. */
export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const BAD = 150

export function rescueSeed(engine: Engine, date: string): number {
  const first = Number(date.replaceAll('-', ''))
  let seed = first
  // Skip cities where the flu fizzles out by itself. Most cities have a bad outbreak, so this is quick.
  for (let i = 0; i < 40; i++) {
    seed = 1 + ((first * 7919 + i * 104729) % 999983)
    engine.build(engine.a, seed)
    engine.run(engine.a, HORIZON)
    if (engine.a.clock[C.infected] >= BAD) break
  }
  return seed
}

type Record = { best: number; tries: number }
const key = (date: string) => `parallel-worlds-rescue-${date}`
export function record(date: string): Record {
  try {
    const r = JSON.parse(localStorage.getItem(key(date)) ?? '') as Record
    if (Number.isFinite(r.best) && Number.isFinite(r.tries)) return r
  } catch { /* Nothing saved yet, or storage is blocked. */ }
  return { best: 0, tries: 0 }
}
export function addTry(date: string, saved: number): Record {
  const old = record(date)
  const next = { best: Math.max(old.best, saved), tries: old.tries + 1 }
  try { localStorage.setItem(key(date), JSON.stringify(next)) } catch { /* Play on without saving. */ }
  return next
}
export const prettyDate = (date: string) => new Date(`${date}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
export const validDate = (date: string | null) => (date && /^20\d\d-[01]\d-[0-3]\d$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null)
export const RESCUE_START = DAY + 250
