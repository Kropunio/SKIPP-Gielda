// Ekran gracza (telefon). Zespół loguje się nazwą + 4-cyfrowym kodem; wiele telefonów na zespół.
import { icon } from './icons.js';
import { guideHtml, rulesVisualsHtml } from './help-visuals.js';
import { fillText, turnTitle, periodName, profileOf } from './scenario-text.js';
import { boot } from './app.js';
import {
  PHASE, getAsset, isUnitAsset, priceOf, priceChange, portfolio, balanceBreakdown, quoteTrade, maxBuyAmount, limitNotice,
  canBuyInTurn, canSellInTurn, isListed, tradeCtx, turnClock, turnContent, ranking, normalizeAnswer, rateOf, cashAsset, valueOf,
  startCapital, wealthSeries, hintPrice, hintsPerTurn, hintsInTurn, hintEligible, validateHint,
} from './engine.js';
import { escapeHtml, formatMoney, formatPercent, formatClock, formatTime, formatInt, parseMoneyInput } from './format.js';
import { $, text, toast, openDialog, confirmDialog, rerender, breakdownHtml, rankingHtml, changeHtml, money, signedClass, PHASE_LABEL, qtyLabel, IDLE_CLOCK, wealthChartSvg, miniChartSvg } from './ui.js';

const root = document.getElementById('root');
let ctx = null;
let tab = 'portfel';
let rankingSeen = false; // kropka na zakładce, dopóki zespół do niej nie zajrzy
let session = null;
let sessionKey = null;
const pending = new Map(); // id zdarzenia → opis (czekamy na wynik replay)
let tradeDlg = null;
let lastExpired = null;
const hintDirs = new Map(); // id zdarzenia 'hint' → 'up' | 'down' | 'flat' | '?'
let hintsFetching = false;
const DIR_LABEL = { up: '▲ wzrośnie', down: '▼ spadnie', flat: 'bez zmian', '?': 'brak danych' };
const DIR_CLASS = { up: 'up', down: 'down', flat: 'muted', '?': 'muted' };

const openSections = new Set(); // rozwinięte sekcje (karty drużyn, instrukcja) — przetrwają odświeżenie widoku
let newsTurn = null; // null = bieżąca tura
let newsTurnSeen = 0;
let scrollTarget = null; // id elementu, do którego przewinąć po narysowaniu widoku

/** Tekst ze scenariusza z podstawionymi liczbami, gotowy do HTML. */
const sc = (value) => text(fillText(value, ctx.scenario));

const TABS = [
  ['portfel', 'wallet', 'Portfel'],
  ['rynek', 'market', 'Rynek'],
  ['ranking', 'trophy', 'Ranking'], // widoczna tylko po odsłonięciu przez prowadzącego
  ['newsy', 'news', 'Newsy'],
  ['druzyny', 'team', 'Drużyny'],
  ['zagadki', 'puzzle', 'Zagadki'],
  ['pomoc', 'help', 'Pomoc'],
];

// ------------------------------------------------------------------ start

boot({ onUpdate }).then((c) => {
  ctx = c;
  sessionKey = `gielda:session:${ctx.store.gameId}`;
  try { session = JSON.parse(localStorage.getItem(sessionKey) || 'null'); } catch { session = null; }
  render();
  setInterval(tick, 500);
}).catch((e) => console.error(e));

function onUpdate(c) {
  ctx = c;
  if (!sessionKey) return; // pierwsze wywołanie przed ustawieniem sesji
  for (const [id, label] of pending) {
    const r = ctx.state.results.get(id);
    if (!r) continue;
    pending.delete(id);
    if (r.ok) toast(label, 'ok');
    else toast(`${label}: ${r.error}`, 'bad');
  }
  render();
  tradeDlg?.update();
}

const me = () => (session ? ctx.state.teams.get(session.teamId) : null);
const nowMs = () => ctx.store.now();
const clock = () => turnClock(ctx.state.turnStartedAt, ctx.state.turnDuration, nowMs(), ctx.scenario.config.monthsPerTurn, ctx.state.pausedAt);
const tradingOpen = () => ctx.state.phase === PHASE.OPEN && !clock().expired && !clock().paused;

// ------------------------------------------------------------------ render

function render() {
  if (!ctx) return;
  if (session && !ctx.snapshot.teams.some((t) => t.id === session.teamId)) logout(false);
  if (!session) return renderLogin();
  if (!root.querySelector('.topbar')) {
    root.innerHTML = `<div class="timebar" aria-hidden="true"><i id="timefill"></i></div><header class="topbar" id="top"></header><main id="main"></main>
      <nav class="tabs" id="tabs">${TABS.map(([id, ico, label]) => `<button data-tab="${id}">${icon(ico, 20)}<span>${label}</span></button>`).join('')}</nav>`;
    $('#tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b) return;
      tab = b.dataset.tab;
      window.scrollTo(0, 0);
      render();
    });
    // „toggle” nie bąbelkuje, więc słuchamy w fazie przechwytywania
    $('#main').addEventListener('toggle', (e) => {
      const id = e.target.dataset?.sec;
      if (!id || !e.target.isConnected) return;
      if (e.target.open) openSections.add(id); else openSections.delete(id);
    }, true);
    $('#main').addEventListener('click', onMainClick);
    $('#main').addEventListener('submit', onMainSubmit);
    $('#main').addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-asset]')) { e.preventDefault(); openTrade(e.target.dataset.asset); }
    });
  }
  syncRankingTab();
  for (const b of root.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === (tab === 'dziennik' ? 'portfel' : tab));
  syncHints();
  renderTop();
  const main = $('#main');
  const views = { portfel: viewPortfel, rynek: viewRynek, ranking: viewRanking, newsy: viewNewsy, druzyny: viewDruzyny, zagadki: viewZagadki, dziennik: viewDziennik, pomoc: viewPomoc };
  rerender(main, views[tab]());
  if (scrollTarget) {
    const el = document.getElementById(scrollTarget);
    scrollTarget = null;
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - $('#top').offsetHeight - 12);
  }
  lastExpired = clock().expired;
}

