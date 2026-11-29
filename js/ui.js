// Wspólne elementy UI (bez logiki gry): toasty, okna dialogowe, tabele, wykres SVG, rozpiska salda.
import { escapeHtml, formatMoney, formatPercent, formatInt } from './format.js';
import { icon } from './icons.js';
import { isUnitAsset, priceOf, priceChange, balanceBreakdown, tradableAssets } from './engine.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Tekst ze scenariusza → bezpieczny HTML z zachowaniem nowych linii. */
export const text = (s) => escapeHtml(s).replace(/\n/g, '<br>');

export const PHASE_LABEL = {
  lobby: 'Przed startem',
  open: 'Handel otwarty',
  closed: 'Tura zamknięta',
  finished: 'Koniec gry',
};

/** Tekst zegara poza otwartą turą. */
export const IDLE_CLOCK = { lobby: 'Start', closed: 'Przerwa', finished: 'Koniec' };

export function money(g, opts) { return `<span class="num">${escapeHtml(formatMoney(g, opts))}</span>`; }
export function signedClass(v) { return v > 0 ? 'up' : v < 0 ? 'down' : ''; }
export function changeHtml(ch) {
  if (!ch || ch.change == null) return '<span class="muted">—</span>';
  const arrow = ch.change > 0 ? '▲' : ch.change < 0 ? '▼' : '–';
  return `<span class="num ${signedClass(ch.change)}">${arrow} ${escapeHtml(formatPercent(ch.change, { sign: true }))}</span>`;
}

// ---------------------------------------------------------------- toasty

