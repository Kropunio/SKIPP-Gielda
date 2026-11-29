// Teksty ze scenariusza: podstawianie liczb ({nagroda} itd.), nazwy okresów tur i podział opisu na kartę.
// Czysta logika (bez DOM). Lista znaczników: docs/SCENARIO.md.
import { formatMoney } from './format.js';

const zl = (v) => {
  const g = Math.round(Number(v) * 100);
  return formatMoney(g, g % 100 ? {} : { decimals: 0 });
};

const joinPl = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} i ${list[list.length - 1]}` : String(list[0] ?? ''));

/** Wartości znaczników wyliczane z konfiguracji i listy zagadek. */
export function textVars(scenario) {
  const c = scenario.config;
  const puzzles = scenario.puzzles || [];
  const rewards = puzzles.map((p) => p.reward ?? c.puzzleReward);
  const same = rewards.every((r) => r === rewards[0]);
  return {
    kapital: zl(c.startCapital),
    tury: String(c.turns),
    minuty_tury: String(Math.round((c.turnSeconds / 60) * 10) / 10).replace('.', ','),
    sekundy_przerwy: String(breakSeconds(scenario)),
    limit: `${Math.round(c.positionLimit * 100)}%`,
    limit_przyklad: zl(c.startCapital * c.positionLimit),
    punkty: String(puzzles.length),
    nagroda: same ? zl(rewards[0] ?? c.puzzleReward) : 'kwota podana przy punkcie',
    nagroda_razem: zl(rewards.reduce((a, b) => a + b, 0)),
    podpowiedz: zl(c.hintPrice ?? 0),
    podpowiedzi_na_ture: String(c.hintsPerTurn ?? 1),
    tury_rankingu: joinPl([...(c.rankingPlannedTurns || [])].sort((a, b) => a - b).map((t) => `${t}.`)),
  };
}

/** Podmienia {znacznik} na wartość; nieznane znaczniki zostają bez zmian. */
export function fillText(text, scenario) {
  const vars = textVars(scenario);
  return String(text ?? '').replace(/\{([a-z_]+)\}/g, (m, key) => (Object.hasOwn(vars, key) ? vars[key] : m));
}

export const breakSeconds = (scenario) => scenario.config.breakSeconds ?? 60;

const monthNames = (turn) => (turn?.months || []).map((m) => m.name).filter(Boolean);

/** „Grudzień–Luty” (short: „Gru–Lut”); gdy brak nazw miesięcy — pusty tekst. */
export function periodName(turn, { short = false } = {}) {
  const names = monthNames(turn);
  if (!names.length) return '';
  const cut = (n) => (short ? n.slice(0, 3) : n);
  return names.length === 1 ? cut(names[0]) : `${cut(names[0])}–${cut(names[names.length - 1])}`;
}

/** Tytuł tury bez „Tura 2 ·” i z miesiącami słownie zamiast cyfr rzymskich: „Grudzień–Luty · Zima i zimowiska”. */
export function turnTitle(turn) {
  const rest = String(turn?.label ?? '')
    .replace(/^Tura \d+\s*·\s*/, '')
    .split('·')
    .map((s) => s.trim())
    .filter((s) => s && !/^[IVX]+\s*[–-]\s*[IVX]+$/.test(s));
  return [periodName(turn), ...rest].filter(Boolean).join(' · ') || String(turn?.label ?? '');
}

/**
 * Opis aktywa → karta. Linie „Etykieta: treść” (np. „Mocne strony: …”) trafiają do tabelki,
 * pierwsza krótka linia przed pustym wierszem to metryczka, reszta to akapity.
 */
export function profileOf(description) {
  const blocks = String(description ?? '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const facts = [];
  const paragraphs = [];
  let intro = '';
  blocks.forEach((block, i) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const parsed = lines.map((l) => /^([^:.]{3,28}):\s+(.+)$/.exec(l));
    if (lines.length >= 2 && parsed.every(Boolean)) { for (const m of parsed) facts.push({ label: m[1], value: m[2] }); return; }
    if (i === 0 && blocks.length > 1 && lines.length === 1 && lines[0].length <= 90) { intro = lines[0]; return; }
    paragraphs.push(lines.join('\n'));
  });
  return { intro, paragraphs, facts };
}
