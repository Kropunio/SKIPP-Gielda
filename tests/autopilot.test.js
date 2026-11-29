import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoStep } from '../js/autopilot.js';

const base = { turn: 3, turns: 8, startedAt: 1_000_000, duration: 480, pausedAt: null, closedAt: null, enabledSince: 0, breakSec: 60 };

test('pierwsza tura i koniec gry: automat nic nie robi', () => {
  assert.equal(autoStep({ ...base, phase: 'lobby', turn: 0 }), null);
  assert.equal(autoStep({ ...base, phase: 'finished', turn: 8 }), null);
  assert.equal(autoStep({ ...base, phase: 'closed', turn: 8, closedAt: 5 }), null);
});

test('otwarta tura: zamknięcie po czasie z zapasem na spóźnione transakcje', () => {
  const step = autoStep({ ...base, phase: 'open' });
  assert.equal(step.action, 'close');
  assert.equal(step.turn, 3);
  assert.equal(step.at, 1_000_000 + 480_000 + 3500);
});

test('pauza wstrzymuje automat', () => {
  assert.equal(autoStep({ ...base, phase: 'open', pausedAt: 1_200_000 }), null);
});

test('po przerwie startuje następna tura', () => {
  assert.deepEqual(autoStep({ ...base, phase: 'closed', closedAt: 2_000_000 }), { action: 'start', turn: 4, at: 2_060_000 });
});

test('włączenie dawno po zamknięciu nie startuje tury od razu', () => {
  const step = autoStep({ ...base, phase: 'closed', closedAt: 2_000_000, enabledSince: 9_000_000 });
  assert.equal(step.at, 9_060_000);
});

test('włączenie po upływie czasu tury daje chwilę na rozmyślenie się', () => {
  const step = autoStep({ ...base, phase: 'open', enabledSince: 9_000_000 });
  assert.equal(step.at, 9_005_000);
});
