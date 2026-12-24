import * as THREE from 'three'
import { CELLS, Kind, P, PEOPLE, PERSON, T, TILE, WIDTH, type World } from './engine'

/** The only strong colour in the model. It always means "this turned out differently". */
export const EMBER = new THREE.Color('#ff5a1f')
const HALF = WIDTH / 2
const PARTS = 4 // Boxes that make up one building.
const LEAVES = 9 // Trees in one green cell.
const TRAIL = 9 // Ticks of movement each person leaves behind them.
const SPARKS = 14
const dummy = new THREE.Object3D()
const color = new THREE.Color()
const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
const CLAY = ['#f1efeb', '#e9e7e2', '#e2e0dc', '#efece5']

const noise = (i: number, k = 0) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453
  return x - Math.floor(x)
}
export const cellX = (cell: number) => (cell % WIDTH) - HALF + 0.5
export const cellZ = (cell: number) => Math.floor(cell / WIDTH) - HALF + 0.5
export const uniforms = { night: { value: 0 }, time: { value: 0 }, size: { value: new THREE.Vector2(1, 1) } }

/** Clay walls with a fine grid of windows. The grid coarsens with distance so that lights stay crisp points. */
function walls() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.92 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = uniforms.night
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float lit; varying float vLit; varying vec3 vWall; varying vec3 vFace; varying float vSeed;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vWall = (position + .5) * size; vFace = normal; vLit = lit;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.54);`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vLit; varying vec3 vWall; varying vec3 vFace; varying float vSeed; uniform float uNight;
        float chance(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vSeed * 91.7 + vFace.x * 3. + vFace.z * 7.) * 9438.5); }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vFace.y) < .5) {
          vec2 w = vec2(abs(vFace.x) > .5 ? vWall.z : vWall.x, vWall.y) / vec2(.062, .1);
          vec2 px = fwidth(w);
          float coarse = exp2(ceil(max(0., log2(max(px.x, px.y) * 2.2))));
          vec2 g = w / coarse, id = floor(g), f = fract(g), e = max(px / coarse, vec2(.04));
          vec2 edge = smoothstep(vec2(.16) - e, vec2(.16) + e, f) * (1. - smoothstep(vec2(.84) - e, vec2(.84) + e, f));
          float pane = edge.x * edge.y;
          diffuseColor.rgb *= 1. - pane * .2 / sqrt(coarse);
          float who = chance(id), on = step(1. - vLit, who) * step(0., vWall.y);
          vec3 lamp = mix(vec3(1., .62, .28), vec3(1., .86, .66), chance(id + 17.));
          totalEmissiveRadiance += lamp * pane * on * (.3 + who * .8) * uNight * .8;
        }`)
  }
  return m
}

const box = new THREE.BoxGeometry(1, 1, 1)
const crown = new THREE.IcosahedronGeometry(1, 1)
const figure = new THREE.CapsuleGeometry(0.04, 0.13, 3, 8)
const clay = (c = '#ffffff') => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })

/** The paths people have just walked, as thin fading lines, like a long exposure. */
class Trails {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private past = new Float32Array(PEOPLE * (TRAIL + 1) * 2)
  private last = -1
  constructor() {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3))
    g.setIndex([0, 1, 2, 1, 3, 2])
    for (const [name, n] of [['a', 2], ['b', 2], ['tint', 2]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * TRAIL * n), n).setUsage(THREE.DynamicDrawUsage))
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uNight: uniforms.night, uSize: uniforms.size, uEmber: { value: EMBER } },
      vertexShader: `attribute vec2 a; attribute vec2 b; attribute vec2 tint; uniform vec2 uSize; varying vec2 vTint; varying float vSide;
        void main() {
          vec4 p = projectionMatrix * modelViewMatrix * vec4(a.x, .09, a.y, 1.), q = projectionMatrix * modelViewMatrix * vec4(b.x, .09, b.y, 1.);
          vec2 way = normalize((q.xy / q.w - p.xy / p.w) * uSize + 1e-5);
          gl_Position = mix(p, q, position.x);
          gl_Position.xy += vec2(-way.y, way.x) * position.y * 1.5 / uSize * gl_Position.w * 2.;
          vTint = vec2(tint.x - position.x / ${TRAIL}., tint.y); vSide = position.y;
        }`,
      fragmentShader: `uniform float uNight; uniform vec3 uEmber; varying vec2 vTint; varying float vSide;
        void main() {
          vec3 c = mix(mix(vec3(.13, .15, .19), vec3(1., .74, .42), uNight), uEmber, vTint.y) * (1. + uNight * .8);
          gl_FragColor = vec4(c, vTint.x * vTint.x * (.55 + uNight * .3) * smoothstep(1., .3, abs(vSide)));
        }`,
    }))
    this.mesh.frustumCulled = false
  }
  update(tick: number, spots: Float32Array, moved: (i: number) => boolean) {
    const jump = tick < this.last || tick - this.last > 40, stride = (TRAIL + 1) * 2, { past } = this
    if (tick !== this.last) {
      for (let i = 0; i < PEOPLE; i++) {
        const o = i * stride
        if (!jump) past.copyWithin(o + 2, o, o + stride - 2)
        for (let k = 0; k <= (jump ? TRAIL : 0); k++) { past[o + k * 2] = spots[i * 3]; past[o + k * 2 + 1] = spots[i * 3 + 2] }
      }
      this.last = tick
    }
    const g = this.mesh.geometry
    const a = g.attributes.a.array as Float32Array, b = g.attributes.b.array as Float32Array, tint = g.attributes.tint.array as Float32Array
    let n = 0
    for (let i = 0; i < PEOPLE; i++) {
      const o = i * stride
      let x = spots[i * 3], z = spots[i * 3 + 2]
      for (let k = 0; k < TRAIL; k++) {
        const u = past[o + k * 2], v = past[o + k * 2 + 1]
        // Skip people standing still, and anyone who jumped because the speed is high.
        const step = Math.abs(u - x) + Math.abs(v - z)
        if (step > 0.001 && step < 3) {
          a.set([x, z], n * 2); b.set([u, v], n * 2); tint.set([1 - k / TRAIL, moved(i) ? 1 : 0], n * 2)
          n++
        }
        x = u; z = v
      }
    }
    g.instanceCount = n
    this.mesh.visible = n > 0
    for (const name of ['a', 'b', 'tint']) g.attributes[name].needsUpdate = true
  }
}

