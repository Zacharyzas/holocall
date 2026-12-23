// Runs the heavy AI on a background thread (a "Web Worker").
//
// Why: AI takes 10-40 ms per frame. On the main thread, everything on screen would freeze
// for that long, every frame. Here, the 3D view keeps moving smoothly while the AI thinks.
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import { AutoModel, env, Tensor, type PreTrainedModel } from '@huggingface/transformers';
import { averagePersonDepth, DepthCleaner } from './depthMath';
import type { DepthDetail, FromWorker, ToWorker } from './messages';

const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small';

// Load everything from our own server (see scripts/setup-assets.mjs), never the internet.
const AI_FILES = `${self.location.origin}/ai`;
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = `${AI_FILES}/models/`;
env.backends.onnx.wasm!.wasmPaths = {
  mjs: `${AI_FILES}/ort/ort-wasm-simd-threaded.asyncify.mjs`,
  wasm: `${AI_FILES}/ort/ort-wasm-simd-threaded.asyncify.wasm`,
};

// The model cuts the picture into 14x14 pixel tiles, so both sides must be multiples of 14.
const TILE = 14;
const TILES_ACROSS: Record<DepthDetail, number> = { fast: 20, balanced: 28, sharp: 37 };

// The model was trained on colors shifted and scaled by these amounts (red, green, blue),
// so we must prepare our pixels the same way.
const COLOR_MEAN = [0.485, 0.456, 0.406];
const COLOR_SPREAD = [0.229, 0.224, 0.225];

let depthModel: PreTrainedModel;
let segmenter: ImageSegmenter;
let detail: DepthDetail = 'balanced';
let previousMask: Float32Array | null = null;
const cleaner = new DepthCleaner();

// willReadFrequently keeps this canvas in normal memory, because we read its pixels each frame.
const canvas = new OffscreenCanvas(1, 1);
const pen = canvas.getContext('2d', { willReadFrequently: true })!;

const send = (message: FromWorker, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'load') {
      detail = data.detail;
      await load();
    } else if (data.type === 'settings') {
      cleaner.smoothing = data.smoothing;
      detail = data.detail;
    } else {
      await processFrame(data.bitmap);
    }
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};

async function load() {
  send({ type: 'progress', message: 'Loading person detection' });
  // "true" picks the module version of the engine, which is the kind workers can load.
  const files = await FilesetResolver.forVisionTasks(`${AI_FILES}/mediapipe`, true);
  segmenter = await ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${AI_FILES}/models/selfie_segmenter.tflite`, delegate: 'GPU' },
    canvas: new OffscreenCanvas(1, 1),
    runningMode: 'VIDEO',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });

  send({ type: 'progress', message: 'Loading depth AI' });
  let backend: 'WebGPU' | 'WASM' = 'WebGPU';
  try {
    await checkWebGpu();
    depthModel = await AutoModel.from_pretrained(DEPTH_MODEL, { device: 'webgpu', dtype: 'fp16' });
  } catch (reason) {
    console.warn('WebGPU is not usable, falling back to WASM.', reason);
    backend = 'WASM';
    detail = 'fast';
    depthModel = await AutoModel.from_pretrained(DEPTH_MODEL, { device: 'wasm', dtype: 'q8' });
  }

  // The first run is slow because the graphics chip has to prepare its programs.
  // Doing it now, on a blank picture, hides that wait behind the loading screen.
  send({ type: 'progress', message: 'Warming up' });
  resizeCanvas(16 / 9);
  await estimateDepth();
  send({ type: 'ready', backend });
}

async function checkWebGpu() {
  // TypeScript's browser types don't include WebGPU yet, so describe the bit we use.
  type Gpu = { requestAdapter(): Promise<{ features: Set<string> } | null> };
  const adapter = await (navigator as unknown as { gpu?: Gpu }).gpu?.requestAdapter();
  if (!adapter) throw new Error('This browser has no WebGPU');
  if (!adapter.features.has('shader-f16')) throw new Error('This GPU cannot run 16-bit models');
}

async function processFrame(bitmap: ImageBitmap) {
  resizeCanvas(bitmap.width / bitmap.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  const maskStart = performance.now();
  const mask = findPerson(maskStart);
  const depthStart = performance.now();
  const depth = cleaner.clean(await estimateDepth());
  const end = performance.now();

  // Weave both maps together so the graphics chip can read them as one texture.
  const depthAndMask = new Float32Array(depth.length * 2);
  for (let i = 0; i < depth.length; i++) {
    depthAndMask[i * 2] = depth[i];
    depthAndMask[i * 2 + 1] = mask[i];
  }

  // "Transfer" hands the memory over instead of copying it, which is almost free.
  send(
    {
      type: 'result',
      bitmap,
      depthAndMask,
      width: canvas.width,
      height: canvas.height,
      personDepth: averagePersonDepth(depth, mask),
      maskMs: depthStart - maskStart,
      depthMs: end - depthStart,
    },
    [bitmap, depthAndMask.buffer],
  );
}

/** Shrink to the size the depth AI works at, keeping the shape of the video. */
function resizeCanvas(aspect: number) {
  // Same number of tiles for tall phone video as for wide laptop video, so same speed.
  const long = TILES_ACROSS[detail];
  const across = aspect >= 1 ? long : Math.round(long * aspect);
  const down = aspect >= 1 ? Math.round(long / aspect) : long;
  const width = across * TILE;
  const height = down * TILE;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
}

/** For every pixel: how sure are we that it belongs to a person? (0..1) */
function findPerson(time: number): Float32Array {
  const result = segmenter.segmentForVideo(canvas, time);
  const fresh = result.confidenceMasks![0].getAsFloat32Array();
  const mask = new Float32Array(fresh);
  result.close(); // MediaPipe memory is not cleaned up automatically

  // Average lightly with the last frame, so the outline doesn't shimmer.
  if (previousMask?.length === mask.length) {
    for (let i = 0; i < mask.length; i++) mask[i] = mask[i] * 0.7 + previousMask[i] * 0.3;
  }
  previousMask = mask;
  return mask;
}

/** Ask Depth Anything how close every pixel is. Bigger numbers are closer. */
async function estimateDepth(): Promise<Float32Array> {
  const { width, height } = canvas;
  const { data } = pen.getImageData(0, 0, width, height);
  const count = width * height;

  // Canvas pixels are stored red-green-blue-alpha, red-green-blue-alpha...
  // The model wants all the reds, then all the greens, then all the blues.
  const input = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) {
      input[c * count + i] = (data[i * 4 + c] / 255 - COLOR_MEAN[c]) / COLOR_SPREAD[c];
    }
  }

  const { predicted_depth } = await depthModel({
    pixel_values: new Tensor('float32', input, [1, 3, height, width]),
  });
  const depth = predicted_depth.data as Float32Array;
  if (depth.length !== count) throw new Error(`Depth map has an unexpected size: ${predicted_depth.dims}`);
  return depth;
}
