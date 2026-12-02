// Every request to the bot carries this marker. Other websites can't add it to requests
// they make, so the bot refuses commands that don't come from this page.
const _fetch = window.fetch.bind(window);
window.fetch = (url, opts = {}) => _fetch(url, { ...opts, headers: { ...(opts.headers || {}), 'X-Odd-Finder': '1' } });

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x, d = 1) => (x * 100).toFixed(d) + '%';
const signed = (x, d = 1) => (x > 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const when = iso => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

const ICONS = { 'American Football': '🏈', 'Basketball': '🏀', 'Baseball': '⚾', 'Ice Hockey': '🏒', 'Soccer': '⚽',
  'Tennis': '🎾', 'Mixed Martial Arts': '🥊', 'Boxing': '🥊', 'Golf': '⛳', 'Cricket': '🏏', 'Rugby League': '🏉',
  'Rugby Union': '🏉', 'Aussie Rules': '🏉', 'Lacrosse': '🥍', 'Handball': '🤾', 'Politics': '🗳️' };
const TAB_NAMES = { 'American Football': 'Football', 'Ice Hockey': 'Hockey', 'Mixed Martial Arts': 'MMA' };
const TAB_ORDER = ['American Football', 'Basketball', 'Ice Hockey', 'Baseball', 'Soccer', 'Mixed Martial Arts', 'Boxing', 'Tennis', 'Golf'];
const POPULAR = ['americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_nba', 'basketball_ncaab', 'icehockey_nhl', 'baseball_mlb'];
const CREDITS_PER_LEAGUE = 3;

const state = {
  cfg: null, book: null, sports: [], groupOf: {}, tab: 'all',
  picked: new Set(),          // leagues ticked for scanning
  results: {},                // sport_key -> { rows, at }
  sideTab: localStorage.getItem('oddfinder.sideTab') === 'likely' ? 'likely' : 'value',   // Best value / Most likely to win
};

// One side per bet: the best-value side, or the side most likely to win (the tabs above the lists).
const pickSides = rows => Calc.pickSides(rows, state.sideTab, chance);
function setSideTab(side) {
  state.sideTab = side;
  localStorage.setItem('oddfinder.sideTab', side);
  document.querySelectorAll('.sidetabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.side === side)));
  $('#sort').value = $('#mfSort').value = side === 'likely' ? 'chance' : 'ev';
  renderResults();
  if (!$('#moreView').hidden) renderMore();
}

async function getJSON(url) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  return j;
}

/* ---------------- start screen ---------------- */
function showStart() {
  $('#app').hidden = true;
  document.body.classList.add('on-start');
  $('#start').hidden = false;
  const live = state.cfg.books.map(b =>
    `<button class="ticket live" data-book="${b.key}"><b>${esc(b.name)}</b><small>Ready to scan</small></button>`);
  const soon = state.cfg.coming_soon.map(n =>
    `<button class="ticket" disabled><b>${esc(n)}</b><small>Coming soon</small></button>`);
  $('#bookList').innerHTML = live.concat(soon).join('');
  $('#startNote').textContent = state.cfg.demo ? 'You’re in demo mode, so odds are made up until you add an API key.' : '';
  document.querySelectorAll('.ticket.live').forEach(b => b.onclick = () => pickBook(b.dataset.book));
}

async function pickBook(key) {
  state.book = state.cfg.books.find(b => b.key === key);
  localStorage.setItem('oddfinder.book', key);
  await loadSavedScans();
  // Leagues you've scanned stay visible after a restart: tick any that have saved results,
  // unless you unticked them yourself (then a note says they're hidden).
  const unticked = new Set(JSON.parse(localStorage.getItem('oddfinder.unticked') || '[]'));
  Object.keys(state.results).forEach(k => { if (!unticked.has(k)) state.picked.add(k); });
  $('#start').hidden = true;
  $('#app').hidden = false;
  document.body.classList.remove('on-start');
  $('#bookName').textContent = state.book.name;
  $('#demoBar').hidden = !state.cfg.demo;
  // Old servers don't send `outdated`; a page newer than its server is the same problem.
  $('#restartBar').hidden = !(state.cfg.outdated || !('outdated' in state.cfg));
  renderAll();
  loadAutoscan(true);
}

/* ---------------- automatic scans (free main lines every few hours, run by the bot) ---------------- */
const AUTO = { status: null, seen: null, editing: false, timer: null };
const fmtTime = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

async function loadAutoscan(first) {
  try { AUTO.status = await getJSON('/api/autoscan'); } catch (e) { AUTO.status = null; }
  const s = AUTO.status;
  // a newer automatic scan than the page has: load it
  if (s && s.last_at && !first && AUTO.seen && s.last_at > AUTO.seen) {
    await loadSavedScans();
    const unticked = new Set(JSON.parse(localStorage.getItem('oddfinder.unticked') || '[]'));
    Object.keys(state.results).forEach(k => { if (!unticked.has(k)) state.picked.add(k); });
    renderAll();
  }
  if (s) AUTO.seen = s.last_at || AUTO.seen || '';
  if (s && s.rundown_usage && s.rundown_usage.remaining != null) { showCredits(null, s.rundown_usage); renderScanButton(); }
  renderAutoLine();
  clearTimeout(AUTO.timer);
  AUTO.timer = setTimeout(() => loadAutoscan(false), 5 * 60 * 1000);      // check again in 5 minutes
}

function renderAutoLine() {
  const s = AUTO.status, el = $('#autoLine');
  el.hidden = !s || !s.available;
  if (el.hidden) return;
  const names = s.sports.map(k => (state.sports.find(x => x.key === k) || {}).title || k).join(', ');
  if (AUTO.editing) {
    const ticked = [...state.picked].filter(k => s.available && (state.cfg.rundown_sports || []).includes(k));
    el.innerHTML = `<div class="auto-edit">
      <label class="toggle"><input type="checkbox" id="autoOn" ${s.enabled ? 'checked' : ''}> Scan automatically (free)</label>
      <label>Every <select id="autoHours">${s.hours.map(h => `<option value="${h}" ${h === s.every_hours ? 'selected' : ''}>${h} hours</option>`).join('')}</select></label>
      <span class="muted small">Leagues: ${esc(names)}</span>
      ${ticked.length ? `<button type="button" class="linkbtn" id="autoUseTicked">Use the ticked leagues (${ticked.length})</button>` : ''}
      <span class="muted small">Main lines only, no credits. Paused ${s.quiet[0]}–${s.quiet[1]} a.m.; needs the bot running.</span>
      <span><button type="button" class="linkbtn" id="autoCancel">Cancel</button> <button type="button" class="btn-scan small" id="autoSave">Save</button></span></div>`;
    $('#autoCancel').onclick = () => { AUTO.editing = false; renderAutoLine(); };
    $('#autoSave').onclick = () => saveAutoscan({ enabled: $('#autoOn').checked, every_hours: +$('#autoHours').value });
    if ($('#autoUseTicked')) $('#autoUseTicked').onclick = () => saveAutoscan({ sports: ticked, enabled: $('#autoOn').checked, every_hours: +$('#autoHours').value });
    return;
  }
  el.innerHTML = s.enabled
    ? `Auto-scan on: every ${s.every_hours} h (free) · ${esc(names)}${s.last_at ? ` · last ${fmtTime(s.last_at)}` : ' · first one soon'}${s.last_error ? ` <span class="warn" title="${esc(s.last_error)}">⚠</span>` : ''} <button type="button" class="linkbtn" id="autoEdit">Change</button>`
    : `Auto-scan off <button type="button" class="linkbtn" id="autoEdit">Turn on</button>`;
  $('#autoEdit').onclick = () => { AUTO.editing = true; renderAutoLine(); };
}

async function saveAutoscan(changes) {
  try {
    const r = await fetch('/api/autoscan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || r.statusText);
    AUTO.status = j;
    AUTO.editing = false;
    setStatus(j.enabled ? `Automatic scans on: every ${j.every_hours} hours.` : 'Automatic scans off.');
  } catch (e) { setStatus(e.message, true); }
  renderAutoLine();
}

const storeKey = () => `oddfinder.results.${state.cfg.demo ? 'demo.' : ''}${state.book.key}`;

// Your last scans are saved by the bot (data/scans.json), so they come back after a
// restart with no size limit. Scans an older version saved in the browser are handed
// to the bot (each league keeps its newest copy), then removed from the browser.
async function loadSavedScans() {
  const fromBrowser = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const oldResults = fromBrowser(storeKey()), oldMore = fromBrowser(moreKey());
  let saved = null;
  try {
    if (oldResults || oldMore) {
      saved = await (await fetch('/api/saved-scans', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import', book: state.book.key, results: oldResults || {}, more: oldMore || [] }) })).json();
      if (saved && saved.results) { localStorage.removeItem(storeKey()); localStorage.removeItem(moreKey()); }
      else saved = null;
    }
    if (!saved) saved = await getJSON(`/api/saved-scans?book=${encodeURIComponent(state.book.key)}`);
  } catch (e) { saved = null; /* older bot: use the browser copy as before */ }
  state.results = saved ? saved.results : (oldResults || {});
  more.rows = saved ? saved.more : (oldMore || []);
  saveMore();                                     // drop games that have started
}

/* ---------------- tabs + leagues ---------------- */
function groups() {
  const gs = [...new Set(state.sports.map(s => s.group))];
  return gs.sort((a, b) => (TAB_ORDER.indexOf(a) + 1 || 99) - (TAB_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
}
const leaguesInTab = () => state.sports.filter(s => state.tab === 'all' || s.group === state.tab);
// A league's bets are shown when it's in the open tab and its league button is ticked.
const shown = (k, g = state.tab) => (g === 'all' || state.groupOf[k] === g) && state.picked.has(k);
const rowsInTab = () => Object.entries(state.results)
  .filter(([k]) => shown(k))
  .flatMap(([, v]) => v.rows);

function renderTabs() {
  const count = g => Object.entries(state.results).filter(([k]) => shown(k, g))
    .reduce((n, [, v]) => n + v.rows.filter(r => r.ev > 0).length, 0);
  const tab = (g, label, ico) => {
    const c = count(g);
    return `<button role="tab" data-g="${esc(g)}" aria-selected="${state.tab === g}">
      <span class="ico" aria-hidden="true">${ico}</span>${esc(label)}${c ? `<span class="count" title="Bets with positive value">${c}</span>` : ''}</button>`;
  };
  $('#tabs').innerHTML = tab('all', 'All sports', '🏟️') + groups().map(g => tab(g, TAB_NAMES[g] || g, ICONS[g] || '🏟️')).join('');
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { state.tab = b.dataset.g; renderAll(); });
}

function renderLeagues() {
  $('#leagues').innerHTML = leaguesInTab().map(s => `
    <label class="chip"><input type="checkbox" value="${s.key}" ${state.picked.has(s.key) ? 'checked' : ''}><span>${esc(s.title)}</span></label>`).join('');
  document.querySelectorAll('#leagues input').forEach(i => i.onchange = () => {
    i.checked ? state.picked.add(i.value) : state.picked.delete(i.value);
    saveLeagues();
    renderScanButton();
    renderTabs();
    renderResults();
  });
  renderScanButton();
}

function scanTargets() { return leaguesInTab().map(s => s.key).filter(k => state.picked.has(k)); }

// Main lines from TheRundown's free plan (no credits) when it's set up and chosen.
const freeSource = () => !!(state.cfg && state.cfg.rundown && $('#source').value === 'therundown');
// Main lines from ParlayAPI's free monthly credits (3 a league), when it's set up and chosen.
const parlaySource = () => !!(state.cfg && state.cfg.parlay && $('#source').value === 'parlayapi');
// Smart: each league from the cheapest source that works (ParlayAPI, then TheRundown, then The Odds
// API); props from ParlayAPI first and The Odds API only for what it lacked; props scanned in the
// last hour reused.
const smartSource = () => !!(state.cfg && (state.cfg.parlay || state.cfg.rundown) && $('#source').value === 'auto');
const sourceParam = () => smartSource() ? 'auto' : freeSource() ? 'therundown' : parlaySource() ? 'parlayapi' : 'odds_api';
const PA_CREDITS_PER_LEAGUE = 3;

// Free odds points a scan would use, from how many games each league had in its last scan.
function freeScanPoints(sports) {
  const seen = {};
  sports.forEach(k => { if (state.results[k]) seen[k] = new Set(state.results[k].rows.map(r => r.event_id)).size; });
  return Calc.freePoints(sports.filter(k => (state.cfg.rundown_sports || []).includes(k)), seen);
}
const pointsLeft = () => state.rundownUsage && state.rundownUsage.remaining != null ? state.rundownUsage.remaining : null;
const fmtPts = n => n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);

function renderScanButton() {
  const n = scanTargets().length;
  const props = $('#props').checked;
  const notFree = freeSource() ? scanTargets().filter(k => !state.cfg.rundown_sports.includes(k)).length : 0;
  const est = freeSource() ? freeScanPoints(scanTargets()) : 0, left = pointsLeft();
  const paLeagues = parlaySource() ? scanTargets().filter(k => state.cfg.parlay_sports.includes(k)).length : 0;
  const paLeft = state.parlayUsage && state.parlayUsage.remaining;
  const smartPa = smartSource() && state.cfg.parlay && (paLeft == null || paLeft > 150);
  const cost = state.cfg.demo ? ''
    : smartSource() ? `<small>${smartPa ? `about ${scanTargets().filter(k => state.cfg.parlay_sports.includes(k)).length * PA_CREDITS_PER_LEAGUE} ParlayAPI credits` : 'free odds points'}${props ? '; props from ParlayAPI first, Odds API only for gaps' : ''}</small>`
    : parlaySource() ? `<small>about ${paLeagues * PA_CREDITS_PER_LEAGUE} ParlayAPI credits${paLeft != null ? ` of ${paLeft.toLocaleString()} left` : ''}${props ? ', props use Odds API credits' : ''}${n > paLeagues ? `; ${n - paLeagues} not on ParlayAPI` : ''}</small>`
    : freeSource() ? `<small>about ${fmtPts(est)} free points${left != null ? ` of ${fmtPts(left)} left` : ''}${props ? ', props use credits' : ''}${notFree ? `; ${notFree} not on the free plan` : ''}</small>`
    : `<small>about ${n * CREDITS_PER_LEAGUE}${props ? '+' : ''} credits</small>`;
  $('#scan').innerHTML = n ? `Scan ${n} league${n > 1 ? 's' : ''}${cost}` : 'Pick a league';
  $('#scan').disabled = !n;
}

/* ---------------- scanning ---------------- */
async function scan() {
  const sports = scanTargets();
  if (!sports.length) return;
  // a free scan that would use most (or more than all) of today's free points: say so first
  const left = pointsLeft(), est = freeSource() && !state.cfg.demo ? freeScanPoints(sports) : 0;
  if (est && left != null && est > left * 0.5) {
    const college = sports.filter(k => /ncaa/.test(k)).length ? ' College leagues cost the most: untick them to save points.' : '';
    const msg = est > left
      ? `This scan needs about ${est.toLocaleString()} free odds points, but only ${left.toLocaleString()} are left today, so some leagues may not load.${college} Or set "Odds from" to The Odds API (uses credits). Scan anyway?`
      : `This scan will use about ${est.toLocaleString()} of the ${left.toLocaleString()} free odds points left today.${college} Scan anyway?`;
    if (!confirm(msg)) return;
  }
  $('#scan').disabled = true;
  setStatus(smartSource() ? `Loading odds from the cheapest source for each league${$('#props').checked ? ', then props (ParlayAPI first; props scanned in the last hour are reused)' : ''}…`
    : freeSource() ? `Loading TheRundown's free odds (a few seconds per league)…`
    : parlaySource() ? `Loading ParlayAPI's odds for ${state.book.name} and about 9 other sportsbooks…`
    : `Checking ${state.book.name}'s odds against the market…`);
  try {
    const p = new URLSearchParams({ book: state.book.key, sports: sports.join(','),
      props: $('#props').checked ? 1 : 0, min_books: 1, source: sourceParam() });
    const res = await getJSON('/api/scan?' + p);
    const at = Date.now();
    STATS.known = {};            // fresh odds: ask for fresh stats too
    clearTimeout(STATS.timer); STATS.timer = null;
    const failed = new Set(res.failed || []);                 // a failed league keeps its last odds
    sports.filter(k => !failed.has(k)).forEach(k => state.results[k] = { rows: [], at });
    res.rows.filter(r => !failed.has(r.sport_key)).forEach(r => (state.results[r.sport_key] ||= { rows: [], at }).rows.push(r));
    state.source = res.source;
    state.sourcesUsed = res.sources || [];
    state.reusedProps = (res.reused_props || []).length;
    if (res.parlay_usage && res.parlay_usage.remaining != null) state.parlayUsage = res.parlay_usage;
    showCredits(res.quota, res.rundown_usage);
    renderAll(true);
    if (res.errors.length) setStatus(`Some leagues couldn't be loaded: ${res.errors.join('; ')}`, true);
  } catch (e) {
    setStatus(e.message, true);
  } finally {
    renderScanButton();
  }
}

function setStatus(msg, err) { $('#status').textContent = msg; $('#status').className = 'status' + (err ? ' err' : ''); }
function showCredits(q, rd) {
  if (rd && rd.remaining != null) state.rundownUsage = rd;       // an unknown count doesn't erase a known one
  rd = state.rundownUsage;
  document.querySelectorAll('.credit-line').forEach(el => {
    if (state.cfg && state.cfg.demo) {
      el.textContent = 'Demo mode uses no credits';
    } else if (q && q.remaining != null) {
      const left = Math.floor(+q.remaining);
      el.innerHTML = `<b>${left.toLocaleString()}</b> API credits left`;
      el.classList.toggle('low', left < 50);
    } else if (!el.innerHTML) {
      el.textContent = 'Credits left will show after a scan';
    }
    el.querySelector('.rd-line')?.remove();
    if (state.cfg && state.cfg.rundown && rd && rd.remaining != null) {
      const span = document.createElement('span');
      span.className = 'rd-line';
      span.innerHTML = `<b>${rd.remaining.toLocaleString()}</b> of ${(rd.limit || 20000).toLocaleString()} free odds points left today`;
      el.appendChild(span);
    }
    el.querySelector('.pa-line')?.remove();
    const pa = state.parlayUsage;
    if (state.cfg && state.cfg.parlay && pa && pa.remaining != null) {
      const span = document.createElement('span');
      span.className = 'rd-line pa-line';
      span.innerHTML = `<b>${pa.remaining.toLocaleString()}</b> of ${(pa.limit || 1000).toLocaleString()} ParlayAPI credits left this month`;
      el.appendChild(span);
    }
  });
}

/* ---------------- results ---------------- */
function filtered() {
  const m = $('#fMarket').value, minP = +$('#fProb').value / 100, minEv = +$('#fEv').value / 100;
  const minBooks = +$('#minBooks').value || 1, key = $('#sort').value;
  const q = $('#fSearch').value.trim();
  // searching for a specific bet shows both sides of it; otherwise one side per bet
  return (q ? rowsInTab().filter(r => Calc.matchesSearch(r, q)) : pickSides(rowsInTab()))
    .filter(r => (!$('#fBoth').checked || r.agree_sides) && (!m || r.market_label === m) && chance(r) >= minP && r.ev >= minEv && r.books_used.length >= minBooks
      && (!$('#fAgree').checked || agrees(r))
      && (!$('#fConf').value || CONF_RANK[confidence(r).level] >= CONF_RANK[$('#fConf').value]))
    .sort((a, b) => key === 'start' ? a.start.localeCompare(b.start)
      : key === 'chance' ? chance(b) - chance(a) : b[key] - a[key]);
}

// A pick worth considering: positive value and at least medium confidence.
const qualifies = r => r.ev > 0 && confidence(r).level !== 'low';

function renderResults(fresh) {
  const all = rowsInTab();
  const markets = [...new Set(all.map(r => r.market_label))].sort();
  const cur = $('#fMarket').value;
  $('#fMarket').innerHTML = '<option value="">All bet types</option>' + markets.map(m => `<option>${esc(m)}</option>`).join('');
  $('#fMarket').value = markets.includes(cur) ? cur : '';

  const scannedHere = Object.keys(state.results).filter(k => shown(k));
  const list = filtered();
  $('#filters').hidden = !all.length;

  if (!scanTargets().length) {
    $('#empty').innerHTML = `<h3>No leagues selected</h3><p>Tap a league above to show its bets.</p>`;
  } else if (!scannedHere.length) {
    const tabName = state.tab === 'all' ? 'any sport' : (TAB_NAMES[state.tab] || state.tab);
    $('#empty').innerHTML = `<div class="big" aria-hidden="true">${state.tab === 'all' ? '🏟️' : ICONS[state.tab] || '🏟️'}</div>
      <h3>No odds loaded for ${esc(tabName)} yet</h3><p>Pick the leagues above and press Scan to load ${esc(state.book.name)}'s lines.</p>`;
  } else if (!list.length) {
    $('#empty').innerHTML = all.length
      ? `<h3>No bets match these filters</h3><p>Use Show all above, or lower the minimum chance, value or books needed.</p>`
      : `<h3>No upcoming games found</h3><p>${esc(state.book.name)} has no lines for these leagues right now, or not enough other books offer them to compare.</p>`;
  } else {
    $('#empty').innerHTML = '';
  }
  $('#empty').hidden = !$('#empty').innerHTML;

  const latest = Math.max(0, ...scannedHere.map(k => state.results[k].at));
  if (latest && !$('#status').classList.contains('err')) {
    const pos = all.filter(r => r.ev > 0).length;
    setStatus(`${all.length} bets checked, ${pos} with positive value. Updated ${ago(latest)}.` +
      (state.source === 'therundown' ? ` Odds from TheRundown's free plan: FanDuel compared with DraftKings and BetMGM only, up to 5 minutes old, so value and confidence are rougher than with The Odds API.`
       : state.source === 'parlayapi' ? ` Main lines from ParlayAPI's free credits: FanDuel compared with about 9 other sportsbooks (no Pinnacle).`
       : state.source === 'auto' && (state.sourcesUsed || []).length ? ` Odds from ${state.sourcesUsed.map(x => SRC_NAMES[x] || x).join(', ')}${state.reusedProps ? `; props for ${state.reusedProps} game${state.reusedProps > 1 ? 's' : ''} reused from the last hour (no credits)` : ''}.` : ''));
  }
  const hidden = Object.keys(state.results).filter(k => (state.tab === 'all' || state.groupOf[k] === state.tab)
    && !state.picked.has(k) && state.results[k].rows.length).length;
  if (hidden && !$('#status').classList.contains('err')) {
    $('#status').textContent += `${$('#status').textContent ? ' ' : ''}${hidden} scanned league${hidden > 1 ? 's are' : ' is'} hidden. Tick ${hidden > 1 ? 'them' : 'it'} above to show ${hidden > 1 ? 'their' : 'its'} bets.`;
  }
  $('#shown').textContent = list.length ? `Showing ${Math.min(list.length, 300)} of ${list.length}` : '';
  // Say when filters hide bets (e.g. player props offered by only 1-2 other books), with a way to show them.
  $('#sideTabs').hidden = !all.length;
  $('#searchBar').hidden = !all.length;
  const q = $('#fSearch').value.trim();
  $('#searchNote').textContent = q ? `${list.length} bet${list.length === 1 ? '' : 's'} match "${q}"${list.length ? ', both sides shown' : ': try fewer words, or another tab'}` : '';
  const picked = pickSides(all);                    // one side per bet, before the filters
  const hiddenByFilters = q ? 0 : picked.length - list.length;      // a search isn't "hidden by filters"
  const note = $('#filterNote');
  note.hidden = !hiddenByFilters;
  if (hiddenByFilters) {
    const books = +$('#minBooks').value || 1;
    const fewBooks = picked.filter(r => r.books_used.length < books).length;
    note.innerHTML = `${hiddenByFilters} bet${hiddenByFilters > 1 ? 's are' : ' is'} hidden by your filters` +
      (fewBooks ? `, including ${fewBooks} offered by fewer than ${books} other sportsbooks (often player props)` : '') +
      `. <button class="linkbtn" id="showAll">Show all</button>`;
    $('#showAll').onclick = () => {
      $('#fMarket').value = ''; $('#fProb').value = 0; $('#fEv').value = -100; $('#minBooks').value = 1;
      $('#fConf').value = ''; $('#fAgree').checked = false; $('#fBoth').checked = false;
      renderResults();
    };
  }

  // No qualifying picks: nothing scanned here beats the fair price with at least medium
  // confidence. Say so plainly rather than leave a list of negative-value bets looking like picks.
  const qualifying = all.filter(qualifies);
  const pos = all.filter(r => r.ev > 0);
  $('#noPicks').hidden = !all.length || qualifying.length > 0;
  if (!$('#noPicks').hidden) {
    $('#noPicks').innerHTML = `<b>No qualifying picks right now.</b> ${pos.length
      ? `${pos.length} of the ${all.length} bets checked beat the fair price, but only with low confidence (thin markets, injury news or rough estimates).`
      : `None of the ${all.length} bets checked pay more than their chance of winning is worth.`}
      The list below still shows them, best value first. Sitting out is a fine choice: scan again later, as prices and news change.`;
  }

  const top = list[0];
  state.shown = list.slice(0, 300);
  state.topPick = top;
  $('#toppick').hidden = !top || top.ev <= 0 || $('#sort').value !== 'ev';
  if (top && !$('#toppick').hidden) {
    $('#toppick').innerHTML = `
      <div>
        <div class="label">Best value right now</div>
        <div class="who">${avatarFor(top)}<h3>${esc(betLabel(top))}</h3></div>
        <div class="event">${esc(top.event)}, ${esc(top.sport)}, ${when(top.start)}</div>
        ${agrees(top) ? '<em class="agree">Market + stats agree</em>' : ''}${formLine(top)}
        <div class="facts">
          <div><b>${top.american}</b>${esc(state.book.name)} odds</div>
          <div><b>${pct(chance(top))}</b>chance of success</div>
          <div><b>${confidence(top).label}</b>confidence</div>
          <div><b>${pct(top.fair_prob)}</b>market win chance</div>
          <div><b>${statOf(top) && statOf(top).prob != null ? pct(statOf(top).prob) : '–'}</b>stats win chance</div>
          <div><b>${pct(top.book_prob)}</b>chance the price implies</div>
          <div><b>${esc(top.market_label)}</b>bet type</div>
        </div>
      </div>
      <div class="plate"><b>${signed(top.ev)}</b><small>value</small></div>`;
    $('#toppick').classList.toggle('fresh', !!fresh);
  }

  $('#list').innerHTML = list.slice(0, 300).map((r, i) => betRow(r, i, 'main')).join('');
  loadImages();
  loadStats();
  scheduleTrackLog();
}

// One bet in a list. `which` says which list it belongs to, so a click opens the right bet.
function betRow(r, i, which) {
  return `
    <div class="bet" data-list="${which}" data-i="${i}" role="button" tabindex="0" aria-label="Show details for ${esc(betLabel(r))}">
      <div class="rank">${i + 1}${starButton(r)}</div>
      <div class="what">${avatarFor(r)}<div><b>${esc(betLabel(r))}</b><span>${esc(r.event)}</span>${formLine(r)}${r.others && r.others.length ? `<span class="more-lines">+${r.others.length} other line${r.others.length > 1 ? 's' : ''} for this bet</span>` : ''}${agrees(r) ? '<em class="agree">Market + stats agree</em>' : ''}${injTag(r)}${state.sideTab === 'likely' && r.ev < 0
        ? `<em class="poorprice" title="Likely to win, but FanDuel's price pays less than the chance is worth: about ${money(-r.ev * 100)} lost per $100 over many bets like this">⚠ Poor price</em>` : ''}</div></div>
      <div class="type">${esc(r.market_label)}<span class="when">${esc(r.sport)}, ${when(r.start)}</span></div>
      <div class="odds">${r.american}<small>${r.decimal.toFixed(2)}</small></div>
      <div class="probs" title="Compared with ${esc(r.books_used.join(', '))}. Price implies ${pct(r.book_prob)}.">
        <div class="chance"><b>${pct(chance(r), 0)}</b> chance ${confBadge(r)}</div>
        <div class="probs-sub">Market ${pct(r.fair_prob, 0)} · ${statLine(r)}</div>
      </div>
      <div class="ev ${r.ev > 0 ? 'pos' : 'neg'}">${signed(r.ev)}<small>value</small></div>
    </div>`;
}

const betLabel = Calc.betLabel;

/* ---------------- stats second opinion ---------------- */
const STATS = { known: {}, timer: null, busy: false };
const statKey = r => `${r.event_id}|${r.market}|${r.selection}`;
const statOf = r => STATS.known[statKey(r)];
const nick = n => (n || '').split(' ').slice(-1)[0];
// Calculations live in calc.js; these pass in each bet's stats opinion.
const agrees = r => Calc.agrees(r, statOf(r));
const chance = r => Calc.chance(r, statOf(r));
const confidence = r => Calc.confidence(r, statOf(r), injOf(r));
const CONF_RANK = Calc.CONF_RANK;

function confBadge(r) {
  const c = confidence(r);
  return `<span class="conf ${c.level}" title="${esc(c.label)} confidence: ${esc(c.why)}">${c.label} confidence</span>`;
}

function statLine(r) {
  const s = statOf(r);
  if (!s) return '<span class="muted">stats loading…</span>';
  if (s.prob == null) return `<span class="muted" title="${esc(s.reason || '')}">no stats</span>`;
  return `Stats <b class="${s.prob > r.book_prob ? 'up' : 'down'}">${pct(s.prob, 0)}</b>`;
}

function formLine(r) {
  const s = statOf(r);
  if (!s || !s.form_home || !s.form_away) return '';
  return `<span class="form">Last 10: ${esc(nick(r.away_team))} ${esc(s.form_away)}, ${esc(nick(r.home_team))} ${esc(s.form_home)}</span>`;
}

/* ---------------- injury report (ESPN, NBA / NHL / NFL) ---------------- */
const INJ = { known: {}, teams: {}, updated: {}, at: 0, busy: false };
const injOf = r => INJ.known[statKey(r)];
const INJ_WORD = { out: 'Out', doubtful: 'Doubtful', question: 'Questionable' };

// The page asks for every bet's injury news; the server keeps ESPN's report for 20 minutes,
// so ask again for everything when ours is older than that.
async function loadInjuries() {
  if (INJ.busy) return;
  if (Date.now() - INJ.at > 20 * 60 * 1000) { INJ.known = {}; INJ.at = Date.now(); }
  const rows = Object.values(state.results).flatMap(v => v.rows).concat(more.rows)
    .filter(r => !(statKey(r) in INJ.known));
  if (!rows.length) return;
  INJ.busy = true;
  let changed = false;
  try {
    const items = [...new Map(rows.map(r => [statKey(r), { key: statKey(r), sport_key: r.sport_key,
      player: r.player, home: r.home_team, away: r.away_team }])).values()];
    const res = await (await fetch('/api/injuries', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }) })).json();
    Object.assign(INJ.known, res.injuries || {});
    Object.assign(INJ.teams, res.teams || {});
    Object.assign(INJ.updated, res.updated || {});
    changed = Object.values(res.injuries || {}).some(x => x.player);
    // bets in leagues without a report: remember there's nothing, so we don't ask again
    rows.forEach(r => { if (!(statKey(r) in INJ.known)) INJ.known[statKey(r)] = {}; });
  } catch (e) { /* injury news is optional */ }
  INJ.busy = false;
  if (changed) { renderTabs(); renderResults(); if (!$('#moreView').hidden) renderMore(); if (!$('#propsView').hidden) renderProps(true); if (!$('#playerView').hidden) renderPlayer(); }
}

function injTag(r) {
  const p = (injOf(r) || {}).player;
  if (!p) return '';
  return `<em class="inj ${p.level}" title="${esc(p.comment)}">⚠ ${esc(p.name)}: ${esc(p.status)}</em>`;
}

// Pop-up section: the player's status, or both teams' injury lists for a game bet.
function injSection(r) {
  const x = injOf(r);
  if (!x) return '';
  const upd = INJ.updated[r.sport_key];
  const src = `<p class="muted small">From ESPN's injury report${upd ? `, updated ${ago(new Date(upd).getTime())}` : ''}. Shown as a warning only: it isn't part of the chance of success.</p>`;
  const item = p => `<li><b>${esc(p.name)}</b>${p.position ? ` (${esc(p.position)})` : ''}: <span class="inj-word ${p.level}">${esc(p.status)}</span>${p.comment ? `. ${esc(p.comment)}` : ''}${p.date ? ` <span class="muted">(${ago(new Date(p.date).getTime())})</span>` : ''}</li>`;
  if (r.player) {
    return x.player ? `<h3>Injury report</h3><ul class="inj-list">${item(x.player)}</ul>${src}`
      : `<h3>Injury report</h3><p>${esc(r.player)} isn't on the injury report.</p>${src}`;
  }
  if (!x.teams) return '';
  const lists = x.teams.map(k => [k.split('|').slice(1).join('|'), INJ.teams[k] || []]);
  return `<h3>Injury report</h3>${lists.map(([team, ps]) => `<p><b>${esc(team)}</b>${ps.length ? '' : ': nobody listed'}</p>
    ${ps.length ? `<ul class="inj-list">${ps.slice(0, 12).map(item).join('')}${ps.length > 12 ? `<li class="muted">and ${ps.length - 12} more</li>` : ''}</ul>` : ''}`).join('')}${src}`;
}

// Ask the server for the stats opinion on every bet we have. Leagues whose past
// results are still downloading come back as "pending", so ask again shortly.
async function loadStats(fromTimer) {
  if (!fromTimer) loadInjuries();
  if (STATS.busy || (STATS.timer && !fromTimer)) return;
  STATS.timer = null;
  const rows = Object.values(state.results).flatMap(v => v.rows).concat(more.rows)
    .filter(r => !(statKey(r) in STATS.known));
  if (!rows.length) return;
  STATS.busy = true;
  let changed = false;
  try {
    const items = rows.map(r => ({ key: statKey(r), sport_key: r.sport_key, market: r.market, outcome: r.outcome,
      point: r.point, home: r.home_team, away: r.away_team, start: r.start, team: r.team_total_for, player: r.player, fair_prob: r.fair_prob }));
    const res = await (await fetch('/api/stats', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }) })).json();
    changed = Object.keys(res.stats || {}).length > 0;
    Object.assign(STATS.known, res.stats || {});
    if (res.pending) STATS.timer = setTimeout(() => loadStats(true), 5000);
  } catch (e) { /* stats are optional; the market numbers still show */ }
  STATS.busy = false;
  if (changed) { renderTabs(); renderResults(); if (!$('#moreView').hidden) renderMore(); if (!$('#propsView').hidden) renderProps(true); if (!$('#playerView').hidden) renderPlayer(); }
}

