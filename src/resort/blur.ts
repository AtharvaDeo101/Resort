// Everything but one floor out of focus. Used only while a floor is chosen, so at other times it costs nothing.

import { type Box3, DepthTexture, LinearFilter, Matrix4, Mesh, type PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three'

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'

export function createBlur(renderer: WebGLRenderer) {
  const size = new Vector2()
  let sharp: WebGLRenderTarget | undefined
  let soft: WebGLRenderTarget[] = []
  const screen = new Mesh(new PlaneGeometry(2, 2))
  screen.frustumCulled = false
  const alone = new Scene()
  alone.add(screen)
  const pass = (fragmentShader: string, uniforms: ShaderMaterial['uniforms']) => new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false })
  const spread = pass(
    `varying vec2 vUv; uniform sampler2D map; uniform vec2 by;
    void main() { vec3 c = texture2D(map, vUv).rgb * .227; c += (texture2D(map, vUv + by * 1.385).rgb + texture2D(map, vUv - by * 1.385).rgb) * .316; c += (texture2D(map, vUv + by * 3.231).rgb + texture2D(map, vUv - by * 3.231).rgb) * .0703; gl_FragColor = vec4(c, 1.); }`,
    { map: { value: null }, by: { value: new Vector2() } },
  )
  // Four small averages of what is under one point, so nothing thin turns into stripes
  const shrink = pass(
    `varying vec2 vUv; uniform sampler2D map; uniform vec2 by;
    void main() { gl_FragColor = vec4((texture2D(map, vUv + by).rgb + texture2D(map, vUv - by).rgb + texture2D(map, vUv + vec2(by.x, -by.y)).rgb + texture2D(map, vUv + vec2(-by.x, by.y)).rgb) * .25, 1.); }`,
    { map: { value: null }, by: { value: new Vector2() } },
  )
  // How far each point is from the floor is known from its depth
  const join = pass(
    `varying vec2 vUv; uniform sampler2D map, soft, depth; uniform mat4 back; uniform vec3 middle, half_; uniform float amount;
    void main() { vec4 p = back * vec4(vec3(vUv, texture2D(depth, vUv).r) * 2. - 1., 1.); vec3 out_ = max(abs(p.xyz / p.w - middle) - half_, 0.);
      gl_FragColor = vec4(mix(texture2D(map, vUv).rgb, texture2D(soft, vUv).rgb, amount * smoothstep(.02, .15, length(out_))), 1.); }`,
    { map: { value: null }, soft: { value: null }, depth: { value: null }, back: { value: new Matrix4() }, middle: { value: new Vector3() }, half_: { value: new Vector3() }, amount: { value: 0 } },
  )
  const draw = (material: ShaderMaterial, to: WebGLRenderTarget | null) => {
    screen.material = material
    renderer.setRenderTarget(to)
    renderer.render(alone, camera_!)
  }
  let camera_: PerspectiveCamera | undefined
  const drop = () => {
    sharp?.depthTexture?.dispose()
    for (const t of [sharp, ...soft]) t?.dispose()
    sharp = undefined
    soft = []
  }
  const ready = (smooth: boolean) => {
    renderer.getDrawingBufferSize(size)
    const samples = smooth ? 4 : 0
    if (sharp && sharp.width === size.x && sharp.height === size.y && sharp.samples === samples) return
    drop()
    sharp = new WebGLRenderTarget(size.x, size.y, { samples, depthTexture: new DepthTexture(size.x, size.y), minFilter: LinearFilter })
    // Drawn with the very colours of the screen, so nothing changes shade when the blur comes on
    sharp.texture.colorSpace = SRGBColorSpace
    sharp.texture.internalFormat = 'RGBA8'
    Object.assign(sharp, { isXRRenderTarget: true })
    soft = [0, 1].map(() => new WebGLRenderTarget(Math.ceil(size.x / 4), Math.ceil(size.y / 4), { depthBuffer: false }))
  }
  return {
    /** `front` is drawn last and stays sharp. */
    render(scene: Scene, front: Scene, camera: PerspectiveCamera, floor: Box3, amount: number, smooth: boolean) {
      ready(smooth)
      camera_ = camera
      renderer.setRenderTarget(sharp!)
      renderer.render(scene, camera)
      const [a, b] = soft
      shrink.uniforms.map.value = sharp!.texture
      shrink.uniforms.by.value.set(1 / size.x, 1 / size.y)
      draw(shrink, a)
      for (let i = 0; i < 2; i++) {
        spread.uniforms.map.value = a.texture
        spread.uniforms.by.value.set((1 + i * 0.5) / a.width, 0)
        draw(spread, b)
        spread.uniforms.map.value = b.texture
        spread.uniforms.by.value.set(0, (1 + i * 0.5) / a.height)
        draw(spread, a)
      }
      const u = join.uniforms
      u.map.value = sharp!.texture
      u.soft.value = a.texture
      u.depth.value = sharp!.depthTexture
      u.back.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
      floor.getCenter(u.middle.value)
      floor.getSize(u.half_.value).multiplyScalar(0.5)
      u.amount.value = amount
      draw(join, null)
      renderer.autoClear = false
      renderer.render(front, camera)
      renderer.autoClear = true
    },
    drop,
    stop() {
      drop()
      shrink.dispose()
      spread.dispose()
      join.dispose()
      screen.geometry.dispose()
    },
  }
}
