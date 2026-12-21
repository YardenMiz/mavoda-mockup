// Read-only client for the association's league API (seasons, branches,
// leagues, games). Until the mobile app takes over data entry, this API is
// the single source of truth for fixtures and results on API-driven sport
// pages (main[data-api]).
//
// The API only answers browsers coming from authorised origins (CORS), and
// must be called over https directly — the http -> https redirect breaks it.

const API_BASE = 'https://mavoda-haifa.org.il/';
const TIMEOUT_MS = 10000;
const CACHE_TTL_MS = 5 * 60 * 1000;

// Our page slug -> the API branch `ename`, where they differ.
const SLUG_TO_ENAME = {
  // Older page slugs that predate the API naming:
  handball: 'netball', // כדורשת
  curling: 'junior_soccer', // קטרגל
};

export function enameForSlug(slug) {
  return SLUG_TO_ENAME[slug] || slug;
}

export class LeagueApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

async function call(params) {
  const qs = new URLSearchParams(params).toString();
  const cacheKey = `leagueApi:${qs}`;
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.data;
  } catch { /* storage unavailable or corrupt: just refetch */ }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${API_BASE}?${qs}`, { signal: controller.signal });
  } catch (err) {
    throw new LeagueApiError(err.name === 'AbortError' ? 'timeout' : 'network', 'network');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new LeagueApiError(`HTTP ${res.status}`, 'http');
  const data = await res.json();
  if (data.status !== 'success') throw new LeagueApiError(data.message || 'failure', data.code || 'failure');

  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), data }));
  } catch { /* quota or private mode: caching is optional */ }
  return data;
}

export async function getSeasons() {
  const { seasons } = await call({ m: 'api_website_seasons' });
  return [...seasons].sort((a, b) => b.date_start.localeCompare(a.date_start));
}

export async function getBranches() {
  return (await call({ m: 'api_website_branches' })).branches;
}

export async function getLeagues(seasonId, branchId) {
  const { leagues } = await call({ m: 'api_website_leagues', season: seasonId, branch: branchId });
  return [...leagues].sort((a, b) => a.id - b.id);
}

export async function getGames(leagueId) {
  return (await call({ m: 'api_website_games', league: leagueId })).games;
}
