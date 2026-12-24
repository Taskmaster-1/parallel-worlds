// Runs the built engine the way the page does, and checks the promises the page depends on.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const CELLS = 1296, PEOPLE = 420, EVENTS = 4096, DIST = 512 * 512, DAY = 720
const module = new WebAssembly.Module(readFileSync(new URL('../public/world.wasm', import.meta.url)))
assert.deepEqual(WebAssembly.Module.imports(module), [], 'the engine must not need anything from the host')
const e = new WebAssembly.Instance(module, {}).exports
e.__wasm_call_ctors?.()

const parts = [40, CELLS * 40, PEOPLE * 56, EVENTS * 16, DIST * 2]
const world = () => parts.map((n) => e.blood_alloc(n, 16) >>> 0)
const queue = e.blood_alloc(CELLS * 4, 16) >>> 0
const marks = e.blood_alloc(PEOPLE * 4, 16) >>> 0
const out = e.blood_alloc(12, 16) >>> 0
const paths = ([, t, , , d]) => e.pw_paths(t, CELLS, d, DIST, queue, CELLS)
const run = ([c, t, p, ev, d], n) => e.pw_run(c, t, CELLS, p, PEOPLE, ev, EVENTS, d, DIST, n)
const copy = (a, b) => parts.forEach((n, i) => new Uint8Array(e.memory.buffer).copyWithin(b[i], a[i], a[i] + n))
const lives = (a, b) => {
  e.pw_compare(a[1], CELLS, a[2], PEOPLE, b[1], CELLS, b[2], PEOPLE, marks, PEOPLE, out)
  return new Int32Array(e.memory.buffer, out, 3)[1]
}

const start = world(), a = world(), b = world()
e.pw_build(start[0], start[1], CELLS, start[2], PEOPLE, 1)
paths(start)
run(start, DAY + 260)
copy(start, a)
run(a, DAY * 9)
copy(start, b)
run(b, DAY * 9)
assert.equal(lives(a, b), 0, 'the same city must have the same future')

let changed = 0
for (let person = 0; person < 60; person++) {
  copy(start, b)
  assert.equal(e.pw_choose(b[0], b[1], CELLS, b[2], PEOPLE, b[3], EVENTS, 1, person, 5), 1)
  run(b, DAY * 9)
  if (lives(a, b) > 0) changed++
}
assert.ok(changed > 0 && changed < 60, `some delays should matter and some should not, got ${changed} of 60`)
console.log(`ok: ${changed} of 60 ten-minute delays changed someone's life`)
