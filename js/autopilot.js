// Automatyczne tury (panel prowadzącego): czysta decyzja „co i kiedy zrobić” + zegar, który nie zwalnia w tle.
import { PHASE, GRACE_MS } from './engine.js';

/** Zapas po włączeniu automatu, gdy tura już się skończyła — jest czas, żeby się rozmyślić. */
const ARM_MS = 5000;

/**
 * Następny krok automatu albo null.
 * Pierwszej tury nigdy nie startuje sam; na pauzie czeka.
 * enabledSince: od kiedy automat jest włączony (przerwa liczy się nie wcześniej niż od tej chwili).
 * closedAt: czas zamknięcia bieżącej tury (ms) albo null.
 * Zwraca { action: 'close'|'start', turn (której dotyczy), at (ms) }.
 */
export function autoStep({ phase, turn, turns, startedAt, duration, pausedAt, closedAt, enabledSince, breakSec }) {
  if (phase === PHASE.OPEN) {
    if (pausedAt != null || startedAt == null || !duration) return null;
    // GRACE_MS: transakcje wysłane w ostatniej chwili muszą zdążyć dojść przed zamknięciem
    return { action: 'close', turn, at: Math.max(startedAt + duration * 1000 + GRACE_MS + 500, enabledSince + ARM_MS) };
  }
  if (phase === PHASE.CLOSED && turn < turns) {
    return { action: 'start', turn: turn + 1, at: Math.max(closedAt ?? 0, enabledSince) + breakSec * 1000 };
  }
  return null;
}

/**
 * Tyka co `ms`. Zwykły setInterval w karcie schowanej w tle potrafi zwolnić do raz na minutę,
 * dlatego zegar działa w osobnym wątku (Web Worker); gdyby się nie dało, zostaje setInterval.
 */
export function startTicker(fn, ms = 500) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${Number(ms)});`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = fn;
    return () => worker.terminate();
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}
