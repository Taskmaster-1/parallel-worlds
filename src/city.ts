import * as THREE from 'three'
import { CELLS, Kind, P, PEOPLE, PERSON, T, TILE, WIDTH, type World } from './engine'

export const CORAL = new THREE.Color('#ff4a2b')
const HALF = WIDTH / 2
const dummy = new THREE.Object3D()
const color = new THREE.Color()
const hidden = new THREE.Matrix4().makeScale(0, 0, 0)

const PALETTE = {
  home: ['#fff3e0', '#ffd9c2', '#fbe7b8', '#f7c9c0', '#e3efe4', '#d9e6f5'],
  roof: ['#e0694a', '#c9523f', '#e98a5b', '#5f7fa8', '#d9795f'],
  office: ['#f5f7fa', '#dfe9f2', '#c4d8e8', '#fbeee2', '#cfe3e0', '#e9e2f2'],
  clothes: ['#2f5fb3', '#e0a526', '#2f8f83', '#f4f0e6', '#7c4a9e', '#333a52', '#d9698a', '#5a8f3c'],
  skin: ['#8d5a3b', '#c98d62', '#f0c49b', '#5f3b28', '#dba67c'],
  shop: ['#ffc145', '#2fb5a8', '#ff8fa3', '#5b8def', '#9b7bea'],
}
const noise = (i: number, k = 0) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453
  return x - Math.floor(x)
}
const pick = (list: string[], i: number, k = 0) => list[Math.floor(noise(i, k) * list.length)]
export const cellX = (cell: number) => (cell % WIDTH) - HALF + 0.5
export const cellZ = (cell: number) => Math.floor(cell / WIDTH) - HALF + 0.5

export const uniforms = { night: { value: 0 }, time: { value: 0 } }

/** Paints windows on plain boxes, and lights some of them after dark. */
function windowed() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = uniforms.night
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWall; varying vec3 vFace; varying float vSeed; varying float vTall;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vWall = (position + vec3(.5, .5, .5)) * size; vFace = normal; vTall = size.y;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.98, 78.23))) * 43758.54);`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWall; varying vec3 vFace; varying float vSeed; varying float vTall; uniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (abs(vFace.y) < .5) {
          float tall = step(1.2, vTall);
          vec2 w = vec2(abs(vFace.x) > .5 ? vWall.z : vWall.x, vWall.y) / mix(vec2(.24, .28), vec2(.19, .26), tall);
          vec2 id = floor(vec2(w.x, w.y)), f = fract(w), px = fwidth(w);
          float detail = 1. - smoothstep(.55, 1.5, max(px.x, px.y));
          vec2 e = max(px, vec2(.03));
          float across = mix(smoothstep(.24 - e.x, .24 + e.x, f.x) * (1. - smoothstep(.8 - e.x, .8 + e.x, f.x)), 1., tall);
          float up = smoothstep(.34 - e.y, .34 + e.y, f.y) * (1. - smoothstep(.86 - e.y, .86 + e.y, f.y)) * step(.6, w.y);
          float pane = mix(mix(.3, .5, tall), across * up, detail);
          float roll = fract(sin(dot(id, vec2(41.3, 289.1)) + vSeed * 91.7 + vFace.x * 3. + vFace.z * 7.) * 9438.5);
          float on = mix(.1, step(.7, roll), detail);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.3, .42, .55), vec3(.36, .58, .74), tall), pane * .6);
          totalEmissiveRadiance += vec3(1., .5, .1) * pane * on * uNight * .8;
        }`)
  }
  return m
}

