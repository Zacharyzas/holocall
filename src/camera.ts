/** Turn on the front camera and wait until it shows a picture. */
export async function startCamera(video: HTMLVideoElement): Promise<void> {
  if (!navigator.mediaDevices) {
    throw new Error('The camera needs a secure page. Check that the address starts with https://');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    });
  } catch (error) {
    throw new Error(explain(error));
  }
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true; // without this, iPhones open the video full screen
  await video.play();
}

function explain(error: unknown): string {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'Camera access was blocked. Allow the camera for this page, then reload.';
    case 'NotFoundError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
      return 'Another app is using the camera. Close it, then try again.';
    default:
      return `The camera did not start: ${error instanceof Error ? error.message : error}`;
  }
}
