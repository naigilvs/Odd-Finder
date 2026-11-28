"""Tests for ParlayAPI's main lines (parlay.py) and its scan path in app.py, with made-up responses."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app  # noqa: E402
import parlay  # noqa: E402


def book(key, home, away):
    return {"key": key, "title": key, "markets": [
        {"key": "h2h", "outcomes": [{"name": "Charlotte Hornets", "price": home}, {"name": "Brooklyn Nets", "price": away}]},
        {"key": "totals", "outcomes": [{"name": "Over", "point": 212.5, "price": 1.909}, {"name": "Under", "point": 212.5, "price": 1.909}]}]}


def event(eid="p1", start="2099-01-01T00:00:00Z", books=True):
    return {"id": eid, "canonical_event_id": "x", "sport_key": "basketball_nba", "sport_title": "NBA", "commence_time": start,
            "home_team": "Charlotte Hornets", "away_team": "Brooklyn Nets",
            "bookmakers": [book("fanduel", 1.385, 3.15), book("draftkings", 1.38, 3.16), book("betmgm", 1.364, 3.25),
                           book("novig", 1.398, 3.39)] if books else []}


class Fetch(unittest.TestCase):
    def test_events_are_marked_and_empty_games_skipped(self):
        with mock.patch.object(parlay, "get", return_value=[event(), event("p2", books=False)]) as g:
            evs = parlay.fetch_events("k", "basketball_nba")
        self.assertEqual([e["id"] for e in evs], ["pa_p1"])
        self.assertEqual(evs[0]["source"], "parlayapi")
        params = g.call_args.kwargs
        self.assertEqual(params["markets"], "h2h,spreads,totals")
        self.assertTrue(params["bookmakers"].startswith("fanduel,"))
        self.assertLessEqual(len(params["bookmakers"].split(",")), 10)       # 10 books: one credit per market

    def test_unsupported_league(self):
        self.assertIsNone(parlay.fetch_events("k", "tennis_atp_paris"))


class ScanPath(unittest.TestCase):
    def test_parlay_scan_matches_ids_and_labels_the_source(self):
        game = {"id": "oddsapi1", "commence_time": "2099-01-01T00:00:00Z", "home_team": "Charlotte Hornets", "away_team": "Brooklyn Nets"}
        with mock.patch.object(app, "PARLAY_KEY", "k"), mock.patch.object(app, "DEMO", False), \
                mock.patch.object(parlay, "get", return_value=[event()]), \
                mock.patch.object(app, "api_get", return_value=[game]):
            res = app.run_scan("fanduel", ["basketball_nba", "tennis_atp_paris"], False, 1, "parlayapi")
        self.assertEqual(res["source"], "parlayapi")
        self.assertTrue(res["rows"])
        self.assertTrue(all(r["event_id"] == "oddsapi1" and r["odds_source"] == "parlayapi" for r in res["rows"]))
        self.assertIn("not on ParlayAPI", res["errors"][0])

    def test_used_up_credits_say_so(self):
        import urllib.error
        err = urllib.error.HTTPError("u", 429, "Too Many", {}, None)
        with mock.patch("urllib.request.urlopen", side_effect=err):
            with self.assertRaises(parlay.ParlayError) as c:
                parlay.get("k", "/sports")
        self.assertIn("used up", str(c.exception))


if __name__ == "__main__":
    unittest.main()
