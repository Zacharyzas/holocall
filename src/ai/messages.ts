// The "language" spoken between the page and the vision worker.
// Both sides import these types, so TypeScript catches any mismatch.

/** How wide the picture is when the depth AI sees it. Bigger = sharper but slower. */
export type DepthDetail = 'fast' | 'balanced' | 'sharp';

export type ToWorker =
  | { type: 'load'; detail: DepthDetail }
  | { type: 'settings'; smoothing: number; detail: DepthDetail }
  | { type: 'frame'; bitmap: ImageBitmap };

export interface VisionResult {
  type: 'result';
  /** The exact video frame this depth belongs to, so color and depth never drift apart. */
  bitmap: ImageBitmap;
  /** Two numbers per pixel: depth (0 = far, 1 = near), then person (0 = room, 1 = person). */
  depthAndMask: Float32Array;
  width: number;
  height: number;
  /** Average depth of the person, or null if nobody is in the picture. */
  personDepth: number | null;
  depthMs: number;
  maskMs: number;
}

export type FromWorker =
  | { type: 'progress'; message: string }
  | { type: 'ready'; backend: 'WebGPU' | 'WASM' }
  | { type: 'error'; message: string }
  | VisionResult;