/** Zakładka „Ranking” pojawia się i znika razem z rankingiem na projektorze (ta sama flaga rankingVisible). */
function syncRankingTab() {
  const visible = !!ctx.game?.rankingVisible;
  if (!visible) { rankingSeen = false; if (tab === 'ranking') tab = 'portfel'; }
  if (tab === 'ranking') rankingSeen = true;
  const b = root.querySelector('#tabs [data-tab=ranking]');
  b.classList.toggle('hidden', !visible);
  b.classList.toggle('fresh', visible && !rankingSeen);
}

function renderTop() {
  const st = ctx.state;
  const t = me();
  const total = portfolio(ctx.scenario, t, st.priceIndex).total;
  const turns = ctx.scenario.config.turns;
  const td = st.turn ? ctx.scenario.turns[st.turn - 1] : null;
  let where = 'Przed startem gry';
  if (st.phase === PHASE.FINISHED) where = 'Koniec gry';
  else if (td) where = `Tura ${st.turn}/${turns} · ${turnTitle(td)}`;
  let banner = '';
  if (st.phase === PHASE.LOBBY) banner = '<div class="banner closed">Czekamy na start gry. Handel ruszy, gdy prowadzący rozpocznie turę.</div>';
  else if (st.phase === PHASE.CLOSED) banner = '<div class="banner closed">Tura zamknięta — nowe ceny już obowiązują w wycenie. Czekamy na kolejną turę.</div>';
  else if (st.phase === PHASE.FINISHED) banner = '<div class="banner closed">Gra zakończona. Dziękujemy!</div>';
  else banner = '<div class="banner open" id="openbanner">Handel otwarty</div>';
  $('#top').innerHTML = `
    <div class="row between top-row">
      <div><div class="team">${escapeHtml(t.name)}</div><div class="muted small">${escapeHtml(where)}</div></div>
      <div class="right"><div class="clock" id="clk"></div><div class="muted small" id="mclk"></div></div>
    </div>
    <div class="row between small top-sum">
      <span>Portfel: <b class="value">${escapeHtml(formatMoney(total))}</b></span>
      <span class="muted">Gotówka: ${escapeHtml(formatMoney(t.cash))}</span>
    </div>
    ${st.phase === PHASE.OPEN && td ? `<div class="monthbar" style="grid-template-columns:repeat(${td.months.length},1fr)">${td.months.map((m, i) => `<div><i></i><span>${escapeHtml(m.name || `Miesiąc ${i + 1}`)}</span></div>`).join('')}</div>` : ''}
    ${banner}`;
  tick();
}

/** Cienki pasek u góry (cała tura) i pasek miesięcy: wypełniają się od lewej do prawej, na pauzie stoją. */
function paintTime(st, c) {
  const open = st.phase === PHASE.OPEN && c.running;
  const done = open ? c.elapsed / c.duration : st.phase === PHASE.LOBBY ? 0 : 1;
  const fill = $('#timefill');
  if (fill) {
    fill.style.clipPath = `inset(0 ${((1 - done) * 100).toFixed(2)}% 0 0)`;
    fill.parentElement.classList.toggle('idle', !open);
  }
  if (!open) return;
  root.querySelectorAll('.monthbar > div').forEach((el, i) => {
    const part = Math.max(0, Math.min(1, (c.elapsed - i * c.monthLength) / c.monthLength));
    el.firstElementChild.style.width = `${(part * 100).toFixed(1)}%`;
    el.classList.toggle('now', i + 1 === c.month);
  });
}

function tick() {
  if (!ctx || !session || !$('#clk')) return;
  const st = ctx.state;
  const c = clock();
  paintTime(st, c);
  const clk = $('#clk');
  const mclk = $('#mclk');
  if (st.phase === PHASE.OPEN && c.running) {
    clk.textContent = formatClock(c.remaining);
    clk.classList.toggle('expired', c.expired);
    mclk.textContent = c.paused ? 'zegar wstrzymany' : c.expired ? 'czas minął' : 'do końca tury';
    const ob = $('#openbanner');
    if (ob) {
      ob.textContent = c.paused ? 'Gra wstrzymana — handel chwilowo zablokowany.' : c.expired ? 'Czas tury minął — handel zablokowany, czekamy na prowadzącego.' : 'Handel otwarty';
      ob.className = `banner ${c.expired || c.paused ? 'closed' : 'open'}`;
    }
  } else {
    clk.textContent = IDLE_CLOCK[st.phase] || '';
    clk.classList.remove('expired');
    mclk.textContent = '';
  }
  if (lastExpired !== null && c.expired !== lastExpired) { lastExpired = c.expired; render(); tradeDlg?.update(); }
}

// ------------------------------------------------------------------ logowanie

function renderLogin() {
  const teams = [...ctx.snapshot.teams].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const meta = ctx.scenario.meta;
  rerender(root, `
    <div style="padding-top:3.5rem" class="stack">
      <div>
        <h1>${escapeHtml(meta.title)}</h1>
        ${meta.subtitle ? `<p class="muted">${escapeHtml(meta.subtitle)}</p>` : ''}
      </div>
      <form class="stack" id="login">
        ${!ctx.game ? '<p class="warn">Gra jeszcze nie została utworzona przez prowadzącego.</p>' : ''}
        ${teams.length ? `
          <div><label for="lteam">Zespół</label>
            <select id="lteam" data-keep="lteam" required><option value="">— wybierz —</option>${teams.map((t) => `<option>${escapeHtml(t.name)}</option>`).join('')}</select></div>
          <div><label for="lcode">Kod zespołu (6 cyfr)</label>
            <input id="lcode" data-keep="lcode" class="big" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" required placeholder="••••••"></div>
          <button class="primary block" type="submit">Wejdź</button>`
    : ctx.game ? '<p class="muted">Prowadzący nie dodał jeszcze zespołów. Strona odświeży się sama.</p>' : ''}
        <p class="muted small">Cały zespół gra razem — możecie zalogować się na kilku telefonach tym samym kodem.</p>
      </form>
      <p class="muted small">${escapeHtml(ctx.store.label)}</p>
    </div>`);
  $('#login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#lteam').value;
    const code = $('#lcode').value.trim();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const t = await ctx.store.teamLogin(name, code);
      session = { teamId: t.id, name: t.name, code };
      localStorage.setItem(sessionKey, JSON.stringify(session));
      root.innerHTML = '';
      tab = 'portfel';
      render();
    } catch (err) {
      toast(err.message, 'bad');
      btn.disabled = false;
    }
  });
}

