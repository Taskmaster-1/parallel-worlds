import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { CityView, EMBER, cellX, cellZ, uniforms } from './city'
import { ShadePass } from './shade'
import { CELLS, DAY, P, PEOPLE, PERSON, WIDTH, type World } from './engine'

const SEGMENTS = 22
const GAP = WIDTH * Math.SQRT2 + 3
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches

type Light = { at: number; high: string; low: string; sun: string; power: number; fill: number; night: number }
const HOURS: Light[] = [
  { at: 0, high: '#050609', low: '#12151d', sun: '#8fa3cc', power: 0.42, fill: 0.2, night: 1 },
  { at: 5, high: '#0a0c12', low: '#1f232e', sun: '#9fb0d6', power: 0.45, fill: 0.26, night: 0.95 },
  { at: 7, high: '#8f97a5', low: '#d9c7bb', sun: '#ffd9ba', power: 2.2, fill: 0.95, night: 0.12 },
  { at: 9.5, high: '#b9bfc8', low: '#e4e2de', sun: '#fff3e2', power: 3.3, fill: 1.2, night: 0 },
  { at: 16, high: '#b6bcc6', low: '#e6e2dc', sun: '#fff0da', power: 3.3, fill: 1.15, night: 0 },
  { at: 18.5, high: '#6d7180', low: '#cfa690', sun: '#ffc096', power: 2.0, fill: 0.75, night: 0.35 },
  { at: 20, high: '#15171f', low: '#4a4350', sun: '#a9a8c8', power: 0.6, fill: 0.34, night: 0.92 },
  { at: 21.5, high: '#07080c', low: '#181b25', sun: '#93a5cc', power: 0.42, fill: 0.22, night: 1 },
  { at: 24, high: '#050609', low: '#12151d', sun: '#8fa3cc', power: 0.42, fill: 0.2, night: 1 },
]
/** The camera looks along the diagonal, so each city is a diamond and two of them sit side by side. */
const DIAGONAL = Math.SQRT1_2
const VIEW = { theta: Math.PI / 4, phi: 1.05 }

export class Stage {
  readonly original = new CityView(false)
  readonly changed = new CityView(true)
  /** Four colours from the bottom of the sky to the top, blended by the graphics card so there are no bands. */
  private sky = new THREE.DataTexture(new Uint16Array(16), 1, 4, THREE.RGBAFormat, THREE.HalfFloatType)
  private skyDrawn = -1
  private overlay = new THREE.Scene()
  private composer: EffectComposer
  private shade: ShadePass
  private bloom: UnrealBloomPass
  private slow = 0
  private plain = false
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(15, 1, 5, 1400)
  private controls: OrbitControls
  private sun = new THREE.DirectionalLight('#fff', 3)
  private fill = new THREE.HemisphereLight('#fff', '#a9a6a2', 1.4)
  private threads: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private size = new THREE.Vector2(1, 1)
  private swing = 0
  private following: { person: number; changed: boolean } | null = null
  private returning = false
  private bare = false
  private near = 0
  private wasSplit = false
  private apart = 0
  private wide = true
  private ray = new THREE.Raycaster()
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private zoom = 0
  private free = { w: 1, h: 1 }

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.3
    this.sky.minFilter = this.sky.magFilter = THREE.LinearFilter
    this.scene.background = this.sky
    // Something for the model to stand on: only its shadow shows.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#15171c', opacity: 0.24 }))
    floor.position.y = -1
    floor.receiveShadow = true
    this.scene.add(floor)
    this.scene.add(this.fill, this.sun, this.sun.target, this.original.group, this.changed.group)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(4096, 4096)
    this.sun.shadow.bias = -0.0006
    this.sun.shadow.normalBias = 0.03
    const s = this.sun.shadow.camera
    s.left = s.bottom = -62; s.right = s.top = 62; s.near = 1; s.far = 260

