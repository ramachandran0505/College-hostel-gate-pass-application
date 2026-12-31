export type ClockFn = () => Date;

let currentClock: ClockFn = () => new Date();

export function nowUtc(): Date {
  return currentClock();
}

export function setClockForTests(fn: ClockFn): void {
  currentClock = fn;
}

export function resetClock(): void {
  currentClock = () => new Date();
}
