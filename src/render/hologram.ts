// Turns video + depth into a 3D scene and draws it. Knows nothing about cameras or AI,
// so in Phase 2 the phone can reuse it as it is.
import {
  BackSide, BoxGeometry, BufferAttribute, DataTexture, DoubleSide, FloatType, Group, LinearFilter, Mesh, MirroredRepeatWrapping,
  PerspectiveCamera, PlaneGeometry, RGFormat, Scene, ShaderMaterial, Texture, WebGLRenderer,
} from 'three';
import { RoomMemory } from './roomMemory';
import { boxFragment, boxVertex, personFragment, personVertex, roomFragment, roomVertex } from './shaders';
import { aimThroughWindow, type Point3 } from './windowCamera';

/** The viewing distance at which the 3D picture matches the plain video exactly. */
export const EYE_DISTANCE_CM = 55;
// Close to the real size of one screen point on a MacBook Air.
const CM_PER_CSS_PIXEL = 0.0197;
// Make the video slightly larger than the window, so small leans never reach its edge.
const OVERSCAN = 1.06;
// How far the room mesh continues past the video, as a share of its size.
const ROOM_BORDER = 0.35;
const BOX_DEPTH_CM = 34;
// The person stands this far behind the glass when the box is shown.
const PERSON_BEHIND_GLASS_CM = 9;

/** What to show behind the person: a clean 3D box, or the real room. */
export type Background = 'box' | 'room';

export interface HologramFrame {
  bitmap: ImageBitmap;
  depthAndMask: Float32Array;
  width: number;
  height: number;
  personDepth: number | null;
}

export class Hologram {
  /** Where the viewer's eye is, compared to the middle of the screen (cm). */
  readonly eye: Point3 = { x: 0, y: 0, z: EYE_DISTANCE_CM };
  /** How far the whole scene is turned by dragging (radians). */
  readonly turn = { x: 0, y: 0 };
  /** 1 = the opening fills the screen exactly. Smaller shows the whole box from outside. */
  zoom = 1;

  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera();
  private turntable = new Group();
  private room: RoomMemory;
  private roomLayer: Mesh;
  private box: Mesh;
  private boxSize = { value: { x: 1, y: 1, z: BOX_DEPTH_CM } };
  private background: Background = 'box';
  private hasFrame = false;
  private memoryIsStale = false;
  private windowSize = { width: 1, height: 1 };

  // One set of values shared by both layers, so they can never disagree.
  private shared = {
    uColor: { value: new Texture() },
    uVision: { value: new Texture() },
    uSize: { value: { x: 16, y: 9 } },
    uFocus: { value: 0.7 },
    uStrength: { value: 30 },
    uEyeDistance: { value: EYE_DISTANCE_CM },
    uMirror: { value: -1 },
    uDepthView: { value: 0 },
    uScreenWidth: { value: 1 },
    uMaxJump: { value: 0.2 },
    uPush: { value: 0 },
    uBoxHalf: { value: { x: 1, y: 1 } },
  };

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.room = new RoomMemory(this.shared.uColor, this.shared.uVision);