    // One flat strip, drawn once per thread. The shader bends it into an arc and keeps its width in pixels.
    const strip = new THREE.InstancedBufferGeometry()
    const shape: number[] = [], faces: number[] = []
    for (let k = 0; k <= SEGMENTS; k++) {
      shape.push(k / SEGMENTS, -1, 0, k / SEGMENTS, 1, 0)
      if (k) { const v = k * 2; faces.push(v - 2, v - 1, v, v - 1, v + 1, v) }
    }
    strip.setAttribute('position', new THREE.Float32BufferAttribute(shape, 3))
    strip.setIndex(faces)
    for (const [name, size] of [['from', 3], ['to', 3], ['look', 3]] as const) {
      strip.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(PEOPLE * size), size).setUsage(THREE.DynamicDrawUsage))
    }
    this.threads = new THREE.Mesh(strip, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: uniforms.time, uColor: { value: EMBER }, uNight: uniforms.night, uCrowd: { value: 1 }, uSize: { value: this.size } },
      vertexShader: `attribute vec3 from; attribute vec3 to; attribute vec3 look; uniform vec2 uSize;
        varying float vT; varying float vSide; varying vec3 vLook;
        vec4 arc(float t) { vec3 p = mix(from, to, t); p.y += sin(t * 3.14159) * look.y; return projectionMatrix * viewMatrix * vec4(p, 1.); }
        void main() {
          vT = position.x; vSide = position.y; vLook = look;
          vec4 here = arc(vT), next = arc(vT + .02);
          vec2 way = normalize((next.xy / next.w - here.xy / here.w) * uSize + 1e-5);
          here.xy += vec2(-way.y, way.x) * position.y * mix(.55, .95, look.z) * clamp(uSize.x / 1000., .45, 1.) / uSize * here.w * 2.;
          gl_Position = here;
        }`,
      fragmentShader: `uniform float uTime; uniform float uNight; uniform vec3 uColor; uniform float uCrowd; varying float vT; varying float vSide; varying vec3 vLook;
        void main() {
          float soft = 1. - abs(vSide); soft = mix(soft, smoothstep(0., .5, soft), .6);
          float p = fract(vT - uTime * (.12 + vLook.z * .14) - vLook.x * .618);
          float spark = smoothstep(.8, 1., p) * vLook.z;
          vec3 c = mix(uColor, vec3(1., .9, .78), spark * .9) * (1. + uNight * .9);
          gl_FragColor = vec4(c, soft * smoothstep(0., .08, vT) * smoothstep(1., .92, vT) * (mix(.22, .75, vLook.z) * uCrowd + spark * .5));
        }`,
    }))
    this.threads.frustumCulled = false
    // Drawn after the shading passes, which would not understand the bent geometry.
    this.overlay.add(this.threads)

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) }))
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.shade = new ShadePass(this.camera)
    this.composer.addPass(this.shade)
    const lines = new RenderPass(this.overlay, this.camera)
    lines.clear = false
    lines.clearDepth = true
    this.composer.addPass(lines)
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0, 0.4, 0.8)
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.enablePan = false
    this.controls.maxPolarAngle = 1.35
    this.controls.minPolarAngle = 0.25
    this.controls.addEventListener('start', () => { this.swing = 0 })
    this.camera.position.setFromSphericalCoords(200, VIEW.phi, VIEW.theta)
    this.resize()
    addEventListener('resize', () => this.resize())
  }

  private resize() {
    const w = innerWidth, h = innerHeight
    this.renderer.setSize(w, h, false)
    this.size.set(w, h)
    uniforms.size.value.set(w, h)
    // Small screens and slow machines get the same city without the costly soft shading.
    this.plain ||= w <= 720
    this.shade.enabled = !this.plain
    this.composer.setPixelRatio(this.renderer.getPixelRatio())
    this.composer.setSize(w, h)
    this.camera.aspect = w / h
    this.wide = w > h
    // Centre the city in the space the panel and the timeline leave free.
    const left = w > 720 && !this.bare ? 330 : 0, bottom = this.bare ? h * 0.04 : w > 720 ? 92 : 114, top = this.bare ? h * 0.14 : w > 720 ? 0 : h * 0.4
    this.free = { w: w - left, h: h - bottom - top }
    this.camera.setViewOffset(w, h, -left / 2, (bottom - top) / 2, w, h)
    this.camera.updateProjectionMatrix()
    this.zoom = 0
  }

  private fit(split: boolean, dt: number) {
    // Distance at which a width or a height, in cells, just fills the free space.
    const k = 1 / (2 * Math.tan((this.camera.fov * Math.PI) / 360))
    const reach = (w: number, h: number) => k * Math.max((w * innerHeight) / this.free.w, (h * innerHeight) / this.free.h)
    const single = reach(57, 40)
    const both = this.wide ? reach(110, 44) : reach(60, 88)
    const want = split ? both : single
    this.controls.minDistance = 12
    this.controls.maxDistance = both * 1.5
    if (Math.abs(this.zoom - want) < 0.05) return
    // Ease towards the framing that fits, keeping whatever zoom the viewer chose.
    const from = this.zoom || this.camera.position.length()
    const to = this.zoom === 0 || calm ? want : from + (want - from) * (1 - Math.exp(-dt * 2.6))
    const arm = this.camera.position.clone().sub(this.controls.target)
    arm.multiplyScalar(this.zoom === 0 ? want / arm.length() : to / from)
    this.camera.position.copy(this.controls.target).add(arm)
    this.zoom = to
  }

  /** Uses the whole window for the city, while the panels are hidden for a recording. */
  setBare(on: boolean) {
    this.bare = on
    this.resize()
    if (on) this.swing = 1
  }

  /** Keeps one person in the middle of the view. */
  follow(person: number, changed: boolean) {
    this.swing = 0
    if (!this.following) this.near = 0
    this.following = { person, changed }
  }
  /** Goes back to looking at the whole model. */
  release() {
    if (!this.following) return
    this.following = null
    this.returning = true
    this.zoom = this.camera.position.distanceTo(this.controls.target)
    this.swing = this.wasSplit ? 1 : 0
  }
  private shift(to: THREE.Vector3, k: number) {
    const step = to.clone().sub(this.controls.target).multiplyScalar(k)
    this.controls.target.add(step)
    this.camera.position.add(step)
  }
  private chase(view: CityView, person: number, dt: number) {
    const k = calm ? 1 : 1 - Math.exp(-dt * 4)
    this.shift(new THREE.Vector3().fromArray(view.spots, person * 3).add(view.group.position), k)
    // Move in once, then leave the zoom to the viewer.
    if (this.near < 0.99) {
      this.near += (1 - this.near) * k
      const arm = this.camera.position.clone().sub(this.controls.target)
      arm.multiplyScalar(1 + ((34 - arm.length()) / arm.length()) * k)
      this.camera.position.copy(this.controls.target).add(arm)
    }
  }
  private settle(dt: number) {
    if (!this.returning) return
    this.shift(new THREE.Vector3(), calm ? 1 : 1 - Math.exp(-dt * 4))
    if (this.controls.target.length() < 0.01) { this.shift(new THREE.Vector3(), 1); this.returning = false }
  }

  /** Turns to look at both cities squarely when they part, unless the viewer takes over. */
  private face(dt: number) {
    if (this.swing < 0.004) return
    const k = calm ? 1 : 1 - Math.exp(-dt * 2.4)
    const at = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target))
    at.theta += (VIEW.theta - at.theta) * k
    at.phi += (VIEW.phi - at.phi) * k
    this.camera.position.setFromSpherical(at).add(this.controls.target)
    this.swing *= 1 - k
  }

  private light(tick: number) {
    const hour = ((tick % DAY) / DAY) * 24
    let i = 0
    while (HOURS[i + 1].at < hour) i++
    const a = HOURS[i], b = HOURS[i + 1], k = (hour - a.at) / (b.at - a.at)
    if (Math.abs(tick - this.skyDrawn) >= 1) {
      this.skyDrawn = tick
      const data = this.sky.image.data as Uint16Array
      const low = new THREE.Color(a.low).lerp(new THREE.Color(b.low), k), high = new THREE.Color(a.high).lerp(new THREE.Color(b.high), k)
      for (const [row, t] of [0, 0.22, 0.65, 1].entries()) {
        const c = low.clone().lerp(high, t)
        data.set([c.r, c.g, c.b, 1].map(THREE.DataUtils.toHalfFloat), row * 4)
      }
      this.sky.needsUpdate = true
    }
    this.sun.color.set(a.sun).lerp(new THREE.Color(b.sun), k)
    this.sun.intensity = a.power + (b.power - a.power) * k
    this.fill.intensity = a.fill + (b.fill - a.fill) * k
    uniforms.night.value = a.night + (b.night - a.night) * k
    const angle = hour > 5.5 && hour < 20 ? ((hour - 5.5) / 14.5) * Math.PI : Math.PI * 0.35
    this.sun.position.set(Math.cos(angle) * 90, 26 + Math.sin(angle) * 44, 24)
  }

  draw(a: World, b: World | null, marks: Int32Array | null, tick: number, part: number, dt: number, focus: number) {
    uniforms.time.value += dt
    this.light(tick + part)
    const goal = b ? 1 : 0
    this.apart = calm ? goal : this.apart + (goal - this.apart) * (1 - Math.exp(-dt * 3.2))
    if (Math.abs(goal - this.apart) < 0.002) this.apart = goal
    const offset = (this.apart * GAP) / 2
    const x = offset * DIAGONAL, z = this.wide ? -x : x
    this.original.group.position.set(-x, 0, -z)
    this.changed.group.position.set(x, 0, z)
    this.changed.group.visible = b !== null

    const distance = this.camera.position.distanceTo(this.controls.target)
    this.original.drawBuildings(a, null)
    this.original.drawPeople(a, part, b ? marks : null, focus, distance)
    this.original.drawFire(uniforms.time.value)
    if (b) {
      this.changed.drawBuildings(b, a)
      this.changed.drawPeople(b, part, marks, focus, distance)
      this.changed.drawFire(uniforms.time.value)
    }
    this.weave(b ? marks : null)
    if (b && !this.wasSplit) this.swing = 1
    this.wasSplit = b !== null
    if (this.following) this.chase(this.following.changed && b ? this.changed : this.original, this.following.person, dt)
    else {
      this.settle(dt)
      this.face(dt)
      this.fit(b !== null, dt)
    }
    this.controls.update(dt)
    this.bloom.strength = uniforms.night.value * 0.2
    this.bloom.enabled = uniforms.night.value > 0.05
    this.composer.render(dt)
    // Two seconds of stutter means this machine would rather have speed than soft shading.
    this.slow = dt > 0.03 ? this.slow + dt : Math.max(0, this.slow - dt)
    if (!this.plain && this.slow > 2) {
      this.plain = true
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25))
      this.resize()
    }
  }

  /** A thread for every life that is different, brighter if that person is somewhere else right now. */
  private weave(marks: Int32Array | null) {
    const g = this.threads.geometry
    const from = g.attributes.from.array as Float32Array, to = g.attributes.to.array as Float32Array, look = g.attributes.look.array as Float32Array
    let n = 0
    if (marks) {
      const A = this.original.group.position, B = this.changed.group.position, s = this.original.spots, d = this.changed.spots
      for (let i = 0; i < PEOPLE; i++) {
        if (!marks[i] || (this.following && this.following.person !== i)) continue
        from[n * 3] = s[i * 3] + A.x; from[n * 3 + 1] = s[i * 3 + 1]; from[n * 3 + 2] = s[i * 3 + 2] + A.z
        to[n * 3] = d[i * 3] + B.x; to[n * 3 + 1] = d[i * 3 + 1]; to[n * 3 + 2] = d[i * 3 + 2] + B.z
        const far = Math.hypot(to[n * 3] - from[n * 3], to[n * 3 + 2] - from[n * 3 + 2])
        look[n * 3] = i; look[n * 3 + 1] = (3 + far * 0.17) * (0.75 + ((i * 7) % 11) / 22); look[n * 3 + 2] = marks[i] & 32 ? 1 : 0
        n++
      }
    }
    g.instanceCount = n
    this.threads.visible = n > 0
    // The more threads there are, the lighter each one, so the cities stay visible underneath.
    this.threads.material.uniforms.uCrowd.value = Math.min(1, Math.sqrt(45 / Math.max(1, n)))
    if (n) for (const name of ['from', 'to', 'look']) g.attributes[name].needsUpdate = true
  }

  /** What is under the pointer: which city, which cell, and a person if one is close. */
  pick(clientX: number, clientY: number, a: World, b: World | null, reach = 16): { cell: number; person: number; changed: boolean } | null {
    this.ray.setFromCamera(new THREE.Vector2((clientX / innerWidth) * 2 - 1, 1 - (clientY / innerHeight) * 2), this.camera)
    const v = new THREE.Vector3()
    let person = -1, changed = false, best = reach
    for (const [view, world] of [[this.original, a], [this.changed, b]] as const) {
      if (!world) continue
      for (let i = 0; i < PEOPLE; i++) {
        if (world.people[i * PERSON + P.inside] === 1) continue
        v.fromArray(view.spots, i * 3).add(view.group.position).project(this.camera)
        const d = Math.hypot(((v.x + 1) / 2) * innerWidth - clientX, ((1 - v.y) / 2) * innerHeight - clientY)
        if (d < best) { best = d; person = i; changed = view === this.changed }
      }
    }
    let cell = -1
    const hits = [this.original, ...(b ? [this.changed] : [])].flatMap((view) => this.ray.intersectObject(view.bodies).slice(0, 1).map((hit) => ({ view, hit })))
    const near = hits.sort((x, y) => x.hit.distance - y.hit.distance)[0]
    if (near) {
      cell = CityView.cellOf(near.hit.instanceId!)
      if (person < 0) changed = near.view === this.changed
    } else if (this.ray.ray.intersectPlane(this.ground, v)) {
      for (const view of b ? [this.original, this.changed] : [this.original]) {
        const x = Math.floor(v.x - view.group.position.x + WIDTH / 2), y = Math.floor(v.z - view.group.position.z + WIDTH / 2)
        if (x < 0 || y < 0 || x >= WIDTH || y >= WIDTH) continue
        cell = y * WIDTH + x
        if (person < 0) changed = view === this.changed
      }
    }
    if (person < 0 && cell >= 0) {
      const people = (changed && b ? b : a).people
      for (let i = 0; i < PEOPLE; i++) if (people[i * PERSON + P.inside] === 1 && people[i * PERSON + P.cell] === cell) { person = i; break }
    }
    return cell < 0 && person < 0 ? null : { cell, person, changed }
  }

  /** Screen position for the name tag at the front of a city. */
  above(view: CityView) {
    // Stacked on a phone, the far city would have its tag hidden by the near one, so hang it at the back.
    const back = !this.wide && view === this.original
    const v = new THREE.Vector3(back ? -19 : 19, back ? 7 : -1.8, back ? -19 : 19).add(view.group.position).project(this.camera)
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight }
  }

  /** Screen position of a cell in the original city, for tests and labels. */
  /** Where a person in the original city is on the screen. */
  where(person: number) {
    const v = new THREE.Vector3().fromArray(this.original.spots, person * 3).add(this.original.group.position).project(this.camera)
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight }
  }
  project(cell: number) {
    const v = new THREE.Vector3(cellX(Math.min(cell, CELLS - 1)), this.original.height(cell) / 2, cellZ(cell)).add(this.original.group.position).project(this.camera)
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight }
  }
}
