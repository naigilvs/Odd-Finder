"""
Free main lines from ParlayAPI (parlay-api.com)
-----------------------------------------------
ParlayAPI's free key gives 1,000 credits a month (no card). Its odds come in the same shape as
The Odds API's, so the rest of the bot reads them unchanged. A main-lines scan of one league
(moneylines, spreads and totals for every game, FanDuel plus 9 other books) costs 3 credits.

Its FanDuel player props fill in as games get close (hours before the start some are still
missing), so the bot asks ParlayAPI first and The Odds API only for the bet types it lacked
(see event_markets). Game ids are ParlayAPI's own, so each game is matched to The Odds API's
free game list (like TheRundown's) to keep ids, names, saved picks and results the same.
"""
import re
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
        ev["pa_id"] = str(ev["id"])
        ev["id"] = "pa_" + str(ev["id"])            # until matched to The Odds API's id
        ev["source"] = "parlayapi"
        out.append(ev)
    return out


def list_events(key, sport):
    """Upcoming games (free: no credits)."""
    if sport not in SPORTS:
        return []
    events = get(key, f"/sports/{sport}/events")
    return events if isinstance(events, list) else []


YES_NO = re.compile(r"(anytime|double_double|triple_double|first_basket|goal_scorer|home_runs|_td$)")


def clean_outcomes(market_key, outcomes):
    """ParlayAPI names prop sides "Over AJ Dybantsa" with description "AJ Dybantsa (WAS)", and some
    books send a lone "Yes" in an over/under market. Make them look like The Odds API's."""
    out = []
    for o in outcomes:
        o = dict(o)
        if o.get("description"):
            o["description"] = re.sub(r"\s*\([A-Z]{2,4}\)$", "", o["description"]).strip()
        name = str(o.get("name") or "")
        for side in ("Over", "Under", "Yes", "No"):
            if name == side or name.startswith(side + " "):
                o["name"] = side
                break
        if market_key.startswith(("player_", "batter_", "pitcher_")) and not YES_NO.search(market_key) \
                and o["name"] not in ("Over", "Under"):
            continue
        out.append(o)
    return out


def event_markets(key, sport, pa_id, markets, target="fanduel"):
    """Some bet types for one game (1 credit each), shaped like The Odds API's event odds."""
    books = [target] + [b for b in BOOKS if b != target][:9]
    ev = get(key, f"/sports/{sport}/events/{pa_id}/odds", regions="us", markets=",".join(markets),
             oddsFormat="decimal", bookmakers=",".join(books))
    if not isinstance(ev, dict):
        raise ParlayError("ParlayAPI sent something unexpected")
    for b in ev.get("bookmakers", []):
        for m in b.get("markets", []):
            m["outcomes"] = clean_outcomes(m["key"], m.get("outcomes", []))
        b["markets"] = [m for m in b.get("markets", []) if m["outcomes"]]
    return ev


def target_has(ev, target):
    """Bet types where the target book has at least two prices (enough to judge a bet)."""
    out = set()
    for b in ev.get("bookmakers", []):
        if b.get("key") == target:
            out |= {m["key"] for m in b.get("markets", []) if len(m.get("outcomes", [])) >= 2}
    return out