    this.box = new Mesh(
      new BoxGeometry(1, 1, 1),
      new ShaderMaterial({
        vertexShader: boxVertex,
        fragmentShader: boxFragment,
        side: BackSide, // draw only the inside, so we look in through the open front
        uniforms: { ...this.shared, uBoxSize: this.boxSize },
      }),
    );
    this.roomLayer = new Mesh(
      videoGrid(240, 160, ROOM_BORDER),
      new ShaderMaterial({
        vertexShader: roomVertex,
        fragmentShader: roomFragment,
        side: DoubleSide,
        uniforms: {
          ...this.shared,
          uRoomColor: { value: this.room.color },
          uRoomDepth: { value: this.room.depth },
        },
      }),
    );
    const personLayer = new Mesh(
      videoGrid(360, 240, 0),
      new ShaderMaterial({
        vertexShader: personVertex,
        fragmentShader: personFragment,
        side: DoubleSide,
        transparent: true,
        uniforms: this.shared,
      }),
    );
    // The background must be painted first, so the person's soft outline can blend over it.
    this.box.renderOrder = this.roomLayer.renderOrder = 0;
    personLayer.renderOrder = 1;
    for (const layer of [this.box, this.roomLayer, personLayer]) {
      // The shader moves the points, so three.js can't know whether they are on screen.
      layer.frustumCulled = false;
      this.turntable.add(layer);
    }
    this.scene.add(this.turntable);
    this.setBackground(this.background);
  }

  setBackground(background: Background) {
    this.background = background;
    this.box.visible = background === 'box';
    this.roomLayer.visible = background === 'room';
    this.shared.uPush.value = background === 'box' ? -PERSON_BEHIND_GLASS_CM : 0;
    this.forgetRoom();
  }

  setStrength(cm: number) {
    this.shared.uStrength.value = cm;
  }

  /** 0 = never cut, 1 = cut at the smallest jump. */
  setEdgeCut(amount: number) {
    this.shared.uMaxJump.value = (1 - amount) ** 2 + 0.015;
  }

  setDepthView(amount: number) {
    this.shared.uDepthView.value = amount;
  }

  forgetRoom() {
    this.room.reset();
    this.memoryIsStale = true;
  }

  /** Show a new video frame together with its own depth map. */
  setFrame(frame: HologramFrame) {
    const { uColor, uVision, uFocus } = this.shared;

    const oldBitmap = uColor.value.image as ImageBitmap | null;
    if (!oldBitmap || oldBitmap.width !== frame.bitmap.width || oldBitmap.height !== frame.bitmap.height) {
      uColor.value.dispose();
      uColor.value = colorTexture();
    }
    uColor.value.image = frame.bitmap;
    uColor.value.needsUpdate = true;
    oldBitmap?.close(); // free the memory now, video frames are big

    const vision = uVision.value;
    if (vision instanceof DataTexture && vision.image.width === frame.width && vision.image.height === frame.height) {
      vision.image.data = frame.depthAndMask;
      vision.needsUpdate = true;
    } else {
      vision.dispose();
      uVision.value = visionTexture(frame);
    }

    if (frame.personDepth !== null) {
      // Keep the person on the glass as they move closer or further, but glide, don't jump.
      const speed = this.hasFrame ? 0.08 : 1;
      uFocus.value += (frame.personDepth - uFocus.value) * speed;
    }
    this.hasFrame = true;
    this.memoryIsStale = true;
  }

  render() {
    this.fitToScreen();
    if (!this.hasFrame) return;
    if (this.memoryIsStale && this.background === 'room') {
      this.room.update(this.renderer);
      this.memoryIsStale = false;
    }
    this.turntable.rotation.set(this.turn.x, this.turn.y, 0);
    this.turntable.scale.setScalar(this.zoom);
    aimThroughWindow(this.camera, this.eye, this.windowSize.width, this.windowSize.height);
    this.renderer.render(this.scene, this.camera);
  }

  private fitToScreen() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    // Full Retina sharpness costs almost twice the work, and the webcam isn't that sharp.
    const pixelRatio = Math.min(window.devicePixelRatio, 1.5);
    if (this.canvas.width !== Math.floor(width * pixelRatio) || this.canvas.height !== Math.floor(height * pixelRatio)) {
      this.renderer.setPixelRatio(pixelRatio);
      this.renderer.setSize(width, height, false);
    }
    this.shared.uScreenWidth.value = this.canvas.width;
    this.windowSize.width = width * CM_PER_CSS_PIXEL;
    this.windowSize.height = height * CM_PER_CSS_PIXEL;

    // The box opening is exactly the size of the screen. That is what makes the screen
    // edges feel like a real window frame.
    const { width: w, height: h } = this.windowSize;
    this.boxSize.value = { x: w, y: h, z: BOX_DEPTH_CM };
    this.box.scale.set(w, h, BOX_DEPTH_CM);
    this.box.position.z = -BOX_DEPTH_CM / 2;
    const inBox = this.background === 'box';
    this.shared.uBoxHalf.value = inBox ? { x: w / 2, y: h / 2 } : { x: 1e6, y: 1e6 };

    // Make the video cover the whole window, like a "fill" wallpaper.
    const bitmap = this.shared.uColor.value.image as ImageBitmap | null;
    const aspect = bitmap ? bitmap.width / bitmap.height : 16 / 9;
    const videoWidth = Math.max(this.windowSize.width, this.windowSize.height * aspect) * OVERSCAN;
    this.shared.uSize.value = { x: videoWidth, y: videoWidth / aspect };
  }
}

/** A flat grid of points covering the video. The vertex shader pushes them into 3D. */
function videoGrid(columns: number, rows: number, border: number): PlaneGeometry {
  const grid = new PlaneGeometry(1, 1, columns, rows);
  // Renumber so (0,0) is the top left of the video, the same way images are stored.
  const uv = grid.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(
      i,
      uv.getX(i) * (1 + 2 * border) - border,
      (1 - uv.getY(i)) * (1 + 2 * border) - border,
    );
  }
  return grid;
}

function colorTexture(): Texture {
  const texture = new Texture();
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = MirroredRepeatWrapping;
  return texture;
}

function visionTexture({ depthAndMask, width, height }: HologramFrame): DataTexture {
  const texture = new DataTexture(depthAndMask, width, height, RGFormat, FloatType);
  // Store as 16-bit numbers. All phones can blend smoothly between those, but not all can
  // with 32-bit. Plain 8-bit has only 256 steps, which would look like a staircase in 3D.
  texture.internalFormat = 'RG16F';
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = MirroredRepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