export function toast(msg, kind = '') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'bad' ? 'alert' : kind === 'ok' ? 'check' : 'alert')}<span></span>`;
  el.querySelector('span').textContent = /\.\s+\S/.test(msg) ? msg : msg.replace(/\.$/, '');
  box.replaceChildren(el); // jeden toast naraz
  box.classList.toggle('corner', !document.querySelector('.tabs'));
  setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3500);
}

// ---------------------------------------------------------------- dialogi

/** Otwiera <dialog>; zwraca { el, body, close, setTitle }. */
export function openDialog(title, bodyHtml = '', { onClose } = {}) {
  const dlg = document.createElement('dialog');
  dlg.innerHTML = `<div class="dlg-head"><h2 class="dlg-title">${escapeHtml(title)}</h2><button class="x ghost" aria-label="Zamknij">${icon('x', 20)}</button></div><div class="dlg-body">${bodyHtml}</div>`;
  document.body.appendChild(dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  dlg.querySelector('.x').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.showModal();
  return { el: dlg, body: dlg.querySelector('.dlg-body'), close, setTitle: (t) => { dlg.querySelector('.dlg-title').textContent = t; } };
}

export function confirmDialog(title, message, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    let answered = false;
    const d = openDialog(title, `<p>${text(message)}</p><div class="row" style="justify-content:flex-end;margin-top:16px">
      <button class="ghost" data-a="no">Anuluj</button><button class="${danger ? 'danger' : 'primary'}" data-a="yes">${escapeHtml(okLabel)}</button></div>`,
    { onClose: () => { if (!answered) resolve(false); } });
    d.body.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      answered = true;
      resolve(a === 'yes');
      d.close();
    });
  });
}

/** Zachowuje wartości i fokus pól [data-keep] przy ponownym renderowaniu kontenera. */
export function rerender(container, html) {
  const kept = {};
  let focusKey = null;
  let sel = null;
  for (const el of container.querySelectorAll('[data-keep]')) {
    kept[el.dataset.keep] = el.value;
    if (el === document.activeElement) { focusKey = el.dataset.keep; sel = [el.selectionStart, el.selectionEnd]; }
  }
  container.innerHTML = html;
  for (const el of container.querySelectorAll('[data-keep]')) {
    if (kept[el.dataset.keep] != null) el.value = kept[el.dataset.keep];
    if (el.dataset.keep === focusKey) { el.focus(); try { el.setSelectionRange(...sel); } catch { /* np. type=number */ } }
  }
}

// ---------------------------------------------------------------- rozpiska salda

export function breakdownHtml(scenario, team, idx) {
  const b = balanceBreakdown(scenario, team, idx);
  const cash = scenario.assets.find((a) => a.type === 'cash');
  const neutral = (cls) => cls.includes('total') || cls.includes('start');
  const row = (label, amount, cls = '') => `<tr class="${cls}"><td>${label}</td><td class="num right ${neutral(cls) ? '' : signedClass(amount)}">${escapeHtml(formatMoney(amount, { sign: !cls.includes('total') && !cls.includes('start') }))}</td></tr>`;
  let html = '<table class="breakdown"><tbody>';
  html += row('Kapitał startowy', b.start, 'start');
  html += row(`Inflacja na gotówce (${escapeHtml(cash.name)})`, b.inflation);
  if (b.interest || scenario.assets.some((a) => a.type === 'bond')) html += row('Odsetki z obligacji', b.interest);
  for (const a of b.assets) {
    if (a.type === 'bond' && a.pl === 0) continue;
    const detail = isUnitAsset(scenario.assets.find((x) => x.id === a.id))
      ? `${formatInt(a.qty)} szt. · wartość ${formatMoney(a.value)}` : `wartość ${formatMoney(a.value)}`;
    html += row(`Zysk/strata: ${escapeHtml(a.name)}<div class="muted small">${escapeHtml(detail)}</div>`, a.pl);
  }
  html += row('Dotacje za zagadki', b.puzzles);
  if (b.hints) html += row('Zakupione podpowiedzi', b.hints);
  html += row('Korekty prowadzącego', b.adjustments);
  for (const adj of b.adjustmentsList) {
    html += `<tr class="sub"><td>${escapeHtml(adj.note || 'bez opisu')}</td><td class="num right">${escapeHtml(formatMoney(adj.amount, { sign: true }))}</td></tr>`;
  }
  html += row('Razem = wartość portfela', b.total, 'total');
  html += '</tbody></table>';
  if (!b.consistent) html += `<p class="err">Uwaga: suma rozpiski (${escapeHtml(formatMoney(b.sum))}) różni się od wartości portfela — zgłoś prowadzącemu.</p>`;
  return html;
}

// ---------------------------------------------------------------- ranking

export function rankingHtml(rows, meId = null) {
  if (!rows.length) return '<p class="muted">Brak zespołów.</p>';
  return `<table><thead><tr><th>#</th><th>Zespół</th><th class="num">Wartość portfela</th></tr></thead><tbody>${rows
    .map((r) => `<tr class="${r.teamId === meId ? 'me' : ''}"><td>${r.rank}</td><td>${escapeHtml(r.name)}</td><td class="num">${escapeHtml(formatMoney(r.total))}</td></tr>`)
    .join('')}</tbody></table>`;
}

// ---------------------------------------------------------------- tabela kursów

export function priceRows(scenario, idx) {
  return tradableAssets(scenario).map((a) => ({
    asset: a,
    price: isUnitAsset(a) ? priceOf(a, idx) : null,
    change: priceChange(a, idx),
  }));
}

// ---------------------------------------------------------------- wykres SVG

// Jeden akcent na wykres (to, co śledzimy), reszta w neutralnych stopniach; serie rozpoznajemy po etykietach przy końcu linii.
const ACCENT = '#e8a93a';
const NEUTRALS = ['#efe9de', '#aaa398', '#8a847a', '#6c675e', '#57534b', '#47433d'];

/**
 * Wykres wartości aktywów (kurs znormalizowany: start = 100) od indeksu 0 do upTo.
 * Indeks wyróżniony grubą linią; etykiety dla indeksu i skrajnych aktywów.
 */
export function chartSvg(scenario, upTo, { width = 960, height = 360, labelsX } = {}) {
  const series = scenario.assets.filter((a) => a.type === 'index' || a.type === 'stock');
  const n = scenario.config.turns + 1;
  const last = Math.max(0, Math.min(upTo, n - 1));
  const padL = 46, padR = 150, padT = 16, padB = 34;
  const W = width - padL - padR, H = height - padT - padB;
  const norm = (a, i) => (a.prices[0] > 0 ? (a.prices[i] / a.prices[0]) * 100 : 100);
  let min = 100, max = 100;
  for (const a of series) for (let i = 0; i <= last; i++) { const v = norm(a, i); min = Math.min(min, v); max = Math.max(max, v); }
  const span = Math.max(10, max - min);
  min = Math.floor((min - span * 0.08) / 5) * 5;
  max = Math.ceil((max + span * 0.08) / 5) * 5;
  const x = (i) => padL + (n === 1 ? 0 : (i / (n - 1)) * W);
  const y = (v) => padT + H - ((v - min) / (max - min)) * H;
  const labels = labelsX || Array.from({ length: n }, (_, i) => (i < n - 1 ? `T${i + 1}` : 'Koniec'));

  let s = `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="Wykres kursów aktywów">`;
  // siatka
  const step = (max - min) / 4;
  for (let k = 0; k <= 4; k++) {
    const v = min + step * k;
    s += `<line x1="${padL}" x2="${padL + W}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(239,233,222,.08)" stroke-width="1"/>`;
    s += `<text x="${padL - 6}" y="${y(v) + 4}" fill="#8a847a" font-size="12" text-anchor="end">${Math.round(v)}</text>`;
  }
  s += `<line x1="${padL}" x2="${padL + W}" y1="${y(100)}" y2="${y(100)}" stroke="#8a847a" stroke-dasharray="4 4" stroke-width="1"/>`;
  labels.forEach((l, i) => { s += `<text x="${x(i)}" y="${height - 10}" fill="${i <= last ? '#efe9de' : '#4a463f'}" font-size="13" text-anchor="middle">${escapeHtml(l)}</text>`; });

  if (last === 0) {
    s += `<text x="${padL + W / 2}" y="${padT + H / 2 - 24}" fill="#8a847a" font-size="16" text-anchor="middle">Wykres pojawi się po pierwszej turze</text></svg>`;
    return s;
  }
  const finals = series.map((a) => ({ a, v: norm(a, last) })).sort((p, q) => q.v - p.v);
  const labelled = new Set([finals[0]?.a.id, finals[1]?.a.id, finals[finals.length - 1]?.a.id, finals[finals.length - 2]?.a.id]);
  const ordered = [...series.filter((a) => a.type !== 'index'), ...series.filter((a) => a.type === 'index')];
  const labelsOut = [];
  ordered.forEach((a, k) => {
    const isIdx = a.type === 'index';
    const color = isIdx ? ACCENT : '#aaa398';
    const pts = Array.from({ length: last + 1 }, (_, i) => `${x(i).toFixed(1)},${y(norm(a, i)).toFixed(1)}`).join(' ');
    s += `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${isIdx ? 3 : 1.5}" stroke-opacity="${isIdx ? 1 : 0.4}" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (isIdx || labelled.has(a.id)) labelsOut.push({ a, color, isIdx, y: y(norm(a, last)) });
  });
  // rozsunięcie etykiet, żeby się nie nakładały
  labelsOut.sort((p, q) => p.y - q.y);
  for (let i = 1; i < labelsOut.length; i++) if (labelsOut[i].y - labelsOut[i - 1].y < 16) labelsOut[i].y = labelsOut[i - 1].y + 16;
  for (const l of labelsOut) {
    const name = l.a.ticker || l.a.name;
    s += `<text x="${x(last) + 8}" y="${l.y + 4}" fill="${l.color}" font-size="${l.isIdx ? 15 : 13}" font-weight="${l.isIdx ? 600 : 400}">${escapeHtml(name)} ${Math.round(norm(l.a, last))}</text>`;
  }
  s += '</svg>';
  return s;
}

