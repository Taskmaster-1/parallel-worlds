import { DAY, Do, Ev, Kind, P, PERSON, T, TILE, WIDTH, type Choice, type World } from './engine'

const FIRST = 'Mira Tomas Ada Kofi Lena Ravi Noor Felix Yuki Omar Ines Bram Zadie Hugo Priya Emeka Sofia Anton Leila Marcus Wren Dmitri Amara Jonas Keiko Rafael Tilda Samir Greta Diego Nia Oskar Farah Pavel Juno Idris Clara Mateo Suki Elias Rosa Viktor Hana Caleb Maya Stellan Aisha Bruno Freya Kwame Ivy Arjun Petra Luca Zofia Theo Anika Cyrus Odette Milo'.split(' ')
const LAST = 'Okafor Lindqvist Marsh Banerjee Castellan Novak Achebe Whitlock Tanaka Farouk Delgado Hartmann Osei Pellegrino Quill Sato Rahman Vance Kowalski Abara Finch Moreau Iyer Thorne Baptiste Eriksen Haddad Winslow Zhou Carver Mbeki Solberg Reyes Ashdown Petrov Lark Nakamura Dunmore Ferreira Oyelaran'.split(' ')
const STREETS = ['Alder', 'Birch', 'Canal', 'Dockside', 'Elm', 'Foundry', 'Garden', 'Harbour']
const SHOPS = ['bakery', 'bookshop', 'noodle bar', 'florist', 'record shop', 'café', 'hardware shop', 'tailor', 'grocer', 'toy shop']
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export const nameOf = (i: number) => `${FIRST[(i * 7) % FIRST.length]} ${LAST[(i * 11 + Math.floor(i / 60)) % LAST.length]}`
export const clockOf = (tick: number) => {
  const minutes = (tick % DAY) * 2
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
export const dayOf = (tick: number) => `${DAYS[Math.floor(tick / DAY) % 7]}, week ${Math.floor(tick / DAY / 7) + 1}`

const NOUN: Record<number, string> = {
  [Kind.home]: 'house', [Kind.office]: 'office', [Kind.park]: 'park', [Kind.station]: 'fire station', [Kind.lot]: 'empty lot', [Kind.rubble]: 'burned-out lot',
}
export function placeOf(cell: number, kind: number) {
  const y = Math.floor(cell / WIDTH), x = cell % WIDTH
  const noun = kind === Kind.shop || kind === Kind.shutShop ? SHOPS[(cell * 7) % SHOPS.length] : NOUN[kind] ?? 'building'
  return `the ${noun} at ${x + 1} ${STREETS[Math.min(7, Math.floor(y / 5))]} Street`
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

/** What a building was before anything happened to it, so that a burned shop is still "the bakery". */
export function firstKinds(w: World) {
  const kinds = new Int32Array(w.tiles.length / TILE)
  for (let i = 0; i < kinds.length; i++) kinds[i] = w.tiles[i * TILE + T.kind]
  return kinds
}

export function describeEvent([, kind, a, b]: number[], kinds: Int32Array): string | null {
  switch (kind) {
    case Ev.fire: return `${cap(placeOf(a, kinds[a]))} caught fire.`
    case Ev.spotted: return b >= 0 ? `${nameOf(b)} spotted the fire at ${placeOf(a, kinds[a]).slice(4)}.` : null
    case Ev.saved: return `Fire crews saved ${placeOf(a, kinds[a])}.`
    case Ev.burned: return `${cap(placeOf(a, b))} burned down.`
    case Ev.friends: return `${nameOf(a)} and ${nameOf(b)} became best friends.`
    case Ev.shopShut: return `${cap(placeOf(a, Kind.shop))} went out of business.`
    case Ev.shopGrew: return `${cap(placeOf(a, Kind.shop))} did well and expanded.`
    case Ev.built: return `A new ${placeOf(a, b).slice(4)} opened.`
    case Ev.moved: return `${nameOf(a)} lost their home.`
    default: return null
  }
}

export type Twist = { tick: number; text: string; changed: boolean }
const key = (e: number[]) => (e[1] === Ev.friends ? `${e[1]}:${e[2]}:${e[3]}` : `${e[1]}:${e[2]}`)

/** Things that happened in only one of the two worlds, newest first. */
export function twists(a: number[][], b: number[][], fork: number, kinds: Int32Array): Twist[] {
  const count = (list: number[][]) => {
    const m = new Map<string, number>()
    for (const e of list) if (e[0] >= fork) m.set(key(e), (m.get(key(e)) ?? 0) + 1)
    return m
  }
  const inA = count(a), inB = count(b), out: Twist[] = []
  const collect = (list: number[][], other: Map<string, number>, changed: boolean) => {
    for (const e of list) {
      if (e[0] < fork || other.has(key(e))) continue
      const text = describeEvent(e, kinds)
      if (text) out.push({ tick: e[0], text, changed })
    }
  }
  collect(a, inB, false)
  collect(b, inA, true)
  return out.sort((x, y) => y.tick - x.tick)
}

export function describeChoice(c: Choice, kinds: Int32Array): string {
  switch (c.kind) {
    case Do.delay: return `${nameOf(c.target)} was held up for ten minutes.`
    case Do.stayHome: return `${nameOf(c.target)} stayed at home for a day.`
    case Do.bridge: return `The ${STREETS[Math.floor(Math.floor(c.target / WIDTH) / 5)]} Street bridge was shut.`
    case Do.fire: return `A fire started at ${placeOf(c.target, kinds[c.target])}.`
    default: return `A park was planted at ${placeOf(c.target, Kind.lot).replace('the empty lot at ', '')}.`
  }
}

export function describePerson(w: World, i: number): string {
  const p = w.people.subarray(i * PERSON, (i + 1) * PERSON)
  const ill = p[P.flu] > 0 ? ' They have the flu.' : ''
  const goal = p[P.goal]
  if (p[P.inside] === 1 && goal < 0) {
    if (p[P.cell] === p[P.home]) return `At home.${ill}`
    if (p[P.cell] === p[P.work]) return `At work.${ill}`
    return `At ${placeOf(p[P.cell], w.tiles[p[P.cell] * TILE])}.${ill}`
  }
  if (goal === p[P.home]) return `Walking home.${ill}`
  if (goal === p[P.work]) return `On the way to work.${ill}`
  return `Heading to ${placeOf(goal, w.tiles[goal * TILE])}.${ill}`
}

/** Who passed the flu to whom, from the first case to this person. */
export function fluChain(events: number[][], person: number): number[] {
  const from = new Map<number, number>()
  for (const [, kind, a, b] of events) if (kind === Ev.flu) from.set(a, b)
  const chain = [person]
  for (let next = from.get(person); next !== undefined && chain.length < 420; next = from.get(next)) chain.unshift(next)
  return chain
}

const MOODS = ['Miserable', 'Low', 'Fine', 'Happy', 'Delighted']
/** One life, as label and value pairs in a fixed order. */
export function lifeOf(w: World, i: number): [string, string][] {
  const p = w.people.subarray(i * PERSON, (i + 1) * PERSON)
  const short = (cell: number) => cap(placeOf(cell, w.tiles[cell * TILE]).slice(4).replace(' Street', ' St'))
  return [
    ['Home', short(p[P.home])],
    ['Job', short(p[P.work])],
    ['Best friend', p[P.friend] < 0 ? 'Nobody yet' : nameOf(p[P.friend])],
    ['Favourite shop', short(p[P.shop])],
    ['Flu', p[P.flu] === 0 ? 'Never' : p[P.flu] > 0 ? 'Has it now' : 'Recovered'],
    ['Mood', MOODS[Math.min(4, Math.max(0, Math.floor((p[P.mood] - 20) / 14)))]],
  ]
}
