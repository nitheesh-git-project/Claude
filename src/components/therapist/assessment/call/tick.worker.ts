// A clock for the call-measuring loop. The physiotherapist may be looking at
// the Meet tab while the cockpit's tab is behind it, and a browser slows a
// hidden tab's own timers to one a second; a worker's timers are not slowed.
// Each tick is asked for, so a slow frame never leaves a queue behind it.
const FRAME_MS = 50;

self.onmessage = () => {
  setTimeout(() => (self as unknown as { postMessage: (m: number) => void }).postMessage(0), FRAME_MS);
};

export {};
