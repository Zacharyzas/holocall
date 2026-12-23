// The page's side of the vision worker: hand it frames, get depth back.
import type { DepthDetail, FromWorker, ToWorker, VisionResult } from './messages';

export class VisionClient {
  backend = 'loading';
  onResult: (result: VisionResult) => void = () => {};
  onError: (message: string) => void = () => {};

  private worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
  private busy = false;
  private lastVideoTime = -1;

  load(detail: DepthDetail, onProgress: (message: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      let ready = false;
      const fail = (message: string) => {
        this.busy = false;
        if (ready) this.onError(message);
        else reject(new Error(message));
      };
      this.worker.onerror = (event) => fail(event.message || 'The AI worker could not start');
      this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'progress') onProgress(data.message);
        else if (data.type === 'error') fail(data.message);
        else if (data.type === 'ready') {
          ready = true;
          this.backend = data.backend;
          resolve();
        } else {
          this.busy = false;
          this.onResult(data);
        }
      };
      this.send({ type: 'load', detail });
    });
  }

  updateSettings(smoothing: number, detail: DepthDetail) {
    this.send({ type: 'settings', smoothing, detail });
  }

  /**
   * Send the current video frame, unless the AI is still busy or has already seen it.
   * Skipping frames is better than queueing them: a queue would make the picture lag
   * further and further behind real life.
   */
  async offerFrame(video: HTMLVideoElement) {
    if (this.busy || video.currentTime === this.lastVideoTime) return;
    this.busy = true;
    this.lastVideoTime = video.currentTime;
    try {
      const bitmap = await createImageBitmap(video);
      this.send({ type: 'frame', bitmap }, [bitmap]);
    } catch {
      this.busy = false; // the camera had no picture ready; try again next frame
    }
  }

  private send(message: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer);
  }
}
