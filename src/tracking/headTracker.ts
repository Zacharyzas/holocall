// Finds where the viewer's head is, in centimeters, using only the webcam.
import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { OneEuroFilter } from './oneEuroFilter';

/** Head position compared to the camera. x: viewer's right, y: up, z: distance from the screen. */
export interface HeadPosition {
  x: number;
  y: number;
  z: number;
}

// The outer corners of the eyes, in MediaPipe's list of 478 face points.
const EYE_CORNERS = [33, 263] as const;
// Adults measure close to 9 cm between those corners. That is our "ruler".
const EYE_CORNER_DISTANCE_CM = 9;
// How wide typical webcams and front cameras see, measured along the longer side.
const CAMERA_VIEW_DEGREES = 68;

export class HeadTracker {
  position: HeadPosition | null = null;
  landmarks: NormalizedLandmark[] | null = null;
  trackMs = 0;

  private lastVideoTime = -1;
  private filters = {
    x: new OneEuroFilter(2, 0.12),
    y: new OneEuroFilter(2, 0.12),
    z: new OneEuroFilter(0.7, 0.04), // distance is the noisiest guess, so calm it more
  };

  private constructor(private landmarker: FaceLandmarker) {}

  static async create(): Promise<HeadTracker> {
    const files = await FilesetResolver.forVisionTasks('/ai/mediapipe');
    const landmarker = await FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/ai/models/face_landmarker.task', delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
    });
    return new HeadTracker(landmarker);
  }

  get faceFound() {
    return this.position !== null;
  }

  update(video: HTMLVideoElement) {
    // The screen redraws more often than the camera delivers pictures. Skip repeats.
    if (video.currentTime === this.lastVideoTime || !video.videoWidth) return;
    this.lastVideoTime = video.currentTime;

    const now = performance.now();
    this.landmarks = this.landmarker.detectForVideo(video, now).faceLandmarks[0] ?? null;
    this.trackMs = performance.now() - now;
    if (!this.landmarks) {
      this.position = null;
      return;
    }
    const raw = measureHead(this.landmarks, video.videoWidth, video.videoHeight);
    this.position = {
      x: this.filters.x.next(raw.x, now),
      y: this.filters.y.next(raw.y, now),
      z: this.filters.z.next(raw.z, now),
    };
  }
}

/**
 * Things look smaller when they are further away. We know how far apart eyes really are,
 * so measuring how far apart they look in the picture tells us the distance.
 */
export function measureHead(face: NormalizedLandmark[], width: number, height: number): HeadPosition {
  const [a, b] = EYE_CORNERS.map((index) => face[index]);
  // Landmarks go 0..1 across the picture. Turn them into pixels.
  const dx = (a.x - b.x) * width;
  const dy = (a.y - b.y) * height;
  // Including depth (z) keeps the ruler the same length when you turn your head.
  const dz = (a.z - b.z) * width;
  const eyePixels = Math.max(Math.hypot(dx, dy, dz), 1);

  // The "focal length" says how many pixels wide a 1 cm object looks from 1 cm away.
  const halfView = (CAMERA_VIEW_DEGREES / 2) * (Math.PI / 180);
  const focalPixels = Math.max(width, height) / 2 / Math.tan(halfView);
  const z = (focalPixels * EYE_CORNER_DISTANCE_CM) / eyePixels;

  const cmPerPixel = z / focalPixels;
  return {
    // The camera faces you, so your right side is on the left of its picture. Flip it.
    x: -((a.x + b.x) / 2 - 0.5) * width * cmPerPixel,
    y: -((a.y + b.y) / 2 - 0.5) * height * cmPerPixel,
    z,
  };
}

/** For the debug panel. "+ 0" turns JavaScript's odd "-0" into a plain 0. */
export function describeHead({ x, y, z }: HeadPosition): string {
  return `${[x, y, z].map((value) => Math.round(value) + 0).join(', ')} cm`;
}
