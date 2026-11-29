// Test migracji 004 (podpowiedzi) na Postgresie w WASM (pglite).
// Użycie: npm i --no-save @electric-sql/pglite && node tests/sql/hints.pglite.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const R = new URL('../../', import.meta.url).href;
const { puzzleHashes, hintDirection } = await import(R + 'js/engine.js');
const base = JSON.parse(readFileSync(new URL('data/scenario.json', R), 'utf8'));
const scenario = { ...base, config: { ...base.config, hintPrice: 300, hintsPerTurn: 2 } };

const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`create role anon nologin; create role authenticated nologin; create schema extensions; create publication supabase_realtime;`);
for (const f of ['001_init.sql', '002_hide_future_and_lockout.sql', '003_clock_and_undo.sql', '004_hints.sql', '004_hints.sql']) {
  await db.exec(readFileSync(new URL('supabase/migrations/' + f, R), 'utf8'));
}
console.log('migracje OK (2x 004)');

const q = async (sql, params) => (await db.query(sql, params)).rows;
const rpc = async (name, args) => {
  await db.exec('set role anon');
  try {
    const keys = Object.keys(args);
    return await q(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, keys.map((k) => args[k]));
  } finally { await db.exec('reset role'); }
};
const val = async (name, args) => (await rpc(name, args))[0][name];

await q(`select public.admin_init_game('t','pinpin12',${scenario.config.turns})`);
const up = structuredClone(scenario);
up.puzzles = up.puzzles.map((p) => { const { answers, ...rest } = p; return { ...rest, answerHashes: puzzleHashes(p) }; });
await rpc('host_upload_scenario', { p_game: 't', p_pin: 'pinpin12', p_scenario: JSON.stringify(up) });
const team = (await rpc('host_create_team', { p_game: 't', p_pin: 'pinpin12', p_name: 'Alfa' }))[0];
const stocks = scenario.assets.filter((a) => a.type === 'stock');
const H = (asset, code = team.code) => val('team_hint', { p_game: 't', p_team: team.id, p_code: code, p_asset: asset });

await assert.rejects(H(stocks[0].id), /trakcie tury/);
await rpc('host_start_turn', { p_game: 't', p_pin: 'pinpin12', p_duration: 600 });
assert.equal(await H(stocks[0].id), hintDirection(stocks[0], 1));
assert.equal(await H(stocks[0].id), 'already');
await assert.rejects(H('idx'), /drużyn/);
assert.equal(await H(stocks[1].id), hintDirection(stocks[1], 1));
assert.equal(await H(stocks[2].id), 'limit');
assert.equal(await H(stocks[2].id, team.code === '000000' ? '111111' : '000000'), 'denied');
const ev = await q(`select type, turn, payload from public.events where type = 'hint' order by id`);
assert.equal(ev.length, 2);
assert.ok(ev.every((e) => Object.keys(e.payload).join() === 'asset'), 'kierunek nie trafia do tabeli events');
const mine = await rpc('team_hints', { p_game: 't', p_team: team.id, p_code: team.code });
assert.deepEqual(mine.map((r) => r.direction), [hintDirection(stocks[0], 1), hintDirection(stocks[1], 1)]);
assert.equal((await rpc('team_hints', { p_game: 't', p_team: team.id, p_code: '999999' })).length, 0);
await rpc('host_close_turn', { p_game: 't', p_pin: 'pinpin12' });
await assert.rejects(H(stocks[2].id), /trakcie tury/);
// wyłączone podpowiedzi
up.config.hintPrice = 0;
await rpc('host_upload_scenario', { p_game: 't', p_pin: 'pinpin12', p_scenario: JSON.stringify(up) });
await rpc('host_start_turn', { p_game: 't', p_pin: 'pinpin12', p_duration: 600 });
assert.equal(await H(stocks[2].id), 'off');
console.log('team_hint / team_hints OK');