/** Dociąga kierunki podpowiedzi zespołu (serwer zna przyszłe kursy, klient nie). */
function syncHints() {
  const t = me();
  if (!t || hintsFetching || !t.hints.some((h) => !hintDirs.has(h.eventId))) return;
  hintsFetching = true;
  ctx.store.teamHints(session.teamId, session.code)
    .then((list) => { for (const h of list) hintDirs.set(h.eventId, h.direction || '?'); for (const h of t.hints) if (!hintDirs.has(h.eventId)) hintDirs.set(h.eventId, '?'); })
    .catch(() => {})
    .finally(() => { hintsFetching = false; render(); });
}

/** Podpowiedzi bieżącej tury: Map asset → kierunek. */
function currentHints() {
  const t = me();
  const out = new Map();
  if (ctx.state.phase !== PHASE.OPEN) return out;
  for (const h of hintsInTurn(t, ctx.state.turn)) out.set(h.asset, hintDirs.get(h.eventId) ?? null);
  return out;
}

function logout(rerenderNow = true) {
  hintDirs.clear();
  openSections.clear();
  newsTurn = null;
  session = null;
  localStorage.removeItem(sessionKey);
  root.innerHTML = '';
  if (rerenderNow) render();
}

// ------------------------------------------------------------------ widoki

function viewPortfel() {
  const st = ctx.state;
  const s = ctx.scenario;
  const t = me();
  const idx = st.priceIndex;
  const p = portfolio(s, t, idx);
  const b = balanceBreakdown(s, t, idx);
  const start = startCapital(s);
  const diff = p.total - start;
  const cashA = cashAsset(s);
  const nextRateTurn = st.phase === PHASE.OPEN ? st.turn : Math.min(st.turn + 1, s.config.turns);
  const plOf = (id) => b.assets.find((a) => a.id === id)?.pl ?? 0;
  const rows = p.positions.map((pos) => {
    const pl = plOf(pos.asset.id);
    return `<tr class="clickable" data-asset="${escapeHtml(pos.asset.id)}" tabindex="0"><td><b>${escapeHtml(pos.asset.name)}</b> <span class="go">›</span><div class="muted small">${escapeHtml(qtyLabel(pos.asset, pos.qty))}${isUnitAsset(pos.asset) ? ` × ${escapeHtml(formatMoney(pos.price))}` : ''}</div></td>
      <td class="num">${escapeHtml(formatMoney(pos.value))}<div class="small ${signedClass(pl)}">${escapeHtml(formatMoney(pl, { sign: true }))}</div></td></tr>`;
  }).join('');
  return `
    <section class="card stack">
      <div class="muted small">Wartość portfela</div>
      <div class="bigvalue">${escapeHtml(formatMoney(p.total))}</div>
      <div class="${signedClass(diff)}">${escapeHtml(formatMoney(diff, { sign: true }))} (${escapeHtml(formatPercent(diff / start, { sign: true }))}) od startu</div>
      <button class="block" data-act="breakdown">Skąd się wzięło moje saldo?</button>
    </section>
    <section class="card" style="margin-top:12px">
      <div class="muted small">Historia wartości portfela</div>
      ${wealthChartSvg(wealthSeries(s, st), { teamIds: [t.id], highlightId: t.id, endLabels: 'value', startZl: start / 100, width: 360, height: 210 })}
    </section>
    <section class="card" style="margin-top:12px">
      <table><tbody>
        <tr><td><b>${escapeHtml(cashA.name)}</b><div class="muted small">gotówka · ${escapeHtml(formatPercent(rateOf(cashA, nextRateTurn), { sign: true }))} na koniec kwartału</div></td>
          <td class="num">${escapeHtml(formatMoney(t.cash))}</td></tr>
        ${rows || ''}
      </tbody></table>
      ${p.positions.length ? '<p class="muted small">Dotknij pozycję, żeby dokupić lub sprzedać.</p>' : '<p class="muted small">Nie masz jeszcze żadnych aktywów — zajrzyj na Rynek.</p>'}
    </section>
    <button class="block" data-go="dziennik" style="margin-top:12px">${icon('log')} Dziennik zespołu</button>
    <div class="row between" style="margin-top:20px">
      <span class="muted small">${escapeHtml(ctx.store.label)}${ctx.store.status === 'offline' ? ' · <span class="warn">brak połączenia</span>' : ''}</span>
      <button class="ghost small" data-act="logout">Wyloguj</button>
    </div>`;
}

function viewRanking() {
  const s = ctx.scenario;
  const st = ctx.state;
  const t = me();
  const rows = ranking(s, st);
  const mine = rows.find((r) => r.teamId === t.id);
  return `
    <section class="card ranking-card">
      <h2>Ranking</h2>
      ${mine ? `<p class="muted small">Wasze miejsce: <b class="place">${mine.rank} z ${rows.length}</b></p>` : ''}
      ${rankingHtml(rows, t.id)}
    </section>
    <section class="card" style="margin-top:12px">
      <h2>Wartość portfeli po turach (zł)</h2>
      ${wealthChartSvg(wealthSeries(s, st), { highlightId: t.id, endLabels: 'short', startZl: startCapital(s) / 100, width: 360, height: 300 })}
      <p class="legend small"><span class="key me"></span>Wy: ${escapeHtml(t.name)} <span class="key"></span><span class="muted">pozostałe zespoły</span></p>
    </section>`;
}