/** One city on its own base. Buildings are redrawn only when something about them changes. */
export class CityView {
  readonly group = new THREE.Group()
  readonly bodies: THREE.InstancedMesh
  /** Where each person is this frame, relative to the group. */
  readonly spots = new Float32Array(PEOPLE * 3)
  private lit = new THREE.InstancedBufferAttribute(new Float32Array(CELLS * PARTS), 1)
  private plates: THREE.InstancedMesh
  private trees: THREE.InstancedMesh
  private sparks: THREE.InstancedMesh
  private smoke: THREE.InstancedMesh
  private folk: THREE.InstancedMesh
  private trails = new Trails()
  private needle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: EMBER }))
  private seen = new Int32Array(CELLS).fill(-1)
  private other: Int32Array | null = null
  private heights = new Float32Array(CELLS)
  private burning: number[] = []

  constructor(changed: boolean) {
    const make = (g: THREE.BufferGeometry, m: THREE.Material, n: number, shadows = true) => {
      const mesh = new THREE.InstancedMesh(g, m, n)
      mesh.castShadow = shadows
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, hidden); mesh.setColorAt(i, color.set('#fff')) }
      this.group.add(mesh)
      return mesh
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.6, 0.7, WIDTH + 0.6), clay('#dcdad6'))
    slab.position.y = -0.6
    slab.receiveShadow = slab.castShadow = true
    const water = new THREE.Mesh(new THREE.BoxGeometry(4, 0.1, WIDTH), new THREE.MeshStandardMaterial({ color: '#59656f', roughness: 0.22, metalness: 0.35 }))
    water.position.set(2, -0.2, 0)
    water.receiveShadow = true
    this.group.add(slab, water, this.trails.mesh, this.needle)
    if (changed) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.7, 0.07, WIDTH + 0.7), new THREE.MeshBasicMaterial({ color: EMBER }))
      rim.position.y = -0.93
      this.group.add(rim)
    }
    this.needle.visible = false
    this.plates = make(box, clay(), CELLS, false)
    const shape = box.clone()
    shape.setAttribute('lit', this.lit)
    this.bodies = make(shape, walls(), CELLS * PARTS)
    this.trees = make(crown, clay(), CELLS * LEAVES)
    this.sparks = make(crown, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.3, 0.25) }), 300, false)
    this.smoke = make(crown, new THREE.MeshStandardMaterial({ color: '#6b6a6c', transparent: true, opacity: 0.2, depthWrite: false }), 300, false)
    this.folk = make(figure, new THREE.MeshStandardMaterial({ roughness: 0.8 }), PEOPLE)
    const skin = this.folk.material as THREE.MeshStandardMaterial
    skin.onBeforeCompile = (s) => {
      s.uniforms.uNight = uniforms.night
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(diffuseColor.rgb * .5, max(diffuseColor.rgb, vec3(1., .8, .55) * step(length(diffuseColor.rgb), .4)) * 1.6, uNight);')
    }
  }

  height(cell: number) { return this.heights[cell] }

  private put(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, c?: string | THREE.Color, turn = 0) {
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, turn, 0)
    dummy.scale.set(sx, sy, sz)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    if (c) mesh.setColorAt(i, color.set(c as THREE.ColorRepresentation))
  }

  /** `other` is the city to compare with, so buildings that turned out differently stand out. */
  drawBuildings(w: World, other: World | null) {
    const comparing = other?.tiles ?? null
    const force = comparing !== this.other
    this.other = comparing
    let dirty = false
    this.burning = []
    for (let i = 0; i < CELLS; i++) {
      const o = i * TILE, kind = w.tiles[o + T.kind], level = w.tiles[o + T.level], fire = w.tiles[o + T.fire]
      if (fire > 0) this.burning.push(i)
      const changed = comparing !== null && (comparing[o] !== kind || comparing[o + 1] !== level)
      const key = kind * 64 + level * 2 + (changed ? 1 : 0)
      if (key === this.seen[i] && !force) continue
      this.seen[i] = key
      dirty = true
      this.drawCell(i, kind, level, changed)
    }
    if (!dirty) return
    for (const m of [this.plates, this.bodies, this.trees]) {
      m.instanceMatrix.needsUpdate = true
      m.instanceColor!.needsUpdate = true
    }
    this.lit.needsUpdate = true
    this.bodies.computeBoundingSphere()
  }

  private drawCell(i: number, kind: number, level: number, changed: boolean) {
    const x = cellX(i), z = cellZ(i), n = noise(i)
    for (let k = 0; k < PARTS; k++) this.bodies.setMatrixAt(i * PARTS + k, hidden)
    for (let k = 0; k < LEAVES; k++) this.trees.setMatrixAt(i * LEAVES + k, hidden)
    this.heights[i] = 0.05
    const shade = changed ? EMBER : CLAY[Math.floor(n * CLAY.length)]
    const plate = (c: string, top = 0) => this.put(this.plates, i, x, top - 0.1, z, 1, 0.2, 1, changed ? EMBER : c)
    const mass = (k: number, dx: number, dz: number, w: number, d: number, from: number, h: number, lit: number, c: string | THREE.Color = shade) => {
      this.put(this.bodies, i * PARTS + k, x + dx, from + h / 2, z + dz, w, h, d, c)
      this.lit.setX(i * PARTS + k, lit)
      this.heights[i] = Math.max(this.heights[i], from + h)
    }
    const grove = (count: number, spread: number) => {
      for (let k = 0; k < count; k++) {
        const s = 0.07 + noise(i, k + 40) * 0.07
        this.put(this.trees, i * LEAVES + k, x + (noise(i, k + 20) - 0.5) * spread, s * 1.1, z + (noise(i, k + 30) - 0.5) * spread, s, s * 1.35, s, noise(i, k) > 0.5 ? '#8d978a' : '#a3aa9d')
      }
    }
    switch (kind) {
      case Kind.road: plate('#bcbbb9', -0.05); break
      case Kind.water: this.plates.setMatrixAt(i, hidden); break
      case Kind.bridge: plate('#d6d4d0', 0.03); break
      case Kind.shutBridge: plate('#d6d4d0', 0.03); mass(0, 0, 0, 0.05, 1, 0, 0.16, 0, EMBER); break
      case Kind.home: {
        // A little terrace: four volumes that never quite line up.
        plate('#dddbd6')
        for (let k = 0; k < PARTS; k++) {
          const h = 0.2 + level * 0.09 + noise(i, k + 1) * 0.26
          mass(k, (k % 2 ? 1 : -1) * 0.215, (k < 2 ? 1 : -1) * 0.215, 0.36 + noise(i, k + 5) * 0.06, 0.36 + noise(i, k + 9) * 0.06, 0, h, 0.4)
        }
        break
      }
      case Kind.office: {
        // Towers rise towards the middle of the business side.
        plate('#dddbd6')
        const core = Math.exp(-((x - 9) ** 2 + (z + 1) ** 2) / 75)
        const h = 0.55 + level * 0.2 + n * 0.5 + core * (0.8 + noise(i, 3) ** 2 * 4.6), slim = 0.46 + noise(i, 4) * 0.24
        const dx = (noise(i, 6) - 0.5) * 0.16, dz = (noise(i, 7) - 0.5) * 0.16
        mass(0, 0, 0, 0.88, 0.88, 0, 0.3 + n * 0.15, 0.55)
        mass(1, dx, dz, slim, slim * (0.8 + n * 0.4), 0, h, 0.36)
        if (h > 1.5) {
          mass(2, dx + slim * 0.2, dz - slim * 0.16, slim * 0.75, slim * 0.75, 0, h * (0.55 + n * 0.25), 0.36)
          mass(3, dx, dz, slim * 0.55, slim * 0.5, h, h * 0.09, 0.2)
        }
        break
      }
      case Kind.shop: {
        plate('#dddbd6')
        mass(0, 0, 0, 0.88, 0.84, 0, 0.2, 0.95)
        mass(1, 0.12 - n * 0.24, 0, 0.5, 0.62, 0.2, 0.08 + level * 0.1, 0.5)
        break
      }
      case Kind.shutShop: plate('#cbc9c5'); mass(0, 0, 0, 0.88, 0.84, 0, 0.2, 0, '#b3b1ae'); break
      case Kind.station: plate('#dddbd6'); mass(0, 0, 0, 0.9, 0.9, 0, 0.42, 0.9); mass(1, 0.28, 0.28, 0.2, 0.2, 0, 1.35, 0.6); break
      case Kind.park: plate('#cdd0c6'); grove(LEAVES, 0.86); break
      case Kind.lot: plate('#d2cfc9', -0.02); break
      case Kind.rubble:
        plate('#4a4847')
        for (let k = 0; k < 3; k++) mass(k, noise(i, k) * 0.6 - 0.3, noise(i, k + 4) * 0.6 - 0.3, 0.26, 0.18, 0, 0.05 + noise(i, k + 8) * 0.1, 0, '#2c2a2a')
        break
      default: plate('#d3d5cc'); grove(5, 0.8)
    }
  }

  /** `part` is how far we are between the last tick and this one, from 0 to 1. */
  drawPeople(w: World, part: number, marks: Int32Array | null, focus: number, distance: number) {
    const far = THREE.MathUtils.clamp(distance / 95, 1, 2.3)
    const moved = (i: number) => marks !== null && (marks[i] & 32) !== 0
    for (let i = 0; i < PEOPLE; i++) {
      const o = i * PERSON, cell = w.people[o + P.cell], prev = w.people[o + P.prev]
      const still = w.people[o + P.inside] === 1 && prev === cell
      const lane = still ? 0 : (noise(i, 9) - 0.5) * 0.6, side = still ? 0 : (noise(i, 10) - 0.5) * 0.6
      const x = cellX(prev) + (cellX(cell) - cellX(prev)) * part + lane, z = cellZ(prev) + (cellZ(cell) - cellZ(prev)) * part + side
      const y = still ? this.heights[cell] + 0.05 : 0.06
      this.spots.set([x, y, z], i * 3)
      if (still) { this.folk.setMatrixAt(i, hidden); continue }
      const s = (i === focus ? 1.5 : 1) * far
      const ill = w.people[o + P.flu] > 0
      this.put(this.folk, i, x, y + 0.08 * s, z, s, s, s, moved(i) || i === focus ? EMBER : ill ? '#b9d62e' : '#22252c')
    }
    this.folk.instanceMatrix.needsUpdate = true
    this.folk.instanceColor!.needsUpdate = true
    this.trails.update(w.tick, this.spots, moved)
    // A fine upright line, tall enough to find someone among the towers.
    this.needle.visible = focus >= 0
    if (focus >= 0) {
      const k = THREE.MathUtils.clamp(distance / 230, 0.2, 1)
      this.needle.scale.set(k * 2.2, k * 7, k * 2.2)
      this.needle.position.fromArray(this.spots, focus * 3).y += 0.3
    }
  }

  drawFire(time: number) {
    let n = 0
    for (const cell of this.burning) {
      for (let k = 0; k < SPARKS && n < 300; k++, n++) {
        const rise = (time * (0.5 + noise(k, 2) * 0.6) + noise(cell, k)) % 1
        const x = cellX(cell) + (noise(cell, k + 20) - 0.5) * 0.7, z = cellZ(cell) + (noise(cell, k + 40) - 0.5) * 0.7
        const s = 0.12 * (1 - rise)
        this.put(this.sparks, n, x, this.heights[cell] * 0.6 + rise * 1.1, z, s, s * 1.8, s)
        const puff = 0.12 + rise * 0.5
        this.put(this.smoke, n, x + rise * 1.6, this.heights[cell] + 0.4 + rise * 4.5, z - rise * 0.6, puff, puff, puff)
      }
    }
    this.sparks.count = this.smoke.count = n
    this.sparks.instanceMatrix.needsUpdate = this.smoke.instanceMatrix.needsUpdate = true
  }
  /** Buildings are made of several boxes; this says which cell a box belongs to. */
  static cellOf(instance: number) { return Math.floor(instance / PARTS) }
}