async function loadAccuracy() {
  const box = $('#accBody');
  box.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const leagues = await getJSON('/api/accuracy');
    box.innerHTML = (state.cfg.demo ? '<p class="muted">Demo mode: the stats shown on bets are made up, but this report comes from real past games.</p>' : '') +
      '<div class="acc-grid">' + leagues.map(lg => {
        if (lg.props) {
          const pr = lg.props;
          if (pr.status !== 'ready') return `<div class="acc"><h4>${esc(lg.league)}</h4><p class="muted">${pr.status === 'error' ? esc(pr.error || '') : 'Downloading box scores…'}</p></div>`;
          const rows = Object.entries(pr.stats).map(([name, r]) => `<tr><td>${esc(name)}</td><td class="n">${r.bets}</td>
            <td class="n">${r.vs_hit_rate != null ? signed(r.vs_hit_rate, 1) : '–'}</td><td class="n">${r.usable ? 'Used' : 'Not used'}</td></tr>`).join('');
          return `<div class="acc"><h4>${esc(lg.league)}</h4>
            <p>Tested on this season's games, each predicted before it was played, at lines like the sportsbooks' (the player's recent average). Compared with simply using the player's hit rate over that line in his last 10 games:</p>
            <table><tr><th>Stat</th><th class="n">Bets</th><th class="n">Better by</th><th class="n"></th></tr>${rows}</table>
            <p class="${Object.values(pr.stats).some(r => r.usable) ? 'ok' : 'warn'}">Only stats that beat both a coin flip and the hit rate are used.</p></div>`;
        }
        const r = lg.report;
        if (!r) {
          const msg = lg.status === 'error' ? `Couldn't load past results: ${esc(lg.error || '')}` : 'Downloading past results…';
          return `<div class="acc"><h4>${esc(lg.league)}</h4><p class="muted">${msg}</p></div>`;
        }
        const used = Object.entries(r.usable || {}).filter(([, ok]) => ok).map(([k]) => k);
        const names = { moneyline: 'moneylines', spread: 'spreads', total: 'totals' };
        const rows = (r.buckets || []).map(b =>
          `<tr><td>${esc(b.range)}</td><td class="n">${b.games}</td><td class="n">${pct(b.actual)}</td></tr>`).join('');
        return `<div class="acc"><h4>${esc(lg.league)}</h4>
          ${r.kind === 'soccer'
            ? (r.picked_winner != null
              ? `<p>Tested on <b>${r.games}</b> matches from this season, each predicted before it was played. Picked the right result (win, draw or loss) <b>${pct(r.picked_winner, 0)}</b> of the time. Compared with simple base rates (how often home teams win, draw, lose), results were <b>${signed(r.skill, 1)}</b> better predicted and over/under 2.5 goals <b>${signed(r.total_skill, 1)}</b>.</p>`
              : `<p>Only <b>${r.games}</b> matches this season to test on, too few to judge, so this league stays on the market opinion.</p>`)
            : `<p>Tested on <b>${r.games}</b> games from this season, each predicted before it was played. Picked the winner <b>${pct(r.picked_winner || 0, 0)}</b> of the time.</p>`}
          ${rows ? `<table><tr><th>When stats said</th><th class="n">Games</th><th class="n">Teams won</th></tr>${rows}</table>` : ''}
          ${r.spread_coverage != null ? `<p>The real margin landed inside the stats' likely range ${pct(r.spread_coverage, 0)} of the time, and the real total ${pct(r.total_coverage, 0)} of the time (aim: 80%).</p>` : ''}
          <p class="${used.length ? 'ok' : 'warn'}">${used.length ? 'Used for ' + used.map(u => names[u]).join(', ') : 'Not used yet: not enough reliable results this season'}</p>
        </div>`;
      }).join('') + '</div>';
    const loading = lg => lg.props ? !['ready', 'error'].includes(lg.props.status) : (!lg.report && lg.status !== 'error');
    if (leagues.some(loading)) setTimeout(() => { if ($('#accBox').open) loadAccuracy(); }, 5000);
  } catch (e) {
    box.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}

/* ---------------- logos and player photos ---------------- */
const IMG = { known: {}, timer: null };

function initials(name) {
  const words = name.replace(/[^A-Za-z0-9 .'-]/g, '').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function avatar(kind, name, group) {
  const key = `${kind}|${name}`, url = IMG.known[key];
  return `<span class="av ${kind}" data-key="${esc(key)}" data-group="${esc(group || '')}" title="${esc(name)}">` +
    (url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : '') +
    `<b aria-hidden="true">${esc(initials(name))}</b></span>`;
}

function avatarFor(r) {
  const group = state.groupOf[r.sport_key] || '';
  const fighters = group === 'Mixed Martial Arts' || group === 'Boxing';
  if (r.player) return avatar('player', r.player, group);
  if (r.pick_team) return avatar(fighters ? 'player' : 'team', r.pick_team, group);
  if (r.home_team && r.away_team) {
    const k = fighters ? 'player' : 'team';
    return `<span class="pair">${avatar(k, r.away_team, group)}${avatar(k, r.home_team, group)}</span>`;
  }
  return '';
}

function applyImages() {
  document.querySelectorAll('.av[data-key]').forEach(s => {
    const url = IMG.known[s.dataset.key];
    if (url && !s.querySelector('img')) {
      s.insertAdjacentHTML('afterbegin', `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">`);
    }
  });
}

// Ask the server for logos/photos of everything on screen. New names are looked up
// in the background (about one every 2 seconds), so keep asking until they're done.
async function loadImages() {
  clearTimeout(IMG.timer);
  const items = new Map();
  document.querySelectorAll('.av[data-key]').forEach(s => {
    const key = s.dataset.key;
    if (key in IMG.known || items.has(key)) return;
    const [kind, ...rest] = key.split('|');
    items.set(key, { kind, name: rest.join('|'), group: s.dataset.group });
  });
  if (!items.size) return;
  try {
    const r = await fetch('/api/images', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [...items.values()] }) });
    const res = await r.json();
    Object.assign(IMG.known, res.images || {});
    applyImages();
    if (res.pending) IMG.timer = setTimeout(loadImages, 5000);
  } catch (e) { /* pictures are optional; initials stay */ }
}

function renderAll(fresh) {
  if (!$('#status').classList.contains('err')) setStatus('');
  renderTabs();
  renderLeagues();
  renderResults(fresh);
  renderPropsCount();
}