function assetGroupKey(a) {
  const order = { bond: 1, index: 2, stock: 3, special: 4 };
  return `${order[a.type] ?? 9}|${a.group || ''}`;
}
function groupTitle(a) {
  if (a.group) return a.group;
  return { bond: 'Obligacje', index: 'Indeks', stock: 'Akcje', special: 'Oferty specjalne' }[a.type] || '';
}

function viewRynek() {
  const st = ctx.state;
  const s = ctx.scenario;
  const t = me();
  const open = st.phase === PHASE.OPEN;
  const idx = st.priceIndex;
  const turnForRules = open ? st.turn : st.turn + 1;
  let html = '';
  // oferty specjalne dostępne w tej turze
  for (const a of s.assets) {
    if (a.offer && open && canBuyInTurn(a, st.turn)) {
      html += `<section class="card accent stack" style="margin-bottom:12px"><span class="badge accent">Oferta</span><h2>${escapeHtml(a.offer.title)}</h2><p>${sc(a.offer.body)}</p>
        <button class="primary block" data-asset="${escapeHtml(a.id)}">Zobacz: ${escapeHtml(a.name)}</button></section>`;
    }
  }
  html += hintsCard();
  html += `<div class="card flat small">Gotówka: <b>${escapeHtml(formatMoney(t.cash))}</b> · limit: jedno aktywo maks. ${Math.round(s.config.positionLimit * 100)}% portfela</div>`;
  const assets = s.assets.filter((a) => a.type !== 'cash' && isListed(a, st.turn)).sort((a, b) => assetGroupKey(a).localeCompare(assetGroupKey(b)));
  let lastGroup = null;
  const known = currentHints();
  html += '<div class="asset-list">';
  for (const a of assets) {
    const g = groupTitle(a);
    if (g !== lastGroup) { html += `<div class="group-title">${escapeHtml(g)}</div>`; lastGroup = g; }
    const held = t.holdings[a.id] || 0;
    const buyable = canBuyInTurn(a, turnForRules);
    const sellable = canSellInTurn(a, turnForRules);
    const locked = !buyable && !(sellable && held);
    const heldTxt = held ? `masz ${qtyLabel(a, held)}` : '';
    const dir = known.get(a.id);
    const hintTxt = known.has(a.id) ? `<span class="${DIR_CLASS[dir] || 'muted'}">podpowiedź: ${escapeHtml(DIR_LABEL[dir] || '…')}</span>` : '';
    let right;
    if (isUnitAsset(a)) {
      right = `<div class="price num">${escapeHtml(formatMoney(priceOf(a, idx)))}</div><div class="right small">${changeHtml(priceChange(a, idx))}</div>`;
    } else {
      const rt = open ? st.turn : Math.min(st.turn + 1, s.config.turns);
      right = `<div class="price num up">${escapeHtml(formatPercent(rateOf(a, rt), { sign: true }))}</div><div class="right small muted">na kwartał</div>`;
    }
    const tags = [];
    if (!buyable) tags.push('kupno niedostępne');
    if (!sellable) tags.push('bez sprzedaży');
    html += `<button class="asset ${locked ? 'locked' : ''}" data-asset="${escapeHtml(a.id)}">
      <div><div class="name">${escapeHtml(a.name)} ${a.ticker ? `<span class="muted small">${escapeHtml(a.ticker)}</span>` : ''}</div>
      <div class="meta">${escapeHtml([heldTxt, ...tags].filter(Boolean).join(' · ') || ' ')}${hintTxt ? ` ${hintTxt}` : ''}</div></div>
      <div>${right}</div></button>`;
  }
  html += '</div>';
  return html;
}

function hintsCard() {
  const s = ctx.scenario;
  const st = ctx.state;
  const price = hintPrice(s);
  if (price <= 0 || st.phase !== PHASE.OPEN || clock().expired) return '';
  const t = me();
  const limit = hintsPerTurn(s);
  const used = hintsInTurn(t, st.turn).length;
  const known = currentHints();
  const teams = s.assets.filter((a) => hintEligible(a) && isListed(a, st.turn));
  const left = limit - used;
  const buttons = teams.map((a) => {
    if (known.has(a.id)) {
      const d = known.get(a.id);
      return `<span class="hint-chip ${DIR_CLASS[d] || 'muted'}">${escapeHtml(a.name)}: ${escapeHtml(DIR_LABEL[d] || '…')}</span>`;
    }
    const disabled = left <= 0 || t.cash < price;
    return `<button class="small" data-hint="${escapeHtml(a.id)}" ${disabled ? 'disabled' : ''}>${escapeHtml(a.name)}</button>`;
  }).join('');
  return `<section class="card stack" style="margin-bottom:12px">
    <div class="row between"><h2>Podpowiedź</h2><span class="muted small">${escapeHtml(formatMoney(price))} · zostało ${Math.max(0, left)}/${limit} w tej turze</span></div>
    <p class="muted small">Dowiecie się, czy kurs wybranej drużyny na koniec tej tury wzrośnie, czy spadnie. Bez wielkości zmiany. Podpowiedź jest zawsze prawdziwa.</p>
    <div class="hint-row">${buttons}</div>
  </section>`;
}

