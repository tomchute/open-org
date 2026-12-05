import type { Clock } from "../../src/ports/clock.js";

interface Timer {
  id: number;
  fn: () => void;
  ms: number;
  next: number;
}

/** A controllable clock. `advance` fires due interval handlers synchronously, in time order. */
export class FakeClock implements Clock {
  readonly calls: { method: string; args: unknown[] }[] = [];
  private current: number;
  private timers: Timer[] = [];
  private nextId = 1;

  constructor(start: Date | string = "2026-01-05T09:00:00.000Z") {
    this.current = new Date(start).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  /** Jump to a time without firing handlers. */
  setNow(date: Date | string): void {
    this.current = new Date(date).getTime();
  }

  setInterval(fn: () => void, ms: number): { stop(): void } {
    this.calls.push({ method: "setInterval", args: [ms] });
    const timer: Timer = { id: this.nextId++, fn, ms, next: this.current + ms };
    this.timers.push(timer);
    return {
      stop: () => {
        this.timers = this.timers.filter((t) => t.id !== timer.id);
      },
    };
  }

  get activeTimers(): number {
    return this.timers.length;
  }

  advance(ms: number): void {
    const target = this.current + ms;
    for (;;) {
      const due = this.timers.filter((t) => t.next <= target).sort((a, b) => a.next - b.next || a.id - b.id)[0];
      if (!due) break;
      this.current = due.next;
      due.next += due.ms;
      due.fn();
    }
    this.current = target;
  }
}