/* ---------------- boot ---------------- */
async function init() {
  state.cfg = await getJSON('/api/config');
  document.querySelectorAll('.sidetabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.side === state.sideTab)));
  $('#sort').value = $('#mfSort').value = state.sideTab === 'likely' ? 'chance' : 'ev';
  if (state.cfg.rundown || state.cfg.parlay) {
    $('#sourceWrap').hidden = false;
    $('#source option[value="therundown"]').hidden = !state.cfg.rundown;
    $('#source option[value="parlayapi"]').hidden = !state.cfg.parlay;
    $('#source option[value="auto"]').hidden = false;
    const saved = localStorage.getItem('oddfinder.source');
    const ok = v => v === 'odds_api' || v === 'auto' || (v === 'therundown' && state.cfg.rundown) || (v === 'parlayapi' && state.cfg.parlay);
    $('#source').value = ok(saved) && localStorage.getItem('oddfinder.smart') ? saved : 'auto';   // Smart is the new default
    localStorage.setItem('oddfinder.smart', '1');
    if (freeSource()) $('#minBooks').value = 2;      // only 2 other books on the free plan
    state.rundownUsage = state.cfg.rundown_usage;
    state.parlayUsage = state.cfg.parlay_usage;
  }
  await loadPicks();
  wagersApi({ action: 'list' }).catch(() => {});      // bankroll for suggested stakes
  showCredits(state.cfg.quota);
  try {
    state.sports = await getJSON('/api/sports');
    getJSON('/api/config').then(c => showCredits(c.quota)).catch(() => {});  // sports call reports credits
  } catch (e) {
    state.sports = [];
    setStatus(e.message, true);
  }
  state.sports.forEach(s => state.groupOf[s.key] = s.group);
  const remembered = loadLeagues();
  state.sports.forEach(s => {
    if (remembered ? remembered.includes(s.key) : (state.cfg.demo || POPULAR.includes(s.key))) state.picked.add(s.key);
  });
  const saved = localStorage.getItem('oddfinder.book');
  if (saved && state.cfg.books.some(b => b.key === saved)) pickBook(saved); else showStart();
}

$('#scan').onclick = () => { setStatus(''); scan(); };
$('#props').onchange = renderScanButton;
$('#source').onchange = () => {
  localStorage.setItem('oddfinder.source', $('#source').value);
  $('#minBooks').value = freeSource() ? 2 : 3;         // the free plan has only 2 other books
  renderScanButton();
  if (Object.keys(state.results).length) renderResults();
};
$('#changeBook').onclick = showStart;
$('#home').onclick = e => { e.preventDefault(); showPage('find'); state.tab = 'all'; renderAll(); };
['#fMarket', '#fProb', '#fEv', '#sort', '#minBooks'].forEach(s => $(s).addEventListener('input', () => renderResults()));
$('#fAgree').addEventListener('change', () => renderResults());
$('#fBoth').addEventListener('change', () => renderResults());
$('#fSearch').addEventListener('input', () => renderResults());
document.querySelectorAll('.sidetabs').forEach(t => t.addEventListener('click', e => {
  const b = e.target.closest('button[data-side]');
  if (b) setSideTab(b.dataset.side);
}));
$('#fConf').addEventListener('change', () => renderResults());
$('#accBox').addEventListener('toggle', () => { if ($('#accBox').open) loadAccuracy(); });

/* ---------------- bet details pop-up ---------------- */
const americanOdds = Calc.americanOdds;
const money = x => '$' + x.toFixed(2).replace(/\.00$/, '');
const unitFor = k => /hockey|soccer/.test(k) ? 'goals' : /baseball/.test(k) ? 'runs' : 'points';
const daysAway = iso => (new Date(iso) - Date.now()) / 86400000;

// Turn a bet's numbers into a plain-English verdict, reasons and risks.
function explain(r) {
  const book = state.book.name, s = statOf(r), hasStats = !!(s && s.prob != null);
  const c = confidence(r), ch = chance(r);
  const good = [], risk = [];

  // 1. Price vs. chance: where the value comes from
  const gap = (r.fair_prob - r.book_prob) * 100;
  if (r.ev > 0) {
    good.push(`${book}'s odds of ${r.american} are priced as if this has a ${pct(r.book_prob)} chance. The rest of the market puts it at ${pct(r.fair_prob)}, ${gap.toFixed(1)} points higher. That gap is the value: about ${money(r.ev * 100)} profit per $100 bet, on average over many bets like this.`);
  } else {
    risk.push(`${book}'s odds of ${r.american} are priced as if this has a ${pct(r.book_prob)} chance, but the market only gives it ${pct(r.fair_prob)}. Over many bets like this you'd expect to lose about ${money(-r.ev * 100)} per $100.`);
  }

  // 2. How the price compares with other sportsbooks
  const cmp = r.compare || [];
  if (cmp.length) {
    const beaten = cmp.filter(o => o.price < r.decimal).length;
    const better = cmp.filter(o => o.price > r.decimal);
    if (!better.length) good.push(`${book} has the best price of all ${cmp.length + 1} sportsbooks compared.`);
    else if (beaten >= cmp.length / 2) good.push(`${book} pays more than ${beaten} of the ${cmp.length} other sportsbooks on this bet.`);
    else risk.push(`${better.length} of ${cmp.length} other sportsbooks pay more for this same bet (best: ${better[0].book} at ${better[0].american}).`);
    const pin = cmp.find(o => o.book === 'Pinnacle');
    if (pin && pin.price < r.decimal) good.push(`Pinnacle, the sportsbook known for the sharpest prices, only offers ${pin.american}, less than ${book}'s ${r.american}.`);
  }

  // 3. The stats second opinion
  if (hasStats) {
    if (s.prob > r.book_prob) good.push(`Past results agree: the stats give it a ${pct(s.prob)} chance, also above the ${pct(r.book_prob)} the price implies.`);
    else risk.push(`Past results disagree: the stats give it only ${pct(s.prob)}, below the ${pct(r.book_prob)} the price implies.`);
    if (s.expected_stat != null && r.point != null) {
      const leans = (r.outcome === 'Over') === (s.expected_stat > r.point);
      (leans ? good : risk).push(`From ${r.player}'s recent games, minutes and the opponent's defense, the stats expect about ${s.expected_stat} ${s.stat_name}, against a line of ${r.point}.${s.rest === 'back-to-back' || s.rest === '3 in 4 nights' ? ` His team is on a ${s.rest} schedule, which the stats count against him.` : ''}`);
    }
    if (s.expected_total != null && r.point != null) {
      const unit = unitFor(r.sport_key);
      const leans = (r.outcome === 'Over') === (s.expected_total > r.point);
      (leans ? good : risk).push(`The stats expect about ${s.expected_total} total ${unit}, against a line of ${r.point}.`);
    }
    if (s.form_home && s.form_away && r.pick_team) {
      const mine = r.pick_team === r.home_team ? s.form_home : s.form_away;
      const theirs = r.pick_team === r.home_team ? s.form_away : s.form_home;
      const opp = r.pick_team === r.home_team ? r.away_team : r.home_team;
      const wins = x => +x.split('-')[0];
      const line = `${r.pick_team} are ${mine} in their last 10 games; ${opp} are ${theirs}.`;
      if (wins(mine) >= 6 && wins(mine) > wins(theirs)) good.push(line);
      else if (wins(mine) <= 4 && wins(mine) < wins(theirs)) risk.push(line);
    }
  } else {
    risk.push(`There's no stats second opinion for this bet${s && s.reason ? ` (${s.reason.toLowerCase()})` : ''}, so it rests on the market alone.`);
  }

  // 4. Confidence
  if (c.level === 'high') good.push(`High confidence: ${c.why}.`);
  if (c.level === 'low') risk.push(`Low confidence: ${c.why}.`);

  // 5. Things that are always true
  risk.push(`Even at a ${pct(ch, 0)} chance of success, this bet loses about ${100 - Math.round(ch * 100)} times in 100. Value only pays off over many bets.`);
  const ip = (injOf(r) || {}).player;
  if (ip) risk.unshift(ip.level === 'out'
    ? `${ip.name} is listed ${ip.status} on the injury report. If the player doesn't play, sportsbooks usually cancel the bet, but the odds and chances here may be out of date.`
    : `${ip.name} is listed ${ip.status} on the injury report${ip.comment ? ` (${ip.comment})` : ''}. Check that the player is playing before you bet.`);
  if (r.player) risk.push('Player props are offered by fewer sportsbooks and can swing on late lineup or injury news.');
  if (r.estimated) risk.push('Some sportsbooks only offer the "Yes" side of this bet and no other players to measure their margin from, so the bot guessed it (about 10%). Treat the chance as rough.');
  else if (r.margin_measured) good.push('Sportsbooks only offer "Yes" here, but their margin was measured from the Yes/No lines they offer other players in this game, so the chance is more reliable than a guess.');
  const d = daysAway(r.start);
  if (d > 3) risk.push(`The game is ${Math.round(d)} days away, so injuries and lineup news could still move the line.`);
  const at = r.scanned_at || (state.results[r.sport_key] && state.results[r.sport_key].at);
  risk.push(`Odds move. These were checked ${at ? ago(at) : 'earlier'}, so confirm the price in ${book} before you bet.`);

  let verdict;
  if (r.ev > 0.03 && c.level !== 'low' && (!hasStats || s.prob > r.book_prob)) verdict = ['good', 'Strong value', `${book} is paying noticeably more than this bet's chances are worth.`];
  else if (r.ev > 0 && c.level === 'low') verdict = ['ok', 'Possible value, rough estimate', `${book} looks like it's paying more than this bet's chances are worth, but the estimate is rough.`];
  else if (r.ev > 0) verdict = ['good', 'Value pick', `${book} is paying a little more than this bet's chances are worth.`];
  else if (r.ev > -0.02) verdict = ['ok', 'About a fair price', `${book}'s odds are close to what the bet's chances are worth, so there's no real edge.`];
  else verdict = ['bad', 'Not a value bet', `${book} is paying less than this bet's chances are worth.`];
  return { verdict, good, risk };
}

// The other sides of the same bet (the Under for an Over, the other team, the draw), from
// everything scanned, best value first. Other lines of the same side are left to "Other lines".
function otherSides(r) {
  const g = Calc.betGroup(r);
  const seen = new Set([r.selection]);
  return Object.values(state.results).flatMap(v => v.rows).concat(more.rows)
    .filter(x => Calc.betGroup(x) === g && x.outcome !== r.outcome && !seen.has(x.selection) && seen.add(x.selection))
    .sort((a, b) => b.ev - a.ev).slice(0, 4);
}

function betDetails(r) {
  const book = state.book.name, s = statOf(r), hasStats = !!(s && s.prob != null);
  const c = confidence(r), ex = explain(r);
  const [tone, title, line] = ex.verdict;

  // price comparison: this book, every other book, and the fair (no-margin) price
  const cmp = r.compare || [];
  const fairDec = 1 / r.fair_prob;
  const rowsCmp = [{ book, price: r.decimal, american: r.american, cls: 'fd', note: ' (this bet)' },
    ...cmp.map(o => ({ ...o, cls: '', note: o.sharp ? ' <small>sharp</small>' : '' })),
    { book: 'Fair price', price: fairDec, american: americanOdds(fairDec), cls: 'fair', note: ' <small>no margin</small>' }]
    .sort((a, b) => b.price - a.price);
  const maxP = Math.max(...rowsCmp.map(o => o.price)), minP = Math.min(...rowsCmp.map(o => o.price));
  const width = p => maxP === minP ? 100 : 15 + 85 * (p - minP) / (maxP - minP);

  const form = s && s.form_home ? `<p>Last 10 games: ${esc(r.away_team)} ${esc(s.form_away)}, ${esc(r.home_team)} ${esc(s.form_home)}.</p>` : '';
  return `
    <button class="close" aria-label="Close">×</button>
    <div class="bm-head">${avatarFor(r)}<div>
      <h2 id="bmTitle">${esc(betLabel(r))}</h2>
      <div class="sub">${eventLinks(r)}, ${esc(r.sport)}, ${when(r.start)}. ${esc(r.market_label)}.</div>
    </div></div>
    <div class="bm-save">
      ${savedPick(r)
        ? `<button class="btn-save on" id="bmSave">★ Saved to My picks</button><span class="muted">Click to remove it.</span>`
        : `<button class="btn-save" id="bmSave">☆ Save pick</button>
           <label>Stake (optional) $<input id="bmStake" type="number" min="0" step="1" placeholder="${stakeSuggestion(r).stake || 0}"></label>`}
      <span class="bm-stake">${stakeSuggestion(r).text}</span>
      <button class="linkbtn" id="bmAsk" type="button">💬 Ask about this bet</button>
    </div>
    <div class="bm-verdict ${tone}"><b>${title}.</b>${esc(line)}</div>
    <div class="bm-nums">
      <div class="hl"><b>${pct(chance(r), 0)}</b>chance of success</div>
      <div><b>${c.label}</b>confidence</div>
      <div><b>${signed(r.ev)}</b>value</div>
      <div><b>${r.american}</b>${esc(book)} odds</div>
      <div><b>${money((r.decimal - 1) * 100)}</b>profit on a $100 bet</div>
    </div>
    ${r.player && r.point != null ? '<div id="bmHit" class="bm-hit"></div>' : ''}
    ${!r.player && r.home_team && r.away_team ? '<div id="bmTeams" class="bm-hit"></div>' : ''}

    <h3>${ex.verdict[0] === 'good' ? 'Why it could be a good pick' : 'What it has going for it'}</h3>
    ${ex.good.length ? `<ul class="good">${ex.good.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>Nothing stands out in its favor.</p>'}

    <h3>Things to watch out for</h3>
    <ul class="risk">${ex.risk.map(t => `<li>${esc(t)}</li>`).join('')}</ul>

    ${injSection(r)}

    ${(() => {
      const os = otherSides(r);
      return os.length ? `<h3>Other side${os.length > 1 ? 's' : ''} of this bet</h3>
        <div class="lines">${os.map((o, i) => `
          <button class="line oside" data-oside="${i}">
            <span>${esc(betLabel(o))}</span><span class="o">${o.american}</span>
            <span>${pct(chance(o), 0)}<small> chance</small></span>
            <span class="${o.ev > 0 ? 'up' : 'down'}">${signed(o.ev)}<small> value</small></span>
          </button>`).join('')}</div>` : '';
    })()}

    <details class="bm-more"><summary>How ${esc(book)}'s price compares with ${cmp.length} other sportsbooks</summary>
    ${cmp.length ? `<p>Higher odds pay more. The fair price is what the odds would be with every book's margin removed.</p>
      <div class="cmp">${rowsCmp.map(o => `
        <span class="${o.cls}">${esc(o.book)}${o.note}</span><span class="o ${o.cls}">${o.american}</span>
        <span class="bar ${o.cls}"><i style="width:${width(o.price).toFixed(0)}%"></i></span>`).join('')}</div>`
      : '<p>Scan again to see each sportsbook\'s price for this bet.</p>'}
    </details>

    ${r.others && r.others.length ? `
      <details class="bm-more"><summary>Other lines for this bet (${r.others.length})</summary>
      <p>The same bet at other numbers. ${r.others.every(o => o.ev <= r.ev)
        ? 'This one is listed because it has the best value.'
        : 'You\'re viewing one of the other lines; the list shows the one with the best value.'} Click a line to see its details.</p>
      <div class="lines">${[r, ...r.others].map((o, i) => `
        <button class="line${i === 0 ? ' this' : ''}" data-line="${i}">
          <span>${esc(betLabel(o))}${i === 0 ? ' <small>(this one)</small>' : ''}</span>
          <span class="o">${o.american}</span>
          <span>${pct(chance(o), 0)}<small> chance</small></span>
          <span class="${o.ev > 0 ? 'up' : 'down'}">${signed(o.ev)}<small> value</small></span>
        </button>`).join('')}</div></details>` : ''}

    <details class="bm-more"><summary>The numbers behind it</summary>
    <ul>
      <li>Market win chance: <b>${pct(r.fair_prob)}</b>, from ${r.books_used.length} other sportsbooks with their margins removed.</li>
      <li>Stats win chance: <b>${hasStats ? pct(s.prob) : 'not available'}</b>${hasStats ? ', from this season\'s and last season\'s results' : ''}.</li>
      <li>Chance of success: <b>${pct(chance(r))}</b>${hasStats ? ' (75% market, 25% stats)' : ' (market only)'}.</li>
      <li>Chance ${esc(book)}'s price implies: <b>${pct(r.book_prob)}</b>, margin included.</li>
      <li>Confidence: <b>${c.label}</b>, because of: ${esc(c.why)}.</li>
    </ul>
    ${form}
    </details>`;
}

function openBet(r) {
  if (!r) return;
  $('#bmBody').innerHTML = betDetails(r);
  PROPS.openRow = r.player && r.point != null ? r : null;
  if (PROPS.openRow) fillHitRates(r);
  PROPS.openTeamRow = r;
  fillTeamBox(r);
  document.querySelectorAll('#bmBody .sub [data-team]').forEach(a => a.onclick = e => { e.preventDefault(); openTeam(r, a.dataset.team); });
  if (!$('#betModal').open) $('#betModal').showModal();
  $('#bmBody .close').onclick = () => $('#betModal').close();
  $('#bmAsk').onclick = () => askAboutBet(r);
  const os = otherSides(r);
  document.querySelectorAll('#bmBody .oside').forEach(b => b.onclick = () => { openBet(os[+b.dataset.oside]); $('#betModal').scrollTop = 0; });
  $('#bmSave').onclick = async () => {
    const stake = $('#bmStake') ? +$('#bmStake').value || null : null;
    await toggleSave(r, stake);
    const top = $('#betModal').scrollTop;
    openBet(r);                                   // redraw with the new saved state
    $('#betModal').scrollTop = top;
  };
  const lines = r.others ? [r, ...r.others] : [];
  document.querySelectorAll('#bmBody .line:not(.oside)').forEach(b => b.onclick = () => {
    const pick = lines[+b.dataset.line];
    if (pick !== r) openBet(Object.assign({}, pick, { others: lines.filter(x => x !== pick) }));
  });
  $('#betModal').scrollTop = 0;
  loadImages();
}

const betFromRow = el => (el.dataset.list === 'more' ? more.shown : state.shown)[+el.dataset.i];

/* ---------------- All props: every scanned player prop, both sides, with hit rates ---------------- */
const PROPS = { forms: {}, asked: new Set(), flat: [], shownGroups: [], view: localStorage.getItem('oddfinder.propsView') || 'cards',
                filter: { league: '', game: '', stat: '' }, sort: 'start' };
const formKey = r => `${r.sport_key}|${r.market.replace(/^alternate_/, '')}|${r.player}|${r.point}|${r.event_id}`;
const SIDE_ORDER = ['Over', 'Yes', 'Under', 'No'];
const allPropRows = () => Object.values(state.results).flatMap(v => v.rows).concat(more.rows).filter(r => r.player);

// One entry per player + stat + line, with its sides (Over and Under, or Yes).
function propGroups(rows) {
  const g = new Map();
  for (const r of rows) {
    const k = `${r.event_id}|${r.market}|${r.player}|${r.point ?? ''}`;
    if (!g.has(k)) g.set(k, {});
    g.get(k)[r.outcome] = r;                       // a later scan of the same side replaces an earlier one
  }
  return [...g.values()].map(sides => {
    const list = Object.keys(sides).sort((a, b) => SIDE_ORDER.indexOf(a) - SIDE_ORDER.indexOf(b)).map(o => sides[o]);
    return { first: list[0], sides: list, pick: list.reduce((a, b) => b.ev > a.ev ? b : a),
             likely: list.reduce((a, b) => chance(b) > chance(a) ? b : a) };
  });
}

function renderPropsCount() {
  const n = propGroups(allPropRows()).length;
  $('#propsCount').textContent = n ? n : '';
}

// Hit rates for props we don't have yet (free: saved box scores).
async function loadForms(groups) {
  const need = groups.map(g => g.first).filter(r => r.point != null && !PROPS.asked.has(formKey(r)));
  if (!need.length) return;
  need.forEach(r => PROPS.asked.add(formKey(r)));
  for (let i = 0; i < need.length; i += 1000) {
    const items = need.slice(i, i + 1000).map(r => ({ key: formKey(r), sport_key: r.sport_key, player: r.player,
      market: r.market, point: r.point, home: r.home_team, away: r.away_team }));
    try {
      const res = await (await fetch('/api/form', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }) })).json();
      Object.assign(PROPS.forms, res.forms || {});
    } catch (e) { /* hit rates are extra; the prices still show */ }
  }
  if (!$('#propsView').hidden) renderProps(true);
  if (!$('#playerView').hidden) renderPlayer();
  if ($('#betModal').open && PROPS.openRow) fillHitRates(PROPS.openRow);
}

// "6/15": how often the side went over (or under) the line, colored by how often.
// ☆ / ★: save a side to My picks (or remove it)
function propStar(r, attr) {
  const on = !!savedPick(r);
  return `<button type="button" class="pstar${on ? ' on' : ''}" ${attr} aria-label="${on ? 'Remove from My picks' : `Save ${esc(betLabel(r))} to My picks`}"
    title="${on ? 'Saved to My picks. Click to remove' : `Save ${esc(betLabel(r))} to My picks`}">${on ? '★' : '☆'}</button>`;
}

function hitChip(label, b, side) {
  if (!b || !b.games) return '';
  const n = side === 'Under' ? b.under : b.over;
  const rate = n / b.games;
  return `<span class="hit ${rate >= 0.6 ? 'up' : rate <= 0.4 ? 'down' : ''}" title="${esc(side)} in ${n} of ${b.games} games (average ${b.avg})">${esc(label)} <b>${n}/${b.games}</b></span>`;
}

function hitChips(f, side) {
  return `${hitChip('L5', f.last5, side)}${hitChip('L10', f.last10, side)}${hitChip('L15', f.last15, side)}` +
    `${hitChip('Season', f.season, side)}${f.vs ? hitChip('vs ' + nick(f.vs.opp), f.vs, side) : ''}`;
}

// The last 15 games as bars, oldest on the left, with the line across them.
function formBars(f, side = 'Over') {
  if (!f || !f.recent || !f.recent.length || f.line == null) return '';
  const games = f.recent.slice().reverse();
  const top = Math.max(f.line, ...games.map(g => g.value)) * 1.15 || 1;
  return `<div class="pbars" aria-label="Last ${games.length} games">${games.map(g =>
    `<i class="${(side === 'Under' ? g.value < f.line : g.value > f.line) ? 'up' : 'down'}" style="height:${Math.max(4, g.value / top * 100).toFixed(0)}%"
      title="${esc(g.date)} ${g.home ? 'vs' : '@'} ${esc(g.opp)}: ${g.value}${g.min != null ? ` in ${g.min} min` : ''}"></i>`).join('')}
    <em style="bottom:${(f.line / top * 100).toFixed(0)}%"></em></div>`;
}

const SRC_NAMES = { parlayapi: 'ParlayAPI', odds_api: 'The Odds API', therundown: 'TheRundown' };

function renderProps(keepScroll) {
  const groups = propGroups(allPropRows());
  // the sidebar: leagues, games and stats with how many props each has (narrowing as you pick)
  const F = PROPS.filter;
  const counted = (list, keyOf, labelOf) => {
    const m = new Map();
    list.forEach(g => { const k = keyOf(g); m.set(k, { label: labelOf(g), n: (m.get(k) || { n: 0 }).n + 1 }); });
    return [...m.entries()];
  };
  const side = (id, title, field, items, total) => {
    if (F[field] && !items.some(([k]) => k === F[field])) F[field] = '';
    $(id).innerHTML = `<h4>${title}</h4>` + [['', { label: 'All', n: total }], ...items].map(([k, v]) =>
      `<button type="button" data-f="${field}" data-v="${esc(k)}" aria-pressed="${F[field] === k}"><span>${esc(v.label)}</span><span class="count">${v.n}</span></button>`).join('');
  };
  side('#prLeagues', 'Leagues', 'league', counted(groups, g => g.first.sport_key, g => g.first.sport), groups.length);
  const inLeague = groups.filter(g => !F.league || g.first.sport_key === F.league);
  side('#prGames', 'Games', 'game', counted(inLeague.slice().sort((a, b) => a.first.start.localeCompare(b.first.start)),
    g => g.first.event_id, g => `${nick(g.first.away_team)} @ ${nick(g.first.home_team)}, ${when(g.first.start)}`), inLeague.length);
  const inGame = inLeague.filter(g => !F.game || g.first.event_id === F.game);
  side('#prStats', 'Stats', 'stat', counted(inGame, g => g.first.market_label, g => g.first.market_label).sort((a, b) => a[0].localeCompare(b[0])), inGame.length);
  document.querySelectorAll('#prSortPills button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sort === PROPS.sort)));
  const stat = F.stat, q = $('#prSearch').value.trim(), key = PROPS.sort;
  const hit = g => {
    const f = PROPS.forms[formKey(g.first)], b = f && f.last15;
    return b && b.games ? (g.pick.outcome === 'Under' ? b.under : b.over) / b.games : -1;
  };
  const list = inGame.filter(g => (!stat || g.first.market_label === stat) && (!q || g.sides.some(r => Calc.matchesSearch(r, q)))
    && (!$('#prValue').checked || g.pick.ev > 0));
  list.sort((a, b) => key === 'ev' ? b.pick.ev - a.pick.ev : key === 'chance' ? chance(b.likely) - chance(a.likely)
    : key === 'hit' ? hit(b) - hit(a) : key === 'name' ? a.first.player.localeCompare(b.first.player)
    : a.first.start.localeCompare(b.first.start) || a.first.player.localeCompare(b.first.player));
  const shown = list.slice(0, 400);
  PROPS.flat = [];
  PROPS.shownGroups = shown;
  document.querySelectorAll('#prView button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === PROPS.view)));
  $('#prList').className = PROPS.view === 'cards' ? 'prop-cards' : 'prop-list';
  $('#prShown').textContent = groups.length
    ? `${list.length} of ${groups.length} props${list.length > shown.length ? `, showing the first ${shown.length}` : ''}` : '';
  $('#prList').innerHTML = PROPS.view === 'cards' ? shown.map(propCard).join('') : shown.map((g, gi) => {
    const r = g.first, f = PROPS.forms[formKey(r)];
    const sides = g.sides.map(sr => {
      PROPS.flat.push(sr);
      const tags = [sr === g.pick && sr.ev > 0 ? 'Best value' : '', sr === g.likely && g.sides.length > 1 ? 'Likelier' : ''].filter(Boolean);
      return `<div class="pside-wrap"><button class="pside${sr === g.pick ? ' is-pick' : ''}" data-pi="${PROPS.flat.length - 1}">
        <span class="pside-top"><b>${esc(sr.outcome)}${sr.point != null ? ' ' + sr.point : ''}</b><span class="o">${sr.american}</span></span>
        <span>${pct(chance(sr), 0)} chance · <span class="${sr.ev > 0 ? 'up' : 'down'}">${signed(sr.ev)}</span></span>
        ${tags.length ? `<em>${tags.join(' · ')}</em>` : ''}</button>${propStar(sr, `data-pi="${PROPS.flat.length - 1}"`)}</div>`;
    }).join('');
    const side = g.pick.outcome === 'Under' ? 'Under' : 'Over';
    const hits = f && f.line != null
      ? `<div class="phits"><span class="muted small">${side} hit:</span>${hitChips(f, side)}<span class="muted small">avg ${f.last15.avg}, last 15</span></div>`
      : (!f && r.point != null && !PROPS.asked.has(formKey(r)) ? '<div class="phits muted small">Hit rates loading…</div>' : '');
    return `<div class="prop">
      <div class="pwho" data-gi="${gi}" role="button" tabindex="0" title="Open ${esc(r.player)}'s prop page">${avatarFor(r)}<div><b>${esc(r.player)}</b><span>${shortRole(f)}${esc(r.event)}, ${when(r.start)}</span>${injTag(r)}</div></div>
      <div class="pstat"><b>${esc(r.market_label)}</b>${r.point != null ? `<span class="pline">${r.point}</span>` : ''}
        <small class="muted">${esc(SRC_NAMES[r.odds_source] || '')}</small></div>
      <div class="psides">${sides}</div>
      <div class="pform">${hits}${formBars(f, side)}</div>
    </div>`;
  }).join('');
  $('#prEmpty').innerHTML = !groups.length
    ? '<h3>No player props scanned yet</h3><p>Tick <b>Player props</b> next to Scan in Find bets, or load them for chosen games in <b>More bets</b>. Every prop you scan shows up here.</p>'
    : !list.length ? '<h3>No props match these filters</h3><p>Try another player, game or stat.</p>' : '';
  $('#prEmpty').hidden = !$('#prEmpty').innerHTML;
  $('#prFilters').hidden = !groups.length;
  renderPropsCount();
  if (!keepScroll) { loadImages(); loadStats(); loadForms(groups); }
}

// The hit-rate box in a prop's pop-up.
function fillHitRates(r) {
  const box = $('#bmHit');
  if (!box) return;
  const f = PROPS.forms[formKey(r)];
  if (!f) {
    box.innerHTML = PROPS.asked.has(formKey(r)) ? '' : '<p class="muted small">Loading hit rates…</p>';
    if (!PROPS.asked.has(formKey(r))) loadForms([{ first: r }]);
    return;
  }
  const side = r.outcome === 'Under' ? 'Under' : 'Over';
  box.innerHTML = `${roleLine(r, f) ? `<p class="bm-role"><b>${esc(r.player)}:</b> ${roleLine(r, f)}.</p>` : ''}<h3>Hit rate at ${r.point}</h3>
    <div class="phits">${hitChips(f, side)}</div>
    <p class="muted small">${esc(side)} ${r.point} in his last 5, 10 and 15 games, this season${f.vs ? ` and against the ${esc(nick(f.vs.opp))}` : ''}. Average ${f.last15.avg} ${esc(f.stat)} over the last 15${f.home_avg != null ? ` (home ${f.home_avg}, away ${f.away_avg ?? '–'})` : ''}.</p>
    ${formBars(f, side)}
    <button class="linkbtn" id="bmPlayer" type="button">Open ${esc(r.player)}'s prop page →</button>`;
  $('#bmPlayer').onclick = () => openPlayer(r);
}

['#prSearch', '#prValue'].forEach(sel => $(sel).addEventListener('input', () => renderProps(true)));
$('#prFilters').addEventListener('click', e => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  PROPS.filter[b.dataset.f] = b.dataset.v;
  if (b.dataset.f === 'league') PROPS.filter.game = PROPS.filter.stat = '';
  renderProps(true);
});
document.querySelectorAll('#prSortPills button').forEach(b => b.onclick = () => { PROPS.sort = b.dataset.sort; renderProps(true); });
$('#prList').addEventListener('click', async e => {
  const star = e.target.closest('.pstar');
  if (star) {
    e.stopPropagation();
    await toggleSave(star.dataset.gp != null ? PROPS.shownGroups[+star.dataset.gp].pick : PROPS.flat[+star.dataset.pi]);
    return renderProps(true);
  }
  const b = e.target.closest('.pside');
  if (b) return openBet(PROPS.flat[+b.dataset.pi]);
  const who = e.target.closest('[data-gi]');
  if (who) openPlayer(PROPS.shownGroups[+who.dataset.gi].first);
});
$('#prList').addEventListener('keydown', e => {
  const who = e.target.closest('[data-gi]');
  if (who && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openPlayer(PROPS.shownGroups[+who.dataset.gi].first); }
});
document.querySelectorAll('#prView button').forEach(b => b.onclick = () => {
  PROPS.view = b.dataset.v;
  localStorage.setItem('oddfinder.propsView', PROPS.view);
  renderProps(true);
});

// A prop as a card: photo, stat, big line, both prices, the bot's side and the last-15 hit rate.
function propCard(g, gi) {
  const r = g.first, f = PROPS.forms[formKey(r)], pick = g.pick;
  const side = pick.outcome === 'Under' ? 'Under' : 'Over';
  const o = g.sides.find(x => x.outcome === 'Over' || x.outcome === 'Yes'), u = g.sides.find(x => x.outcome === 'Under');
  const b = f && f.last15, n = b && b.games ? (side === 'Under' ? b.under : b.over) : null;
  return `<div class="pcard${pick.ev > 0 ? ' value' : ''}" data-gi="${gi}" role="button" tabindex="0" aria-label="Open ${esc(r.player)}, ${esc(r.market_label)} ${r.point ?? ''}">
    ${injTag(r)}${propStar(pick, `data-gp="${gi}"`)}
    <div class="pc-who">${avatarFor(r)}<b>${esc(r.player)}</b><span>${shortRole(f)}${esc(r.event)}</span><span>${when(r.start)}</span></div>
    <div class="pc-box"><small>${esc(r.market_label)}</small><b>${r.point ?? (o ? o.outcome : '')}</b>
      <span>${o ? `${esc(o.outcome === 'Yes' ? 'Yes' : 'O')} ${o.american}` : ''}${o && u ? ' | ' : ''}${u ? `U ${u.american}` : ''}</span></div>
    <div class="pc-foot">
      <div><small>Pick</small><b class="${side === 'Under' ? 'down' : 'up'}">${esc(pick.outcome)}</b></div>
      <div><small>Chance</small><b>${pct(chance(pick), 0)}</b></div>
      <div><small>Value</small><b class="${pick.ev > 0 ? 'up' : 'down'}">${signed(pick.ev, 0)}</b></div>
      <div><small>L15</small><b class="${n == null ? '' : n / b.games >= 0.6 ? 'up' : n / b.games <= 0.4 ? 'down' : ''}">${n == null ? '–' : `${n}/${b.games}`}</b></div>
    </div>
  </div>`;
}

/* ---------------- Player prop page: one player's scanned props, key numbers, hit-rate chart, game log ---------------- */
const PLAYER = { event: null, player: null, key: null, range: 'L15', line: null };   // line: a line you're trying, or null
const groupKey = r => `${r.market}|${r.point ?? ''}`;
const abbr = t => nick(t || '').slice(0, 3).toUpperCase();

function openPlayer(r, key) {
  if (!r || !r.player) return;
  if ($('#betModal').open) $('#betModal').close();
  Object.assign(PLAYER, { event: r.event_id, player: r.player, key: key || groupKey(r), range: 'L15', line: null });
  showPage('player');
}

function playerGroups() {
  return propGroups(allPropRows().filter(r => r.event_id === PLAYER.event && r.player === PLAYER.player))
    .sort((a, b) => a.first.market_label.localeCompare(b.first.market_label) || (a.first.point ?? 0) - (b.first.point ?? 0));
}

// The games a hit-rate range covers, newest first.
function rangeGames(f, range) {
  if (!f) return [];
  if (range === 'Season') return f.season_games || [];
  if (range === 'vs') return f.vs_games || [];
  return (f.recent || []).slice(0, +range.slice(1));
}

// Big bars: each game's value, opponent and date, with the line across them.
function bigBars(games, line, side = 'Over') {
  if (!games.length) return '<p class="muted">No games in this range.</p>';
  const list = games.slice().reverse(), AREA = 170, LABELS = 36;
  const top = Math.max(line ?? 0, ...list.map(g => g.value)) * 1.15 || 1;
  return `<div class="bigbars">
    ${line != null ? `<div class="bb-line" style="bottom:${(LABELS + line / top * AREA).toFixed(0)}px"><span>${line}</span></div>` : ''}
    ${list.map(g => `<div class="bb" title="${esc(g.date)} ${g.home ? 'vs' : '@'} ${esc(g.opp)}: ${g.value}${g.min != null ? ` in ${g.min} min` : ''}${'start' in g ? (g.start ? ', started' : ', off the bench') : ''}">
      <div class="bb-area"><b>${g.value}</b><i class="${line == null ? '' : g.value === line ? 'push' : (side === 'Under' ? g.value < line : g.value > line) ? 'up' : 'down'}" style="height:${Math.max(3, g.value / top * 100).toFixed(0)}%"></i></div>
      <small>${g.home ? 'vs' : '@'} ${esc(abbr(g.opp))}</small><small>${esc(g.date.slice(5).replace('-', '/'))}</small></div>`).join('')}
  </div>`;
}

// Who he is lately: position, how often he starts, his minutes (from the saved box scores).
const POSITIONS = {
  basketball: { G: 'Guard', F: 'Forward', C: 'Center', PG: 'Point guard', SG: 'Shooting guard', SF: 'Small forward', PF: 'Power forward' },
  icehockey: { C: 'Center', LW: 'Left wing', RW: 'Right wing', W: 'Wing', D: 'Defenseman', G: 'Goalie' },
  americanfootball: { QB: 'Quarterback', RB: 'Running back', WR: 'Wide receiver', TE: 'Tight end', FB: 'Fullback', K: 'Kicker' },
};
// "G · Starter · 31 min · " for cards and lists
function shortRole(f) {
  if (!f) return '';
  const bits = [f.pos, f.starts && f.starts.games ? (f.starts.started / f.starts.games >= 0.5 ? 'Starter' : 'Bench') : '',
    f.minutes && f.minutes.avg15 ? `${Math.round(f.minutes.avg15)} min` : ''].filter(Boolean);
  return bits.length ? `${esc(bits.join(' · '))}<br>` : '';
}
function roleLine(r, f) {
  if (!f) return '';
  const bits = [];
  const pos = f.pos && ((POSITIONS[r.sport_key.split('_')[0]] || {})[f.pos] || f.pos);
  if (pos) bits.push(esc(pos));
  const st = f.starts;
  if (st && st.games) bits.push(st.started === st.games ? `starter (all of his last ${st.games})`
    : st.started === 0 ? `comes off the bench (last ${st.games})`
    : `${st.last ? 'started' : 'came off the bench'} last game; started ${st.started} of his last ${st.games}`);
  const m = f.minutes;
  if (m && m.avg15) bits.push(`${m.avg15} min a game over his last 15 (${m.avg5} last 5, ${m.last} last game)`);
  return bits.join(' · ');
}

// Hit rates at any line (from the games we have): L5, L10, L15, this season, against the opponent.
function hitsAt(f, line, side) {
  const count = games => {
    const n = games.filter(x => side === 'Under' ? x.value < line : x.value > line).length;
    return { games: games.length, n, avg: games.length ? +(games.reduce((a, x) => a + x.value, 0) / games.length).toFixed(1) : null };
  };
  return [['L5', count((f.recent || []).slice(0, 5))], ['L10', count((f.recent || []).slice(0, 10))],
    ['L15', count((f.recent || []).slice(0, 15))], ['Season', count(f.season_games || [])]]
    .concat(f.vs_games && f.vs_games.length ? [['vs ' + nick(f.vs.opp), count(f.vs_games)]] : []);
}

// How tonight's opponent defends this stat (and this player's role).
function matchupBox(f) {
  const m = f && f.matchup;
  if (!m) return '';
  const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  const soft = m.rank <= Math.ceil(m.teams / 3), tough = m.rank > m.teams - Math.ceil(m.teams / 3);
  const rolePct = m.role_pct != null ? Math.round(m.role_pct * 100) : null;
  return `<section class="pl-card pl-match"><h3>Matchup</h3>
    <div class="pl-match-row"><b class="${soft ? 'up' : tough ? 'down' : ''}">${ord(m.rank)}</b>
      <span>most ${esc(m.stat)} allowed of ${m.teams} teams: the ${esc(nick(m.opp))} give up <b>${m.allowed}</b> a game (league ${m.league}, ${signed(m.pct, 0)}).
      ${soft ? 'A soft matchup for this stat.' : tough ? 'A tough matchup for this stat.' : 'About average.'}</span></div>
    ${rolePct != null ? `<div class="pl-match-row"><b class="${rolePct >= 3 ? 'up' : rolePct <= -3 ? 'down' : ''}">${rolePct > 0 ? '+' : ''}${rolePct}%</b>
      <span>how ${esc(m.role === 'big' ? 'big men' : m.role === 'ball handler' ? 'ball handlers' : 'wings')} have done against them, compared with what was expected (already counted in the stats' chance).</span></div>` : ''}
  </section>`;
}

function playerNotes(g, f) {
  const r = g.first, pick = g.pick, s = statOf(pick) || {}, notes = [];
  const inj = (injOf(r) || {}).player;
  if (inj) notes.push(`<span class="inj ${inj.level}">⚠ ${esc(inj.status)}</span> ${esc(inj.comment || 'On the injury report.')}`);
  if (s.expected_stat != null && r.point != null)
    notes.push(`The stats expect about <b>${s.expected_stat}</b> ${esc(s.stat_name)}, ${s.expected_stat > r.point ? 'over' : s.expected_stat < r.point ? 'under' : 'right at'} the ${r.point} line.`);
  if (s.rest === 'back-to-back' || s.rest === '3 in 4 nights') notes.push(`His team is on a <b>${esc(s.rest)}</b> schedule, which usually means a little less: the stats count it.`);
  else if (s.rest === 'rested') notes.push('His team has had <b>3+ days off</b>.');
  if (s.role) notes.push(`Plays as a <b>${esc(s.role)}</b>; the stats count how this opponent defends that role.`);
  if (g.sides.length > 1 && g.pick !== g.likely)
    notes.push(`Best value is the <b>${esc(g.pick.outcome)}</b> (${signed(g.pick.ev)}), but the <b>${esc(g.likely.outcome)}</b> is likelier (${pct(chance(g.likely), 0)}).`);
  else if (g.sides.length > 1) notes.push(`The <b>${esc(pick.outcome)}</b> is both the better value and the likelier side.`);
  if (f && f.vs && f.vs.games) notes.push(`Against the ${esc(nick(f.vs.opp))}: average ${f.vs.avg} in his last ${f.vs.games} game${f.vs.games > 1 ? 's' : ''} against them.`);
  if (f && f.home_avg != null && f.away_avg != null) notes.push(`Home average ${f.home_avg}, away ${f.away_avg} (last 20).`);
  if (r.odds_source) notes.push(`Odds from ${esc(SRC_NAMES[r.odds_source] || r.odds_source)}, compared with ${r.books_used.length} other sportsbooks.`);
  return notes;
}

function renderPlayer() {
  const groups = playerGroups();
  if (!groups.length) {
    $('#plBody').innerHTML = '<div class="empty"><h3>This player\'s props aren\'t loaded any more</h3><p>The game may have started, or a new scan replaced them.</p></div>';
    return;
  }
  const g = groups.find(x => groupKey(x.first) === PLAYER.key) || groups[0];
  PLAYER.key = groupKey(g.first);
  const r = g.first, f = PROPS.forms[formKey(r)], pick = g.pick;
  const side = pick.outcome === 'Under' ? 'Under' : 'Over';
  const byOutcome = o => g.sides.find(x => x.outcome === o);
  const ranges = [['L5', 'L5'], ['L10', 'L10'], ['L15', 'L15'], ['Season', 'Season']].concat(f && f.vs && f.vs.games ? [['vs', 'vs ' + nick(f.vs.opp)]] : []);
  if (!ranges.some(([k]) => k === PLAYER.range)) PLAYER.range = 'L15';
  const games = rangeGames(f, PLAYER.range);
  const line = PLAYER.line != null ? PLAYER.line : r.point, tryLine = PLAYER.line != null && PLAYER.line !== r.point;
  const hits = games.filter(x => side === 'Under' ? x.value < line : x.value > line).length;
  const avg = games.length ? (games.reduce((a, x) => a + x.value, 0) / games.length).toFixed(1) : '–';
  const rangeName = PLAYER.range === 'Season' ? 'this season' : PLAYER.range === 'vs' ? `against the ${f && f.vs ? nick(f.vs.opp) : 'opponent'}` : `the last ${games.length}`;
  PROPS.flat = g.sides.slice();
  $('#plBody').innerHTML = `
    <nav class="crumbs" aria-label="Where you are"><a href="#" data-crumb="props">All props</a> › <span>${esc(r.player)}</span> › <b>${esc(r.market_label)}${r.point != null ? ' ' + r.point : ''}</b></nav>
    <div class="pl-head">
      <div class="pl-who">${avatarFor(r)}<div><h2>${esc(r.player)}</h2><span>${eventLinks(r)} · ${when(r.start)} · ${esc(r.sport)}</span>
        ${roleLine(r, f) ? `<span class="pl-role">${roleLine(r, f)}</span>` : ''}${injTag(r)}</div></div>
    </div>
    <div class="pl-tabs" role="tablist">${groups.map(x => {
      const o = x.sides.find(y => y.outcome === 'Over' || y.outcome === 'Yes'), u = x.sides.find(y => y.outcome === 'Under');
      return `<button role="tab" data-k="${esc(groupKey(x.first))}" aria-selected="${x === g}">
        <b>${x.first.point != null ? x.first.point + ' ' : ''}${esc(x.first.market_label)}</b>
        <small>${o ? `O ${o.american}` : ''}${o && u ? ' | ' : ''}${u ? `U ${u.american}` : ''}</small></button>`;
    }).join('')}</div>
    <div class="pl-kpis">
      <div><small>Line</small><b>${r.point ?? '–'}</b><span>${esc(r.market_label)}</span></div>
      <div><small>Bot's side</small><b class="${side === 'Under' ? 'down' : 'up'}">${esc(pick.outcome)}</b><span>best value</span></div>
      <div><small>Chance</small><b>${pct(chance(pick), 0)}</b><span>${esc(pick.outcome)} hits</span></div>
      <div><small>Value</small><b class="${pick.ev > 0 ? 'up' : 'down'}">${signed(pick.ev)}</b><span>at ${pick.american}</span></div>
      <div><small>Confidence</small><b>${confidence(pick).label}</b><span>how sure the bot is</span></div>
      <div><small>Hit rate L15</small><b>${f && f.last15 && f.last15.games ? `${side === 'Under' ? f.last15.under : f.last15.over}/${f.last15.games}` : '–'}</b><span>${esc(side)} ${r.point ?? ''}</span></div>
    </div>
    <div class="pl-sides">${g.sides.map((sr, i) => `<div class="pside-wrap"><button class="pside${sr === pick ? ' is-pick' : ''}" data-pi="${i}">
      <span class="pside-top"><b>${esc(sr.outcome)}${sr.point != null ? ' ' + sr.point : ''}</b><span class="o">${sr.american}</span></span>
      <span>${pct(chance(sr), 0)} chance · <span class="${sr.ev > 0 ? 'up' : 'down'}">${signed(sr.ev)}</span> value · full details →</span></button>${propStar(sr, `data-pi="${i}"`)}</div>`).join('')}</div>
    <div class="pl-grid">
      <section class="pl-card">
        <div class="pl-card-head"><h3>Prop analysis</h3>
          <div class="pills" role="group" aria-label="Games">${ranges.map(([k, l]) => `<button data-range="${k}" aria-pressed="${k === PLAYER.range}">${esc(l)}</button>`).join('')}</div></div>
        ${f && r.point != null ? `<div class="pl-line" role="group" aria-label="Try another line">
            <span class="muted small">Line</span>
            <button type="button" data-step="-1" aria-label="Lower the line by 1">−</button><b>${line}</b><button type="button" data-step="1" aria-label="Raise the line by 1">+</button>
            ${tryLine ? `<button type="button" class="linkbtn" data-step="0">Back to FanDuel's ${r.point}</button>` : '<span class="muted small">try another number (alt lines)</span>'}
          </div>
          <div class="phits">${hitsAt(f, line, side).map(([k, b]) => b.games ? `<span class="hit ${b.n / b.games >= 0.6 ? 'up' : b.n / b.games <= 0.4 ? 'down' : ''}" title="${esc(side)} ${line} in ${b.n} of ${b.games} games (average ${b.avg})">${esc(k)} <b>${b.n}/${b.games}</b></span>` : '').join('')}</div>` : ''}
        ${f ? `<p class="pl-sum">The <b>${esc(side)}</b> ${tryLine ? 'would have hit' : 'hit'} <b class="${games.length && hits / games.length >= 0.6 ? 'up' : games.length && hits / games.length <= 0.4 ? 'down' : ''}">${hits}/${games.length}</b> in ${esc(rangeName)} at a line of ${line}${tryLine ? ` (FanDuel's is ${r.point})` : ''}. Average ${avg}.</p>
          ${bigBars(games, line, side)}` : `<p class="muted">${r.point == null ? 'No line to compare with for this prop.' : 'Loading his past games…'}</p>`}
      </section>
      <aside class="pl-side">${matchupBox(f)}<div class="pl-card"><h3>Notes</h3><ul class="pl-notes">${playerNotes(g, f).map(n => `<li>${n}</li>`).join('') || '<li class="muted">Nothing special about this one.</li>'}</ul></div></aside>
    </div>
    ${f && games.length ? `<section class="pl-card"><h3>Game log</h3><table class="pl-log"><thead><tr><th>Date</th><th>Opponent</th>${games.some(x => x.min != null) ? '<th>Min</th>' : ''}${games.some(x => 'start' in x) ? '<th>Role</th>' : ''}<th>${esc(f.stat)}</th><th>vs ${line}</th></tr></thead><tbody>
      ${games.map(x => `<tr><td>${esc(x.date)}</td><td>${x.home ? 'vs' : '@'} ${esc(x.opp)}</td>${games.some(y => y.min != null) ? `<td>${x.min ?? '–'}</td>` : ''}${games.some(y => 'start' in y) ? `<td class="muted">${'start' in x ? (x.start ? 'Starter' : 'Bench') : '–'}</td>` : ''}<td><b>${x.value}</b></td>
        <td class="${x.value === line ? '' : (side === 'Under' ? x.value < line : x.value > line) ? 'up' : 'down'}">${x.value > line ? 'Over' : x.value < line ? 'Under' : 'Push'}</td></tr>`).join('')}
    </tbody></table></section>` : ''}`;
  loadImages();
  if (!f && r.point != null) loadForms(groups);
  loadStats();
}

$('#plBack').onclick = () => showPage('props');
$('#plBody').addEventListener('click', async e => {
  const star = e.target.closest('.pstar');
  if (star) { await toggleSave(PROPS.flat[+star.dataset.pi]); return renderPlayer(); }
  const tab = e.target.closest('.pl-tabs button');
  if (tab) { PLAYER.key = tab.dataset.k; PLAYER.line = null; renderPlayer(); return; }
  const crumb = e.target.closest('[data-crumb]');
  if (crumb) { e.preventDefault(); showPage('props'); return; }
  const tl = e.target.closest('[data-team]');
  if (tl) { e.preventDefault(); const g = playerGroups()[0]; if (g) openTeam(g.first, tl.dataset.team); return; }
  const step = e.target.closest('[data-step]');
  if (step) {
    const g = playerGroups().find(x => groupKey(x.first) === PLAYER.key), base = g && g.first.point;
    if (base == null) return;
    PLAYER.line = +step.dataset.step === 0 ? null : Math.max(0.5, (PLAYER.line != null ? PLAYER.line : base) + +step.dataset.step);
    renderPlayer();
    return;
  }
  const rg = e.target.closest('[data-range]');
  if (rg) { PLAYER.range = rg.dataset.range; renderPlayer(); return; }
  const sd = e.target.closest('.pside');
  if (sd) openBet(PROPS.flat[+sd.dataset.pi]);
});


// ---- A team's page: its past games and results (the same saved results the stats learn from),
// with how a bet on this game would have done in each of them.
const TEAM = { sport: null, sportName: '', team: null, opp: null, home: null, away: null, event: '', start: null,
  bet: null, range: 'L10', mode: 'margin', from: 'find', fromName: 'Find bets' };
const TEAM_DATA = {}, TEAM_ASKED = new Set();          // `sport|team|opp` -> the team's results (null: none saved)
const teamKey = (sport, team, opp) => `${sport}|${team}|${opp || ''}`;
const FULL_GAME = new Set(['h2h', 'spreads', 'totals', 'alternate_spreads', 'alternate_totals']);
const PAGE_NAMES = { find: 'Find bets', props: 'All props', picks: 'My picks', wagers: 'My wagers', bot: 'Bot results' };
const teamLink = name => name ? `<a href="#" class="tlink" data-team="${esc(name)}" title="See the ${esc(nick(name))}' past games">${esc(name)}</a>` : '';
const eventLinks = r => r.home_team && r.away_team ? `${teamLink(r.away_team)} @ ${teamLink(r.home_team)}` : esc(r.event || '');
const fmtPt = p => (p > 0 ? '+' : '') + p;

async function loadTeams(sport, pairs) {
  const need = pairs.filter(([t, o]) => t && !TEAM_ASKED.has(teamKey(sport, t, o)));
  if (!need.length) return;
  need.forEach(([t, o]) => TEAM_ASKED.add(teamKey(sport, t, o)));
  try {
    const res = await (await fetch('/api/team', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: need.map(([t, o]) => ({ key: teamKey(sport, t, o), sport_key: sport, team: t, opponent: o })) }) })).json();
    Object.assign(TEAM_DATA, res.teams || {});
  } catch (e) {
    need.forEach(([t, o]) => TEAM_ASKED.delete(teamKey(sport, t, o)));    // try again next time
  }
}

