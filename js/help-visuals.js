// Instrukcja i grafiki do zasad (zakładka „Pomoc” u gracza). Liczby i nazwy aktywów pochodzą ze scenariusza;
// pokazujemy tylko to, co gracze i tak znają od startu (bez ofert specjalnych i bez kursów).
import { escapeHtml, formatInt } from './format.js';
import { icon } from './icons.js';
import { hintPrice } from './engine.js';
import { textVars } from './scenario-text.js';

// ---------------------------------------------------------------- instrukcja: co, gdzie i po co

const mock = (lines) => `<div class="mock" aria-hidden="true">${lines
  .map(([left, right = '', hl]) => `<div class="line ${hl ? 'hl' : ''}"><span>${left}</span><em>${right}</em></div>`).join('')}</div>`;
const flow = (steps) => `<div class="flow">${steps.map((s) => `<span>${s}</span>`).join('<i>→</i>')}</div>`;
const list = (items) => `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>`;

function sections(v, hints) {
  return [
    ['portfel', 'wallet', 'Portfel', 'Sprawdzacie, ile macie i skąd się to wzięło.', [
      mock([['Wartość portfela', 'razem'], ['Gotówka'], ['Wasza pozycja ›', 'dotknij', true], ['Dziennik zespołu']]),
      list(['Dotknijcie pozycję, żeby ją dokupić albo sprzedać.', '„Skąd się wzięło moje saldo?” rozpisuje wynik: inflację, odsetki, zyski i straty, zagadki i korekty.', '„Dziennik zespołu” to lista wszystkich operacji, także odrzuconych.']),
    ]],
    ['rynek', 'market', 'Rynek', 'Tu kupujecie i sprzedajecie.', [
      flow(['Wybierz aktywo', 'Kup lub Sprzedaj', 'Wpisz kwotę lub ilość', 'Potwierdź']),
      list(['Strzałka i procent pokazują zmianę ceny po ostatniej turze.', 'W oknie zobaczycie, jak cena zmieniała się od startu.', 'Akcje i indeks kupuje się w całych sztukach, obligacje za dowolną kwotę.', `W jedno aktywo możecie włożyć najwyżej ${v.limit} portfela.`,
        ...(hints ? [`Podpowiedź (${v.podpowiedz}, maks. ${v.podpowiedzi_na_ture} na turę, każda o innej drużynie) mówi, czy cena drużyny na koniec tury wzrośnie, czy spadnie.`] : [])]),
    ]],
    ['newsy', 'news', 'Newsy', 'Z nich wyciągacie wnioski, co może się stać.', [
      mock([['T1 · T2 · T3 …', 'wybór tury', true], ['News o drużynie'], ['W tle: skąd to się bierze'], ['Podsumowanie poprzedniej tury']]),
      list(['Nowa paczka pojawia się na starcie każdej tury.', 'Przyciskami na górze wracacie do starszych tur.', 'Część tropów jest fałszywa, więc czytajcie krytycznie.']),
    ]],
    ['druzyny', 'team', 'Drużyny', 'Stałe informacje, zanim włożycie w coś pieniądze.', [
      mock([['Nazwa drużyny', '+'], ['Metryczka i opis'], ['Mocne i słabe strony', '', true], ['Szanse i zagrożenia', '', true]]),
      list(['Każdą kartę rozwijacie dotknięciem.', 'Są tu też opisy gotówki, obligacji i indeksu.', 'Z karty przejdziecie do ostatniego newsa albo do handlu.']),
    ]],
    ['zagadki', 'puzzle', 'Zagadki', 'Dodatkowe pieniądze za punkty w terenie.', [
      flow(['Idziecie całym zespołem', 'Czytacie kartę', 'Wpisujecie odpowiedź pod numerem punktu', `+${v.nagroda}`]),
      list([`Punktów jest ${v.punkty}, w dowolnej kolejności.`, 'Zakładka odblokuje się po rozpoczęciu pierwszej tury.', 'Każdy punkt daje nagrodę raz na zespół. Można próbować kilka razy.']),
    ]],
    ['ranking', 'trophy', 'Ranking', 'Porównanie wszystkich zespołów.', [
      list(['Zakładka pojawia się tylko wtedy, gdy prowadzący odsłoni ranking, i potem znika.', 'Wasz zespół jest wyróżniony w tabeli i na wykresie.']),
    ]],
  ];
}

