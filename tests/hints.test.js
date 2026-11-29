// Testy płatnych podpowiedzi (zdarzenie 'hint'): silnik + LocalStore.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replay, balanceBreakdown, hintDirection, validateHint, PHASE } from '../js/engine.js';
import { LocalStore } from '../js/store.js';
import { transactionsCsv } from '../js/export.js';

const base = JSON.parse(readFileSync(new URL('../data/scenario.json', import.meta.url), 'utf8'));
const scenario = { ...base, config: { ...base.config, hintPrice: 300, hintsPerTurn: 2 } };
const stocks = scenario.assets.filter((a) => a.type === 'stock');

function game() {
  const teams = [{ id: 't1', name: 'Alfa' }];
  const events = [];
  let id = 0; let now = 1_700_000_000_000;
  const push = (type, teamId, payload, turn) => { events.push({ id: ++id, type, teamId, turn, at: now, payload }); now += 1000; };
  return {
    events,
    st: () => replay(scenario, teams, events),
    start: (t) => push('turn', null, { action: 'start', turn: t, duration: 600 }, t),
    close: (t) => push('turn', null, { action: 'close', turn: t }, t),
    hint: (asset, turn) => push('hint', 't1', { asset }, turn),
    adjust: (amount) => push('adjustment', 't1', { amount, note: '' }, null),
  };
}

test('hintDirection z kursów', () => {
  assert.equal(hintDirection({ prices: [100, 110] }, 1), 'up');
  assert.equal(hintDirection({ prices: [100, 90] }, 1), 'down');
  assert.equal(hintDirection({ prices: [100, 100] }, 1), 'flat');
  assert.equal(hintDirection({ prices: [100, null] }, 1), null);
});

test('podpowiedź: koszt, limit 2 na turę, bez duplikatów, rozpiska salda się zgadza', () => {
  const g = game();
  g.hint(stocks[0].id, 0);
  let st = g.st();
  assert.equal(st.results.get(1).ok, false, 'przed startem tury odrzucona');
  g.start(1);
  g.hint(stocks[0].id, 1);
  g.hint(stocks[0].id, 1); // duplikat
  g.hint(stocks[1].id, 1);
  g.hint(stocks[2].id, 1); // ponad limit
  g.hint('idx', 1);        // indeks to nie drużyna
  st = g.st();
  const t = st.teams.get('t1');
  assert.equal(t.hints.length, 2);
  assert.equal(t.cash, 1_000_000 - 2 * 30_000);
  assert.match(st.results.get(4).error, /już/);
  assert.match(st.results.get(6).error, /Limit/);
  assert.match(st.results.get(7).error, /drużyn/);
  const b = balanceBreakdown(scenario, t, st.priceIndex);
  assert.equal(b.hints, -60_000);
  assert.ok(b.consistent);
  g.close(1); g.start(2);
  g.hint(stocks[2].id, 2);
  st = g.st();
  assert.equal(st.teams.get('t1').hints.length, 3, 'w nowej turze limit od nowa');
  assert.ok(balanceBreakdown(scenario, st.teams.get('t1'), st.priceIndex).consistent);
  assert.match(transactionsCsv(scenario, st), /podpowiedź/);
});

test('podpowiedź wymaga gotówki i jest wyłączona przy hintPrice 0', () => {
  const g = game();
  g.start(1);
  g.adjust(-1_000_000 + 100);
  g.hint(stocks[0].id, 1);
  const st = g.st();
  assert.match(st.results.get(3).error, /gotówki/);
  const off = { ...scenario, config: { ...scenario.config, hintPrice: 0 } };
  assert.match(validateHint(off, st.teams.get('t1'), stocks[0].id, { phase: PHASE.OPEN, turn: 1 }).error, /wyłączone/);
});

class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }

test('LocalStore: teamHint zwraca kierunek, teamHints dla drugiego telefonu', async () => {
  const store = new LocalStore('h', new Mem());
  await store.init();
  try {
    await store.hostSetup('12345678', scenario.config.turns);
    await store.hostSyncScenario('12345678', scenario);
    const team = await store.hostCreateTeam('12345678', 'Alfa');
    await assert.rejects(store.teamHint(team.id, team.code, stocks[0].id), /trakcie tury/);
    await store.hostStartTurn('12345678', 600);
    const dir = await store.teamHint(team.id, team.code, stocks[0].id);
    assert.equal(dir, hintDirection(stocks[0], 1));
    await assert.rejects(store.teamHint(team.id, team.code, stocks[0].id), /już/);
    await store.teamHint(team.id, team.code, stocks[1].id);
    await assert.rejects(store.teamHint(team.id, team.code, stocks[2].id), /Limit/);
    await assert.rejects(store.teamHint(team.id, '000000', stocks[2].id), /kod/);
    const list = await store.teamHints(team.id, team.code);
    assert.deepEqual(list.map((h) => h.asset), [stocks[0].id, stocks[1].id]);
    assert.equal(list[1].direction, hintDirection(stocks[1], 1));
  } finally { store.close(); }
});
