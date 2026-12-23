import {
  AddEquation, CustomBlending, GLSL3, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh,
  MirroredRepeatWrapping, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry,
  Scene, ShaderMaterial, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import { rememberFragment, rememberVertex } from './shaders';

/**
 * Remembers what the room behind the person looks like.
 *
 * When you lean, you see a bit of wall that the camera can't see, because the person is in
 * the way. But the person moves around, so over time the camera does see most of the wall.
 * We keep an "empty room" picture (color and depth) and add every bit that isn't person.
 */
export class RoomMemory {
  private target = new WebGLRenderTarget(512, 512, {
    count: 2, // two pictures at once: color and depth
    type: HalfFloatType, // finer steps than ordinary 0-255 color
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true, // the smaller copies are used to fill unseen spots
    wrapS: MirroredRepeatWrapping,
    wrapT: MirroredRepeatWrapping,
    depthBuffer: false,
  });
  private material: ShaderMaterial;
  private scene = new Scene();
  private camera = new OrthographicCamera();
  private started = false;

  constructor(color: { value: Texture }, vision: { value: Texture }) {
    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: rememberVertex,
      fragmentShader: rememberFragment,
      uniforms: { uColor: color, uVision: vision, uRate: { value: 1 } },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      // new memory = what we add + old memory x (1 - how much we add)
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  get color() {
    return this.target.textures[0];
  }

  get depth() {
    return this.target.textures[1];
  }

  /** Forget everything, for example after the laptop was moved. */
  reset() {
    this.started = false;
  }

  update(renderer: WebGLRenderer) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    if (!this.started) {
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
    }
    this.material.uniforms.uRate.value = this.started ? 0.2 : 1;
    this.started = true;
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
    renderer.autoClear = autoClear;
  }
}
