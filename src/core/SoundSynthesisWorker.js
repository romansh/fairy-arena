// Background worker that synthesises the game's procedural sounds while the
// page is loading, so nothing has to be generated on the first click.
// Each finished sound is posted back with its sample buffer transferred.
import { runSynthesisJob } from './SoundSynthesis.js';

self.onmessage = (event) => {
  try {
    runSynthesisJob(event.data, (message, transfer) => {
      self.postMessage(message, transfer);
    });
  } catch (error) {
    self.postMessage({ type: 'error', jobId: event.data?.jobId ?? 0, message: String(error?.message ?? error) });
  }
};
