import * as THREE from 'three'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'

/** Soft shade where surfaces meet: under eaves, between towers, around the foot of a house. */
export class ShadePass extends Pass {
  private half = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
  private find = new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uProject: { value: new THREE.Matrix4() }, uRadius: { value: 0.75 } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uUnproject; uniform mat4 uProject; uniform float uRadius;
      vec3 at(vec2 uv) { vec4 p = uUnproject * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2. - 1., 1.); return p.xyz / p.w; }
      void main() {
        if (texture2D(tDepth, vUv).r > .99999) { gl_FragColor = vec4(1.); return; }
        vec3 p = at(vUv), n = normalize(cross(dFdx(p), dFdy(p)));
        float turn = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) * 6.2832, shade = 0.;
        vec2 reach = vec2(uProject[0][0], uProject[1][1]) * uRadius / -p.z * .5;
        for (int i = 0; i < 14; i++) {
          float r = (float(i) + .5) / 14., a = turn + float(i) * 2.39996;
          vec3 d = at(vUv + vec2(cos(a), sin(a)) * r * reach) - p;
          float far = length(d);
          shade += max(0., dot(n, d) / (far + .02) - .12) * smoothstep(uRadius * 1.8, uRadius * .4, far);
        }
        gl_FragColor = vec4(vec3(clamp(1. - shade / 14. * 1.55, 0., 1.)), 1.);
      }`,
  }))
  private apply = new FullScreenQuad(new THREE.ShaderMaterial({
    vertexShader,
    uniforms: { tDiffuse: { value: null }, tShade: { value: this.half.texture }, uTexel: { value: new THREE.Vector2() } },
    fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform sampler2D tShade; uniform vec2 uTexel;
      void main() {
        float s = 0.;
        for (int x = 0; x < 4; x++) for (int y = 0; y < 4; y++) s += texture2D(tShade, vUv + (vec2(x, y) - 1.5) * uTexel).r;
        vec4 c = texture2D(tDiffuse, vUv);
        // Shade towards cool grey instead of black, and let the corners of the picture fall off a little.
        gl_FragColor = vec4(c.rgb * mix(vec3(.24, .25, .3), vec3(1.), s / 16.) * (1. - dot(vUv - .5, vUv - .5) * .55), c.a);
      }`,
  }))
  constructor(private camera: THREE.PerspectiveCamera) { super() }
  setSize(w: number, h: number) {
    this.half.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    ;(this.apply.material as THREE.ShaderMaterial).uniforms.uTexel.value.set(2 / w, 2 / h)
  }
  render(renderer: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const f = (this.find.material as THREE.ShaderMaterial).uniforms
    f.tDepth.value = read.depthTexture
    f.uUnproject.value.copy(this.camera.projectionMatrixInverse)
    f.uProject.value.copy(this.camera.projectionMatrix)
    renderer.setRenderTarget(this.half)
    this.find.render(renderer)
    ;(this.apply.material as THREE.ShaderMaterial).uniforms.tDiffuse.value = read.texture
    renderer.setRenderTarget(this.renderToScreen ? null : write)
    this.apply.render(renderer)
  }
}