const NICE_STEPS = [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 50000];
const niceStep = (raw) => NICE_STEPS.find((v) => v >= raw) ?? Math.ceil(raw / 50000) * 50000;
const fmtZl = (zl) => Math.round(zl).toLocaleString('pl-PL', { useGrouping: 'always' });

/**
 * Wykres wartości portfeli (zł) po turach; series = wealthSeries(...) (wartości w groszach).
 * teamIds: które zespoły rysować (gracz dostaje tylko swój — cudze wartości są ukryte do odsłonięcia rankingu);
 * highlightId: zespół wyróżniony grubą linią; endLabels: 'name' (nazwa + wartość przy końcu linii),
 * 'short' (sama nazwa, na wąski ekran), 'value' (tylko wartość), 'none'; startZl: linia kapitału startowego (przerywana).
 * Identyfikacja: legenda przy końcu linii (kolor + nazwa w kolorze tekstu), tooltip (<title>) na każdym punkcie.
 */
export function wealthChartSvg(series, { width = 960, height = 360, teamIds = null, highlightId = null, endLabels = 'name', startZl = null } = {}) {
  const teams = series.teams.filter((t) => !teamIds || teamIds.includes(t.id));
  const labels = series.labels;
  const n = labels.length;
  const padL = 58;
  const padR = endLabels === 'name' ? 190 : endLabels === 'short' ? 84 : endLabels === 'value' ? 64 : 16;
  const padT = 14, padB = 34;
  const W = width - padL - padR, H = height - padT - padB;
  const zl = (g) => (g == null ? null : g / 100);
  const vals = teams.flatMap((t) => t.values.map(zl)).filter((v) => v != null);
  if (startZl != null) vals.push(startZl);
  let s = `<svg viewBox="0 0 ${width} ${height}" class="chart" role="img" aria-label="Wartość portfeli zespołów w czasie">`;
  if (n < 2 || !vals.length) {
    s += `<text x="${width / 2}" y="${height / 2}" fill="#8a847a" font-size="16" text-anchor="middle">Wykres pojawi się po pierwszej turze</text></svg>`;
    return s;
  }
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(hi - lo, 1000);
  const step = niceStep(span / 4);
  const min = Math.max(0, Math.floor((lo - span * 0.06) / step) * step);
  const max = Math.ceil((hi + span * 0.06) / step) * step;
  const x = (i) => padL + (i / (n - 1)) * W;
  const y = (v) => padT + H - ((v - min) / (max - min)) * H;

  for (let v = min; v <= max + 1e-9; v += step) {
    s += `<line x1="${padL}" x2="${padL + W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="rgba(239,233,222,.08)" stroke-width="1"/>`;
    s += `<text x="${padL - 6}" y="${(y(v) + 5).toFixed(1)}" fill="#8a847a" font-size="14" text-anchor="end">${fmtZl(v)}</text>`;
  }
  if (startZl != null) {
    s += `<line x1="${padL}" x2="${padL + W}" y1="${y(startZl).toFixed(1)}" y2="${y(startZl).toFixed(1)}" stroke="#8a847a" stroke-dasharray="4 4" stroke-width="1"/>`;
  }
  labels.forEach((l, i) => {
    s += `<text x="${(x(i) + (i === 0 ? 8 : 0)).toFixed(1)}" y="${height - 10}" fill="#efe9de" font-size="14" text-anchor="${i === 0 ? 'end' : 'middle'}">${escapeHtml(l)}</text>`;
  });

  const ends = [];
  const lastOf = (t) => [...t.values].reverse().find((g) => g != null) ?? -Infinity;
  const order = [...teams].sort((p, q) => lastOf(q) - lastOf(p)).map((t) => t.id);
  const drawOrder = [...teams].sort((p, q) => (p.id === highlightId) - (q.id === highlightId));
  drawOrder.forEach((t) => {
    const place = order.indexOf(t.id);
    const accented = highlightId != null ? t.id === highlightId : teams.length === 1 || place === 0;
    const color = accented ? ACCENT : NEUTRALS[Math.min(place, NEUTRALS.length - 1)];
    const isHi = accented && (highlightId != null || teams.length > 1);
    const dim = false;
    const pts = [];
    t.values.forEach((g, i) => { if (g != null) pts.push({ px: x(i), py: y(zl(g)), g, i }); });
    if (!pts.length) return;
    const w = accented ? 3 : 1.5;
    s += `<polyline points="${pts.map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" stroke-opacity="${dim ? 0.4 : 1}"/>`;
    for (const p of (accented ? pts : pts.slice(-1))) {
      s += `<circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${accented ? 4 : 2.5}" fill="${color}" fill-opacity="${dim ? 0.4 : 1}"><title>${escapeHtml(t.name)} · ${escapeHtml(labels[p.i])}: ${escapeHtml(formatMoney(p.g))}</title></circle>`;
    }
    const last = pts[pts.length - 1];
    ends.push({ name: t.name, color, isHi, px: last.px, y: last.py, g: last.g });
  });

  if (endLabels !== 'none') {
    ends.sort((p, q) => p.y - q.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 15) ends[i].y = ends[i - 1].y + 15;
    for (const e of ends) {
      const tx = e.px + 8;
      const ty = (e.y + 4).toFixed(1);
      const weight = e.isHi ? 600 : 400;
      if (endLabels === 'name') {
        s += `<line x1="${tx}" x2="${tx + 12}" y1="${e.y.toFixed(1)}" y2="${e.y.toFixed(1)}" stroke="${e.color}" stroke-width="3" stroke-linecap="round"/>`;
        s += `<text x="${tx + 17}" y="${ty}" fill="#efe9de" font-size="15" font-weight="${weight}">${escapeHtml(e.name)} ${fmtZl(e.g / 100)} zł</text>`;
      } else if (endLabels === 'short') {
        const short = e.name.length > 9 ? `${e.name.slice(0, 8)}…` : e.name;
        s += `<text x="${tx}" y="${ty}" fill="${e.isHi ? ACCENT : '#aaa398'}" font-size="13" font-weight="${weight}">${escapeHtml(short)}</text>`;
      } else {
        s += `<text x="${tx}" y="${ty}" fill="#efe9de" font-size="14" font-weight="${weight}">${fmtZl(e.g / 100)} zł</text>`;
      }
    }
  }
  s += '</svg>';
  return s;
}

