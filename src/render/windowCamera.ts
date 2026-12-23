import { PerspectiveCamera } from 'three';

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

const NEAR = 1;
const FAR = 500;

/**
 * The heart of the "window" illusion: off-axis projection.
 *
 * A normal 3D camera looks straight ahead, and what it sees is a symmetric pyramid. But
 * when you look through a real window from the left, the pyramid from your eye to the
 * window's four edges is lopsided. So we build that lopsided pyramid: its tip is your
 * eye, and its sides always pass exactly through the edges of the screen.
 *
 * The screen is a rectangle centered on (0, 0, 0). All units are centimeters.
 * The camera never turns to face the middle. It only slides, and the pyramid leans.
 */
export function aimThroughWindow(
  camera: PerspectiveCamera,
  eye: Point3,
  windowWidth: number,
  windowHeight: number,
) {
  // Similar triangles: we know the window's size at distance eye.z, and we need the size
  // of the same pyramid at distance NEAR, because that is how graphics chips describe it.
  const shrink = NEAR / eye.z;
  camera.projectionMatrix.makePerspective(
    (-windowWidth / 2 - eye.x) * shrink, // left
    (windowWidth / 2 - eye.x) * shrink, // right
    (windowHeight / 2 - eye.y) * shrink, // top
    (-windowHeight / 2 - eye.y) * shrink, // bottom
    NEAR,
    FAR,
  );
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.position.set(eye.x, eye.y, eye.z);
  camera.updateMatrixWorld();
}
