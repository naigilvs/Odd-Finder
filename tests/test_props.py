"""Tests for the NBA player props model (props_stats.py), with made-up box scores."""
import random
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import props_stats as P  # noqa: E402

KEYS = P.SPORTS["basketball_nba"]["labels"]


def season(seed=4, n_games=500):
    """Two made-up seasons: each player has a true scoring rate; one team's defense gives up a lot."""
    rng = random.Random(seed)
    teams = ["Alpha", "Bravo", "Charlie", "Delta"]
    roster = {t: [f"{t} Player {i}" for i in range(5)] for t in teams}
    rate = {p: rng.uniform(0.3, 0.9) for t in teams for p in roster[t]}
    leaky = {"Delta": 1.25}
    games = []
    for i in range(n_games):
        h, a = rng.sample(teams, 2)
        players = []
        for team, opp in ((h, a), (a, h)):
            for p in roster[team]:
                mins = max(5.0, rng.gauss(30, 4))
                pts = max(0, round(rng.gauss(mins * rate[p] * leaky.get(opp, 1.0), 4)))
                players.append({"name": p, "team": team, "min": mins, "pts": pts, "reb": rng.randint(0, 10),
                                "ast": rng.randint(0, 8), "3pm": rng.randint(0, 4)})
        P.add_combos("basketball_nba", players)
        games.append({"date": f"2026-{1 + i // 250:02d}-{1 + (i % 250) // 9:02d}T{i % 9:02d}:00Z",
                      "season": 2026 if i < n_games // 2 else 2027, "home": h, "away": a, "players": players})
    return games, rate


class Model(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.games, cls.rate = season()
        cls.m = P.PropModel(KEYS, half_life=10, opp_weight=1.0)
        for g in cls.games:
            cls.m.play(g)

    def test_better_scorers_are_expected_to_score_more(self):
        players = [p for p in self.m.players if p.startswith("Alpha")]
        best = max(players, key=lambda p: self.rate[p])
        worst = min(players, key=lambda p: self.rate[p])
        self.assertGreater(self.m.expect(best, "Bravo", "pts"), self.m.expect(worst, "Bravo", "pts"))

    def test_leaky_defense_raises_the_expectation(self):
        p = "Alpha Player 0"
        self.assertGreater(self.m.expect(p, "Delta", "pts"), self.m.expect(p, "Bravo", "pts"))

    def test_needs_enough_games(self):
        fresh = P.PropModel(KEYS)
        fresh.play(self.games[0])
        self.assertIsNone(fresh.expect(self.games[0]["players"][0]["name"], "Bravo", "pts"))

    def test_chance_of_going_over(self):
        zs = sorted(P.z_of(mu, a) for _, st, mu, a, _, _ in self.m.log if st == "pts")
        self.assertGreater(P.prob_over(20, 15.5, zs), P.prob_over(20, 25.5, zs))
        self.assertAlmostEqual(P.prob_over(20, 19.99, zs) + (1 - P.prob_over(20, 19.99, zs)), 1)
        self.assertIsNone(P.prob_over(20, 15.5, []))


def tired_season(seed=5, n_games=900):
    """Made-up games where a team on a back-to-back scores 25% less."""
    rng = random.Random(seed)
    teams = ["Alpha", "Bravo", "Charlie", "Delta"]
    roster = {t: [f"{t} Player {i}" for i in range(5)] for t in teams}
    last, games, hour = {}, [], 0.0
    for i in range(n_games):
        hour += rng.choice([6, 12, 24])
        h, a = rng.sample(teams, 2)
        players = []
        for team in (h, a):
            tired = 0.75 if hour - last.get(team, -999) < 36 else 1.0
            for p in roster[team]:
                players.append({"name": p, "team": team, "min": 30.0, "pts": max(0, round(rng.gauss(20 * tired, 3))),
                                "reb": rng.randint(0, 10), "ast": rng.randint(0, 8), "3pm": rng.randint(0, 4)})
            last[team] = hour
        date = datetime.fromtimestamp(hour * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
        P.add_combos("basketball_nba", players)
        games.append({"date": date, "season": 2026 if i < n_games // 2 else 2027, "home": h, "away": a, "players": players})
    return games, hour


class Context(unittest.TestCase):
    def test_back_to_back_lowers_the_expectation(self):
        games, hour = tired_season()
        m = P.PropModel(KEYS, half_life=10, opp_weight=0.0, context=True)
        for g in games:
            m.play(g)
        team = games[-1]["home"]
        tired = m.expect(f"{team} Player 0", games[-1]["away"], "pts", team, hour + 12)
        fresh = m.expect(f"{team} Player 0", games[-1]["away"], "pts", team, hour + 72)
        self.assertEqual(m.rest_bucket(team, hour + 12), "back-to-back")
        self.assertIn(m.rest_bucket(team, hour + 72), ("normal", "rested"))
        self.assertLess(tired, fresh * 0.9)

    def test_context_is_kept_only_when_it_helps(self):
        games, _ = tired_season()
        self.assertTrue(P.tune_and_test(games, KEYS, context=True)["context"])
        noise, _ = season(seed=9, n_games=700)                # no rest effect at all
        self.assertFalse(P.tune_and_test(noise, KEYS)["context"])

    def test_roles(self):
        m = P.PropModel(KEYS)
        m.players = {"Big": {"rate": {"reb": 0.3, "ast": 0.05}}, "Guard": {"rate": {"reb": 0.1, "ast": 0.2}},
                     "Wing": {"rate": {"reb": 0.15, "ast": 0.08}}}
        self.assertEqual([m.role(n) for n in ("Big", "Guard", "Wing")], ["big", "ball handler", "wing"])


class Combos(unittest.TestCase):
    def test_combined_stats_are_added_and_judged(self):
        pl = [{"pts": 20.0, "reb": 7.0, "ast": 5.0, "3pm": 2.0}]
        P.add_combos("basketball_nba", pl)
        self.assertEqual((pl[0]["pra"], pl[0]["pr"], pl[0]["pa"], pl[0]["ra"]), (32.0, 27.0, 25.0, 12.0))
        self.assertEqual(P.SPORTS["basketball_nba"]["markets"]["player_points_rebounds_assists"], "pra")
        self.assertTrue(P.handles({"sport_key": "basketball_nba", "market": "player_points_rebounds"}))


class Matchup(unittest.TestCase):
    def test_leaky_defense_ranks_first(self):
        games, _ = season(seed=4, n_games=500)
        live = P.LiveProps("basketball_nba")
        live.refresh_if_stale = lambda: None
        live.state = P.tune_and_test(games, KEYS, context=True)
        live.state["teams_now"] = {"Alpha", "Bravo", "Charlie", "Delta"}
        live.names = {P.name_key(n): n for n in live.state["model"].players}
        m = live.matchup("Alpha Player 0", "player_points", "Delta")
        self.assertEqual((m["rank"], m["teams"]), (1, 4))                    # Delta gives up 25% more points
        self.assertGreater(m["pct"], 0.02)                                    # above the league average
        self.assertIsNone(live.matchup("Alpha Player 0", "player_points", "Nobody"))


class Gate(unittest.TestCase):
    def test_tuned_on_last_season_and_tested_on_this_one(self):
        games, _ = season(seed=9, n_games=700)
        state = P.tune_and_test(games, KEYS)
        self.assertEqual(state["season"], 2027)
        pts = state["report"]["pts"]
        self.assertTrue(pts["usable"])                        # real signal in made-up points: should pass
        self.assertGreater(pts["vs_hit_rate"], 0)
        reb = state["report"]["reb"]
        self.assertLess(reb.get("vs_coin", 0), 0.02)          # rebounds are pure noise here: no real gain

    def test_names_match_across_feeds(self):
        self.assertEqual(P.name_key("Jaren Jackson Jr."), P.name_key("Jaren Jackson"))
        self.assertEqual(P.name_key("Nikola Jokić"), P.name_key("Nikola Jokic"))
        self.assertEqual(P.name_key("Gary Payton II"), "gary payton")


class ReadingBoxScores(unittest.TestCase):
    def test_nhl_points_are_goals_plus_assists_and_goalies_are_skipped(self):
        labels = ["TOI", "G", "A", "S", "SOG"]          # ESPN: S = shots on goal, SOG = shootout goals
        data = {"boxscore": {"players": [{"team": {"displayName": "Oilers"}, "statistics": [
            {"name": "forwards", "labels": labels, "athletes": [
                {"athlete": {"displayName": "Connor McDavid"}, "stats": ["21:30", "1", "2", "5", "1"]},
                {"athlete": {"displayName": "Scratched Guy"}, "stats": ["0:00", "0", "0", "0", "0"]}]},
            {"name": "goalies", "labels": ["GA", "SA", "TOI"], "athletes": [
                {"athlete": {"displayName": "A Goalie"}, "stats": ["2", "30", "60:00"]}]}]}]}}
        players = P.parse_nhl(data)
        self.assertEqual(len(players), 1)
        p = players[0]
        self.assertEqual((p["name"], p["pts"], p["sog"]), ("Connor McDavid", 3.0, 5.0))
        self.assertAlmostEqual(p["min"], 21.5)

    def test_nba_keeps_position_and_starter(self):
        labels = ["MIN", "PTS", "REB", "AST", "3PT"]
        data = {"boxscore": {"players": [{"team": {"displayName": "Hornets"}, "statistics": [{"labels": labels, "athletes": [
            {"athlete": {"displayName": "Coby White", "position": {"abbreviation": "G"}}, "starter": True, "stats": ["34", "21", "4", "6", "3-8"]},
            {"athlete": {"displayName": "Bench Guy", "position": {"abbreviation": "F"}}, "starter": False, "stats": ["12", "4", "2", "0", "0-1"]}]}]}]}}
        a, b = P.parse_nba(data)
        self.assertEqual((a["pos"], a["start"], a["min"], a["3pm"]), ("G", True, 34.0, 3.0))
        self.assertEqual((b["pos"], b["start"]), ("F", False))

    def test_nfl_categories_are_combined_per_player(self):
        data = {"boxscore": {"players": [{"team": {"displayName": "Bengals"}, "statistics": [
            {"name": "passing", "labels": ["C/ATT", "YDS"], "athletes": [{"athlete": {"displayName": "Joe Burrow"}, "stats": ["28/40", "300"]}]},
            {"name": "rushing", "labels": ["CAR", "YDS"], "athletes": [
                {"athlete": {"displayName": "Joe Burrow"}, "stats": ["3", "12"]},
                {"athlete": {"displayName": "Chase Brown"}, "stats": ["15", "70"]}]},
            {"name": "receiving", "labels": ["REC", "YDS"], "athletes": [{"athlete": {"displayName": "Chase Brown"}, "stats": ["4", "31"]}]}]}]}}
        by = {p["name"]: p for p in P.parse_nfl(data)}
        self.assertEqual((by["Joe Burrow"]["passyds"], by["Joe Burrow"]["rushyds"], by["Joe Burrow"]["rec"]), (300.0, 12.0, 0.0))
        self.assertEqual((by["Chase Brown"]["rushyds"], by["Chase Brown"]["rec"], by["Chase Brown"]["recyds"]), (70.0, 4.0, 31.0))

    def test_which_props_each_sport_covers(self):
        self.assertTrue(P.handles({"sport_key": "icehockey_nhl", "market": "player_shots_on_goal"}))
        self.assertTrue(P.handles({"sport_key": "americanfootball_nfl", "market": "player_receptions"}))
        self.assertFalse(P.handles({"sport_key": "baseball_mlb", "market": "pitcher_strikeouts"}))


if __name__ == "__main__":
    unittest.main()
