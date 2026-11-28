"""
Free main lines from ParlayAPI (parlay-api.com)
-----------------------------------------------
ParlayAPI's free key gives 1,000 credits a month (no card). Its odds come in the same shape as
The Odds API's, so the rest of the bot reads them unchanged. A main-lines scan of one league
(moneylines, spreads and totals for every game, FanDuel plus 9 other books) costs 3 credits.

Its FanDuel player props are thin (often missing when The Odds API has them), so props still
come from The Odds API. Game ids are ParlayAPI's own, so each game is matched to The Odds
API's free game list (like TheRundown's) to keep ids, names, saved picks and results the same.
"""
import json
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://parlay-api.com/v1"
BOOKS = ["fanduel", "draftkings", "betmgm", "caesars", "betrivers", "bovada", "fanatics", "hardrock", "bet365", "novig"]
MARKETS = ["h2h", "spreads", "totals"]
SPORTS = {"basketball_nba", "icehockey_nhl", "americanfootball_nfl", "baseball_mlb", "basketball_ncaab",
          "americanfootball_ncaaf", "soccer_epl", "soccer_spain_la_liga", "soccer_germany_bundesliga",
          "soccer_italy_serie_a", "soccer_france_ligue_one", "soccer_uefa_champs_league", "soccer_usa_mls"}
usage = {"remaining": None, "used": None, "limit": 1000}


class ParlayError(Exception):
    pass


def get(key, path, **params):
    url = f"{BASE}{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"X-API-Key": key, "User-Agent": "value-finder/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.load(r)
            if r.headers.get("x-requests-remaining") is not None:
                usage["remaining"] = int(float(r.headers["x-requests-remaining"]))
                usage["used"] = int(float(r.headers.get("x-requests-used") or 0))
            return data
    except urllib.error.HTTPError as e:
        if e.code == 429 or e.code == 402:
            raise ParlayError("ParlayAPI's free credits are used up for this month")
        if e.code == 401:
            raise ParlayError("ParlayAPI didn't accept the key in config.json")
        try:
            msg = json.loads(e.read()).get("message") or str(e)
        except Exception:
            msg = str(e)
        raise ParlayError(f"ParlayAPI said: {msg} (HTTP {e.code})")
    except urllib.error.URLError as e:
        raise ParlayError(f"Could not reach ParlayAPI: {e.reason}")


def fetch_events(key, sport, target="fanduel"):
    """One league's main lines: The Odds API-style events, each marked source "parlayapi"."""
    if sport not in SPORTS:
        return None
    books = [target] + [b for b in BOOKS if b != target][:9]
    events = get(key, f"/sports/{sport}/odds", regions="us", markets=",".join(MARKETS),
                 oddsFormat="decimal", bookmakers=",".join(books))
    if not isinstance(events, list):
        raise ParlayError("ParlayAPI sent something unexpected")
    out = []
    for ev in events:
        if not ev.get("bookmakers"):
            continue
        ev = {k: ev[k] for k in ("id", "sport_key", "sport_title", "commence_time", "home_team", "away_team", "bookmakers") if k in ev}
        ev["id"] = "pa_" + str(ev["id"])            # until matched to The Odds API's id
        ev["source"] = "parlayapi"
        out.append(ev)
    return out