function openTeam(r, team) {
  if (!r || !team) return;
  if ($('#betModal').open) $('#betModal').close();
  const leaving = Object.keys(PAGES).find(k => !$(PAGES[k]).hidden);
  const opp = team === r.home_team ? r.away_team : team === r.away_team ? r.home_team : null;
  const bet = !r.player && FULL_GAME.has(r.market) && r.point !== undefined ? r : null;
  Object.assign(TEAM, { sport: r.sport_key, sportName: r.sport || '', team, opp, home: r.home_team, away: r.away_team,
    event: r.event, start: r.start, bet, range: 'L10', modeSet: false, mode: bet && /totals/.test(bet.market) ? 'total' : 'margin' });
  if (leaving && leaving !== 'team') {
    TEAM.from = leaving;
    TEAM.fromName = leaving === 'player' ? PLAYER.player : PAGE_NAMES[leaving] || 'Back';
  }
  showPage('team');
}

// What the bet would have needed in each past game, for the team on the page.
function betTest(bet, team) {
  if (!bet) return null;
  const pt = bet.point;
  if (/totals/.test(bet.market) && pt != null) {
    const over = bet.outcome !== 'Under';
    return { label: `${bet.outcome} ${pt}`, mode: 'total', line: pt, side: over ? 'Over' : 'Under',
      test: g => g.total === pt ? null : over ? g.total > pt : g.total < pt };
  }
  if (/spreads/.test(bet.market) && pt != null) {
    const mine = bet.outcome === team, spread = mine ? pt : -pt;
    return { bet: `${nick(bet.outcome)} ${fmtPt(pt)}`, label: mine ? `${nick(bet.outcome)} ${fmtPt(pt)}`
      : spread > 0 ? `${nick(team)} lose by ${Math.floor(spread) + 1}+` : `${nick(team)} don't win by ${Math.floor(-spread) + 1}+`, mode: 'margin', line: -spread, side: mine ? 'Over' : 'Under',
      test: g => g.margin + spread === 0 ? null : (g.margin + spread > 0) === mine };
  }
  if (bet.market === 'h2h') {
    const draw = bet.outcome === 'Draw', mine = bet.outcome === team;
    return { bet: draw ? 'Draw' : `${nick(bet.outcome)} to win`, label: draw ? 'Draw' : mine ? `${nick(team)} win` : `${nick(team)} lose`, mode: 'margin', line: 0, side: mine ? 'Over' : 'Under',
      test: g => draw ? g.margin === 0 : mine ? g.margin > 0 : g.margin < 0 };
  }
  return null;
}

