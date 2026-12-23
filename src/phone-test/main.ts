// A small page that answers one question: can this phone do what HoloCall needs?
import { startCamera } from '../camera';
import { describeHead, HeadTracker } from '../tracking/headTracker';
import { startTilt, type Tilt } from '../tracking/tilt';
import { DebugPanel, RateCounter } from '../ui/debugPanel';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>('camera');
const overlay = $<HTMLCanvasElement>('overlay');
const startButton = $<HTMLButtonElement>('start');
const tiltButton = $<HTMLButtonElement>('tilt');
const debug = new DebugPanel($('debug'));

debug.set('Secure page', window.isSecureContext ? 'yes' : 'no', window.isSecureContext ? 'good' : 'bad');
debug.set('Camera', 'off');
debug.set('Face', '–');
debug.set('Head', '–');
debug.set('Screen', '–');
debug.set('Face AI', '–');
debug.set('Tilt', 'off');
debug.set('Connection', 'none (test page)');

function say(message: string, bad = false) {
  $('status').textContent = message;
  $('status').classList.toggle('bad', bad);
}
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));

startButton.addEventListener('click', async () => {
  startButton.disabled = true;
  try {
    say('Waiting for the camera');
    await startCamera(video);
    debug.set('Camera', `${video.videoWidth} × ${video.videoHeight}`, 'good');
    say('Loading face tracking');
    trackFace(await HeadTracker.create());
    say('');
    startButton.hidden = true;
  } catch (error) {
    say(text(error), true);
    startButton.disabled = false;
  }
});

function trackFace(head: HeadTracker) {
  const pen = overlay.getContext('2d')!;
  const frames = new RateCounter();
  const loop = () => {
    requestAnimationFrame(loop);
    frames.tick();
    head.update(video);

    // Same size as the video, so face points land in the right place.
    // This also handles turning the phone sideways.
    if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
      overlay.width = video.videoWidth;
      overlay.height = video.videoHeight;
    }
    pen.clearRect(0, 0, overlay.width, overlay.height);
    pen.fillStyle = '#ffb866';
    const size = overlay.width / 300;
    for (const point of head.landmarks ?? []) {
      pen.fillRect(point.x * overlay.width - size / 2, point.y * overlay.height - size / 2, size, size);
    }

    const p = head.position;
    debug.set('Face', p ? 'found' : 'not found', p ? 'good' : 'bad');
    debug.set('Head', p ? describeHead(p) : '–');
    debug.set('Screen', `${frames.perSecond} FPS`);
    debug.set('Face AI', `${head.trackMs.toFixed(0)} ms`);
  };
  requestAnimationFrame(loop);
}

tiltButton.addEventListener('click', async () => {
  try {
    await startTilt(showTilt);
    tiltButton.disabled = true;
    tiltButton.textContent = 'Tilt allowed, now tilt the phone';
  } catch (error) {
    say(text(error), true);
  }
});

function showTilt({ side, front }: Tilt) {
  $('tilt-ball').hidden = false;
  const limit = (degrees: number) => Math.max(-1, Math.min(1, degrees / 45)) * 26;
  // 50 degrees is roughly how people hold a phone, so call that the middle.
  const ball = $('tilt-ball').firstElementChild as HTMLElement;
  ball.style.transform = `translate(${limit(side)}px, ${limit(front - 50)}px)`;
  debug.set('Tilt', `${side.toFixed(0)}° side, ${front.toFixed(0)}° front`, 'good');
}