function viewNewsy() {
  const st = ctx.state;
  const s = ctx.scenario;
  if (st.phase === PHASE.LOBBY) return '<p class="muted center" style="margin-top:32px">Newsy pojawią się po starcie pierwszej tury.</p>';
  if (st.turn !== newsTurnSeen) { newsTurnSeen = st.turn; if (!scrollTarget) newsTurn = null; } // nowa tura = pokaż ją
  const turn = Math.min(newsTurn ?? st.turn, st.turn);
  const current = turn === st.turn;
  const month = current && st.phase === PHASE.OPEN ? clock().month : null;
  const content = turnContent(s, turn, month);
  const ended = turn < st.turn || st.phase === PHASE.FINISHED;
  const summaryCard = (label, body) => `<section class="card summary" style="margin-top:12px"><span class="badge">Podsumowanie · ${escapeHtml(label)}</span><p>${sc(body)}</p></section>`;

  let html = `<nav class="chips" aria-label="Wybierz turę">${Array.from({ length: st.turn }, (_, i) => {
    const n = i + 1;
    return `<button class="small ${n === turn ? 'on' : ''}" data-news-turn="${n}"><b>T${n}</b> ${escapeHtml(periodName(s.turns[i], { short: true }))}</button>`;
  }).join('')}</nav>`;
  html += `<h2 class="section-title">${current ? 'Teraz' : 'Archiwum'}: tura ${turn} · ${escapeHtml(turnTitle(content.turnData))}</h2>`;
  if (ended && content.turnData?.summary) html += summaryCard(`jak skończyła się tura ${turn}`, content.turnData.summary);
  for (const m of [...content.monthEvents].reverse()) {
    html += `<section class="card event" style="margin-top:12px"><span class="badge accent">${escapeHtml(m.name || `Miesiąc ${m.month}`)}</span><h3 style="margin-top:8px">${sc(m.event.title)}</h3><p>${sc(m.event.body)}</p></section>`;
  }
  const news = content.turnData?.news || [];
  if (!news.length) html += '<p class="muted">Brak newsów w tym kwartale.</p>';
  news.forEach((n, i) => {
    const tag = n.asset ? getAsset(s, n.asset)?.name : n.scope === 'global' ? 'Ogólne' : n.scope === 'biwak' ? 'Biwak' : '';
    html += `<section class="card news" id="news-${turn}-${i}" style="margin-top:12px">${tag ? `<span class="badge">${escapeHtml(tag)}</span>` : ''}
      <h3 style="margin-top:8px">${sc(n.title)}</h3><p>${sc(n.body)}</p>${n.why ? `<div class="why">${sc(n.why)}</div>` : ''}</section>`;
  });
  if (current && st.phase !== PHASE.FINISHED && content.previousSummary) html += summaryCard(`poprzednia tura (${turn - 1})`, content.previousSummary);
  return html;
}

function viewDruzyny() {
  const s = ctx.scenario;
  const st = ctx.state;
  const listed = s.assets.filter((a) => isListed(a, st.turn));
  const card = (a) => {
    const p = profileOf(fillText(a.description || '', s));
    const id = `card-${a.id}`;
    const held = a.type === 'cash' ? 0 : me().holdings[a.id] || 0;
    return `<details class="card profile" id="${id}" data-sec="${id}" ${openSections.has(id) ? 'open' : ''}>
      <summary><span><b>${escapeHtml(a.name)}</b>${p.intro ? `<span class="muted small">${escapeHtml(p.intro)}</span>` : ''}</span>${held ? '<span class="badge accent">macie</span>' : ''}</summary>
      ${p.paragraphs.map((x) => `<p>${text(x)}</p>`).join('') || '<p class="muted">Brak opisu w scenariuszu.</p>'}
      ${p.facts.length ? `<dl>${p.facts.map((f) => `<dt>${escapeHtml(f.label)}</dt><dd>${escapeHtml(f.value)}</dd>`).join('')}</dl>` : ''}
      ${a.type === 'cash' ? '' : `<div class="row">${latestNews(a.id) ? `<button class="small" data-lastnews="${escapeHtml(a.id)}">Ostatni news</button>` : ''}<button class="small" data-asset="${escapeHtml(a.id)}">Kup lub sprzedaj</button></div>`}
    </details>`;
  };
  const teams = listed.filter((a) => a.type === 'stock');
  const others = listed.filter((a) => a.type !== 'stock');
  return `<p class="muted small">Stałe informacje o drużynach i aktywach. Dotknij nazwę, żeby rozwinąć kartę.</p>
    ${teams.length ? `<div class="group-title">Drużyny</div><div class="asset-list">${teams.map(card).join('')}</div>` : ''}
    <div class="group-title">Pozostałe miejsca na pieniądze</div><div class="asset-list">${others.map(card).join('')}</div>`;
}

function viewZagadki() {
  const s = ctx.scenario;
  const t = me();
  const puzzles = s.puzzles || [];
  if (!puzzles.length) return '<p class="muted center">W tej grze nie ma zagadek.</p>';
  const solvedCount = puzzles.filter((p) => t.solved[p.id]).length;
  const locked = ctx.state.phase === PHASE.LOBBY;
  let html = locked
    ? '<section class="card accent"><h2>Zagadki są jeszcze zablokowane</h2><p class="muted">Odblokują się po rozpoczęciu pierwszej tury.</p></section>'
    : `<p class="muted">Rozwiązane: ${solvedCount}/${puzzles.length}.</p>`;
  html += '<p class="muted small" style="margin-top:12px">Idziecie całym zespołem, punkty w dowolnej kolejności. Treść zagadki jest na karcie w terenie, tutaj wpisujecie odpowiedź pod numerem tego punktu. Każdy punkt daje dotację raz na zespół. Wielkość liter, polskie znaki i spacje nie mają znaczenia.</p>';
  for (const p of puzzles) {
    const reward = p.reward ?? s.config.puzzleReward;
    const solved = t.solved[p.id];
    html += `<form class="card stack" style="margin-top:12px" data-puzzle="${escapeHtml(p.id)}">
      <div class="row between"><h3>${escapeHtml(p.title)}</h3><span class="badge ${solved ? 'ok' : 'accent num'}">${solved ? 'rozwiązana' : `+${escapeHtml(formatMoney(Math.round(reward * 100)))}`}</span></div>
      ${p.appText ? `<p class="muted">${sc(p.appText)}</p>` : ''}
      ${solved || locked ? '' : `<div class="row"><input class="grow" style="width:auto" data-keep="pz-${escapeHtml(p.id)}" name="answer" placeholder="Odpowiedź z karty" autocomplete="off" autocapitalize="off" spellcheck="false" required>
        <button type="submit">Sprawdź</button></div>`}
    </form>`;
  }
  return html;
}