function teamGames(d, range) {
  if (!d) return [];
  const rows = range === 'Season' ? d.season_log || [] : range === 'vs' ? (d.h2h && d.h2h.games) || [] : (d.log || []).slice(0, +range.slice(1));
  return rows.map(x => ({ ...x, date: x.date.slice(0, 10), margin: x.us - x.them, total: x.us + x.them }));
}

// Bars above (won by) or below (lost by) a middle line; or each game's total points.
function marginBars(games, line, test) {
  if (!games.length) return '<p class="muted">No games in this range.</p>';
  const list = games.slice().reverse(), AREA = 170, LABELS = 36;
  const top = Math.max(Math.abs(line || 0), ...list.map(g => Math.abs(g.margin))) * 1.35 || 1;
  const y = v => AREA / 2 + v / top * AREA / 2;
  return `<div class="bigbars mbars">
    <div class="bb-zero" style="bottom:${(LABELS + AREA / 2).toFixed(0)}px"></div>
    ${line ? `<div class="bb-line" style="bottom:${(LABELS + y(line)).toFixed(0)}px"><span>${fmtPt(line)}</span></div>` : ''}
    ${list.map(g => {
      const h = Math.max(3, Math.abs(g.margin) / top * AREA / 2);
      const hit = test ? test(g) : g.margin === 0 ? null : g.margin > 0;
      const cls = hit === null ? 'push' : hit ? 'up' : 'down';
      return `<div class="bb" title="${esc(g.date)} ${g.home ? 'vs' : '@'} ${esc(g.opp)}: ${g.result} ${g.us}–${g.them}">
        <div class="bb-area"><i class="${cls}" style="height:${h.toFixed(0)}px;${g.margin >= 0 ? `bottom:${AREA / 2}px` : `top:${AREA / 2}px`}"></i>
          <b style="${g.margin >= 0 ? `bottom:${(AREA / 2 + h + 2).toFixed(0)}px` : `top:${(AREA / 2 + h + 2).toFixed(0)}px`}">${fmtPt(g.margin)}</b></div>
        <small>${g.home ? 'vs' : '@'} ${esc(abbr(g.opp))}</small><small>${esc(g.date.slice(5).replace('-', '/'))}</small></div>`;
    }).join('')}
  </div>`;
}

function teamHits(d, t) {
  if (!d || !t) return '';
  const ranges = [['L5', 'L5'], ['L10', 'L10'], ['L20', 'L20'], ['Season', 'Season']].concat(d.h2h && d.h2h.games.length ? [['vs', 'vs ' + nick(TEAM.opp)]] : []);
  return ranges.map(([k, l]) => {
    const res = teamGames(d, k).map(t.test).filter(x => x !== null), n = res.filter(Boolean).length;
    return res.length ? `<span class="hit ${n / res.length >= 0.6 ? 'up' : n / res.length <= 0.4 ? 'down' : ''}" title="${esc(t.label)} hit in ${n} of ${res.length} games">${esc(l)} <b>${n}/${res.length}</b></span>` : '';
  }).join('');
}

function renderTeam() {
  const sport = TEAM.sport, d = TEAM_DATA[teamKey(sport, TEAM.team, TEAM.opp)];
  const crumbs = `<nav class="crumbs" aria-label="Where you are"><a href="#" data-crumb="back">${esc(TEAM.fromName)}</a> › <b>${esc(TEAM.team || '')}</b></nav>`;
  $('#tmBack').textContent = `← ${TEAM.fromName}`;
  const tabs = TEAM.home && TEAM.away ? `<div class="pl-tabs tm-tabs" role="tablist">${[TEAM.away, TEAM.home].map(t =>
    `<button role="tab" data-tteam="${esc(t)}" aria-selected="${t === TEAM.team}"><b>${esc(t)}</b><small>${t === TEAM.home ? 'home' : 'away'}</small></button>`).join('')}</div>` : '';
  const head = `<div class="pl-head"><div class="pl-who">${avatar('team', TEAM.team, state.groupOf[sport] || '')}<div><h2>${esc(TEAM.team)}</h2>
    <span>${TEAM.event ? `Next: ${esc(TEAM.event)}${TEAM.start ? ' · ' + when(TEAM.start) : ''}` : ''}${TEAM.sportName ? ' · ' + esc(TEAM.sportName) : ''}</span></div></div></div>`;
  if (d === undefined) {
    $('#tmBody').innerHTML = crumbs + head + tabs + '<p class="muted">Loading past games…</p>';
    loadTeams(sport, [[TEAM.team, TEAM.opp]].concat(TEAM.opp ? [[TEAM.opp, TEAM.team]] : [])).then(() => { if (!$('#teamView').hidden) renderTeam(); });
    loadImages();
    return;
  }
  if (!d) {
    $('#tmBody').innerHTML = crumbs + head + tabs + `<div class="empty"><h3>No past results saved for this team</h3><p>The bot keeps results for the leagues its stats cover (NBA, NHL, NFL, MLB, Champions League and the big five soccer leagues). They download in the background the first time a league is scanned.</p></div>`;
    loadImages();
    return;
  }
  const soccer = sport.startsWith('soccer_'), unit = sport.startsWith('basketball') ? 'points' : sport.startsWith('icehockey') || soccer ? 'goals' : sport.startsWith('baseball') ? 'runs' : 'points';
  const t = betTest(TEAM.bet, TEAM.team);
  if (t && !TEAM.modeSet) TEAM.mode = t.mode;
  const ranges = [['L5', 'L5'], ['L10', 'L10'], ['L20', 'L20'], ['Season', 'Season']].concat(d.h2h && d.h2h.games.length ? [['vs', 'vs ' + nick(TEAM.opp)]] : []);
  if (!ranges.some(([k]) => k === TEAM.range)) TEAM.range = 'L10';
  const games = teamGames(d, TEAM.range), cur = d.seasons[0] || {}, last = d.seasons[1];
  const wins = games.filter(g => g.result === 'W').length, losses = games.filter(g => g.result === 'L').length, draws = games.length - wins - losses;
  const avg = k => games.length ? (games.reduce((a, g) => a + g[k], 0) / games.length).toFixed(1) : '–';
  const lineT = t && t.mode === TEAM.mode ? t : null;
  const res = lineT ? games.map(lineT.test).filter(x => x !== null) : [], hitN = res.filter(Boolean).length;
  const rangeName = TEAM.range === 'Season' ? 'this season' : TEAM.range === 'vs' ? `against the ${nick(TEAM.opp)}` : `the last ${games.length}`;
  const totalLine = lineT && TEAM.mode === 'total' ? lineT.line : null;
  const streakTxt = d.streak ? `${d.streak[0] === 'W' ? 'Won' : d.streak[0] === 'L' ? 'Lost' : 'Drew'} ${d.streak.slice(1)}` : '–';
  const rec = (w, l, dr) => soccer ? `${w}W ${dr}D ${l}L` : `${w}-${l}${dr ? '-' + dr : ''}`;
  $('#tmBody').innerHTML = crumbs + head + tabs + `
    <div class="pl-kpis">
      <div><small>Record</small><b>${esc(cur.record || '–')}</b><span>${esc(cur.season || '')}</span></div>
      <div><small>Home</small><b>${esc(cur.home || '–')}</b><span>this season</span></div>
      <div><small>Away</small><b>${esc(cur.away || '–')}</b><span>this season</span></div>
      <div><small>Last 10</small><b>${esc(d.last10 || '–')}</b><span>any season</span></div>
      <div><small>Scores / allows</small><b>${cur.for ?? '–'}<small class="tm-vs"> / ${cur.against ?? '–'}</small></b><span>${unit} a game</span></div>
      <div><small>Streak</small><b class="${d.streak && d.streak[0] === 'W' ? 'up' : d.streak && d.streak[0] === 'L' ? 'down' : ''}">${esc(streakTxt)}</b><span>in a row</span></div>
    </div>
    ${t ? `<section class="pl-card tm-bet"><h3>This bet: ${esc(t.bet || t.label)}</h3>
      <p class="muted small">How often it would have hit in the ${esc(nick(TEAM.team))}' past games${t.bet && t.bet !== t.label ? ` (from their side: <b>${esc(t.label)}</b>)` : ''}${TEAM.bet.american ? ` (FanDuel price ${TEAM.bet.american}, ${pct(chance(TEAM.bet), 0)} chance by the bot)` : ''}.</p>
      <div class="phits">${teamHits(d, t)}</div></section>` : ''}
    <div class="pl-grid">
      <section class="pl-card">
        <div class="pl-card-head"><h3>Past games</h3>
          <div class="tm-ctrls">
            <div class="pills" role="group" aria-label="Show">${[['margin', 'Won / lost by'], ['total', 'Game total']].map(([k, l]) => `<button data-mode="${k}" aria-pressed="${k === TEAM.mode}">${l}</button>`).join('')}</div>
            <div class="pills" role="group" aria-label="Games">${ranges.map(([k, l]) => `<button data-trange="${k}" aria-pressed="${k === TEAM.range}">${esc(l)}</button>`).join('')}</div>
          </div></div>
        <p class="pl-sum">${games.length ? `<b>${rec(wins, losses, draws)}</b> in ${esc(rangeName)}: scored <b>${avg('us')}</b>, allowed <b>${avg('them')}</b>, average total <b>${avg('total')}</b> ${unit}.` : ''}
          ${lineT ? ` <b>${esc(lineT.label)}</b> would have hit <b class="${res.length && hitN / res.length >= 0.6 ? 'up' : res.length && hitN / res.length <= 0.4 ? 'down' : ''}">${hitN}/${res.length}</b>.` : ''}</p>
        ${TEAM.mode === 'total'
          ? bigBars(games.map(g => ({ ...g, value: g.total })), totalLine, lineT ? lineT.side : 'Over')
          : marginBars(games, lineT ? lineT.line : 0, lineT && lineT.test)}
      </section>
      <aside class="pl-side">
        ${TEAM.opp && d.h2h ? `<div class="pl-card"><h3>vs ${esc(nick(TEAM.opp))}</h3>${d.h2h.games.length
          ? `<p class="tm-big"><b>${esc(d.h2h.record)}</b> in the last ${d.h2h.games.length} meeting${d.h2h.games.length > 1 ? 's' : ''}</p>
             <p class="muted small">Average score ${d.h2h.for}–${d.h2h.against}. Last time: ${d.h2h.games[0].result} ${d.h2h.games[0].us}–${d.h2h.games[0].them} (${esc(d.h2h.games[0].date.slice(0, 10))}).</p>`
          : '<p class="muted small">They haven\'t played each other in the saved seasons.</p>'}</div>` : ''}
        ${last ? `<div class="pl-card"><h3>Last season</h3><p class="tm-big"><b>${esc(last.record)}</b> (${esc(last.season)})</p>
          <p class="muted small">Home ${esc(last.home)}, away ${esc(last.away)}. Scored ${last.for}, allowed ${last.against} a game.</p></div>` : ''}
      </aside>
    </div>
    ${games.length ? `<section class="pl-card"><h3>Game log</h3><table class="pl-log"><thead><tr><th>Date</th><th>Opponent</th><th>Result</th><th>Margin</th><th>Total</th>${t ? `<th>${esc(t.label)}</th>` : ''}</tr></thead><tbody>
      ${games.map(g => { const h = t ? t.test(g) : undefined; return `<tr><td>${esc(g.date)}</td><td>${g.home ? 'vs' : '@'} <a href="#" class="tlink" data-tplain="${esc(g.opp)}">${esc(g.opp)}</a></td>
        <td class="${g.result === 'W' ? 'up' : g.result === 'L' ? 'down' : ''}"><b>${g.result}</b> ${g.us}–${g.them}</td><td>${fmtPt(g.margin)}</td><td>${g.total}</td>
        ${t ? `<td class="${h === null ? '' : h ? 'up' : 'down'}">${h === null ? 'Push' : h ? 'Hit' : 'Miss'}</td>` : ''}</tr>`; }).join('')}
    </tbody></table></section>` : ''}`;
  loadImages();
}

$('#tmBack').onclick = () => showPage(TEAM.from);
$('#tmBody').addEventListener('click', e => {
  const crumb = e.target.closest('[data-crumb]');
  if (crumb) { e.preventDefault(); showPage(TEAM.from); return; }
  const tab = e.target.closest('[data-tteam]');
  if (tab && tab.dataset.tteam !== TEAM.team) {
    [TEAM.team, TEAM.opp] = [tab.dataset.tteam, TEAM.team];
    renderTeam(); return;
  }
  const other = e.target.closest('[data-tplain]');          // a past opponent: its own page (no game or bet)
  if (other) {
    e.preventDefault();
    Object.assign(TEAM, { team: other.dataset.tplain, opp: null, home: null, away: null, event: '', start: null, bet: null, range: 'L10', modeSet: false, mode: 'margin' });
    renderTeam(); window.scrollTo(0, 0); return;
  }
  const m = e.target.closest('[data-mode]');
  if (m) { TEAM.mode = m.dataset.mode; TEAM.modeSet = true; renderTeam(); return; }
  const rg = e.target.closest('[data-trange]');
  if (rg) { TEAM.range = rg.dataset.trange; renderTeam(); }
});

// In a game bet's pop-up: each team's last 5 results, with a link to its page.
function fillTeamBox(r) {
  const box = $('#bmTeams');
  if (!box) return;
  const pairs = [[r.away_team, r.home_team], [r.home_team, r.away_team]];
  const ready = pairs.every(([a, b]) => teamKey(r.sport_key, a, b) in TEAM_DATA);
  if (!ready) {
    box.innerHTML = '<p class="muted small">Loading past games…</p>';
    loadTeams(r.sport_key, pairs).then(() => { if ($('#betModal').open && $('#bmTeams') && PROPS.openTeamRow === r) fillTeamBox(r); });
    return;
  }
  const rows = pairs.map(([a, b]) => {
    const d = TEAM_DATA[teamKey(r.sport_key, a, b)];
    if (!d) return '';
    const g5 = d.log.slice(0, 5);
    return `<div class="tm-mini"><button class="linkbtn" type="button" data-team="${esc(a)}"><b>${esc(a)}</b> →</button>
      <span class="muted small">${esc(d.seasons[0] ? d.seasons[0].record : '')}${d.streak ? ` · ${d.streak[0] === 'W' ? 'won' : d.streak[0] === 'L' ? 'lost' : 'drew'} ${d.streak.slice(1)} in a row` : ''}</span>
      <div class="phits">${g5.map(g => `<span class="hit ${g.result === 'W' ? 'up' : g.result === 'L' ? 'down' : ''}" title="${esc(g.date.slice(0, 10))} ${g.home ? 'vs' : '@'} ${esc(g.opp)}">${g.result} <b>${g.us}–${g.them}</b> ${g.home ? 'vs' : '@'} ${esc(abbr(g.opp))}</span>`).join('')}</div></div>`;
  }).join('');
  box.hidden = !rows;
  box.innerHTML = rows ? `<h3>Last 5 games</h3>${rows}<p class="muted small">Click a team for all its past games and how this bet would have done in them.</p>` : '';
  box.querySelectorAll('[data-team]').forEach(b => b.onclick = () => openTeam(r, b.dataset.team));
}

['#list', '#mList'].forEach(id => {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('.bet');
    if (!b) return;
    if (e.target.closest('.star')) { toggleSave(betFromRow(b)); return; }   // the star saves, it doesn't open
    openBet(betFromRow(b));
  });
  $(id).addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('bet')) { e.preventDefault(); openBet(betFromRow(e.target)); }
  });
});

/* ---------------- More bets ---------------- */
const more = { rows: [], shown: [], games: [], groups: [], loadedLeague: null };
const moreKey = () => `oddfinder.more.${state.cfg.demo ? 'demo.' : ''}${state.book.key}`;
const MORE_MAX_GAMES = 10;

function showView(view) {
  document.querySelectorAll('.viewswitch button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  $('#mainView').hidden = view !== 'main';
  $('#moreView').hidden = view !== 'more';
  if (view === 'more') enterMore();
}

function enterMore() {
  if (!$('#mLeague').options.length) {
    const byGroup = {};
    state.sports.forEach(s => (byGroup[s.group] = byGroup[s.group] || []).push(s));
    $('#mLeague').innerHTML = groups().map(g => `<optgroup label="${esc(TAB_NAMES[g] || g)}">` +
      byGroup[g].map(s => `<option value="${s.key}">${esc(s.title)}</option>`).join('') + '</optgroup>').join('');
    const first = POPULAR.find(k => state.sports.some(s => s.key === k));
    if (first) $('#mLeague').value = first;
  }
  if (more.loadedLeague !== $('#mLeague').value) loadMoreLeague();
  renderMore();
}

// Upcoming games and available bet types for a league. Free: no credits used.
async function loadMoreLeague() {
  const sport = $('#mLeague').value;
  if (!sport) return;
  more.loadedLeague = sport;
  $('#mGames').innerHTML = '<span class="muted">Loading games…</span>';
  $('#mTypes').innerHTML = '';
  try {
    const res = await getJSON('/api/games?sport=' + encodeURIComponent(sport));
    if (more.loadedLeague !== sport) return;          // user switched league meanwhile
    more.games = res.games;
    more.groups = res.groups;
    showCredits(res.quota);
    $('#mGames').innerHTML = res.games.length ? res.games.map(g => `
      <label><input type="checkbox" value="${esc(g.id)}"><span>${esc(g.away)} @ ${esc(g.home)}<small>${when(g.start)}</small></span></label>`).join('')
      : '<span class="muted">No upcoming games in this league right now.</span>';
    $('#mTypes').innerHTML = res.groups.length ? res.groups.map(g => `
      <label><input type="checkbox" value="${esc(g.key)}" ${g.key === 'alt' || g.key === 'team' ? 'checked' : ''}>
        <span>${esc(g.label)}<small>${esc(g.hint)}. <span class="cost">${g.markets.length} bet type${g.markets.length > 1 ? 's' : ''}</span></small></span></label>`).join('')
      : '<span class="muted">No extra bet types for this league.</span>';
    document.querySelectorAll('#mGames input, #mTypes input').forEach(i => i.onchange = renderMoreScan);
  } catch (e) {
    $('#mGames').innerHTML = `<span class="status err">${esc(e.message)}</span>`;
  }
  renderMoreScan();
}

function moreSelection() {
  const games = [...document.querySelectorAll('#mGames input:checked')].map(i => i.value);
  const picked = [...document.querySelectorAll('#mTypes input:checked')].map(i => i.value);
  const markets = more.groups.filter(g => picked.includes(g.key)).flatMap(g => g.markets);
  return { games, markets };
}

function renderMoreScan() {
  const { games, markets } = moreSelection();
  const btn = $('#mScan');
  const tooMany = games.length > MORE_MAX_GAMES;
  btn.disabled = !games.length || !markets.length || tooMany;
  const cost = state.cfg.demo ? '' : state.cfg.parlay
    ? `<small>up to ${games.length * markets.length} credits, ParlayAPI's first</small>` : `<small>up to ${games.length * markets.length} credits</small>`;
  btn.innerHTML = !games.length ? 'Pick games' : !markets.length ? 'Pick bet types'
    : tooMany ? `Pick ${MORE_MAX_GAMES} games or fewer`
    : `Scan ${games.length} game${games.length > 1 ? 's' : ''}${cost}`;
}

async function moreScan() {
  const { games, markets } = moreSelection();
  if (!games.length || !markets.length) return;
  $('#mScan').disabled = true;
  setMoreStatus(`Loading ${state.book.name}'s odds for ${games.length} game${games.length > 1 ? 's' : ''}…`);
  try {
    const p = new URLSearchParams({ book: state.book.key, sport: $('#mLeague').value,
      events: games.join(','), markets: markets.join(',') });
    const res = await getJSON('/api/more-scan?' + p);
    const at = Date.now();
    // Replace earlier results for these games; keep the rest.
    more.rows = more.rows.filter(r => !games.includes(r.event_id))
      .concat(res.rows.map(r => ({ ...r, scanned_at: at })));
    res.rows.forEach(r => delete STATS.known[statKey(r)]);   // fresh odds: fresh stats
    saveMore();
    if (res.parlay_usage && res.parlay_usage.remaining != null) state.parlayUsage = res.parlay_usage;
    showCredits(res.quota);
    setMoreStatus(`${res.count} bets loaded for ${games.length} game${games.length > 1 ? 's' : ''}` +
      ((res.sources || []).length ? ` (from ${res.sources.map(x => SRC_NAMES[x] || x).join(' and ')})` : '') + '.' +
      (res.errors.length ? ` Some games couldn't be loaded: ${res.errors.join('; ')}` : ''), !!res.errors.length && !res.count);
    renderMore();
    renderPropsCount();
  } catch (e) {
    setMoreStatus(e.message, true);
  } finally {
    renderMoreScan();
  }
}

function saveMore() {
  // The bot saves More bets scans itself; here we just drop games that have started.
  more.rows = more.rows.filter(r => new Date(r.start) > Date.now());
}

function setMoreStatus(msg, err) { $('#mStatus').textContent = msg; $('#mStatus').className = 'status' + (err ? ' err' : ''); }

function fillSelect(sel, items, allLabel) {   // items: [[value, label]]
  const cur = sel.value;
  sel.innerHTML = `<option value="">${allLabel}</option>` + items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  sel.value = items.some(([v]) => v === cur) ? cur : '';
}

function renderMore() {
  const rows = more.rows;
  $('#mFilters').hidden = !rows.length;
  $('#mSideTabs').hidden = !rows.length;
  const uniq = (arr) => [...new Map(arr.map(x => [x[0], x])).values()];
  fillSelect($('#mfLeague'), uniq(rows.map(r => [r.sport_key, r.sport])).sort((a, b) => a[1].localeCompare(b[1])), 'All leagues');
  const lg = $('#mfLeague').value;
  const inLeague = rows.filter(r => !lg || r.sport_key === lg);
  fillSelect($('#mfGame'), uniq(inLeague.map(r => [r.event_id, `${r.event}, ${when(r.start)}`])), 'All games');
  const game = $('#mfGame').value;
  const inGame = inLeague.filter(r => !game || r.event_id === game);
  fillSelect($('#mfType'), uniq(inGame.map(r => [r.market_label, r.market_label])).sort((a, b) => a[1].localeCompare(b[1])), 'All bet types');
  const names = [...new Set(inGame.flatMap(r => [r.player, r.team_total_for, r.home_team, r.away_team]).filter(Boolean))].sort();
  $('#mWhoList').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');

  const type = $('#mfType').value, who = $('#mfWho').value.trim().toLowerCase();
  const conf = $('#mfConf').value, key = $('#mfSort').value;
  let list = inGame
    .filter(r => (!type || r.market_label === type)
      && (!who || [r.selection, r.player, r.team_total_for, r.pick_team].some(x => x && x.toLowerCase().includes(who)))
      && (!conf || CONF_RANK[confidence(r).level] >= CONF_RANK[conf]));
  // Alternate lines: show each bet's best-value line, with the others listed in its pop-up.
  if ($('#mfBest').checked) list = pickSides(Calc.bestLines(list));
  list.sort((a, b) => key === 'start' ? a.start.localeCompare(b.start)
      : key === 'chance' ? chance(b) - chance(a) : b.ev - a.ev);

  more.shown = list.slice(0, 300);
  $('#mShown').textContent = list.length ? `Showing ${more.shown.length} of ${list.length}` : '';
  $('#mList').innerHTML = more.shown.map((r, i) => betRow(r, i, 'more')).join('');
  $('#mEmpty').innerHTML = !rows.length
    ? '<h3>No extra bets loaded yet</h3><p>Pick a league, the games and the bet types above, then press Scan.</p>'
    : !list.length ? '<h3>No bets match these filters</h3><p>Try another player, game or bet type.</p>' : '';
  $('#mEmpty').hidden = !$('#mEmpty').innerHTML;
  loadImages();
  loadStats();
  scheduleTrackLog();
}

document.querySelectorAll('.viewswitch button').forEach(b => b.onclick = () => showView(b.dataset.view));
$('#mLeague').addEventListener('change', loadMoreLeague);
$('#mAllGames').onclick = () => {
  const boxes = [...document.querySelectorAll('#mGames input')];
  const allOn = boxes.length && boxes.slice(0, MORE_MAX_GAMES).every(i => i.checked);
  boxes.forEach((i, n) => i.checked = !allOn && n < MORE_MAX_GAMES);
  renderMoreScan();
};
$('#mScan').onclick = moreScan;
$('#mClear').onclick = async () => {
  more.rows = [];
  try {
    await fetch('/api/saved-scans', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear_more', book: state.book.key }) });
  } catch (e) { /* cleared on screen anyway */ }
  setMoreStatus(''); renderMore();
};
['#mfLeague', '#mfGame', '#mfType', '#mfConf', '#mfSort', '#mfBest'].forEach(s => $(s).addEventListener('change', renderMore));
$('#mfWho').addEventListener('input', renderMore);
$('#toppick').addEventListener('click', () => openBet(state.topPick));
$('#toppick').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBet(state.topPick); } });
// click outside the pop-up closes it (Esc closes it too, built in)
$('#betModal').addEventListener('click', e => { if (e.target === $('#betModal')) $('#betModal').close(); });

