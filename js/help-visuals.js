// Grafiki do zasad (zakładka „Pomoc” u gracza). Liczby i nazwy aktywów pochodzą ze scenariusza;
// pokazujemy tylko to, co gracze i tak znają od startu (bez ofert specjalnych i bez kursów).
import { escapeHtml, formatMoney, formatInt } from './format.js';
import { icon } from './icons.js';
import { hintPrice, hintsPerTurn } from './engine.js';

function turnFlow(config) {
  const minutes = Math.round(config.turnSeconds / 60);
  const steps = [
    ['Start tury', 'Czytacie newsy i podsumowanie poprzedniego kwartału.'],
    [`Handel, ${formatInt(minutes)} min`, 'Kupujecie i sprzedajecie po cenach, które widzicie.', 'hot'],
    ['Prowadzący zamyka turę', 'Handel się blokuje.'],
    ['Nowe ceny', 'Wchodzą też inflacja na gotówce i odsetki z obligacji.'],
  ];
  return `<h3>Przebieg tury</h3><ol class="viz-steps">${steps
    .map(([title, body, cls = '']) => `<li class="${cls}"><b>${escapeHtml(title)}</b><span>${escapeHtml(body)}</span></li>`)
    .join('')}</ol>`;
}

function timeline(config) {
  const planned = new Set([...(config.rankingPlannedTurns || []), config.turns]);
  const cells = Array.from({ length: config.turns }, (_, i) => {
    const show = planned.has(i + 1);
    return `<div class="${show ? 'show' : ''}">${i + 1}${show ? icon('eye', 16) : ''}</div>`;
  }).join('');
  const after = [...planned].filter((t) => t < config.turns).sort((a, b) => a - b);
  const when = after.length ? `po turach ${after.join(' i ')} oraz na końcu` : 'na końcu gry';
  return `<h3>Cała gra i ranking</h3><div class="viz-turns">${cells}</div>
    <p class="muted small">Ranking ${escapeHtml(when)}: na projektorze i w telefonach, w zakładce „Ranking”.</p>`;
}

function limit(config) {
  const max = Math.round(config.positionLimit * 100);
  const grown = Math.min(100, max + 8);
  const bar = (value, cls = '') => `<div class="viz-bar ${cls}"><i style="width:${value}%"></i><b style="left:${max}%"></b></div>`;
  return `<h3>Limit ${max}% w jednym aktywie</h3>
    <div class="small">Przy zakupie: najwyżej ${max}% portfela</div>${bar(max)}
    <div class="small">Po wzroście ceny, np. ${grown}%: zostaje w całości, ale nie dokupicie</div>${bar(grown, 'over')}
    <p class="muted small">Pionowa kreska to limit. Gotówki nie dotyczy.</p>`;
}

function riskLadder(scenario) {
  const name = (type) => scenario.assets.find((a) => a.type === type)?.name;
  const steps = [
    [name('cash'), 'traci co kwartał', 24],
    [name('bond'), 'stały procent', 40],
    [name('index'), 'cały koszyk naraz', 64],
    [scenario.assets.some((a) => a.type === 'stock') ? 'Drużyny' : null, 'największe wahania', 96],
  ].filter(([label]) => label);
  return `<h3>Od spokojnych do ryzykownych</h3>
    <div class="viz-risk">${steps.map(([, , h]) => `<i style="height:${h}px"></i>`).join('')}</div>
    <div class="viz-risk-top">${steps.map(([label, note]) => `<div><b>${escapeHtml(label)}</b><br><span>${escapeHtml(note)}</span></div>`).join('')}</div>
    <p class="muted small">Wyższy słupek to większe wahania wartości, nie gwarancja większego zysku.</p>`;
}

function money(scenario) {
  const config = scenario.config;
  const zl = (v) => escapeHtml(formatMoney(Math.round(v * 100)));
  const rows = [['Na start', zl(config.startCapital)]];
  if (config.puzzleReward) rows.push(['Za każdy punkt w terenie', `+${zl(config.puzzleReward)}`]);
  if (hintPrice(scenario) > 0) rows.push([`Podpowiedź (maks. ${formatInt(hintsPerTurn(scenario))} na turę)`, `-${escapeHtml(formatMoney(hintPrice(scenario)))}`]);
  return `<h3>Pieniądze w grze</h3><table><tbody>${rows
    .map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td class="num">${value}</td></tr>`)
    .join('')}</tbody></table>`;
}

export function rulesVisualsHtml(scenario) {
  const c = scenario.config;
  return `<section class="card viz"><h2>Zasady w skrócie</h2>${turnFlow(c)}${timeline(c)}${limit(c)}${riskLadder(scenario)}${money(scenario)}</section>`;
}