function viewDziennik() {
  const s = ctx.scenario;
  const t = me();
  const entries = [...t.log].reverse();
  const back = '<button class="small" data-go="portfel" style="margin-bottom:12px">‹ Portfel</button>';
  if (!entries.length) return `${back}<p class="muted center" style="margin-top:32px">Dziennik jest pusty.</p>`;
  let html = `${back}<section class="card"><h2>Dziennik zespołu</h2>`;
  for (const e of entries) {
    const a = e.asset ? getAsset(s, e.asset) : null;
    let what = '';
    let amount = e.amount;
    if (e.kind === 'trade') {
      what = `${e.side === 'buy' ? 'Kupno' : 'Sprzedaż'}: ${a?.name ?? e.asset}${a && isUnitAsset(a) ? ` · ${formatInt(e.qty)} szt.${e.price != null ? ` × ${formatMoney(e.price)}` : ''}` : ''}`;
      if (amount != null && e.side === 'buy') amount = -amount;
    } else if (e.kind === 'puzzle') what = `Zagadka: ${s.puzzles.find((p) => p.id === e.puzzle)?.title ?? e.puzzle}`;
    else if (e.kind === 'hint') what = `Podpowiedź: ${a?.name ?? e.asset}`;
    else if (e.kind === 'adjustment') what = `Korekta prowadzącego${e.note ? `: ${e.note}` : ''}`;
    else if (e.kind === 'inflation') what = `Inflacja na gotówce (${formatPercent(e.rate, { sign: true })})`;
    else if (e.kind === 'interest') what = `Odsetki: ${a?.name ?? ''} (${formatPercent(e.rate, { sign: true })})`;
    html += `<div class="log-item ${e.ok ? '' : 'rejected'}"><div class="what"><span class="lbl">${escapeHtml(what)}</span>
      <div class="muted small">${e.at ? escapeHtml(formatTime(e.at)) : ''}${e.turn ? ` · tura ${e.turn}` : ''}${e.ok ? '' : ` · <span class="err">odrzucona: ${escapeHtml(e.error || '')}</span>`}</div></div>
      <div class="num ${e.ok ? signedClass(amount) : 'muted'}">${amount != null ? escapeHtml(formatMoney(amount, { sign: true })) : ''}</div></div>`;
  }
  return html + '</section>';
}

function viewPomoc() {
  const s = ctx.scenario;
  let html = guideHtml(s, (id) => openSections.has(id));
  html += rulesVisualsHtml(s);
  html += '<section class="card" style="margin-top:12px"><h2>Zasady</h2>';
  for (const r of s.rules) html += `<h3 style="margin-top:16px">${sc(r.title)}</h3><p>${sc(r.body)}</p>`;
  html += '</section>';
  const id = 'help-glossary';
  html += `<details class="card fold" style="margin-top:12px" data-sec="${id}" ${openSections.has(id) ? 'open' : ''}><summary><b>Słowniczek</b></summary>`;
  for (const g of s.glossary) html += `<p><b>${sc(g.term)}</b> — ${sc(g.definition)}</p>`;
  html += '</details>';
  html += `<p class="muted small center" style="margin-top:16px">${escapeHtml(s.meta.title)}</p>`;
  return html;
}

// ------------------------------------------------------------------ akcje

function onMainClick(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'breakdown') {
    openDialog('Skąd się wzięło moje saldo?', breakdownHtml(ctx.scenario, me(), ctx.state.priceIndex));
    return;
  }
  if (act === 'logout') { logout(); return; }
  const lastNewsBtn = e.target.closest('[data-lastnews]');
  if (lastNewsBtn) { showLatestNews(lastNewsBtn.dataset.lastnews); return; }
  const go = e.target.closest('[data-go]');
  if (go) { goTo(go.dataset.go); return; }
  const chip = e.target.closest('[data-news-turn]');
  if (chip) {
    const n = Number(chip.dataset.newsTurn);
    newsTurn = n === ctx.state.turn ? null : n;
    render();
    return;
  }
  const hintBtn = e.target.closest('[data-hint]');
  if (hintBtn) { buyHint(hintBtn.dataset.hint, hintBtn); return; }
  const assetBtn = e.target.closest('[data-asset]');
  if (assetBtn) openTrade(assetBtn.dataset.asset);
}

async function buyHint(assetId, btn) {
  const s = ctx.scenario;
  const a = getAsset(s, assetId);
  const v = validateHint(s, me(), assetId, tradeCtx(ctx.state));
  if (!v.ok) { toast(v.error, 'bad'); return; }
  const ok = await confirmDialog('Kupić podpowiedź?', `${a.name}: czy kurs na koniec tej tury wzrośnie, czy spadnie. Koszt ${formatMoney(v.price)} z gotówki.`, `Kupuję za ${formatMoney(v.price)}`);
  if (!ok) return;
  btn.disabled = true;
  try {
    const dir = await ctx.store.teamHint(session.teamId, session.code, assetId);
    toast(`${a.name}: ${DIR_LABEL[dir] || dir}`, 'ok');
  } catch (err) {
    toast(err.message, 'bad');
    btn.disabled = false;
  }
}