/* ---------------- My picks ---------------- */
const PICKS = { list: [], checking: false, tab: 'open' };
const pickKey = r => `${r.event_id}|${r.market}|${r.selection}`;
const savedPick = r => r && PICKS.list.find(p => pickKey(p) === pickKey(r));
const dollars = x => (x < 0 ? '−$' : '$') +
  Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\.00$/, '');
const signedDollars = x => (x > 0 ? '+' : '') + dollars(x);

function starButton(r) {
  const on = !!savedPick(r);
  return `<button class="star${on ? ' on' : ''}" aria-label="${on ? 'Remove from My picks' : 'Save to My picks'}"
    title="${on ? 'Saved. Click to remove' : 'Save pick'}">${on ? '★' : '☆'}</button>`;
}

function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg;
  t.className = 'show';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.className = '', 2600);
}

async function picksApi(body) {
  const r = await fetch('/api/picks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  if (j.picks) PICKS.list = j.picks;
  const pending = PICKS.list.filter(p => p.status === 'pending').length;
  $('#sideCount').textContent = pending ? `${pending} open` : '';
  $('#menuCount').textContent = pending || '';
  return j;
}

async function loadPicks() { try { await picksApi({ action: 'list' }); } catch (e) { /* picks are optional */ } }

// Save a bet to My picks, or remove it if it's already saved.
// Save a scanned bet to My picks (if it isn't already) and return the saved pick.
async function savePick(r, stake) {
  const have = savedPick(r);
  if (have) return have;
  const s = statOf(r);
  const pick = {
    event_id: r.event_id, sport_key: r.sport_key, sport: r.sport, event: r.event, home_team: r.home_team,
    away_team: r.away_team, start: r.start, market: r.market, market_label: r.market_label, selection: r.selection,
    label: betLabel(r), outcome: r.outcome, team_total_for: r.team_total_for, player: r.player, american: r.american,
    book: state.book.name, confidence: confidence(r).label, point: r.point, decimal: r.decimal, chance: chance(r),
    fair_prob: r.fair_prob, stats_prob: s && s.prob != null ? s.prob : undefined, book_prob: r.book_prob, ev: r.ev,
  };
  await picksApi({ action: 'save', pick, stake });
  return savedPick(r);
}

async function toggleSave(r, stake) {
  if (!r) return;
  const existing = savedPick(r);
  try {
    if (existing) {
      await picksApi({ action: 'delete', id: existing.id });
      toast('Removed from My picks');
    } else {
      await savePick(r, stake);
      toast('Saved to My picks');
    }
  } catch (e) {
    toast(e.message);
  }
  refreshStars();
  if (!$('#picksView').hidden) renderPicks();
}

function refreshStars() {
  document.querySelectorAll('.bet[data-list]').forEach(el => {
    const r = betFromRow(el), star = el.querySelector('.star');
    if (r && star) star.outerHTML = starButton(r);
  });
}

async function checkResults() {
  if (PICKS.checking || !PICKS.list.some(p => p.status === 'pending')) return;
  PICKS.checking = true;
  $('#pCheck').disabled = true;
  $('#pCheck').textContent = 'Checking…';
  try {
    const j = await picksApi({ action: 'grade' });
    $('#pChecked').textContent = j.graded ? `${j.graded} result${j.graded > 1 ? 's' : ''} updated just now` : 'Checked just now: no new results';
  } catch (e) {
    $('#pChecked').textContent = e.message;
  }
  PICKS.checking = false;
  $('#pCheck').disabled = false;
  $('#pCheck').textContent = 'Check results';
  renderPicks();
}

function pickStatus(p) {
  const started = new Date(p.start) <= Date.now();
  if (p.status !== 'pending') {
    const word = { won: 'Won', lost: 'Lost', push: 'Push' }[p.status];
    return `<span class="badge ${p.status}">${word}</span>${p.final ? `<span class="final">${esc(p.final)}</span>` : ''}
      <span class="muted small">${p.graded_by === 'auto' ? 'Checked automatically' : 'Marked by you'}</span>
      <button class="linkbtn" data-act="pending" data-id="${p.id}">Undo</button>`;
  }
  if (!started) return `<span class="badge pending">Upcoming</span><span class="muted small">Starts ${when(p.start)}</span>`;
  if (p.auto) return `<span class="badge pending">Waiting for result</span><span class="muted small">Checked automatically after the game</span>`;
  return `<span class="badge pending">Mark the result</span>
    <span class="marks">
      <button data-act="won" data-id="${p.id}">Won</button>
      <button data-act="lost" data-id="${p.id}">Lost</button>
      <button data-act="push" data-id="${p.id}">Push</button>
    </span>`;
}

function renderPicks() {
  const all = PICKS.list;
  const s = Calc.summarize(all);
  const tone = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
  $('#pSummary').innerHTML = all.length ? `
    <div><b>${s.total}</b>picks saved${s.pending ? `, ${s.pending} waiting` : ''}</div>
    <div><b>${s.wins}-${s.losses}${s.pushes ? `-${s.pushes}` : ''}</b>record (won-lost${s.pushes ? '-push' : ''})</div>
    <div><b>${s.winRate != null ? pct(s.winRate, 0) : '–'}</b>${s.expectedRate != null ? `won, bot expected ${pct(s.expectedRate, 0)}` : 'win rate, once picks finish'}</div>
    <div><b class="${tone(s.flatProfit)}">${s.flatPicks ? signedDollars(s.flatProfit) : '–'}</b>if you'd bet $100 on each</div>
    <div><b class="${tone(s.realProfit)}">${s.stakedPicks ? signedDollars(s.realProfit) : '–'}</b>${s.stakedPicks ? `your profit on ${dollars(s.realRisked)} staked` : 'your profit: add a stake to track it'}</div>` : '';

  const levels = Object.entries(s.byConf).filter(([, v]) => v.picks);
  $('#pByConf').innerHTML = levels.length ? `
    <h3>By confidence</h3>
    <p class="muted">If the bot is well calibrated, each level wins about as often as it expected. A few dozen finished picks are needed before this means much.</p>
    <table><tr><th>Confidence</th><th class="n">Finished</th><th class="n">Won</th><th class="n">Bot expected</th></tr>
    ${levels.map(([lvl, v]) => `<tr><td>${lvl}</td><td class="n">${v.picks}</td><td class="n">${pct(v.winRate, 0)}</td><td class="n">${pct(v.expectedRate, 0)}</td></tr>`).join('')}
    </table>` : '';

  const open = all.filter(p => p.status === 'pending');
  const done = all.filter(p => p.status !== 'pending');
  $('#pOpenN').textContent = open.length || '';
  $('#pDoneN').textContent = done.length || '';
  document.querySelectorAll('#pTabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === PICKS.tab)));
  const list = PICKS.tab === 'open'
    ? open.sort((a, b) => a.start.localeCompare(b.start))          // soonest first
    : done.sort((a, b) => b.start.localeCompare(a.start));         // most recent first
  $('#pList').innerHTML = list.map(p => {
    const profit = p.status !== 'pending' && p.stake ? Calc.pickProfit(p, p.stake) : null;
    return `
    <div class="pick ${p.status}">
      <div class="pmain">
        <b>${esc(p.label || p.selection)}</b>
        <span>${esc(p.event)}, ${esc(p.sport)}, ${when(p.start)}. ${esc(p.market_label)}.</span>
        <span class="muted small">Saved at ${esc(p.american)} on ${esc(p.book || 'FanDuel')}: ${pct(p.chance || p.fair_prob || 0, 0)} chance of success, ${esc(p.confidence || '–')} confidence, ${signed(p.ev || 0)} value</span>
      </div>
      <div class="pres">${pickStatus(p)}</div>
      <div class="pact">
        <label>Stake $<input type="number" min="0" step="1" value="${p.stake || ''}" placeholder="0" data-stake="${p.id}"></label>
        ${profit != null ? `<span class="${tone(profit)}">${signedDollars(profit)}</span>` : ''}
        <button class="linkbtn remove" data-act="delete" data-id="${p.id}" aria-label="Remove this pick">Remove</button>
      </div>
    </div>`;
  }).join('');
  $('#pEmpty').innerHTML = !all.length
    ? '<div class="big" aria-hidden="true">☆</div><h3>No saved picks yet</h3><p>Click the ☆ next to any bet, or Save pick in its details, to keep track of it here.</p>'
    : list.length ? ''
    : PICKS.tab === 'open' ? '<h3>No unsettled picks</h3><p>Every pick you saved has a result. Find more bets to save.</p>'
    : '<h3>No settled picks yet</h3><p>Picks move here once their game is over and the result is in.</p>';
  $('#pEmpty').hidden = !$('#pEmpty').innerHTML;
}

$('#pList').addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const { act, id } = b.dataset;
  try {
    if (act === 'delete') {
      if (!confirm('Remove this pick from My picks? Its result will be deleted too.')) return;
      await picksApi({ action: 'delete', id });
    } else {
      await picksApi({ action: 'update', id, status: act });
    }
  } catch (err) { toast(err.message); }
  renderPicks();
  refreshStars();
});
$('#pList').addEventListener('change', async e => {
  const id = e.target.dataset.stake;
  if (!id) return;
  try { await picksApi({ action: 'update', id, stake: +e.target.value || null }); } catch (err) { toast(err.message); }
  renderPicks();
});
$('#pCheck').onclick = () => checkResults();
document.querySelectorAll('#pTabs button').forEach(b => b.onclick = () => { PICKS.tab = b.dataset.tab; renderPicks(); });

/* ---------------- Bot track record: log every gradable bet ---------------- */
// Moneylines, spreads, totals and team totals in these leagues can be checked automatically
// after the game, so every one the bot shows is logged (once per bet; rescans update it).
const TRACK_LEAGUES = ['americanfootball_nfl', 'basketball_nba', 'icehockey_nhl', 'baseball_mlb',
  'soccer_epl', 'soccer_spain_la_liga', 'soccer_italy_serie_a', 'soccer_germany_bundesliga', 'soccer_france_ligue_one'];
const TRACK_MARKETS = ['h2h', 'spreads', 'totals', 'team_totals'];
const TRACK = { sent: {}, timer: null };

// Player props are checked against the player's real stats after the game.
const TRACK_PROPS = {
  basketball_nba: ['player_points', 'player_rebounds', 'player_assists', 'player_threes'],
  icehockey_nhl: ['player_points', 'player_shots_on_goal'],
  americanfootball_nfl: ['player_pass_yds', 'player_rush_yds', 'player_reception_yds', 'player_receptions'],
};

function trackable(r) {
  if (new Date(r.start) <= Date.now()) return false;
  if (r.player) return (TRACK_PROPS[r.sport_key] || []).includes(r.market)
    && (r.outcome === 'Over' || r.outcome === 'Under') && r.point != null;
  return TRACK_LEAGUES.includes(r.sport_key) && TRACK_MARKETS.includes(r.market.replace(/^alternate_/, ''));
}

function scheduleTrackLog() {
  clearTimeout(TRACK.timer);
  TRACK.timer = setTimeout(logTrack, 2000);   // wait for stats to settle, then log in one go
}

async function logTrack() {
  const rows = Object.values(state.results).flatMap(v => v.rows).concat(more.rows).filter(trackable);
  const bets = [];
  for (const r of rows) {
    const s = statOf(r), c = chance(r), sig = `${r.decimal}|${c.toFixed(4)}|${s ? 1 : 0}`;
    if (TRACK.sent[statKey(r)] === sig) continue;          // already logged as it is now
    TRACK.sent[statKey(r)] = sig;
    bets.push({
      event_id: r.event_id, sport_key: r.sport_key, sport: r.sport, event: r.event, home_team: r.home_team,
      away_team: r.away_team, start: r.start, market: r.market, market_label: r.market_label, selection: r.selection,
      label: betLabel(r), outcome: r.outcome, team_total_for: r.team_total_for, player: r.player, american: r.american, point: r.point,
      decimal: r.decimal, chance: c, fair_prob: r.fair_prob, stats_prob: s && s.prob != null ? s.prob : undefined,
      book_prob: r.book_prob, ev: r.ev, confidence: confidence(r).label, agree: agrees(r), book: state.book.name,
      odds_source: r.odds_source || (r.books_used.length <= 2 ? 'therundown' : 'odds_api'),
    });
  }
  if (!bets.length) return;
  try {
    await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'log', bets }) });
  } catch (e) { bets.forEach(b => delete TRACK.sent[`${b.event_id}|${b.market}|${b.selection}`]); }   // retry next time
}

/* ---------------- Sidebar menu and pages ---------------- */
const PAGES = { find: '#findPage', props: '#propsView', player: '#playerView', team: '#teamView', picks: '#picksView', wagers: '#wagersView', bot: '#botView' };

function openMenu() {
  $('#sidebar').hidden = false;
  $('#scrim').hidden = false;
  $('#menuBtn').setAttribute('aria-expanded', 'true');
  requestAnimationFrame(() => document.body.classList.add('menu-open'));
  $('#sidebar .side-item[aria-current="page"]').focus();
  showBackup();
}

// Backup status at the bottom of the menu.
async function showBackup() {
  try {
    const cfg = await getJSON('/api/config');
    const b = cfg.backup || {}, g = cfg.github_backup || {};
    const line = (x, icon) => !x.enabled ? null
      : x.error ? `<span class="warn">${esc(x.error)}</span>`
      : x.last ? `${icon} Backed up to ${x.where} ${ago(new Date(x.last).getTime())}`
      : `${icon} Backing up to ${x.where} automatically`;
    const lines = b.demo ? ['Backups are off in demo mode.']
      : [line(b, '☁') || '<span class="warn">iCloud Drive backup is off: iCloud Drive wasn\'t found.</span>', line(g, '⎇')].filter(Boolean);
    $('#sideBackup').innerHTML = lines.map(l => `<span>${l}</span>`).join('');
  } catch (e) { /* status is optional */ }
}
function closeMenu() {
  document.body.classList.remove('menu-open');
  $('#menuBtn').setAttribute('aria-expanded', 'false');
  $('#scrim').hidden = true;
  setTimeout(() => { if (!document.body.classList.contains('menu-open')) $('#sidebar').hidden = true; }, 200);
}

// Each page remembers how far down you were, so switching pages (or coming back from a
// player's prop page) returns you to the same spot. A player's prop page always starts at the top.
const PAGE_SCROLL = {};
function showPage(page) {
  const leaving = Object.keys(PAGES).find(k => !$(PAGES[k]).hidden);
  if (leaving && leaving !== 'player' && leaving !== 'team') PAGE_SCROLL[leaving] = window.scrollY;
  Object.entries(PAGES).forEach(([k, sel]) => $(sel).hidden = k !== page);
  document.querySelectorAll('.side-item').forEach(b =>
    b.dataset.page === page ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  closeMenu();
  let loading = null;
  if (page === 'picks') { renderPicks(); loading = checkResults(); }
  if (page === 'bot') loading = loadBot(true);
  if (page === 'wagers') loading = loadWagers();
  if (page === 'props') renderProps();
  if (page === 'player') renderPlayer();
  if (page === 'team') renderTeam();
  const y = page === 'player' || page === 'team' || leaving === page ? 0 : (PAGE_SCROLL[page] || 0);
  window.scrollTo(0, y);
  // pages that load their data first: go back to the spot once it's there (unless you've scrolled since)
  if (y && loading && loading.then) loading.then(() => { if (!$(PAGES[page]).hidden && window.scrollY < 5) window.scrollTo(0, y); }).catch(() => {});
}

$('#menuBtn').onclick = openMenu;
$('#sideClose').onclick = closeMenu;
$('#scrim').onclick = closeMenu;
$('#sideBook').onclick = () => { closeMenu(); showStart(); };
document.querySelectorAll('.side-item').forEach(b => b.onclick = () => showPage(b.dataset.page));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sidebar').hidden) closeMenu(); });

/* ---------------- Bot results page ---------------- */
const BOT = { busy: false };

function botSince() {
  const v = $('#bRange').value;
  if (!v) return null;
  if (v === 'season') {                              // most recent August 1st
    const now = new Date();
    const year = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
    return new Date(Date.UTC(year, 7, 1)).toISOString();
  }
  return new Date(Date.now() - +v * 86400000).toISOString();
}

async function loadBot(checkFirst) {
  if (BOT.busy) return;
  BOT.busy = true;
  if (checkFirst) { $('#bCheck').disabled = true; $('#bCheck').textContent = 'Checking…'; }
  try {
    const r = await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: checkFirst ? 'grade' : 'summary', since: botSince(), view: $('#bView').value }) });
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || r.statusText);
    if (checkFirst) $('#bChecked').textContent = j.graded ? `${j.graded} result${j.graded > 1 ? 's' : ''} updated just now` : 'Checked just now: no new results';
    renderBot(j.summary);
  } catch (e) {
    $('#bChecked').textContent = e.message;
  }
  BOT.busy = false;
  $('#bCheck').disabled = false;
  $('#bCheck').textContent = 'Check results';
}