/** The river: one smooth surface with slow ripples. */
function river() {
  const m = new THREE.MeshStandardMaterial({ color: '#4fb4d8', roughness: 0.25 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uniforms.time
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt; uniform float uTime;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wave = sin(vAt.y * 2.1 + sin(vAt.x * 3. + uTime * .5) * 1.2 - uTime * .9) * sin(vAt.x * 4.3 + uTime * .3);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .92, 1.), smoothstep(.72, .95, wave) * .28);
        diffuseColor.rgb *= .92 + .08 * smoothstep(2., .4, abs(vAt.x));`)
  }
  return m
}

function gable() {
  const g = new THREE.BufferGeometry()
  const a = [-.5, 0, -.5], b = [.5, 0, -.5], c = [.5, 0, .5], d = [-.5, 0, .5], e = [0, 1, -.5], f = [0, 1, .5]
  g.setAttribute('position', new THREE.Float32BufferAttribute([a, d, f, a, f, e, b, e, f, b, f, c, a, e, b, d, c, f].flat(), 3))
  g.computeVertexNormals()
  return g
}

const box = new THREE.BoxGeometry(1, 1, 1)
const roofShape = gable()
const crown = new THREE.IcosahedronGeometry(1, 1)
const flameShape = new THREE.ConeGeometry(0.5, 1, 6)
const bodyShape = new THREE.CapsuleGeometry(0.12, 0.2, 4, 10)
const headShape = new THREE.SphereGeometry(0.105, 12, 10)
const matte = () => new THREE.MeshStandardMaterial({ roughness: 0.95 })

/** One city on its own slab. Buildings are redrawn only when something about them changes. */
export class CityView {
  readonly group = new THREE.Group()
  readonly bodies: THREE.InstancedMesh
  /** Where each person is this frame, relative to the group. */
  readonly spots = new Float32Array(PEOPLE * 3)
  private roofs: THREE.InstancedMesh
  private plates: THREE.InstancedMesh
  private trees: THREE.InstancedMesh
  private flames: THREE.InstancedMesh
  private smoke: THREE.InstancedMesh
  private folk: THREE.InstancedMesh
  private heads: THREE.InstancedMesh
  private caps: THREE.InstancedMesh
  private pin = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 12).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: CORAL }))
  private seen = new Int32Array(CELLS).fill(-1)
  private other: Int32Array | null = null
  private heights = new Float32Array(CELLS)
  private burning: number[] = []

  constructor(edge: string) {
    const make = (g: THREE.BufferGeometry, m: THREE.Material, n: number, shadows = true) => {
      const mesh = new THREE.InstancedMesh(g, m, n)
      mesh.castShadow = shadows
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, hidden); mesh.setColorAt(i, color.set('#fff')) }
      this.group.add(mesh)
      return mesh
    }
    const slab = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 1, 1.5, WIDTH + 1), new THREE.MeshStandardMaterial({ color: edge, roughness: 0.8 }))
    slab.position.y = -0.95
    slab.receiveShadow = true
    slab.castShadow = true
    this.group.add(slab, this.pin)
    this.pin.visible = false
    const water = new THREE.Mesh(new THREE.BoxGeometry(4, 0.1, WIDTH), river())
    water.position.set(2, -0.2, 0)
    water.receiveShadow = true
    // Dashes down the middle of every stretch of road between two crossings.
    const roads: [number, number, boolean][] = []
    for (let i = 0; i < CELLS; i++) {
      const x = i % WIDTH, y = Math.floor(i / WIDTH), down = x % 5 === 2, along = y % 5 === 2 && (x < 18 || x > 21)
      if (down !== along) roads.push([cellX(i), cellZ(i), down])
    }
    const dashes = make(box, new THREE.MeshStandardMaterial({ color: '#f3f1ec', roughness: 1 }), roads.length, false)
    roads.forEach(([x, z, down], i) => this.put(dashes, i, x, -0.025, z, down ? 0.05 : 0.36, 0.01, down ? 0.36 : 0.05))
    this.group.add(water)
    this.plates = make(box, matte(), CELLS, false)
    this.caps = make(box, matte(), CELLS)
    this.bodies = make(box, windowed(), CELLS)
    this.roofs = make(roofShape, matte(), CELLS)
    this.trees = make(crown, matte(), CELLS * 2)
    this.flames = make(flameShape, new THREE.MeshBasicMaterial({ color: '#ff8a1f' }), 120, false)
    this.smoke = make(crown, new THREE.MeshStandardMaterial({ color: '#59545a', transparent: true, opacity: 0.55 }), 120, false)
    this.folk = make(bodyShape, new THREE.MeshStandardMaterial({ roughness: 0.6, emissive: '#ffffff', emissiveIntensity: 0 }), PEOPLE)
    this.heads = make(headShape, matte(), PEOPLE)
    // Let each person glow in their own colour after dark, or nobody could find them.
    const skin = this.folk.material as THREE.MeshStandardMaterial
    skin.onBeforeCompile = (s) => {
      s.uniforms.uNight = uniforms.night
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (.18 + uNight * .9);')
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
    for (const m of [this.plates, this.caps, this.bodies, this.roofs, this.trees]) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    this.bodies.computeBoundingSphere()
  }

  private drawCell(i: number, kind: number, level: number, changed: boolean) {
    const x = cellX(i), z = cellZ(i), n = noise(i)
    for (const m of [this.caps, this.bodies, this.roofs]) m.setMatrixAt(i, hidden)
    this.trees.setMatrixAt(i * 2, hidden)
    this.trees.setMatrixAt(i * 2 + 1, hidden)
    this.heights[i] = 0.1
    const plate = (c: string, top = 0, size = 1) => this.put(this.plates, i, x, top - 0.1, z, size, 0.2, size, changed ? CORAL : c)
    const body = (w: number, h: number, c: string) => {
      this.put(this.bodies, i, x, h / 2, z, w, h, w, changed ? CORAL : c)
      this.heights[i] = h
    }
    const tree = (k: number, dx: number, dz: number, s: number) =>
      this.put(this.trees, i * 2 + k, x + dx, s * 0.95, z + dz, s, s * 1.25, s, pick(['#4fa564', '#6dbb5c', '#3f9468', '#8cc653', '#f3a65a'], i, k), n * 6)

    switch (kind) {
      case Kind.road: plate('#7d8596', -0.03); break
      case Kind.water: this.plates.setMatrixAt(i, hidden); break
      case Kind.bridge: plate('#f0dfc0', 0.06); break
      case Kind.shutBridge: plate('#f0dfc0', 0.06); this.put(this.bodies, i, x, 0.22, z, 0.12, 0.3, 0.95, CORAL); break
      case Kind.home: {
        plate('#a5d07c')
        const h = 0.3 + level * 0.2
        body(0.68, h, pick(PALETTE.home, i))
        this.put(this.roofs, i, x, h, z, 0.78, 0.32, 0.78, changed ? CORAL : pick(PALETTE.roof, i, 2), n > 0.5 ? 0 : Math.PI / 2)
        this.heights[i] = h + 0.32
        break
      }
      case Kind.office: {
        plate('#e4e1da')
        const h = 0.55 + level * 0.42 + n * 0.9, c = pick(PALETTE.office, i)
        body(0.74, h, c)
        this.put(this.caps, i, x, h + 0.07, z, 0.46, 0.14, 0.46, changed ? CORAL : c)
        this.heights[i] = h + 0.14
        break
      }
      case Kind.shop: {
        plate('#efe3cc')
        const h = 0.38 + level * 0.14
        body(0.74, h, '#f3ead9')
        this.put(this.roofs, i, x, h, z, 0.96, 0.14, 0.96, changed ? CORAL : pick(PALETTE.shop, i))
        this.heights[i] = h + 0.14
        break
      }
      case Kind.shutShop: plate('#d3cdc2'); body(0.74, 0.42, '#a39d97'); break
      case Kind.station: plate('#e4e1da'); body(0.86, 0.9, '#e8463a'); break
      case Kind.park: plate('#8cc76a'); tree(0, -0.2, 0.15, 0.27); tree(1, 0.22, -0.18, 0.21); break
      case Kind.lot: plate('#ecd9ab', -0.01); break
      case Kind.rubble: plate('#38343a'); this.put(this.bodies, i, x + 0.1, 0.07, z - 0.1, 0.42, 0.14, 0.3, '#232026', n * 3); break
      default: plate('#9ccb76'); if (n > 0.35) tree(0, (n - 0.6) * 0.5, noise(i, 5) * 0.4 - 0.2, 0.2 + noise(i, 6) * 0.14)
    }
  }

  /** `part` is how far we are between the last tick and this one, from 0 to 1. */
  drawPeople(w: World, part: number, marks: Int32Array | null, focus: number, distance: number) {
    for (let i = 0; i < PEOPLE; i++) {
      const o = i * PERSON, cell = w.people[o + P.cell], prev = w.people[o + P.prev]
      const x = cellX(prev) + (cellX(cell) - cellX(prev)) * part, z = cellZ(prev) + (cellZ(cell) - cellZ(prev)) * part
      const still = w.people[o + P.inside] === 1 && prev === cell
      const lane = (noise(i, 9) - 0.5) * 0.5, side = (noise(i, 10) - 0.5) * 0.5
      const y = still ? this.heights[cell] + 0.12 : 0.16
      this.spots.set([x + (still ? 0 : lane), y, z + (still ? 0 : side)], i * 3)
      const moved = marks !== null && (marks[i] & 32) !== 0
      const size = i === focus ? 1.8 : moved ? 1.45 : 1
      if (still) { this.folk.setMatrixAt(i, hidden); this.heads.setMatrixAt(i, hidden); continue }
      const ill = w.people[o + P.flu] > 0
      const bob = prev === cell ? 0 : Math.abs(Math.sin((part + i) * Math.PI)) * 0.05
      this.put(this.folk, i, x + lane, y + 0.06 * size + bob, z + side, size, size, size, moved || i === focus ? CORAL : pick(PALETTE.clothes, i, 3))
      this.put(this.heads, i, x + lane, y + 0.35 * size + bob, z + side, size, size, size, ill ? '#a6d13c' : pick(PALETTE.skin, i, 4))
    }
    this.pin.visible = focus >= 0
    if (focus >= 0) {
      const k = THREE.MathUtils.clamp(distance / 230, 0.14, 1.3)
      this.pin.scale.setScalar(k)
      this.pin.position.set(this.spots[focus * 3], this.spots[focus * 3 + 1] + 0.75 + k * (0.9 + Math.sin(uniforms.time.value * 3) * 0.15), this.spots[focus * 3 + 2])
    }
    this.folk.instanceMatrix.needsUpdate = true
    this.folk.instanceColor!.needsUpdate = true
    this.heads.instanceMatrix.needsUpdate = true
    this.heads.instanceColor!.needsUpdate = true
  }

  drawFire(time: number) {
    let n = 0
    for (const cell of this.burning) {
      for (let k = 0; k < 4 && n < 120; k++, n++) {
        const x = cellX(cell) + (noise(cell, k) - 0.5) * 0.6, z = cellZ(cell) + (noise(cell, k + 9) - 0.5) * 0.6
        const s = 0.55 + Math.sin(time * 9 + k * 2.1 + cell) * 0.22
        this.put(this.flames, n, x, this.heights[cell] + s * 0.4, z, 0.45, s, 0.45)
        const rise = (time * 0.5 + k / 4 + noise(cell)) % 1
        this.put(this.smoke, n, x + rise * 1.4, this.heights[cell] + 0.6 + rise * 4, z, 0.2 + rise * 0.6, 0.2 + rise * 0.6, 0.2 + rise * 0.6)
      }
    }
    this.flames.count = this.smoke.count = n
    this.flames.instanceMatrix.needsUpdate = this.smoke.instanceMatrix.needsUpdate = true
  }
}
