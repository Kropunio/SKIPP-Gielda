import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateScenario } from '../js/scenario.js';
import { fillText, turnTitle, periodName, profileOf } from '../js/scenario-text.js';

const template = JSON.parse(readFileSync(new URL('../data/scenario.template.json', import.meta.url), 'utf8'));

test('szablon scenariusza przechodzi walidację', () => {
  const v = validateScenario(template);
  assert.deepEqual(v.errors, []);
  assert.deepEqual(v.warnings, []);
});

test('znaczniki biorą liczby ze scenariusza', () => {
  const out = fillText('{punkty} × {nagroda} = {nagroda_razem}; limit {limit}; {nieznany}', template);
  assert.equal(out.replace(/\s/g, ' '), '2 × 400 zł = 800 zł; limit 40%; {nieznany}');
});

test('okres tury słownie zamiast cyfr rzymskich', () => {
  const turn = { label: 'Tura 2 · XII–II · Zima i zimowiska', months: [{ name: 'Grudzień' }, { name: 'Styczeń' }, { name: 'Luty' }] };
  assert.equal(turnTitle(turn), 'Grudzień–Luty · Zima i zimowiska');
  assert.equal(periodName(turn, { short: true }), 'Gru–Lut');
});

test('opis drużyny dzieli się na metryczkę, akapity i tabelkę', () => {
  const p = profileOf(template.assets.find((a) => a.id === 'alfa').description);
  assert.match(p.intro, /^harcerska/);
  assert.equal(p.paragraphs.length, 1);
  assert.equal(p.facts.length, 5);
  assert.deepEqual(profileOf('Jedno zdanie opisu.'), { intro: '', paragraphs: ['Jedno zdanie opisu.'], facts: [] });
});
