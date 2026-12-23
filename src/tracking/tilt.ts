// Reads how the phone is tilted. This is the backup for when no face is visible.

export interface Tilt {
  /** Left/right tilt in degrees. */
  side: number;
  /** Front/back tilt in degrees. 0 = flat on a table, 90 = upright. */
  front: number;
}

// iPhones add this function; other browsers don't have it.
type AskingEvent = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

/** Must be called from a button tap, because iPhones ignore the request otherwise. */
export async function startTilt(onTilt: (tilt: Tilt) => void): Promise<void> {
  if (typeof DeviceOrientationEvent === 'undefined') {
    throw new Error('This device has no tilt sensor.');
  }
  const answer = await (DeviceOrientationEvent as AskingEvent).requestPermission?.();
  if (answer === 'denied') {
    throw new Error('Tilt was blocked. Close this tab, open the page again and tap Allow.');
  }
  window.addEventListener('deviceorientation', (event) => {
    // Laptops send an event with empty values. Only report real readings.
    if (event.gamma !== null && event.beta !== null) onTilt({ side: event.gamma, front: event.beta });
  });
}