async function onMainSubmit(e) {
  const form = e.target.closest('form[data-puzzle]');
  if (!form) return;
  e.preventDefault();
  const id = form.dataset.puzzle;
  if (ctx.state.phase === PHASE.LOBBY) { toast('Zagadki odblokują się po rozpoczęciu pierwszej tury.'); return; }
  const input = form.querySelector('input[name=answer]');
  const btn = form.querySelector('button');
  const normalized = normalizeAnswer(input.value);
  if (!normalized) { toast('Wpisz hasło.', 'bad'); return; }
  btn.disabled = true;
  try {
    const res = await ctx.store.teamPuzzle(session.teamId, session.code, id, normalized);
    if (res === 'ok') { toast('Dobre hasło! Dotacja dopisana do gotówki.', 'ok'); input.value = ''; }
    else if (res === 'already') toast('Ta zagadka jest już rozwiązana przez Wasz zespół.');
    else toast('To nie jest właściwe hasło.', 'bad');
  } catch (err) {
    toast(err.message, 'bad');
  } finally {
    btn.disabled = false;
  }
}

// ------------------------------------------------------------------ przejścia i historia cen

function goTo(target) {
  tab = target;
  window.scrollTo(0, 0);
  render();
}

function showCard(assetId) {
  openSections.add(`card-${assetId}`);
  scrollTarget = `card-${assetId}`;
  tab = 'druzyny';
  render();
}

/** Najnowszy rozegrany (lub trwający) news o aktywie: { turn, index } albo null. */
function latestNews(assetId) {
  for (let turn = ctx.state.turn; turn >= 1; turn--) {
    const list = ctx.scenario.turns[turn - 1]?.news || [];
    const index = list.findIndex((n) => n.asset === assetId);
    if (index >= 0) return { turn, index };
  }
  return null;
}

function showLatestNews(assetId) {
  const found = latestNews(assetId);
  if (!found) return;
  newsTurn = found.turn === ctx.state.turn ? null : found.turn;
  scrollTarget = `news-${found.turn}-${found.index}`;
  tab = 'newsy';
  render();
}

/** Jak zmieniała się cena (albo oprocentowanie) do tej pory — tylko to, co już odsłonięte. */
function priceHistoryHtml(a) {
  const s = ctx.scenario;
  const st = ctx.state;
  if (!isUnitAsset(a)) {
    const upTo = st.phase === PHASE.OPEN ? st.turn : Math.min(st.turn + 1, s.config.turns);
    const rates = Array.from({ length: upTo }, (_, i) => rateOf(a, i + 1));
    return `<p class="muted small">Oprocentowanie w kolejnych turach: ${rates.map((r, i) => `T${i + 1} ${escapeHtml(formatPercent(r, { sign: true }))}`).join(' · ')}</p>`;
  }
  const idx = st.priceIndex;
  if (idx < 1) return `<p class="muted small">Cena na start: ${escapeHtml(formatMoney(priceOf(a, 0)))}. Wykres pojawi się po pierwszej turze.</p>`;
  const values = Array.from({ length: idx + 1 }, (_, i) => priceOf(a, i));
  const labels = values.map((_, i) => (i === 0 ? 'Start' : `po T${i}`));
  const since = values[0] > 0 ? (values[idx] - values[0]) / values[0] : 0;
  return `<p class="muted small">Od startu: <span class="num ${signedClass(since)}">${escapeHtml(formatPercent(since, { sign: true }))}</span> (${escapeHtml(formatMoney(values[0]))} → ${escapeHtml(formatMoney(values[idx]))})</p>
    ${miniChartSvg(values, labels, { label: `Historia ceny: ${a.name}` })}`;
}

// ------------------------------------------------------------------ okno transakcji