function renderBot(s) {
  const tone = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
  const rec = b => `${b.wins}-${b.losses}${b.pushes ? `-${b.pushes}` : ''}`;
  const rate = b => b.win_rate != null ? pct(b.win_rate, 0) : '–';
  const card = (big, cls, text) => `<div><b class="${cls || ''}">${big}</b>${text}</div>`;
  const a = s.all, v = s.value, g = s.agree;
  // Is a profit or loss more than luck? The likely range (about 95%) of $100-a-bet results.
  const luck = b => b.profit_lo == null ? '' : b.profit_lo > 0 ? '. Looks like more than luck'
    : b.profit_hi < 0 ? '. Losing by more than luck'
    : `. Too early to tell: likely range ${signedDollars(Math.round(b.profit_lo))} to ${signedDollars(Math.round(b.profit_hi))}`;
  const what = { likely: "of the bot's favorites", side: "of the bot's picks", agree: 'bets where pick and favorite agree', value: 'value bets', all: 'sides' }[s.view];
  $('#bViewNote').innerHTML = {
    likely: "<b>Bot's favorite:</b> for each bet, only the side the bot gives the higher chance of winning (one pick per bet, even if the line moved). Shows how often the bot picks the winner.",
    side: "<b>Bot's pick:</b> for each bet, only the side with the better value, the one ranked higher in Find bets. It can be the less likely side at a good price, so judge it by profit more than win rate.",
    agree: "<b>Pick and favorite agree:</b> only bets where the better-value side is also the side the bot thinks is most likely to win, like the \"Only when best value and most likely agree\" filter in Find bets.",
    value: "<b>Value bets only:</b> bets whose price was better than their chance of winning when the bot last saw them, the ones it would actually recommend. The real test of whether it makes money.",
    all: "<b>Both sides of every bet:</b> Over and Under, both teams. One side always wins, so the win rate sits near 50% by design; useful only for checking the bot's chances add up.",
  }[s.view];
  $('#bSummary').innerHTML = s.tracked ? [
    card(s.tracked, '', `${what} tracked, ${s.pending} waiting for a result`),
    card(rate(a), '', a.expected != null ? `of finished bets won (${rec(a)}); the bot expected ${pct(a.expected, 0)}` : 'win rate, once games finish'),
    card(v.bets ? signedDollars(v.profit) : '–', tone(v.profit),
      v.bets ? `betting $100 on each good-value bet (${rec(v)}, ${signed(v.roi, 1)} return)${luck(v)}` : 'on good-value bets, once games finish'),
    card(g.bets ? signedDollars(g.profit) : '–', tone(g.profit),
      g.bets ? `on "market + stats agree" bets (${rec(g)})` : 'on bets where market and stats agree'),
    card(a.bets ? signedDollars(a.profit) : '–', tone(a.profit),
      a.bets ? `betting $100 on every one of these, good value or not${luck(a)}` : 'on every bet, for comparison'),
  ].join('') : '';

  const table = (title, note, rows, first) => rows.length ? `
    <section class="bcard"><h3>${title}</h3>${note ? `<p>${note}</p>` : ''}
      <table><tr><th>${first}</th><th class="n">Bets</th><th class="n">Won</th><th class="n">Expected</th><th class="n">$100 each</th></tr>
      ${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r.bets}</td><td class="n">${rate(r)}</td>
        <td class="n">${r.expected != null ? pct(r.expected, 0) : '–'}</td><td class="n ${tone(r.profit)}">${signedDollars(r.profit)}</td></tr>`).join('')}
      </table></section>` : '';
  const sides = (s.side_check || []).length ? `
    <section class="bcard"><h3>Which side won?</h3>
      <p>In finished bets where one side won and the other lost, how often each opinion chose the winner, and the result of $100 on its choice each time. The bot picks by value, which can mean the less likely side at a good price, so its profit matters more than how often it's right.</p>
      <table><tr><th>Choosing the side by…</th><th class="n">Bets</th><th class="n">Right</th><th class="n">$100 each</th></tr>
      ${s.side_check.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r.bets}</td><td class="n">${pct(r.rate, 0)}</td>
        <td class="n ${tone(r.profit)}">${signedDollars(r.profit)}</td></tr>`).join('')}
      </table></section>` : '';
  const clvRows = (s.clv || []).filter(r => r.bets);
  const clvVerdict = r => r.lo == null ? 'too few to tell' : r.lo > 0 ? 'beating the close' : r.hi < 0 ? 'losing to the close' : 'too early to tell';
  const clv = `
    <section class="bcard"><h3>Beat the closing price?</h3>
      <p>The price when the bot first saw a bet, measured against the market's fair price just before the start. Beating the close is the best early sign of real value: it shows in a few hundred bets, where wins and losses take thousands. Closing prices come from free TheRundown checks in the last 15 minutes before moneylines, spreads and totals start (while the bot is running), or your own scans in the last hour.</p>
      ${clvRows.length ? `<table><tr><th>Which bets</th><th class="n">Bets</th><th class="n">Beat close</th><th class="n">Average</th><th class="n">So far</th></tr>
      ${clvRows.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r.bets}</td><td class="n">${pct(r.beat / r.bets, 0)}</td>
        <td class="n ${tone(r.avg)}">${signed(r.avg, 1)}</td><td class="n">${clvVerdict(r)}${r.lo != null ? `<br><small class="muted">${signed(r.lo, 1)} to ${signed(r.hi, 1)}</small>` : ''}</td></tr>`).join('')}
      </table>` : '<p class="muted">No closing prices yet. They build up from bets logged since starting prices began being saved, as their games start.</p>'}
    </section>`;
  $('#bTables').innerHTML = clv + sides +
    table('When the bot said…', 'If its chances are right, each row wins about as often as expected. Give it a few hundred bets before reading much into it.', s.calibration, 'Chance of success') +
    table('By confidence', 'High confidence should be the most reliable.', s.by_confidence, 'Confidence') +
    table('By league', '', s.by_league, 'League') +
    table('By odds source', 'TheRundown\'s free odds compare FanDuel with only 2 books, so their value estimates are rougher.', s.by_source || [], 'Odds from') +
    table('By bet type', '', s.by_type, 'Bet type');

  $('#bRecentTitle').hidden = !s.recent.length;
  $('#bRecent').innerHTML = s.recent.map(b => `
    <div class="pick ${b.status}">
      <div class="pmain"><b>${esc(b.label || b.selection)}</b>
        <span>${esc(b.event)}, ${esc(b.sport)}, ${when(b.start)}. ${esc(b.market_label)}.</span>
        <span class="muted small">${esc(b.american)}: ${pct(b.chance || 0, 0)} chance of success, ${esc(b.confidence || '–')} confidence, ${signed(b.ev || 0)} value</span></div>
      <div class="pres"><span class="badge ${b.status}">${{ won: 'Won', lost: 'Lost', push: 'Push' }[b.status]}</span>${b.final ? `<span class="final">${esc(b.final)}</span>` : ''}</div>
    </div>`).join('');
  $('#bEmpty').innerHTML = s.tracked ? (s.settled ? '' : '<h3>No finished games yet</h3><p>Results appear here once the games the bot logged are over. Check back after they\'ve been played.</p>')
    : '<div class="big" aria-hidden="true">📈</div><h3>Nothing tracked for this period yet</h3><p>Scan the NFL, NBA, NHL or MLB and every moneyline, spread, total and team total the bot shows is logged here automatically.</p>';
  $('#bEmpty').hidden = !$('#bEmpty').innerHTML;
}

$('#bCheck').onclick = () => loadBot(true);
$('#bRange').addEventListener('change', () => loadBot(false));
$('#bView').addEventListener('change', () => loadBot(false));
$('#bClear').onclick = async () => {
  if (!confirm('Clear the bot\'s whole track record? Every logged bet and result will be deleted. Your saved picks are not affected.')) return;
  await fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'clear' }) });
  TRACK.sent = {};
  loadBot(false);
};

/* ---------------- Remembering ticked leagues ---------------- */
function saveLeagues() {
  try {
    localStorage.setItem('oddfinder.leagues', JSON.stringify([...state.picked]));
    // Leagues you unticked on purpose stay hidden even if they have saved results.
    const unticked = state.sports.map(s => s.key).filter(k => !state.picked.has(k));
    localStorage.setItem('oddfinder.unticked', JSON.stringify(unticked));
  } catch (e) { /* storage full: not important */ }
}
function loadLeagues() {
  try { return JSON.parse(localStorage.getItem('oddfinder.leagues')); } catch (e) { return null; }
}

/* ---------------- My wagers ---------------- */
const WAGERS = { list: [], editing: null, bankroll: null, settingsOpen: false, tab: localStorage.getItem('wTab') || 'pending' };
// Tabs above the list: bets still waiting (current), wins, losses, pushes (only when there are any) and all.
const W_TABS = [['pending', 'Current'], ['won', 'Won'], ['lost', 'Lost'], ['push', 'Pushed'], ['all', 'All']];
const BANKROLL_FIELDS = ['start', 'unit_pct', 'kelly', 'cap_pct', 'max_stake', 'daily_loss', 'exposure_pct'];
const KELLY_WORD = { 0.125: 'eighth Kelly', 0.25: 'quarter Kelly', 0.5: 'half Kelly', 1: 'full Kelly' };
const todayLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const localDay = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const RESULT_WORD = { won: 'Won', lost: 'Lost', push: 'Push', pending: 'Pending' };

async function wagersApi(body) {
  const r = await fetch('/api/wagers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok || j.error) throw new Error(j.error || r.statusText);
  WAGERS.list = j.wagers || [];
  if (j.bankroll) WAGERS.bankroll = j.bankroll;
  return j;
}

async function loadWagers() {
  await loadPicks();                               // for "Choose from My picks"
  if (!$('#wRows').children.length) resetForm();
  else $('#wRows').querySelectorAll('.wrow').forEach(fillPickOptions);
  try { await wagersApi({ action: 'list' }); } catch (e) { setWagerStatus(e.message, true); }
  renderWagers();
}

function setWagerStatus(msg, err) { $('#wStatus').textContent = msg; $('#wStatus').className = 'status' + (err ? ' err' : ''); }

// ---- the form: one row per wager ("+ Add another wager" adds rows; editing uses one row)
function makeRow(date) {
  const row = document.createElement('div');
  row.className = 'wrow';
  row.innerHTML = `
    <span class="wnum" aria-hidden="true"></span>
    <label>Date<input type="date" class="f-date" required></label>
    <div class="wnote">
      <label>What you bet on <span class="muted">(optional)</span><select class="f-pick" aria-label="Choose a saved pick from My picks"></select></label>
      <input class="f-note" maxlength="120" placeholder="e.g. Lakers -3.5" autocomplete="off" aria-label="What you bet on">
      <div class="f-legs" hidden></div>
      <div class="f-parlay-tools">
        <button type="button" class="linkbtn f-parlay-on">Make this a parlay</button>
        <button type="button" class="linkbtn f-addleg" hidden>+ Add leg</button>
        <span class="f-odds muted small"></span>
        <button type="button" class="linkbtn f-parlay-off" hidden>Back to a single bet</button>
      </div>
    </div>
    <label>Amount wagered ($)<input class="f-wagered" type="number" min="0.01" step="0.01" inputmode="decimal" required></label>
    <label>Result
      <select class="f-result">
        <option value="pending" selected>Pending (set it later)</option>
        <option value="won">Won</option>
        <option value="lost">Lost</option>
        <option value="push">Push (stake returned)</option>
      </select>
    </label>
    <label class="f-wonwrap">Amount won ($)<input class="f-won" type="number" min="0.01" step="0.01" inputmode="decimal"><small class="f-hint">The full payout, including your stake</small></label>
    <button type="button" class="linkbtn remove f-remove" aria-label="Remove this wager from the form">Remove</button>`;
  row.querySelector('.f-date').value = date || todayLocal();
  row.dataset.pickId = '';
  row.dataset.autoWon = '';
  $('#wRows').appendChild(row);
  fillPickOptions(row);
  syncRow(row);
  return row;
}

const f = (row, cls) => row.querySelector('.' + cls);
const rowPick = row => row.dataset.pickId && PICKS.list.find(p => p.id === row.dataset.pickId);

function pickOptions(emptyText) {
  const open = PICKS.list.filter(p => p.status === 'pending').sort((a, b) => a.start.localeCompare(b.start));
  const done = PICKS.list.filter(p => p.status !== 'pending').sort((a, b) => b.start.localeCompare(a.start)).slice(0, 50);
  const opt = p => `<option value="${esc(p.id)}">${esc(p.label || p.selection)} (${esc(p.event)}, ${new Date(p.start).toLocaleDateString([], { month: 'short', day: 'numeric' })}) ${esc(p.american)}</option>`;
  return `<option value="">${PICKS.list.length ? emptyText : 'No saved picks yet: type your own'}</option>` +
    (open.length ? `<optgroup label="Unsettled picks">${open.map(opt).join('')}</optgroup>` : '') +
    (done.length ? `<optgroup label="Settled picks">${done.map(opt).join('')}</optgroup>` : '');
}

function fillPickOptions(row) {
  f(row, 'f-pick').innerHTML = pickOptions('Type your own below, or choose from My picks');
  f(row, 'f-pick').value = rowPick(row) ? row.dataset.pickId : '';
  row.querySelectorAll('.leg').forEach(leg => {
    leg.querySelector('.l-pick').innerHTML = pickOptions('Type this leg, or choose from My picks');
    leg.querySelector('.l-pick').value = legPick(leg) ? leg.dataset.pickId : '';
  });
}

// ---- parlays: one wager on several legs
const isParlay = row => row.dataset.parlay === '1';
const legPick = leg => leg.dataset.pickId && PICKS.list.find(p => p.id === leg.dataset.pickId);

function makeLeg(row, data = {}) {
  const leg = document.createElement('div');
  leg.className = 'leg';
  leg.innerHTML = `<span class="lnum"></span>
    <select class="l-pick" aria-label="Choose this leg from My picks"></select>
    <input class="l-note" maxlength="120" placeholder="e.g. Lakers -3.5" autocomplete="off" aria-label="Parlay leg">
    <button type="button" class="linkbtn remove l-remove" aria-label="Remove this leg">Remove</button>`;
  leg.dataset.pickId = data.pick_id || '';
  leg.querySelector('.l-note').value = data.note || '';
  f(row, 'f-legs').appendChild(leg);
  leg.querySelector('.l-pick').innerHTML = pickOptions('Type this leg, or choose from My picks');
  leg.querySelector('.l-pick').value = legPick(leg) ? leg.dataset.pickId : '';
  numberLegs(row);
  return leg;
}

function numberLegs(row) {
  const legs = [...row.querySelectorAll('.leg')];
  legs.forEach((leg, i) => {
    leg.querySelector('.lnum').textContent = `Leg ${i + 1}`;
    leg.querySelector('.l-remove').hidden = legs.length <= 2;           // a parlay has at least 2 legs
  });
}

function setParlay(row, on, legs) {
  row.dataset.parlay = on ? '1' : '';
  f(row, 'f-legs').hidden = !on;
  f(row, 'f-pick').hidden = on;
  f(row, 'f-addleg').hidden = !on;
  f(row, 'f-parlay-off').hidden = !on;
  f(row, 'f-parlay-on').hidden = on;
  f(row, 'f-odds').textContent = '';
  f(row, 'f-note').placeholder = on ? 'Parlay name (optional), e.g. Sunday 3-leg' : 'e.g. Lakers -3.5';
  f(row, 'f-legs').innerHTML = '';
  if (on) {
    const start = legs || (rowPick(row) ? [{ note: f(row, 'f-note').value, pick_id: row.dataset.pickId }, {}]
                                        : [{ note: f(row, 'f-note').value }, {}]);
    if (!legs) { f(row, 'f-note').value = ''; row.dataset.pickId = ''; f(row, 'f-pick').value = ''; }
    start.forEach(l => makeLeg(row, l));
  }
  row.dataset.autoResult = '';
  syncRow(row);
}

function rowLegs(row) {
  return [...row.querySelectorAll('.leg')].map(leg => {
    const p = legPick(leg);
    return Object.assign({ note: leg.querySelector('.l-note').value.trim() },
      p ? { pick_id: p.id, decimal: p.decimal, status: p.status } : {});
  });
}

function choosePick(row, id) {
  row.dataset.pickId = id || '';
  const p = rowPick(row);
  if (!p) return;
  f(row, 'f-note').value = p.label || p.selection;
  f(row, 'f-date').value = localDay(p.start);
  if (p.stake && !f(row, 'f-wagered').value) f(row, 'f-wagered').value = p.stake;
  if (p.status !== 'pending') f(row, 'f-result').value = p.status;        // already graded
  row.dataset.autoWon = '1';
  syncRow(row);
  setWagerStatus(`Filled in from My picks: ${p.label || p.selection}. Check the amount you wagered.`);
}

// Show "Amount won" only for wins; for a linked pick, work it out from the odds unless you typed your own.
function syncRow(row) {
  let decimal = null, oddsText = null, from = "the pick's odds";
  if (isParlay(row)) {
    const legs = rowLegs(row);
    decimal = Calc.parlayDecimal(legs);
    f(row, 'f-odds').textContent = decimal ? `Combined odds ${Calc.americanOdds(decimal)} (${decimal.toFixed(2)})`
      : 'Combined odds show when every leg is chosen from My picks';
    oddsText = decimal ? Calc.americanOdds(decimal) : null;
    from = 'the combined odds';
    // every leg from My picks and graded? then the parlay's result follows from them
    if (row.dataset.autoResult !== 'off') {
      const r = legs.length >= 2 && legs.every(l => l.status) ? Calc.parlayResult(legs.map(l => l.status)) : null;
      if (r) { f(row, 'f-result').value = r; row.dataset.autoResult = 'auto'; row.dataset.autoWon = '1'; }
      else if (row.dataset.autoResult === 'auto') { f(row, 'f-result').value = 'pending'; row.dataset.autoResult = ''; }
    }
  } else {
    const p = rowPick(row);
    if (p && p.decimal > 1) { decimal = p.decimal; oddsText = p.american; }
  }
  const won = f(row, 'f-result').value === 'won';
  f(row, 'f-wonwrap').hidden = !won;
  const wagered = +f(row, 'f-wagered').value, hint = f(row, 'f-hint');
  if (won && decimal > 1 && wagered > 0 && (row.dataset.autoWon || !f(row, 'f-won').value)) {
    f(row, 'f-won').value = Calc.winFromOdds(wagered, decimal);
    row.dataset.autoWon = '1';
    hint.textContent = `Payout worked out from ${from} (${oddsText}), stake included. Change it if yours was different.`;
  } else if (!row.dataset.autoWon || !decimal) {
    hint.textContent = 'The full payout, including your stake';
  }
}

function readRow(row) {
  const w = { date: f(row, 'f-date').value, note: f(row, 'f-note').value.trim(), wagered: +f(row, 'f-wagered').value,
              result: f(row, 'f-result').value, won: +f(row, 'f-won').value || 0 };
  if (isParlay(row)) {
    w.legs = rowLegs(row).map(({ note, pick_id, decimal }) => Object.assign({ note }, pick_id ? { pick_id, decimal } : {}));
    return w;
  }
  const p = rowPick(row);
  if (p) Object.assign(w, { pick_id: p.id, decimal: p.decimal });
  return w;
}

function rowProblem(w) {
  if (w.legs) {
    if (w.legs.length < 2) return 'a parlay needs at least 2 legs';
    const blank = w.legs.findIndex(l => !l.note);
    if (blank >= 0) return `parlay leg ${blank + 1}: choose a pick or type what it is`;
  }
  if (!(w.wagered > 0)) return 'enter how much you wagered';
  if (w.result === 'won' && !(w.won > 0)) return 'enter how much you won (the full payout, including your stake)';
  if (w.result === 'won' && w.won < w.wagered) return `enter how much you won as the full payout, including your ${dollars(w.wagered)} stake, so at least ${dollars(w.wagered)}`;
  return null;
}

function refreshFormButtons() {
  const rows = [...$('#wRows').querySelectorAll('.wrow')];
  rows.forEach((r, i) => {
    f(r, 'wnum').textContent = rows.length > 1 ? i + 1 : '';
    f(r, 'f-remove').hidden = rows.length < 2;
  });
  const editing = !!WAGERS.editing;
  $('#wMore').hidden = editing;
  $('#wCancel').hidden = !editing;
  $('#wAdd').textContent = editing ? 'Save changes' : rows.length > 1 ? `Add ${rows.length} wagers` : 'Add wager';
  $('#wForm').classList.toggle('editing', editing);
}

function resetForm(date) {
  WAGERS.editing = null;
  $('#wRows').innerHTML = '';
  makeRow(date);
  refreshFormButtons();
}

function startEdit(w) {
  WAGERS.editing = w.id;
  $('#wRows').innerHTML = '';
  const row = makeRow(w.date);
  row.dataset.pickId = w.pick_id || '';
  fillPickOptions(row);
  f(row, 'f-note').value = w.note || '';
  if (w.legs) setParlay(row, true, w.legs);
  f(row, 'f-wagered').value = w.wagered;
  f(row, 'f-result').value = w.result;
  row.dataset.autoResult = 'off';                     // keep the saved result while editing
  f(row, 'f-won').value = w.result === 'won' ? w.won : '';
  syncRow(row);
  refreshFormButtons();
  setWagerStatus(`Editing "${w.note || 'Wager'}". Change anything, then Save changes.`);
  $('#wForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
  (w.result === 'pending' ? f(row, 'f-result') : f(row, 'f-wagered')).focus();
  renderWagers();
}

// ---- bankroll: balance, profit, suggested-stake settings, limits and a balance chart
const bankrollSet = () => !!(WAGERS.bankroll && WAGERS.bankroll.start > 0);

function renderBankroll() {
  const b = WAGERS.bankroll, box = $('#bankroll');
  if (!b) { box.innerHTML = ''; return; }
  if (WAGERS.settingsOpen) { box.innerHTML = bankrollForm(b); return; }
  if (!bankrollSet()) {
    box.innerHTML = `<div class="br-setup"><div><b>Set up your bankroll</b><span>Enter the money you've set aside for betting to see your balance, profit,
      a suggested stake on every pick, and warnings when a wager goes past your limits.</span></div>
      <button class="btn-scan" type="button" data-br="open">Set up bankroll</button></div>`;
    return;
  }
  const moved = Calc.moved(b), bal = Calc.balance(b, WAGERS.list), stake = Calc.atStake(WAGERS.list);
  const pend = WAGERS.list.filter(w => w.result === 'pending').length;
  const net = bal + stake - b.start - moved;               // profit: settled bets only (not deposits or money still on bets)
  const tone = net > 0 ? 'up' : net < 0 ? 'down' : '';
  const limits = [b.max_stake > 0 && `max stake ${dollars(b.max_stake)}`, b.daily_loss > 0 && `daily loss limit ${dollars(b.daily_loss)}`,
    b.exposure_pct > 0 && `pending bets up to ${b.exposure_pct}% of bankroll`].filter(Boolean);
  box.innerHTML = `
    <div class="br-top">
      <div class="br-nums">
        <div><b>${dollars(bal)}</b>balance (started at ${dollars(b.start)}${moved ? `, ${moved > 0 ? '+' : '−'}${dollars(Math.abs(moved))} from money ${(b.moves || []).some(m => m.kind === 'adjust') ? 'added, withdrawn or corrected' : moved > 0 ? 'added' : 'withdrawn'} since` : ''}).
          Placing a bet takes its stake out; a win adds the amount won (the payout, stake included).</div>
        ${pend ? `<div><b>${dollars(stake)}</b>on ${pend} current bet${pend === 1 ? '' : 's'} (${dollars(Math.round((bal + stake) * 100) / 100)} with it counted)</div>` : ''}
        <div><b class="${tone}">${signedDollars(Math.round(net * 100) / 100)}</b>${net >= 0 ? 'profit' : 'loss'} from your wagers (not counting money added or withdrawn)</div>
      </div>
      <div class="br-actions">
        <button class="linkbtn" type="button" data-money="deposit">+ Add money</button>
        <button class="linkbtn" type="button" data-money="withdraw">− Withdraw</button>
        <button class="linkbtn" type="button" data-money="adjust">✎ Edit balance</button>
        <button class="linkbtn" type="button" data-br="open">Bankroll settings</button>
      </div>
    </div>
    ${WAGERS.moneyForm ? moneyForm(WAGERS.moneyForm) : ''}
    ${moneyList(b)}
    <p class="muted small br-rule">Suggested stakes: ${KELLY_WORD[b.kelly] || `${b.kelly}× Kelly`}, never more than ${b.cap_pct}% of your balance.
      ${limits.length ? `Warnings: ${limits.join(', ')}.` : 'No limits set.'}</p>
    ${balanceChart(b)}`;
}

// Add money / Withdraw: a small form, and the list of past ones (with Delete)
function moneyForm(kind) {
  if (kind === 'adjust') {
    const bal = Calc.balance(WAGERS.bankroll, WAGERS.list);
    return `<form class="money-form" id="moneyForm" novalidate>
    <b>Set your balance to what your sportsbook shows</b>
    <label>Balance <span class="br-in">$<input type="number" step="0.01" id="moneyAmount" value="${bal}"></span></label>
    <label>Date <input type="date" id="moneyDate" value="${todayLocal()}"></label>
    <label>Note <input id="moneyNote" maxlength="80" placeholder="optional"></label>
    <span><button type="button" class="linkbtn" data-money="cancel">Cancel</button>
      <button class="btn-scan small" type="submit">Save balance</button></span>
    <small class="muted">Saved as a correction (the difference from ${dollars(bal)}), listed with money added and withdrawn: it changes your balance but not your profit, and you can delete it to undo. Stakes on current bets are already taken out.</small>
  </form>`;
  }
  return `<form class="money-form" id="moneyForm" novalidate>
    <b>${kind === 'deposit' ? 'Add money to your bankroll' : 'Withdraw from your bankroll'}</b>
    <label>Amount <span class="br-in">$<input type="number" min="0" step="0.01" id="moneyAmount" placeholder="0"></span></label>
    <label>Date <input type="date" id="moneyDate" value="${todayLocal()}"></label>
    <label>Note <input id="moneyNote" maxlength="80" placeholder="optional"></label>
    <span><button type="button" class="linkbtn" data-money="cancel">Cancel</button>
      <button class="btn-scan small" type="submit">${kind === 'deposit' ? 'Add' : 'Withdraw'}</button></span>
  </form>`;
}
function moneyList(b) {
  const moves = (b.moves || []).slice().sort((x, y) => (y.date + y.created).localeCompare(x.date + x.created));
  if (!moves.length) return '';
  return `<details class="money-list"${WAGERS.moneyOpen ? ' open' : ''}><summary>Money added, withdrawn and corrected (${moves.length})</summary>
    ${moves.map(m => `<div class="money-row"><span>${fmtDate(m.date)}</span>
      <b class="${m.amount > 0 ? 'up' : 'down'}">${m.amount > 0 ? '+' : '−'}${dollars(Math.abs(m.amount))}</b>
      <span class="muted">${esc(m.note || (m.kind === 'adjust' ? 'Balance corrected' : m.amount > 0 ? 'Added' : 'Withdrawn'))}${m.note && m.kind === 'adjust' ? ' (correction)' : ''}</span>
      <button type="button" class="linkbtn remove" data-money-del="${esc(m.id)}">Delete</button></div>`).join('')}
  </details>`;
}
const fmtDate = d => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

function bankrollForm(b) {
  const num = (key, label, step, hint, prefix = '', suffix = '') => `<label>${label}
    <span class="br-in">${prefix}<input type="number" min="0" step="${step}" data-key="${key}" value="${b[key] || ''}" placeholder="0">${suffix}</span>
    <small>${hint}</small></label>`;
  return `<form class="br-form" id="brForm" novalidate>
    <h3>Bankroll settings</h3>
    <div class="br-grid">
      ${num('start', 'Starting bankroll', '1', 'Money set aside for betting, before the wagers logged here.', '$')}
      <label>Suggested stakes
        <span class="br-in"><select data-key="kelly">${Object.entries(KELLY_WORD).map(([v, w]) =>
          `<option value="${v}"${+v === b.kelly ? ' selected' : ''}>${w[0].toUpperCase() + w.slice(1)}${v === '0.25' ? ' (recommended)' : v === '1' ? ' (aggressive)' : ''}</option>`).join('')}</select></span>
        <small>Kelly sizes a bet by its edge. Our chances are estimates, so a fraction is safer.</small></label>
      ${num('cap_pct', 'Stake cap', '0.1', 'A suggested stake never goes above this share of your balance.', '', '%')}
      ${num('max_stake', 'Maximum stake (optional)', '1', 'Warn when one wager is above this. Blank = off.', '$')}
      ${num('daily_loss', 'Daily loss limit (optional)', '1', 'Warn once you\'re down this much in a day. Blank = off.', '$')}
      ${num('exposure_pct', 'Pending limit (optional)', '1', 'Warn when pending bets add up to more than this share of your balance.', '', '%')}
    </div>
    <div class="wbuttons"><span class="spacer"></span>
      ${bankrollSet() ? '<button class="linkbtn" type="button" data-br="close">Cancel</button>' : '<button class="linkbtn" type="button" data-br="close">Not now</button>'}
      <button class="btn-scan" type="submit">Save</button></div>
    <p class="muted small">Limits only warn you; nothing stops you from logging a wager. Saved on your computer and backed up with your wagers.</p>
  </form>`;
}

// Balance after each day with settled wagers. One series, so no legend; hover shows the day.
function balanceChart(b) {
  const pts = Calc.balanceHistory(b, WAGERS.list);
  if (!pts.length) return '<p class="muted small">Your balance chart appears once a wager is settled.</p>';
  const all = [{ date: null, balance: b.start }, ...pts];
  const W = 640, H = 170, L = 56, R = 12, T = 12, B = 24;
  const vals = all.map(p => p.balance).concat(b.start);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const x = i => L + (all.length === 1 ? 0 : i * (W - L - R) / (all.length - 1));
  const y = v => T + (hi - v) * (H - T - B) / (hi - lo);
  const line = all.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join('');
  const fmtDay = d => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
  const ticks = [hi - pad, (hi + lo) / 2, lo + pad];
  const last = all[all.length - 1];
  return `<figure class="br-chart" aria-label="Balance over time, from ${dollars(b.start)} to ${dollars(last.balance)}">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">
      ${ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>
        <text class="ax" x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${dollars(Math.round(v))}</text>`).join('')}
      <line class="start" x1="${L}" x2="${W - R}" y1="${y(b.start).toFixed(1)}" y2="${y(b.start).toFixed(1)}"/>
      <path class="bal" d="${line}"/>
      <circle class="end" r="4" cx="${x(all.length - 1).toFixed(1)}" cy="${y(last.balance).toFixed(1)}"/>
      <text class="ax" x="${L}" y="${H - 6}">Start</text>
      <text class="ax" x="${W - R}" y="${H - 6}" text-anchor="end">${fmtDay(last.date)}</text>
      <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" style="display:none"/>
      <circle class="dot" r="5" style="display:none"/>
      <rect class="hit" x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent"
        data-pts='${esc(JSON.stringify(all.map((p, i) => [x(i), y(p.balance), p.date ? fmtDay(p.date) : 'Start', dollars(p.balance)])))}'/>
    </svg>
    <div class="br-tip" hidden></div>
    <figcaption class="muted small">Balance after each day with a settled wager or money added or withdrawn. The dashed line is your starting bankroll.</figcaption>
  </figure>`;
}