export function guideHtml(scenario, isOpen) {
  const v = Object.fromEntries(Object.entries(textVars(scenario)).map(([k, val]) => [k, escapeHtml(val)]));
  const fold = (id, ico, title, body) => `<details class="card fold" data-sec="${id}" ${isOpen(id) ? 'open' : ''}><summary><span>${icon(ico)}<b>${title}</b></span></summary>${body}</details>`;
  const map = `<div class="phone-map">
    <div class="bar"></div>
    <div class="zone"><b>Góra ekranu</b><span>Kolorowy pasek i zegar: ile zostało tury. Pod spodem trzy miesiące, wartość portfela, gotówka i czy handel jest otwarty.</span></div>
    <div class="zone"><b>Środek</b><span>Zawartość wybranej zakładki.</span></div>
    <div class="zone"><b>Dół ekranu</b><span>Menu z zakładkami. Cały zespół może grać na kilku telefonach.</span></div>
  </div>`;
  return `<h2>Jak korzystać z aplikacji</h2><div class="asset-list guide">
    ${fold('help-map', 'help', 'Co gdzie jest', map)}
    ${sections(v, hintPrice(scenario) > 0).map(([id, ico, title, why, body]) => fold(`help-${id}`, ico, title, `<p><b>Po co:</b> ${why}</p>${body.join('')}`)).join('')}
  </div>`;
}

// ---------------------------------------------------------------- grafiki do zasad

function turnFlow(v) {
  const steps = [
    ['Start tury', 'Czytacie newsy i podsumowanie poprzedniego kwartału.'],
    [`Handel, tura trwa ${v.minuty_tury} min`, 'Kupujecie i sprzedajecie po cenach, które widzicie.', 'hot'],
    ['Koniec tury', 'Handel się blokuje.'],
    ['Nowe ceny', 'Wchodzą też inflacja na gotówce i odsetki z obligacji.'],
  ];
  return `<h3>Przebieg tury</h3><ol class="viz-steps">${steps
    .map(([title, body, cls = '']) => `<li class="${cls}"><b>${escapeHtml(title)}</b><span>${escapeHtml(body)}</span></li>`)
    .join('')}</ol>`;
}

function timeline(config, v) {
  const planned = new Set(config.rankingPlannedTurns || []);
  const cells = Array.from({ length: config.turns }, (_, i) => {
    const show = planned.has(i + 1);
    return `<div class="${show ? 'show' : ''}">${i + 1}${show ? icon('eye', 16) : ''}</div>`;
  }).join('');
  const when = planned.size ? `podczas tur: ${v.tury_rankingu} oraz na końcu gry` : 'na końcu gry';
  return `<h3>Cała gra i ranking</h3><div class="viz-turns">${cells}</div>
    <p class="muted small">Ranking wyświetlimy ${escapeHtml(when)}. W telefonach pojawi się wtedy zakładka „Ranking”.</p>`;
}

function limit(config, v) {
  const max = Math.round(config.positionLimit * 100);
  const grown = Math.min(100, max + 8);
  const bar = (value, cls = '') => `<div class="viz-bar ${cls}"><i style="width:${value}%"></i><b style="left:${max}%"></b></div>`;
  return `<h3>Limit ${max}% w jednym aktywie</h3>
    <p class="small">Przykład: portfel jest wart ${escapeHtml(v.kapital)}, więc w jednej drużynie możecie mieć najwyżej ${escapeHtml(v.limit_przyklad)}. Liczy się też to, co już w niej macie.</p>
    <div class="small">Przy zakupie: najwyżej ${max}% portfela</div>${bar(max)}
    <div class="small">Po wzroście ceny, np. do ${grown}%: nic nie musicie sprzedawać, ale nie dokupicie</div>${bar(grown, 'over')}
    <p class="muted small">Pionowa kreska to limit. Obejmuje też obligacje, nie dotyczy gotówki.</p>`;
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

function numbers(scenario, v) {
  const c = scenario.config;
  const rows = [
    ['Pieniądze na start', v.kapital],
    ['Liczba tur', `${v.tury} po ${v.minuty_tury} min`],
    ['Jedna tura w grze', `${formatInt(c.monthsPerTurn)} miesiące`],
    ['Limit w jednym aktywie', `${v.limit} portfela`],
  ];
  if (scenario.puzzles?.length) rows.push([`Punkty w terenie (${v.punkty})`, `+${v.nagroda} za każdy`]);
  if (hintPrice(scenario) > 0) rows.push([`Podpowiedź`, `-${v.podpowiedz}, maks. ${v.podpowiedzi_na_ture} na turę`]);
  return `<h3>Liczby w tej grze</h3><table class="numbers"><tbody>${rows
    .map(([label, value]) => `<tr><td class="muted">${escapeHtml(label)}</td><td class="right"><b>${escapeHtml(value)}</b></td></tr>`)
    .join('')}</tbody></table>`;
}

export function rulesVisualsHtml(scenario) {
  const c = scenario.config;
  const v = textVars(scenario);
  return `<section class="card viz" style="margin-top:12px"><h2>Zasady w skrócie</h2>${numbers(scenario, v)}${turnFlow(v)}${timeline(c, v)}${limit(c, v)}${riskLadder(scenario)}</section>`;
}
