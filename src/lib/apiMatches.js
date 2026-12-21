// Fixtures and results for API-driven sport pages (main[data-api]).
// Fills the #upcoming and #results tabs from the league API, with a shared
// season + league picker at the top of both tabs. The chosen season/league
// is kept in the URL (?season=..&league=..) so a view can be linked to.

import { enameForSlug, getBranches, getSeasons, getLeagues, getGames } from './leagueApi.js';

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

function formatDate(isoDate) {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric', year: '2-digit' });
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const byDateAsc = (a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.number - b.number;

function teamName(team) {
  return team?.name || team?.display || 'טרם נקבע';
}

function gameHtml(g, { withScore, showCycle }) {
  const meta = [];
  if (g.time) meta.push(`<span class="time">🕒 ${escapeHtml(g.time)}</span>`);
  if (g.place?.name) meta.push(`<span class="location">📍 ${escapeHtml(g.place.name)}</span>`);
  if (showCycle && g.cycle) meta.push(`<span>מחזור ${escapeHtml(g.cycle)}</span>`);
  if (g.cycle_title) meta.push(`<span>${escapeHtml(g.cycle_title)}</span>`);
  if (g.game_title) meta.push(`<span>${escapeHtml(g.game_title)}</span>`);

  const hasScore = withScore && g.score1 != null && g.score2 != null;
  if (g.status !== 'scheduled' && g.status !== 'passed' && g.status_name) {
    meta.push(`<span class="game-badge">${escapeHtml(g.status_name)}</span>`);
  } else if (withScore && !hasScore) {
    meta.push('<span class="game-badge">ממתין לתוצאה</span>');
  }
  if (g.technical) meta.push('<span class="game-badge">הכרעה טכנית</span>');

  const win1 = hasScore && Number(g.score1) > Number(g.score2);
  const win2 = hasScore && Number(g.score2) > Number(g.score1);

  return `<div class="results-item game-item">
    <div class="game-main">
      <div class="teams"><span class="${win1 ? 'winner' : ''}">${escapeHtml(teamName(g.team1))}</span> <span class="vs">נגד</span> <span class="${win2 ? 'winner' : ''}">${escapeHtml(teamName(g.team2))}</span></div>
      <div class="game-meta">${meta.join(' ')}</div>
    </div>
    ${hasScore ? `<div class="score" style="direction:rtl">${escapeHtml(g.score1)}:${escapeHtml(g.score2)}</div>` : ''}
  </div>`;
}

// Games grouped under a date heading, in the order given. The API's round /
// cycle numbering isn't filled in consistently across leagues (some leagues
// mark every game "cycle 1"), so the cycle is only shown where it varies.
function gamesListHtml(games, opts) {
  const showCycle = new Set(games.map((g) => g.cycle)).size > 1;
  let html = '';
  let lastDate = null;
  for (const g of games) {
    if (g.date !== lastDate) {
      html += `<h4 class="round-title">${escapeHtml(formatDate(g.date))}</h4>`;
      lastDate = g.date;
    }
    html += gameHtml(g, { ...opts, showCycle });
  }
  return html;
}

function messageHtml(text, { retry = false } = {}) {
  return `<div class="api-message">${escapeHtml(text)}${retry ? ' <button type="button" class="api-retry">נסו שוב</button>' : ''}</div>`;
}

export async function initApiMatches(main, slug) {
  const upcomingEl = main.querySelector('#upcoming');
  const resultsEl = main.querySelector('#results');
  const panels = [upcomingEl, resultsEl].filter(Boolean);
  if (!panels.length) return;

  // Each panel: a picker on top, the list below.
  for (const panel of panels) {
    panel.innerHTML = '<div class="league-picker"></div><div class="api-list"></div>';
  }
  const setLists = (html) => panels.forEach((p) => { p.querySelector('.api-list').innerHTML = html; });
  const setPickers = (html) => panels.forEach((p) => { p.querySelector('.league-picker').innerHTML = html; });

  const state = { openedTab: false, branch: null, seasons: [], seasonId: null, leagues: [], leagueId: null };
  const params = new URLSearchParams(location.search);

  function syncUrl() {
    const url = new URL(location.href);
    url.searchParams.set('season', state.seasonId);
    if (state.leagueId) url.searchParams.set('league', state.leagueId);
    else url.searchParams.delete('league');
    history.replaceState(null, '', url);
  }

  function renderPickers() {
    const seasonOptions = state.seasons
      .map((s) => `<option value="${s.id}"${s.id === state.seasonId ? ' selected' : ''}>${escapeHtml(s.name)}</option>`)
      .join('');
    const pills = state.leagues
      .map((l) => `<button type="button" class="league-pill${l.id === state.leagueId ? ' active' : ''}" data-league="${l.id}">${escapeHtml(l.name)}</button>`)
      .join(' ');
    setPickers(`<div class="year-selector"><label>עונה:</label> <select class="season-select">${seasonOptions}</select></div> ${
      pills ? `<div class="league-pills" role="tablist" aria-label="ליגות">${pills}</div>` : ''}`);
  }

  async function loadGames() {
    syncUrl();
    if (!state.leagueId) {
      setLists(messageHtml('אין ליגות בענף זה בעונה שנבחרה. אפשר לבחור עונה אחרת מהרשימה למעלה.'));
      return;
    }
    setLists(messageHtml('טוען משחקים…'));
    try {
      const games = await getGames(state.leagueId);
      // A game stays "scheduled" until its result is reported, so anything
      // dated before today belongs with the results (marked as awaiting).
      const isUpcoming = (g) => g.status !== 'passed' && g.date >= todayIso();
      const upcoming = games.filter(isUpcoming).sort(byDateAsc);
      // Newest day first; within a day, by kick-off time.
      const results = games.filter((g) => !isUpcoming(g)).sort((a, b) => b.date.localeCompare(a.date) || byDateAsc(a, b));
      if (upcomingEl) {
        upcomingEl.querySelector('.api-list').innerHTML = upcoming.length
          ? gamesListHtml(upcoming, { withScore: false })
          : messageHtml('אין משחקים קרובים בליגה זו.');
      }
      // First load only: with nothing coming up, open on the results instead
      // of an empty tab (unless the visitor already picked a tab).
      if (!state.openedTab) {
        state.openedTab = true;
        const upcomingBtn = main.querySelector('.tab-button[data-tab="upcoming"]');
        if (!upcoming.length && results.length && upcomingBtn?.classList.contains('active')) {
          main.querySelector('.tab-button[data-tab="results"]')?.click();
        }
      }
      if (resultsEl) {
        resultsEl.querySelector('.api-list').innerHTML = results.length
          ? gamesListHtml(results, { withScore: true })
          : messageHtml('עדיין אין תוצאות בליגה זו.');
      }
    } catch {
      setLists(messageHtml('לא הצלחנו לטעון את המשחקים כרגע.', { retry: true }));
    }
  }

  async function selectSeason(seasonId, preferredLeagueId) {
    state.seasonId = seasonId;
    state.leagues = [];
    state.leagueId = null;
    renderPickers();
    setLists(messageHtml('טוען ליגות…'));
    try {
      state.leagues = await getLeagues(seasonId, state.branch.id);
    } catch {
      setLists(messageHtml('לא הצלחנו לטעון את הליגות כרגע.', { retry: true }));
      return;
    }
    const preferred = state.leagues.find((l) => l.id === preferredLeagueId);
    state.leagueId = (preferred || state.leagues[0])?.id ?? null;
    renderPickers();
    await loadGames();
  }

  async function start() {
    setLists(messageHtml('טוען…'));
    try {
      const [branches, seasons] = await Promise.all([getBranches(), getSeasons()]);
      const ename = enameForSlug(slug);
      state.branch = branches.find((b) => b.ename === ename);
      state.seasons = seasons;
    } catch {
      setLists(messageHtml('לא הצלחנו להתחבר למערכת הליגות כרגע.', { retry: true }));
      return;
    }
    if (!state.branch) {
      setLists(messageHtml('נתוני הליגה לענף זה עדיין לא זמינים.'));
      return;
    }
    if (state.branch.color) main.style.setProperty('--branch-color', state.branch.color);

    const fromUrl = state.seasons.find((s) => s.id === Number(params.get('season')));
    const season = fromUrl || state.seasons.find((s) => s.current) || state.seasons[0];
    if (!season) {
      setLists(messageHtml('אין עונות להצגה.'));
      return;
    }
    await selectSeason(season.id, Number(params.get('league')));
  }

  // One delegated listener per panel survives every re-render.
  for (const panel of panels) {
    panel.addEventListener('change', (e) => {
      if (e.target.matches('.season-select')) selectSeason(Number(e.target.value));
    });
    panel.addEventListener('click', (e) => {
      const pill = e.target.closest('.league-pill');
      if (pill) {
        state.leagueId = Number(pill.dataset.league);
        renderPickers();
        loadGames();
        return;
      }
      if (e.target.closest('.api-retry')) {
        if (!state.branch) start();
        else if (!state.leagues.length) selectSeason(state.seasonId);
        else loadGames();
      }
    });
  }

  await start();
}