/** Mały wykres jednej wartości w czasie (historia ceny w oknie transakcji); values w groszach. */
export function miniChartSvg(values, labels, { width = 340, height = 144, label = 'Historia ceny' } = {}) {
  const padL = 8, padR = 8, padT = 20, padB = 38;
  const W = width - padL - padR, H = height - padT - padB;
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = Math.max(hi - lo, 1);
  const x = (i) => padL + 14 + (i / Math.max(1, values.length - 1)) * (W - 28);
  const y = (v) => (hi === lo ? padT + H / 2 : padT + H - ((v - lo) / span) * H);
  let s = `<svg viewBox="0 0 ${width} ${height}" class="chart mini" role="img" aria-label="${escapeHtml(label)}">`;
  s += `<line x1="${padL}" x2="${padL + W}" y1="${y(values[0]).toFixed(1)}" y2="${y(values[0]).toFixed(1)}" stroke="#8a847a" stroke-dasharray="4 4" stroke-width="1"/>`;
  s += `<polyline points="${values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${ACCENT}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  values.forEach((v, i) => {
    s += `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" fill="${ACCENT}"><title>${escapeHtml(labels[i])}: ${escapeHtml(formatMoney(v))}</title></circle>`;
    s += `<text x="${x(i).toFixed(1)}" y="${height - 6}" fill="#aaa398" font-size="10" text-anchor="middle">${escapeHtml(labels[i])}</text>`;
  });
  // podpisy tylko przy najwyższej, najniższej i ostatniej cenie, żeby się nie zlewały
  const marks = new Set([values.indexOf(hi), values.indexOf(lo), values.length - 1]);
  for (const i of marks) {
    const below = values[i] === lo && hi !== lo;
    const anchor = i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle';
    const tx = i === 0 ? padL : i === values.length - 1 ? padL + W : x(i);
    s += `<text x="${tx.toFixed(1)}" y="${(y(values[i]) + (below ? 13 : -7)).toFixed(1)}" fill="#efe9de" font-size="11" text-anchor="${anchor}">${escapeHtml(formatMoney(values[i], { noUnit: true }))}</text>`;
  }
  return `${s}</svg>`;
}

/** Krótki opis ilości: "12 szt." albo kwota dla obligacji. */
export function qtyLabel(asset, qty) {
  return isUnitAsset(asset) ? `${formatInt(qty)} szt.` : formatMoney(qty);
}
