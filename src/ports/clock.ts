/** Time, injected so tests control it. */
export interface Clock {
  now(): Date;
  setInterval(fn: () => void, ms: number): { stop(): void };
}
