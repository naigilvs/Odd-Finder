"""Tests for the Smart source: cheapest API first for main lines, ParlayAPI first for props with
The Odds API only for what it lacked, and props scanned in the last hour reused. Made-up responses."""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app  # noqa: E402
import parlay  # noqa: E402
import rundown  # noqa: E402

START = (datetime.now(timezone.utc) + timedelta(hours=5)).strftime("%Y-%m-%dT%H:%M:%SZ")


def prop_market(key, players=("Coby White", "Naz Reid")):
    outs = []
    for p in players:
        outs += [{"name": "Over", "description": p, "price": 1.9, "point": 17.5},
                 {"name": "Under", "description": p, "price": 1.9, "point": 17.5}]
    return {"key": key, "outcomes": outs}


def prop_event(books):
    return {"id": "x", "commence_time": START, "home_team": "Charlotte Hornets", "away_team": "Brooklyn Nets",
            "bookmakers": [{"key": k, "title": k, "markets": [prop_market(m) for m in ms]} for k, ms in books.items()]}


class Cleaning(unittest.TestCase):
    def test_parlay_prop_names_look_like_the_odds_apis(self):
        outs = parlay.clean_outcomes("player_points", [
            {"name": "Over AJ Dybantsa", "description": "AJ Dybantsa (WAS)", "price": 1.87, "point": 17.5},
            {"name": "Under AJ Dybantsa", "description": "AJ Dybantsa (WAS)", "price": 1.87, "point": 17.5},
            {"name": "Yes", "description": "Trae Young", "price": 1.83, "point": 15.5}])        # a lone Yes: dropped
        self.assertEqual([(o["name"], o["description"]) for o in outs], [("Over", "AJ Dybantsa"), ("Under", "AJ Dybantsa")])
        yes = parlay.clean_outcomes("player_anytime_td", [{"name": "Yes", "description": "Josh Allen", "price": 3.0}])
        self.assertEqual(len(yes), 1)                                                         # yes/no props keep Yes


class LoadMarkets(unittest.TestCase):
    def test_parlay_first_then_odds_api_only_for_the_gaps(self):
        pa = prop_event({"fanduel": ["player_points"], "draftkings": ["player_points", "player_rebounds"]})
        oa = prop_event({"fanduel": ["player_rebounds"], "pinnacle": ["player_rebounds"]})
        with mock.patch.object(app, "PARLAY_KEY", "k"), mock.patch.object(app, "DEMO", False), \
                mock.patch.object(parlay, "usage", {"remaining": 900}), mock.patch.object(app, "_quota", {"remaining": "100"}), \
                mock.patch.object(parlay, "get", return_value=pa) as pg, \
                mock.patch.object(app, "api_get", return_value=oa) as og:
            ev, src, note = app.load_markets("basketball_nba", "fanduel", "oddsid", "paid", ["player_points", "player_rebounds"])
        self.assertEqual(src, {"player_points": "parlayapi", "player_rebounds": "odds_api"})
        self.assertIn("player_points", pg.call_args.kwargs["markets"])
        self.assertEqual(og.call_args.kwargs["markets"], "player_rebounds")       # only what ParlayAPI lacked
        dk = next(b for b in ev["bookmakers"] if b["key"] == "draftkings")
        self.assertEqual([m["key"] for m in dk["markets"]], ["player_points"])     # no doubled rebounds market
        self.assertTrue(app.analyze_event(ev, "fanduel", 1))

    def test_no_odds_api_call_when_parlay_had_everything(self):
        pa = prop_event({"fanduel": ["player_points"], "draftkings": ["player_points"]})
        with mock.patch.object(app, "PARLAY_KEY", "k"), mock.patch.object(app, "DEMO", False), \
                mock.patch.object(parlay, "usage", {"remaining": 900}), \
                mock.patch.object(parlay, "get", return_value=pa), mock.patch.object(app, "api_get") as og:
            _, src, _ = app.load_markets("basketball_nba", "fanduel", "oddsid", "paid", ["player_points"])
        self.assertEqual(src, {"player_points": "parlayapi"})
        og.assert_not_called()

    def test_low_parlay_credits_go_straight_to_the_odds_api(self):
        oa = prop_event({"fanduel": ["player_points"], "pinnacle": ["player_points"]})
        with mock.patch.object(app, "PARLAY_KEY", "k"), mock.patch.object(app, "DEMO", False), \
                mock.patch.object(parlay, "usage", {"remaining": 3}), mock.patch.object(app, "_quota", {"remaining": "100"}), \
                mock.patch.object(parlay, "get") as pg, mock.patch.object(app, "api_get", return_value=oa):
            _, src, _ = app.load_markets("basketball_nba", "fanduel", "oddsid", "paid", ["player_points"])
        pg.assert_not_called()
        self.assertEqual(src, {"player_points": "odds_api"})


