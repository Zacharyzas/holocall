// Decides where the virtual eye is, from dragging or from the viewer's real head.
import type { HeadPosition } from '../tracking/headTracker';
import { EYE_DISTANCE_CM, type Hologram } from '../render/hologram';

export type ViewMode = 'turn' | 'window';

const MAX_TURN_SIDE = 0.6; // radians, about 35 degrees. Further shows there is no back.
const MAX_TURN_UP = 0.35;
const MAX_LEAN_CM = 28;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

export class ViewControls {
  mode: ViewMode = 'turn';
  /** Zoom while turning. Below 1 you see the whole box from outside. */
  turnZoom = 1;
  /** Called the first time the user drags, so the page can hide its hint. */
  onDrag = () => {};

  private turn = { x: 0, y: 0 };
  private dragLean = { x: 0, y: 0 };
  // Sway gently until the user takes over, because 3D is invisible while nothing moves.
  private swaying = true;
  private swayTime = 0;
  private neutral: HeadPosition | null = null;

  constructor(private hologram: Hologram, canvas: HTMLElement) {
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId); // keep dragging even outside the window
      canvas.classList.add('dragging');
    });
    const stop = () => canvas.classList.remove('dragging');
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('pointermove', (event) => {
      if (!canvas.classList.contains('dragging')) return;
      this.onDrag();
      if (this.mode === 'turn') {
        this.swaying = false;
        this.turn.y = clamp(this.turn.y + event.movementX * 0.003, MAX_TURN_SIDE);
        this.turn.x = clamp(this.turn.x + event.movementY * 0.003, MAX_TURN_UP);
      } else {
        // Backup for window mode when no face is visible: drag to move the eye.
        this.dragLean.x = clamp(this.dragLean.x - event.movementX * 0.06, MAX_LEAN_CM);
        this.dragLean.y = clamp(this.dragLean.y + event.movementY * 0.06, MAX_LEAN_CM);
      }
    });
    canvas.addEventListener('dblclick', () => this.recenter());
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    this.recenter();
  }

  /** Straight view again. In window mode, "wherever your head is now" becomes the middle. */
  recenter() {
    this.turn = { x: 0, y: 0 };
    this.swaying = true;
    this.swayTime = 0;
    this.dragLean = { x: 0, y: 0 };
    this.neutral = null;
  }

  /** Call once per screen refresh. */
  update(head: HeadPosition | null, seconds: number) {
    const eye = { x: 0, y: 0, z: EYE_DISTANCE_CM };
    if (this.mode === 'window') {
      if (head) {
        // Measured from where you started, because the camera sits above the screen and
        // nobody sits exactly in front of it.
        this.neutral ??= { ...head };
        eye.x = clamp(head.x - this.neutral.x, MAX_LEAN_CM);
        eye.y = clamp(head.y - this.neutral.y, MAX_LEAN_CM);
        eye.z = EYE_DISTANCE_CM + clamp(head.z - this.neutral.z, 25);
      } else {
        eye.x = this.dragLean.x;
        eye.y = this.dragLean.y;
      }
    }

    if (this.mode === 'turn' && this.swaying) {
      this.swayTime += seconds;
      this.turn.y = Math.sin(this.swayTime * 1.1) * 0.36;
      this.turn.x = Math.sin(this.swayTime * 0.8) * 0.06;
    }

    // Glide towards the target. Using the elapsed time makes the speed the same on a
    // 60 Hz and a 120 Hz screen. The head is already filtered, so follow it more tightly.
    const follow = 1 - Math.exp(-seconds * (this.mode === 'window' && head ? 28 : 11));
    const { eye: now, turn } = this.hologram;
    const zoom = this.mode === 'turn' ? this.turnZoom : 1;
    this.hologram.zoom += (zoom - this.hologram.zoom) * (1 - Math.exp(-seconds * 5));
    now.x += (eye.x - now.x) * follow;
    now.y += (eye.y - now.y) * follow;
    now.z += (eye.z - now.z) * follow;
    turn.x += ((this.mode === 'turn' ? this.turn.x : 0) - turn.x) * follow;
    turn.y += ((this.mode === 'turn' ? this.turn.y : 0) - turn.y) * follow;
  }
}
