// Phase 1, the Mirror page: webcam -> depth AI -> a 3D version of you.
// This file only connects the parts. The interesting work is in ai/, tracking/ and render/.
import { VisionClient } from '../ai/visionClient';
import { startCamera } from '../camera';
import { Hologram, type Background } from '../render/hologram';
import { describeHead, HeadTracker } from '../tracking/headTracker';
import { DebugPanel, RateCounter } from '../ui/debugPanel';
import { setUpSettings } from './settings';
import { ViewControls, type ViewMode } from './viewControls';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('camera');
const stage = $<HTMLCanvasElement>('stage');
const startButton = $<HTMLButtonElement>('start');
const status = $('status');

const HINTS: Record<ViewMode, string> = {
  turn: 'Drag to look around yourself',
  window: 'The screen is now a window. Move your head from side to side',
};

let failed = false;
startButton.addEventListener('click', async () => {
  if (failed) return location.reload(); // a fresh page is the cleanest way to retry
  startButton.disabled = true;
  const say = (message: string) => (status.textContent = message);
  try {
    say('Waiting for the camera');
    await startCamera(video);
    await run(say);
  } catch (error) {
    console.error(error);
    say(error instanceof Error ? error.message : String(error));
    status.classList.add('bad');
    failed = true;
    startButton.disabled = false;
    startButton.textContent = 'Try again';
  }
});

async function run(say: (message: string) => void) {
  const vision = new VisionClient();
  const hologram = new Hologram(stage);
  const controls = new ViewControls(hologram, stage);
  const debug = new DebugPanel($('debug'));

  const settings = setUpSettings((s) => {
    hologram.setStrength(s.strength);
    hologram.setEdgeCut(s.edgeCut / 100);
    vision.updateSettings(s.smoothing / 100, s.detail);
  });

  say('Loading face tracking');
  const head = await HeadTracker.create();
  await vision.load(settings.detail, say);
  say('Taking the first picture');

  // ---- Results from the AI
  const depthRate = new RateCounter();
  let depthMs = 0;
  let maskMs = 0;
  let personFound = false;
  let depthSize = '';
  let lastError = '';
  vision.onError = (message) => {
    console.error(message);
    lastError = message;
  };
  vision.onResult = (result) => {
    // Send the next frame right away. Waiting for the next screen refresh would waste up
    // to 16 ms, which is the difference between about 20 and 30 depth maps per second.
    void vision.offerFrame(video);
    hologram.setFrame(result);
    depthRate.tick();
    // Show a running average, because numbers that jump around are unreadable.
    depthMs += (result.depthMs - depthMs) * (depthMs ? 0.1 : 1);
    maskMs += (result.maskMs - maskMs) * (maskMs ? 0.1 : 1);
    personFound = result.personDepth !== null;
    depthSize = `${result.width} × ${result.height}`;
    lastError = '';
    $('welcome').classList.add('done');
    $('interface').hidden = false;
  };

  // ---- Buttons
  const hint = $('hint');
  let hintTimer = 0;
  const showHint = (text: string) => {
    hint.textContent = text;
    hint.classList.remove('faded');
    clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => hint.classList.add('faded'), 6000);
  };
  controls.onDrag = () => hint.classList.add('faded');

  const setMode = (mode: ViewMode) => {
    controls.setMode(mode);
    $('mode-turn').setAttribute('aria-pressed', String(mode === 'turn'));
    $('mode-window').setAttribute('aria-pressed', String(mode === 'window'));
    showHint(HINTS[mode]);
  };
  $('mode-turn').addEventListener('click', () => setMode('turn'));
  $('mode-window').addEventListener('click', () => setMode('window'));
  $('recenter').addEventListener('click', () => {
    controls.recenter();
    hologram.forgetRoom();
  });
  const setBackground = (background: Background) => {
    hologram.setBackground(background);
    controls.turnZoom = background === 'box' ? 0.8 : 1;
    $('background-box').setAttribute('aria-pressed', String(background === 'box'));
    $('background-room').setAttribute('aria-pressed', String(background === 'room'));
  };
  $('background-box').addEventListener('click', () => setBackground('box'));
  $('background-room').addEventListener('click', () => setBackground('room'));
  setBackground('box');

  stage.classList.add('draggable');
  setMode('turn');

  let showDepth = false;
  let depthView = 0;
  $('depth-view').addEventListener('click', () => {
    showDepth = !showDepth;
    $('depth-view').setAttribute('aria-pressed', String(showDepth));
  });

  $('panel-toggle').addEventListener('click', () => {
    const open = $('panel').hidden;
    $('panel').hidden = !open;
    $('panel-toggle').setAttribute('aria-expanded', String(open));
  });

  // Press H to hide all buttons, for a clean recording.
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() === 'h' && !event.metaKey && !event.ctrlKey) {
      document.body.classList.toggle('clean');
    }
  });

  // ---- The heartbeat: runs once per screen refresh
  const frameRate = new RateCounter();
  let lastTime = performance.now();
  let lastDebug = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const seconds = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;
    frameRate.tick();

    void vision.offerFrame(video);
    head.update(video);
    controls.update(head.position, seconds);

    const target = showDepth ? 1 : 0;
    const step = seconds / 0.8; // the sweep takes 0.8 seconds
    depthView += Math.max(-step, Math.min(step, target - depthView));
    hologram.setDepthView(depthView);
    hologram.render();

    if (now - lastDebug > 250) {
      lastDebug = now;
      const fps = frameRate.perSecond;
      const position = head.position;
      debug.set('Screen', `${fps} FPS`, fps >= 50 ? 'good' : fps < 25 ? 'bad' : '');
      debug.set('Depth AI', `${depthMs.toFixed(0)} ms, ${depthRate.perSecond} FPS`);
      debug.set('Depth map', depthSize);
      debug.set('Person AI', `${maskMs.toFixed(0)} ms`);
      debug.set('Face AI', `${head.trackMs.toFixed(0)} ms`);
      debug.set('AI runs on', vision.backend, vision.backend === 'WebGPU' ? 'good' : 'bad');
      debug.set('Person', personFound ? 'found' : 'not found', personFound ? 'good' : 'bad');
      debug.set('Face', position ? 'found' : 'not found', position ? 'good' : 'bad');
      debug.set('Head', position ? describeHead(position) : '–');
      debug.set('Connection', 'none (mirror)');
      debug.set('Error', lastError || 'none', lastError ? 'bad' : '');
    }
  };
  requestAnimationFrame(loop);
}