class AutoMainLines(unittest.TestCase):
    def test_falls_back_to_the_next_source(self):
        ev = {"id": "g1", "commence_time": START, "home_team": "A", "away_team": "B", "bookmakers": []}
        with mock.patch.object(app, "PARLAY_KEY", "k"), mock.patch.object(app, "RUNDOWN_KEY", "r"), \
                mock.patch.object(app, "API_KEY", "o"), mock.patch.object(parlay, "usage", {"remaining": 900}), \
                mock.patch.object(app, "fetch_events_parlay", side_effect=parlay.ParlayError("down")), \
                mock.patch.object(app, "fetch_events_free", return_value=[dict(ev, source="therundown")]) as rd, \
                mock.patch.object(app, "fetch_events") as oa:
            events = app.fetch_events_auto("basketball_nba", "fanduel", False)
        self.assertEqual(events[0]["source"], "therundown")
        rd.assert_called_once()
        oa.assert_not_called()

    def test_parlay_skipped_when_its_credits_are_low(self):
        with mock.patch.object(app, "PARLAY_KEY", "k"), mock.patch.object(app, "RUNDOWN_KEY", "r"), \
                mock.patch.object(parlay, "usage", {"remaining": 100}), mock.patch.object(rundown, "usage", {"remaining": 9000}), \
                mock.patch.object(app, "fetch_events_parlay") as pa, \
                mock.patch.object(app, "fetch_events_free", return_value=[{"id": "g", "source": "therundown"}]):
            app.fetch_events_auto("basketball_nba", "fanduel", False)
        pa.assert_not_called()


class Reuse(unittest.TestCase):
    def test_props_scanned_in_the_last_hour_are_reused(self):
        now = datetime.now(timezone.utc)
        ms = now.timestamp() * 1000
        saved = {"results": {"basketball_nba": {"at": ms - 3 * 3600_000, "rows": [
            {"event_id": "fresh", "player": "A", "scanned_at": ms - 10 * 60000},
            {"event_id": "old", "player": "B"}]}}}
        store = mock.Mock(load=mock.Mock(return_value=saved))
        with mock.patch.object(app, "SCANS", store):
            self.assertEqual(app.fresh_props("fanduel", ["basketball_nba"], now), {"fresh"})

    def test_reused_games_keep_their_saved_props(self):
        start = START
        saved = {"results": {"basketball_nba": {"at": 0, "rows": [
            {"event_id": "fresh", "player": "A", "market": "player_points", "selection": "A Over 10.5", "start": start},
            {"event_id": "old", "player": "B", "market": "player_points", "selection": "B Over 10.5", "start": start}]}}}
        with mock.patch.object(app, "SCANS", mock.Mock(load=mock.Mock(return_value=saved))):
            rows = app.keep_saved_props("fanduel", ["basketball_nba"], [], True, reuse={"fresh"})
        self.assertEqual([r["event_id"] for r in rows], ["fresh"])


if __name__ == "__main__":
    unittest.main()


class PlayerForm(unittest.TestCase):
    def test_hit_rates_minutes_starts_and_position(self):
        import chatbot
        import props_stats
        games = {}
        for i in range(20):
            games[f"g{i}"] = {"date": f"2026-11-{i + 1:02d}T00:00Z", "season": 2027, "home": "Charlotte Hornets",
                              "away": "Brooklyn Nets" if i % 4 == 0 else "Boston Celtics",
                              "players": [{"name": "Coby White", "team": "Charlotte Hornets", "min": 30.0 + (i == 19),
                                           "pts": 10.0 + i, "reb": 3.0, "ast": 4.0, "3pm": 2.0, "pos": "G", "start": i >= 5}]}
        store = mock.Mock(games=games, version=7)
        with mock.patch.object(props_stats.LIVE["basketball_nba"], "store", store):
            chatbot._GAMES_BY_PLAYER.pop("basketball_nba", None)
            f = chatbot.player_form("basketball_nba", "Coby White", "player_points", 24.5, "Brooklyn Nets")
        self.assertEqual((f["last15"]["over"], f["last15"]["games"]), (5, 15))     # 25..29 of 15..29
        self.assertEqual((f["season"]["games"], f["vs"]["games"], f["vs"]["over"]), (20, 5, 1))
        self.assertEqual(f["pos"], "G")
        self.assertEqual(f["starts"], {"started": 15, "games": 15, "last": True})
        self.assertEqual(f["minutes"]["last"], 31.0)
        self.assertEqual(f["recent"][0]["start"], True)
        self.assertEqual(len(f["recent"]), 15)


class TeamPage(unittest.TestCase):
    def test_past_games_results_and_head_to_head(self):
        import chatbot
        import stats
        games = [{"id": str(i), "date": f"2026-11-{i + 1:02d}T00:00Z", "season": 2027, "home": "Charlotte Hornets",
                  "away": "Brooklyn Nets" if i % 3 == 0 else "Boston Celtics", "hs": 100.0 + i, "as": 105.0, "neutral": False}
                 for i in range(12)]
        games.append({"id": "old", "date": "2026-03-01T00:00Z", "season": 2026, "home": "Brooklyn Nets",
                      "away": "Charlotte Hornets", "hs": 90.0, "as": 99.0, "neutral": False})
        lg = mock.Mock(store=mock.Mock(games=mock.Mock(return_value=games)))
        with mock.patch.dict(stats._leagues, {"basketball_nba": lg}):
            out = app.team_forms([{"key": "k", "sport_key": "basketball_nba", "team": "Charlotte Hornets", "opponent": "Brooklyn Nets"},
                                  {"key": "none", "sport_key": "tennis_atp", "team": "Someone"}])
        t = out["k"]
        self.assertEqual(t["log"][0]["date"][:10], "2026-11-12")                 # newest first
        self.assertEqual(len(t["season_log"]), 12)                               # this season only
        self.assertEqual(t["seasons"][0]["record"], "6-5-1")                     # 106-111 won, 105-105 tied
        self.assertEqual(t["streak"], "W6")
        self.assertEqual(t["last10"], "6-3-1")
        self.assertEqual(len(t["h2h"]["games"]), 5)                              # 4 this season + 1 last
        self.assertIsNone(out["none"])