function openTrade(assetId) {
  const s = ctx.scenario;
  const a = getAsset(s, assetId);
  if (!a) return;
  const unit = isUnitAsset(a);
  let side = 'buy';
  let mode = 'amount';
  const d = openDialog(a.name, `
    <div class="preview" id="tinfo"></div>
    <div id="thist"></div>
    <div class="seg" id="tside"><button type="button" data-side="buy" class="on buy">Kup</button><button type="button" data-side="sell">Sprzedaj</button></div>
    ${unit ? '<div class="seg" id="tmode" style="margin-top:8px"><button type="button" data-mode="amount" class="on">Za kwotę (zł)</button><button type="button" data-mode="qty">Ilość (szt.)</button></div>' : ''}
    <label for="tval" id="tlabel">Kwota (zł)</label>
    <input id="tval" inputmode="decimal" autocomplete="off" placeholder="0">
    <div class="qbtns"><button type="button" data-q="0.25">25%</button><button type="button" data-q="0.5">50%</button><button type="button" data-q="1">Max</button><button type="button" data-q="0">Wyczyść</button></div>
    <div class="preview" id="tprev"></div>
    <button class="primary block" id="tgo">Kup</button>
    <div class="tlinks">
      <p class="muted small">Opis ${a.type === 'stock' ? 'drużyny' : 'tego aktywa'} znajdziesz w zakładce „Drużyny”${latestNews(a.id) ? ', a ostatni news w zakładce „Newsy”' : ''}.</p>
      <div class="row"><button type="button" class="small" data-open="card">${a.type === 'stock' ? 'Karta drużyny' : 'Opis'}</button>${latestNews(a.id) ? '<button type="button" class="small" data-open="news">Ostatni news</button>' : ''}</div>
    </div>`, { onClose: () => { tradeDlg = null; } });
  const body = d.body;
  const input = $('#tval', body);

  const parseValue = () => {
    const raw = input.value.trim();
    if (!raw) return 0;
    if (unit && mode === 'qty') { const q = Number(raw.replace(/\s/g, '')); return Number.isInteger(q) ? q : NaN; }
    return parseMoneyInput(raw);
  };

  const update = () => {
    const st = ctx.state;
    const t = me();
    if (!t) { d.close(); return; }
    const idx = st.priceIndex;
    const held = t.holdings[a.id] || 0;
    const ch = priceChange(a, idx);
    $('#tinfo', body).innerHTML = `
      ${unit ? `<div class="line"><span>Kurs</span><span>${money(priceOf(a, idx))} ${changeHtml(ch)}</span></div>`
    : `<div class="line"><span>Oprocentowanie</span><span class="num up">${escapeHtml(formatPercent(rateOf(a, st.phase === PHASE.OPEN ? st.turn : st.turn + 1), { sign: true }))} / kwartał</span></div>`}
      <div class="line"><span>Masz</span><span>${escapeHtml(qtyLabel(a, held))}${unit && held ? ` = ${escapeHtml(formatMoney(valueOf(a, held, idx)))}` : ''}</span></div>
      <div class="line"><span>Gotówka</span><span>${money(t.cash)}</span></div>`;
    $('#thist', body).innerHTML = priceHistoryHtml(a);
    for (const b of body.querySelectorAll('#tside button')) b.className = b.dataset.side === side ? `on ${side}` : '';
    for (const b of body.querySelectorAll('#tmode button')) b.classList.toggle('on', b.dataset.mode === mode);
    $('#tlabel', body).textContent = unit && mode === 'qty' ? 'Ilość (szt.)' : 'Kwota (zł)';
    input.setAttribute('inputmode', unit && mode === 'qty' ? 'numeric' : 'decimal');
    const go = $('#tgo', body);
    go.textContent = side === 'buy' ? 'Kup' : 'Sprzedaj';
    go.className = `block ${side}`;
    const prev = $('#tprev', body);
    if (!tradingOpen()) {
      prev.innerHTML = `<span class="err">${st.phase !== PHASE.OPEN ? 'Handel jest teraz zamknięty.' : clock().paused ? 'Gra wstrzymana — handel chwilowo zablokowany.' : 'Czas tury minął — handel zablokowany.'}</span>`;
      go.disabled = true;
      return;
    }
    const v = parseValue();
    const atLimit = side === 'buy' ? limitNotice(s, t, a.id, idx) : null;
    if (atLimit) {
      prev.innerHTML = `<span class="warn">${escapeHtml(atLimit)}</span>`;
      go.disabled = true;
      return;
    }
    if (!v || Number.isNaN(v)) {
      prev.innerHTML = `<span class="muted">${Number.isNaN(v) ? 'Nieprawidłowa wartość.' : 'Wpisz kwotę lub ilość albo użyj przycisków.'}</span>`;
      go.disabled = true;
      return;
    }
    const q = quoteTrade(s, t, { asset: a.id, side, mode: unit ? mode : 'amount', value: v }, tradeCtx(st));
    let html = '';
    if (q.qty > 0) {
      html += unit
        ? `<div class="line"><span>${formatInt(q.qty)} szt. × ${escapeHtml(formatMoney(q.price))}</span><b class="num">${escapeHtml(formatMoney(q.amount))}</b></div>`
        : `<div class="line"><span>Kwota</span><b class="num">${escapeHtml(formatMoney(q.amount))}</b></div>`;
      html += `<div class="line muted"><span>Gotówka po transakcji</span><span class="num">${escapeHtml(formatMoney(q.cashAfter))}</span></div>`;
    }
    if (!q.ok) html += `<div class="err">${escapeHtml(q.error)}${q.maxBuy != null ? ` Możesz dokupić jeszcze za ${escapeHtml(formatMoney(q.maxBuy))}.` : ''}</div>`;
    prev.innerHTML = html;
    go.disabled = !q.ok;
    go.dataset.qty = q.qty;
  };

  body.addEventListener('click', (e) => {
    const link = e.target.closest('[data-open]')?.dataset.open;
    if (link) {
      d.close();
      if (link === 'card') showCard(a.id);
      else showLatestNews(a.id);
      return;
    }
    const sb = e.target.closest('[data-side]');
    if (sb) { side = sb.dataset.side; update(); return; }
    const mb = e.target.closest('[data-mode]');
    if (mb) {
      const st = ctx.state;
      const price = priceOf(a, st.priceIndex);
      const v = parseValue();
      if (mb.dataset.mode !== mode && v > 0 && price > 0) {
        input.value = mb.dataset.mode === 'qty' ? String(Math.floor(v / price)) : (v * price / 100).toFixed(2).replace('.', ',');
      }
      mode = mb.dataset.mode;
      update();
      return;
    }
    const qb = e.target.closest('[data-q]');
    if (qb) {
      const f = Number(qb.dataset.q);
      const st = ctx.state;
      const t = me();
      if (!f) { input.value = ''; update(); return; }
      const price = priceOf(a, st.priceIndex);
      const held = t.holdings[a.id] || 0;
      if (unit) {
        const maxQty = side === 'buy'
          ? Math.floor(maxBuyAmount(s, t, a.id, tradeCtx(st)) / price)
          : held;
        const q = Math.floor(maxQty * f);
        input.value = mode === 'qty' ? String(q) : (q * price / 100).toFixed(2).replace('.', ',');
      } else {
        const max = side === 'buy' ? maxBuyAmount(s, t, a.id, tradeCtx(st)) : held;
        input.value = (Math.floor(max * f) / 100).toFixed(2).replace('.', ',');
      }
      update();
      return;
    }
    if (e.target.closest('#tgo')) submit();
  });
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });

  async function submit() {
    const go = $('#tgo', body);
    if (go.disabled) return;
    const qty = Number(go.dataset.qty);
    go.disabled = true;
    const label = `${side === 'buy' ? 'Kupno' : 'Sprzedaż'}: ${a.name}${unit ? ` (${formatInt(qty)} szt.)` : ` (${formatMoney(qty)})`}`;
    try {
      const id = await ctx.store.teamTrade(session.teamId, session.code, { asset: a.id, side, qty });
      pending.set(Number(id), label);
      toast(`Wysłano: ${label}`);
      d.close();
      onUpdate(ctx); // jeśli wynik już jest (tryb lokalny)
    } catch (err) {
      toast(err.message, 'bad');
      go.disabled = false;
    }
  }

  tradeDlg = { update };
  update();
}
