// Gets every AI file HoloCall needs and puts it in public/ai.
//
// Why: if the files live on the laptop, the app starts fast, works on bad
// event Wi-Fi, and never sends anything to an outside server while it runs.
// Files that are already there are skipped, so this is instant after the first time.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OUT = 'public/ai';
const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small';
// Pinned to one exact version, so the model can't change under us mid-hackathon.
const DEPTH_URL = `https://huggingface.co/${DEPTH_MODEL}/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d`;
const MEDIAPIPE_URL = 'https://storage.googleapis.com/mediapipe-models';

const downloads = [
  { to: `models/${DEPTH_MODEL}/config.json`, url: `${DEPTH_URL}/config.json` },
  {
    // Used with WebGPU (the graphics chip).
    to: `models/${DEPTH_MODEL}/onnx/model_fp16.onnx`,
    url: `${DEPTH_URL}/onnx/model_fp16.onnx`,
    sha256: '2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04',
  },
  {
    // Smaller version for the WASM (plain processor) fallback.
    to: `models/${DEPTH_MODEL}/onnx/model_quantized.onnx`,
    url: `${DEPTH_URL}/onnx/model_quantized.onnx`,
    sha256: 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d',
  },
  {
    to: 'models/face_landmarker.task',
    url: `${MEDIAPIPE_URL}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
  {
    to: 'models/selfie_segmenter.tflite',
    url: `${MEDIAPIPE_URL}/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite`,
    sha256: '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b',
  },
];

// The "engines" that run the models ship inside our npm packages.
const ORT = 'node_modules/onnxruntime-web/dist';
const MEDIAPIPE = 'node_modules/@mediapipe/tasks-vision/wasm';
const copies = [
  [`${ORT}/ort-wasm-simd-threaded.asyncify.mjs`, 'ort'],
  [`${ORT}/ort-wasm-simd-threaded.asyncify.wasm`, 'ort'],
  [`${MEDIAPIPE}/vision_wasm_internal.js`, 'mediapipe'],
  [`${MEDIAPIPE}/vision_wasm_internal.wasm`, 'mediapipe'],
  [`${MEDIAPIPE}/vision_wasm_module_internal.js`, 'mediapipe'],
  [`${MEDIAPIPE}/vision_wasm_module_internal.wasm`, 'mediapipe'],
];

const exists = (file) => stat(file).then(() => true, () => false);

for (const { to, url, sha256 } of downloads) {
  const file = path.join(OUT, to);
  if (await exists(file)) continue;
  console.log(`Downloading ${path.basename(file)} ...`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  // A checksum is a fingerprint: if one byte is wrong, it won't match.
  if (sha256 && createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error(`${file} arrived damaged. Run "npm run setup" again.`);
  }
  await mkdir(path.dirname(file), { recursive: true });
  // Write to a temporary name first, so a crash can't leave a half-finished file behind.
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
}

for (const [from, folder] of copies) {
  const to = path.join(OUT, folder, path.basename(from));
  // Compare contents so an npm update also refreshes our copy.
  if ((await exists(to)) && (await readFile(to)).equals(await readFile(from))) continue;
  await mkdir(path.dirname(to), { recursive: true });
  await copyFile(from, to);
}
console.log('AI files ready.');