// crosshair + tooltip on the balance chart
$('#bankroll').addEventListener('mousemove', e => {
  const hit = e.target.closest('.hit');
  const fig = e.target.closest('.br-chart');
  if (!fig) return;
  const tip = fig.querySelector('.br-tip'), cross = fig.querySelector('.cross'), dot = fig.querySelector('.dot');
  // SVG elements have no `hidden` property, so show and hide them with display
  const show = on => { tip.hidden = !on; cross.style.display = dot.style.display = on ? '' : 'none'; };
  if (!hit) return show(false);
  const svg = fig.querySelector('svg'), box = svg.getBoundingClientRect();
  const vx = (e.clientX - box.left) * svg.viewBox.baseVal.width / box.width;
  const pts = JSON.parse(hit.dataset.pts);
  const p = pts.reduce((a, q) => Math.abs(q[0] - vx) < Math.abs(a[0] - vx) ? q : a);
  cross.setAttribute('x1', p[0]); cross.setAttribute('x2', p[0]);
  dot.setAttribute('cx', p[0]); dot.setAttribute('cy', p[1]);
  show(true);
  tip.innerHTML = `<b>${esc(p[3])}</b>${esc(p[2])}`;
  const px = p[0] * box.width / svg.viewBox.baseVal.width;
  tip.style.left = Math.min(Math.max(px, 50), box.width - 50) + 'px';
});
$('#bankroll').addEventListener('mouseleave', () => {
  document.querySelectorAll('#bankroll .br-tip').forEach(el => el.hidden = true);
  document.querySelectorAll('#bankroll .cross, #bankroll .dot').forEach(el => el.style.display = 'none');
});
$('#bankroll').addEventListener('click', async e => {
  const mv = e.target.closest('[data-money]');
  if (mv) {
    WAGERS.moneyForm = mv.dataset.money === 'cancel' ? null : mv.dataset.money;
    renderBankroll();
    if (WAGERS.moneyForm) $('#moneyAmount').focus();
    return;
  }
  const del = e.target.closest('[data-money-del]');
  if (del) {
    if (!confirm('Delete this entry? Your balance will change back.')) return;
    try { await wagersApi({ action: 'money_delete', id: del.dataset.moneyDel }); WAGERS.moneyOpen = true; setWagerStatus('Deleted.'); }
    catch (err) { setWagerStatus(err.message, true); }
    return renderWagers();
  }
  const btn = e.target.closest('[data-br]');
  if (!btn) return;
  WAGERS.settingsOpen = btn.dataset.br === 'open';
  renderBankroll();
  if (WAGERS.settingsOpen) $('#brForm [data-key="start"]').focus();
});
$('#bankroll').addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'moneyForm') {
    const kind = WAGERS.moneyForm, amount = +$('#moneyAmount').value;
    if (kind === 'adjust') {
      if ($('#moneyAmount').value === '' || !isFinite(amount)) return setWagerStatus('Enter your balance.', true);
      const diff = Math.round((amount - Calc.balance(WAGERS.bankroll, WAGERS.list)) * 100) / 100;
      if (!diff) { WAGERS.moneyForm = null; renderBankroll(); return setWagerStatus('Your balance is already ' + dollars(amount) + '.'); }
      try {
        await wagersApi({ action: 'money_add', move: { kind, amount: diff, date: $('#moneyDate').value, note: $('#moneyNote').value } });
        WAGERS.moneyForm = null;
        setWagerStatus(`Balance set to ${dollars(amount)} (${signedDollars(diff)} correction).`);
        renderWagers();
      } catch (err) { setWagerStatus(err.message, true); }
      return;
    }
    if (!(amount > 0)) return setWagerStatus('Enter how much money.', true);
    try {
      await wagersApi({ action: 'money_add', move: { kind, amount, date: $('#moneyDate').value, note: $('#moneyNote').value } });
      WAGERS.moneyForm = null;
      setWagerStatus(kind === 'deposit' ? `Added ${dollars(amount)} to your bankroll.` : `Withdrew ${dollars(amount)} from your bankroll.`);
      renderWagers();
    } catch (err) { setWagerStatus(err.message, true); }
    return;
  }
  const settings = {};
  e.target.querySelectorAll('[data-key]').forEach(el => settings[el.dataset.key] = el.value === '' ? 0 : +el.value);
  try {
    await wagersApi({ action: 'bankroll', bankroll: settings });
    WAGERS.settingsOpen = false;
    setWagerStatus('Bankroll settings saved.');
    renderWagers();
  } catch (err) { setWagerStatus(err.message, true); }
});

// Suggested stake for a bet in its pop-up.
function stakeSuggestion(r) {
  if (!bankrollSet()) return { text: 'Set up your bankroll in My wagers to see a suggested stake.', stake: 0 };
  const b = WAGERS.bankroll, bal = Calc.balance(b, WAGERS.list), c = confidence(r);
  const k = Calc.kellyStake(chance(r), r.decimal, bal, b, c.level);
  const how = KELLY_WORD[b.kelly] || `${b.kelly}× Kelly`;
  if (!k.stake) return { text: `Suggested stake: $0. At ${r.american} there's no edge over its ${pct(chance(r), 0)} chance of success.`, stake: 0 };
  return { stake: k.stake, text: `Suggested stake: <b>${dollars(k.stake)}</b>, ${(k.share * 100).toFixed(1)}% of your ${dollars(bal)} balance (${how}${c.level === 'low' ? ', halved for low confidence' : ''}${k.capped ? `, capped at ${b.cap_pct}%` : ''}).` };
}

// ---- the list and the stats
function wagerCutoff() {
  const v = $('#wRange').value, today = todayLocal();
  if (!v) return null;
  if (v === 'month') return today.slice(0, 8) + '01';
  const d = new Date(today + 'T00:00:00');
  d.setDate(d.getDate() - (+v - 1));
  return d.toISOString().slice(0, 10);
}

function renderWagers() {
  renderBankroll();
  const cutoff = wagerCutoff();
  const list = WAGERS.list.filter(w => !cutoff || w.date >= cutoff);
  const s = Calc.wagerSummary(list);
  const tone = x => x > 0 ? 'up' : x < 0 ? 'down' : '';
  const card = (big, cls, text) => `<div><b class="${cls || ''}">${big}</b>${text}</div>`;
  const name = w => esc(w.note || 'Wager');
  $('#wSummary').innerHTML = list.length ? [
    s.count && card(signedDollars(s.net), tone(s.net), s.net >= 0 ? 'net profit' : 'net loss'),
    s.count && card(signedDollars(Math.round(s.totalWon * 100) / 100), s.totalWon ? 'up' : '', `profit on ${s.won} winning bet${s.won === 1 ? '' : 's'}`),
    s.count && card(s.totalLost ? signedDollars(-s.totalLost) : '$0', s.totalLost ? 'down' : '', `total lost on ${s.lost} losing bet${s.lost === 1 ? '' : 's'}`),
    s.count && card(s.winRate != null ? pct(s.winRate, 0) : '–', '', `win rate (${s.won}-${s.lost}${s.push ? `-${s.push}` : ''} won-lost${s.push ? '-push' : ''})`),
    s.count && card(dollars(s.wagered), '', `wagered on ${s.count} settled bet${s.count === 1 ? '' : 's'}`),
    s.count && card(s.roi != null ? signed(s.roi, 1) : '–', tone(s.net), 'return on money wagered'),
    s.count && card(dollars(s.avgBet), '', 'average bet'),
    s.biggestWin && card(signedDollars(Calc.wagerNet(s.biggestWin)), 'up', `biggest win: ${name(s.biggestWin)}`),
    s.biggestLoss && card(signedDollars(-s.biggestLoss.wagered), 'down', `biggest loss: ${name(s.biggestLoss)}`),
    s.streak && card(`${s.streak.result === 'won' ? 'Won' : 'Lost'} ${s.streak.length}`, s.streak.result === 'won' ? 'up' : 'down',
      `current streak (latest ${s.streak.length === 1 ? 'bet' : `${s.streak.length} bets`} in a row)`),
    s.pending && card(dollars(s.atStake), '', `at stake on ${s.pending} pending bet${s.pending === 1 ? '' : 's'}`),
  ].filter(Boolean).join('') : '';
  const counts = Object.fromEntries(W_TABS.map(([k]) => [k, k === 'all' ? list.length : list.filter(w => w.result === k).length]));
  if (!W_TABS.some(([k]) => k === WAGERS.tab)) WAGERS.tab = 'pending';
  $('#wTabs').innerHTML = WAGERS.list.length ? W_TABS.filter(([k]) => k !== 'push' || counts.push || WAGERS.tab === 'push').map(([k, l]) =>
    `<button type="button" role="tab" data-wtab="${k}" aria-selected="${k === WAGERS.tab}">${l} <span>${counts[k]}</span></button>`).join('') : '';
  const shown = WAGERS.tab === 'all' ? list : list.filter(w => w.result === WAGERS.tab);
  $('#wList').innerHTML = shown.map(w => {
    const n = Calc.wagerNet(w);
    const amount = w.result === 'pending' ? `<span class="muted">${dollars(w.wagered)} at stake</span>` : `<span class="${tone(n)}"><b>${signedDollars(n)}</b></span>`;
    return `
    <div class="pick ${w.result}${WAGERS.editing === w.id ? ' being-edited' : ''}">
      <div class="pmain"><b>${esc(w.note || 'Wager')}</b>${w.pick_id ? ' <span class="tag-pick">From My picks</span>' : ''}${w.legs ? ` <span class="tag-pick">${w.legs.length}-leg parlay${w.decimal ? ` ${Calc.americanOdds(w.decimal)}` : ''}</span>` : ''}
        ${w.legs ? `<ol class="legs">${w.legs.map(l => `<li>${esc(l.note)}</li>`).join('')}</ol>` : ''}
        <span>${new Date(w.date + 'T12:00:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span></div>
      <div class="pres"><span class="badge ${w.result}">${RESULT_WORD[w.result]}</span>
        <span class="muted small">Wagered ${dollars(w.wagered)}${w.result === 'won' ? `, paid ${dollars(w.won)}` : ''}</span></div>
      <div class="pact">${amount}
        <button class="linkbtn" data-edit="${w.id}">${w.result === 'pending' ? 'Set result' : 'Edit'}</button>
        <button class="linkbtn remove" data-del="${w.id}" aria-label="Delete this wager">Delete</button></div>
    </div>`;
  }).join('');
  $('#wEmpty').innerHTML = !WAGERS.list.length
    ? '<div class="big" aria-hidden="true">💵</div><h3>No wagers logged yet</h3><p>Add the bets you placed with the form above. Use "+ Add another wager" to log several at once.</p>'
    : !list.length ? '<h3>No wagers in this period</h3><p>Choose a longer period above to see older ones.</p>'
    : !shown.length ? {
        pending: '<h3>No current bets</h3><p>Bets you add as Pending show here until you set the result. Their stakes are already taken out of your balance.</p>',
        won: '<h3>No wins in this period</h3>', lost: '<h3>No losses in this period</h3>', push: '<h3>No pushes in this period</h3>' }[WAGERS.tab] || '' : '';
  $('#wEmpty').hidden = !$('#wEmpty').innerHTML;
}

// ---- events
$('#wRows').addEventListener('change', e => {
  const row = e.target.closest('.wrow');
  if (!row) return;
  if (e.target.classList.contains('f-pick')) return choosePick(row, e.target.value);
  if (e.target.classList.contains('l-pick')) {
    const leg = e.target.closest('.leg');
    leg.dataset.pickId = e.target.value || '';
    const p = legPick(leg);
    if (p) leg.querySelector('.l-note').value = p.label || p.selection;
    row.dataset.autoWon = '1';
    return syncRow(row);
  }
  if (e.target.classList.contains('f-result')) row.dataset.autoResult = 'off';     // you chose it: keep it
  syncRow(row);
});
$('#wRows').addEventListener('input', e => {
  const row = e.target.closest('.wrow');
  if (!row) return;
  if (e.target.classList.contains('f-won')) row.dataset.autoWon = '';
  if (e.target.classList.contains('f-note') || e.target.classList.contains('l-note')) showSuggestions(e.target);
  syncRow(row);
});

/* ---- while you type what you bet on: matching bets from your scans, to add in one click */
const SUGGEST = { input: null, list: [] };
function scannedNow() {
  const now = Date.now();
  return Object.values(state.results).flatMap(v => v.rows).concat(more.rows).filter(r => new Date(r.start) > now);
}
function showSuggestions(input) {
  const box = suggestBox();
  const q = input.value.trim();
  const isParlayName = input.classList.contains('f-note') && isParlay(input.closest('.wrow'));
  const words = q.split(/\s+/).filter(Boolean);
  if (isParlayName || q.length < 3 || !words.length) { box.hidden = true; return; }
  const seen = new Set();
  SUGGEST.list = scannedNow().filter(r => Calc.matchesSearch(r, q))
    .sort((a, b) => (b.player && q.toLowerCase().includes((b.player || '').split(' ').pop().toLowerCase())) - (a.player && q.toLowerCase().includes((a.player || '').split(' ').pop().toLowerCase()))
      || a.start.localeCompare(b.start) || betLabel(a).localeCompare(betLabel(b)))
    .filter(r => { const k = `${r.event_id}|${r.market}|${r.selection}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 6);
  SUGGEST.input = input;
  if (!SUGGEST.list.length) { box.hidden = true; return; }
  box.innerHTML = `<div class="sg-head">From your scans: click to add (it's saved to My picks too, so the result is checked for you)</div>` +
    SUGGEST.list.map((r, i) => `<button type="button" data-sg="${i}"><b>${esc(betLabel(r))}</b> <span class="o">${r.american}</span>
      <small>${esc(r.event)}, ${when(r.start)} · ${pct(chance(r), 0)} chance · ${signed(r.ev)} value</small></button>`).join('');
  const rect = input.getBoundingClientRect();
  Object.assign(box.style, { left: `${rect.left + window.scrollX}px`, top: `${rect.bottom + window.scrollY + 4}px`, width: `${Math.max(rect.width, 320)}px` });
  box.hidden = false;
}
function suggestBox() {
  let box = $('#wSuggest');
  if (!box) {
    box = document.createElement('div');
    box.id = 'wSuggest';
    box.className = 'w-suggest';
    box.hidden = true;
    document.body.appendChild(box);
    box.addEventListener('mousedown', e => e.preventDefault());          // keep the typing box focused
    box.addEventListener('click', e => { const b = e.target.closest('[data-sg]'); if (b) useSuggestion(SUGGEST.list[+b.dataset.sg]); });
  }
  return box;
}
async function useSuggestion(r) {
  const input = SUGGEST.input, row = input && input.closest('.wrow');
  suggestBox().hidden = true;
  if (!r || !row) return;
  try {
    const p = await savePick(r);
    if (!p) throw new Error('Couldn\'t save that bet to My picks');
    refreshStars();
    const leg = input.closest('.leg');
    if (leg) {
      fillPickOptions(row);
      leg.dataset.pickId = p.id;
      leg.querySelector('.l-pick').value = p.id;
      leg.querySelector('.l-note').value = p.label || p.selection;
      row.dataset.autoWon = '1';
      syncRow(row);
      setWagerStatus(`Added ${p.label || p.selection} from your scan (and saved it to My picks).`);
    } else {
      fillPickOptions(row);
      f(row, 'f-pick').value = p.id;
      choosePick(row, p.id);
      setWagerStatus(`Added ${p.label || p.selection} from your scan at ${p.american} (and saved it to My picks). Check the amount you wagered.`);
    }
  } catch (err) { setWagerStatus(err.message, true); }
}
$('#wRows').addEventListener('keydown', e => {
  const box = $('#wSuggest');
  if (!box || box.hidden || !(e.target.classList.contains('f-note') || e.target.classList.contains('l-note'))) return;
  if (e.key === 'Escape') { box.hidden = true; return; }
  if (e.key === 'Enter' && SUGGEST.list.length) { e.preventDefault(); useSuggestion(SUGGEST.list[0]); }
});
$('#wRows').addEventListener('focusout', e => {
  if (e.target.classList.contains('f-note') || e.target.classList.contains('l-note')) setTimeout(() => { if ($('#wSuggest')) $('#wSuggest').hidden = true; }, 150);
});
$('#wRows').addEventListener('click', e => {
  const row = e.target.closest('.wrow');
  if (!row) return;
  const c = e.target.classList;
  if (c.contains('f-remove')) { row.remove(); refreshFormButtons(); }
  else if (c.contains('f-parlay-on')) { setParlay(row, true); row.querySelector('.leg .l-pick').focus(); }
  else if (c.contains('f-parlay-off')) setParlay(row, false);
  else if (c.contains('f-addleg')) { makeLeg(row).querySelector('.l-pick').focus(); syncRow(row); }
  else if (c.contains('l-remove')) { e.target.closest('.leg').remove(); numberLegs(row); syncRow(row); }
});
$('#wMore').addEventListener('click', () => {
  const rows = $('#wRows').querySelectorAll('.wrow');
  const last = rows[rows.length - 1];
  const row = makeRow(last ? f(last, 'f-date').value : todayLocal());      // same day as the one above
  refreshFormButtons();
  f(row, 'f-pick').focus();
});
$('#wRange').addEventListener('change', renderWagers);
$('#wCancel').addEventListener('click', () => { resetForm(); setWagerStatus(''); renderWagers(); });
$('#wForm').addEventListener('submit', async e => {
  e.preventDefault();
  const rows = [...$('#wRows').querySelectorAll('.wrow')];
  const wagers = rows.map(readRow);
  for (let i = 0; i < wagers.length; i++) {
    const problem = rowProblem(wagers[i]);
    if (problem) {
      rows[i].querySelector(problem.startsWith('enter how much you won') ? '.f-won' : '.f-wagered').focus();
      return setWagerStatus(wagers.length > 1 ? `Wager ${i + 1}: ${problem}.` : problem[0].toUpperCase() + problem.slice(1) + '.', true);
    }
  }
  const editing = WAGERS.editing;
  if (WAGERS.bankroll) {
    const warn = Calc.bankrollWarnings(wagers, WAGERS.list.filter(w => w.id !== editing), WAGERS.bankroll, todayLocal());
    if (warn.length && !confirm(`${warn.join('\n')}\n\n${editing ? 'Save it' : 'Add it'} anyway?`)) return;
  }
  $('#wAdd').disabled = true;
  try {
    if (editing) await wagersApi({ action: 'update', id: editing, wager: wagers[0] });
    else await wagersApi({ action: 'add_many', wagers });
    const one = wagers[0];
    const what = one.result === 'won' ? `won ${dollars(one.won)} back (${signedDollars(Calc.wagerNet(one))} profit)`
      : one.result === 'lost' ? `lost ${dollars(one.wagered)}`
      : one.result === 'push' ? 'push, stake back' : `pending, ${dollars(one.wagered)} taken out of your balance until it's settled`;
    if (WAGERS.tab !== 'all' && wagers.every(w => w.result === one.result)) {   // show it where it went
      WAGERS.tab = one.result;
      localStorage.setItem('wTab', WAGERS.tab);
    }
    const keepDate = rows.length ? f(rows[rows.length - 1], 'f-date').value : todayLocal();
    resetForm(editing ? todayLocal() : keepDate);                        // a new batch keeps its date for the next one
    setWagerStatus(editing ? `Saved: ${what}.` : wagers.length > 1 ? `Added ${wagers.length} wagers.` : `Added: ${what}.`);
    renderWagers();
  } catch (err) { setWagerStatus(err.message, true); }
  $('#wAdd').disabled = false;
});
$('#wList').addEventListener('click', async e => {
  const ed = e.target.closest('button[data-edit]');
  if (ed) { const w = WAGERS.list.find(x => x.id === ed.dataset.edit); if (w) startEdit(w); return; }
  const b = e.target.closest('button[data-del]');
  if (!b || !confirm('Delete this wager? This can\'t be undone.')) return;
  try {
    await wagersApi({ action: 'delete', id: b.dataset.del });
    if (WAGERS.editing === b.dataset.del) resetForm();
    setWagerStatus('Wager deleted.');
  } catch (err) { setWagerStatus(err.message, true); }
  renderWagers();
});

// Start the app (kept last so everything above is defined first).
init().catch(e => { document.body.innerHTML = `<p style="padding:40px">Odd Finder couldn't start: ${esc(e.message)}</p>`; });

$('#wTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-wtab]');
  if (!b) return;
  WAGERS.tab = b.dataset.wtab;
  localStorage.setItem('wTab', WAGERS.tab);
  renderWagers();
});
