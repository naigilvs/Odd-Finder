# Odd Finder

Scans every bet a sportsbook (FanDuel for now) offers, estimates each one's real chance of winning, and ranks them by **expected value**: how much the odds pay relative to that chance.

## How it works

1. It pulls FanDuel's current odds, plus the odds for the same games from about 9 other books (Pinnacle, DraftKings, BetMGM, Caesars and others), from [The Odds API](https://the-odds-api.com).
2. For every FanDuel line it finds the same line at the other books, removes each book's built-in margin (the vig), and averages the results into an **estimated win probability**. Low-margin books like Pinnacle count more.
3. **Expected value = estimated win % × decimal odds − 1.** Bets are listed with the highest EV at the top.

Bet types: moneyline, point spread, totals (over/under) and, if you turn them on, player props (NBA, NFL, MLB, NHL, college football and basketball). Games that have already started are skipped.

## Setup

1. Get a free API key at https://the-odds-api.com. The free plan includes 500 credits a month.
2. Copy `config.example.json` to `config.json` and paste your key into it, or set the `ODDS_API_KEY` environment variable.
3. Start the app:

   ```bash
   python3 app.py
   ```

4. Open http://localhost:8765, choose your sportsbook, pick a sport tab and press **Scan**.

To try it without a key, run `python3 app.py --demo`. It uses made-up teams and odds.

## API credit costs

- Each sport scanned costs 3 credits (moneyline, spread and totals). Results are cached for 5 minutes, so repeat scans in that window are free.
- Player props cost up to about 4 credits per game, for at most 8 games per sport per scan.
- The number of credits left is shown next to the Scan button.

## Chat

A chat button (💬 Ask, bottom right; also **Chat** in the ☰ menu and **Ask about this bet** in each bet's pop-up) opens a chatbot. It isn't an AI: it recognizes a set of question types and answers only from the bot's own numbers, so it never makes up a stat. Examples:

- **Check a bet:** `Jokic over 11.5 rebounds -120`, `Knicks -4.5`, `Lakers ML +130`, `Chiefs Bills over 45.5`. It finds the next game and gives the chance of success, value at your odds (or FanDuel's), fair odds, confidence, reasons and risks, recent form against the line, injury news and a suggested stake. Each answer says what it's based on: **Full check** (your scan, or free market odds from TheRundown for moneylines, spreads and totals), **Stats only** (no market price, e.g. a prop that hasn't been scanned: rougher), or that it can't judge.
- **Parlays:** `parlay with Okongwu over 5.5 rebounds, Nuggets moneyline, Giannis over 25 pts, LeBron 15+ points` (commas, "and", or just one after another). Each leg gets its own check, then the whole parlay: the chance all legs hit, the combined odds (when every leg has odds: give them like "-110", or FanDuel's are used when scanned), Yes/No on the price, the weakest leg, a same-game warning and a small suggested stake. "15+", "15 or more" and "at least 15" mean over 14.5.
- **Compare:** `Knicks -4.5 or Knicks Celtics over 224.5`. **Picks:** `what should I bet on tonight` (one top pick plus options), `best NBA picks`, `safest bets tonight` / `any locks` (most likely to win, with Poor price warnings), `picks where both agree`, `closest to fair price`, `best bets here` (the list on screen), then `show more`. If your scan is missing or over 45 minutes old, the chat fetches fresh main-line odds itself (free, TheRundown); player props still need a scan. When nothing has value it says why and shows the most likely bets instead, and asking the same thing again shows something different.
- **Players and teams:** `Jalen Brunson`, `McDavid last 10 shots`, `is Embiid playing`.
- **Past stats** (from the saved games, last season and this one, no credits): `LeBron stats` (per-game averages by season, highs, last 5 games), `Jokic last 10 games` (a game log with each game's stats), `LeBron vs Celtics`, `how many points did LeBron score last night`, `Jokic best rebounding games`, `Lakers record` (by season, home and away, scoring, streak, last 10), `Arsenal vs Chelsea history`. Player stats: NBA points, rebounds, assists, 3-pointers and minutes; NHL points, shots on goal and time on ice; NFL passing, rushing and receiving yards and receptions. Team results: NBA, NHL, NFL, MLB and the top soccer leagues. The AI gets the same stats, so it can discuss them. **You:** `how am I doing`, `bankroll`, `my picks`, `how much should I bet`. **The bot:** `is the bot working`. **Terms:** `what's a push`, `what is Kelly`.

It follows a conversation about the last bet: after `Jokic over 11.5 rebounds -120` you can ask `what about the under`, `and at -105`, `what if the line was 12.5`, `his assists`, `is he playing`, `last 10`, `why`, `how much should I bet`, `save it` (adds it to My picks), `best bets in this game`, or `compare that with Murray over 20.5 points`; after `Knicks -4.5`, `the other side` means the opponent +4.5. Best bets can be narrowed to a league, a game or a player (`best bet in the Knicks game`, `best bet for LeBron James`); bet checks start with a plain **Yes / Lean yes / Not really / No** based on the chance of success (Yes at 65% or more, Lean yes at 55%, Not really near a coin flip, No under 45%; No if the player is listed out), with a note when the price is good or low for that chance (`should I bet the Knicks`, `would you take Knicks -4.5`). Parlays are still rated on their price, since every parlay is unlikely to hit. It also answers `who plays tonight`, `when do the Lakers play`, `did the Lakers win`, `who will win Knicks vs Heat`, betting advice (`any tips`, `are parlays worth it`, `how does the bot work`, `I keep losing`) and small talk. With **✨ AI on** (the switch in the chat header, on by default when a Gemini key is set), most replies also get a short **AI take** a few seconds later: the chatbot answers first with its exact numbers, then Gemini adds the takeaway in plain words, agreeing with those numbers. Simple replies (thanks, show more, save it, terms, advice) skip it to save your daily AI answers, and each take shows how many are left today. For questions the chatbot doesn't understand, it asks the AI directly: with a Google AI Studio key in `config.json` (`"gemini_key"`), the question goes to Gemini (3.5 Flash-Lite, about 5 seconds; 3.1 Flash-Lite when that one's limit is reached) together with a short fact sheet of the bot's own numbers (the bet being discussed, the best and likeliest bets in your scans, and for any player or team named: next game, injuries, recent form, last result; your record and bankroll only when the question is about you). The AI is told to use only those numbers, say when it doesn't know, and not promise wins, and its answers are labeled **AI answer**. Limits: Google's free key allows 3.5 Flash-Lite 50 questions a day and 3.1 Flash-Lite 5 (15 a minute each; see AI Studio → rate limits), so the bot caps itself at 10 a minute and 55 a day; daily limits reset at midnight Pacific time. Only questions the chatbot can't answer count. With a free key, Google may use what's sent to improve its products. Without a key, the chat says it didn't understand and suggests the closest things it can do. The conversation is kept in your browser, even after closing the site, until you start a new chat with **✎** (next to full screen). Players and teams are recognized from the saved box scores and results (short names, nicknames and typos are fine; it asks when a last name fits several players). It doesn't search the internet. Questions it doesn't understand are saved on this computer in `data/chat_unknown.json` so new question types can be added.

## Automatic scans

While the bot is running (and a TheRundown key is set), it scans your chosen leagues on its own every 3 hours with the free odds: moneylines, spreads and totals, no credits. Each automatic scan is saved like your own (the page picks it up within 5 minutes) and its bets are logged to Bot results with the same chance and confidence the page would give them. It pauses from 2 to 8 a.m. and skips a round if fewer than 3,000 of TheRundown's free daily points are left. The line under the Scan button shows the status; **Change** turns it on or off, sets 2, 3, 4 or 6 hours, and can switch to the leagues you've ticked. Settings are kept in `data/autoscan.json`. Player props aren't scanned automatically (they cost credits).

## Free main lines from TheRundown (no credits)

With a free TheRundown key in `config.json` (`"therundown_key": "..."`; sign up at therundown.io), an **Odds from** menu appears next to Scan. **TheRundown (free)** loads full-game moneylines, spreads and totals without using any Odds API credits: its free plan allows 20,000 "data points" a day (about 20 per game; the number left shows under the Scan button) and resets at midnight UTC. The Scan button shows about how many free points a scan will use and how many are left today (about 20 per game loaded: NBA, NHL and NFL a few hundred to about 700 each; college basketball about 6,000, since it has 100+ games a day), and asks first when a scan would use more than half of what's left. A league that fails to load keeps its last odds. Each game is matched to The Odds API's game list (a free call), so ids, team names, logos, saved picks and the results tracker stay the same whichever source you use.

Limits of the free plan: FanDuel is compared with only **DraftKings and BetMGM** (no Pinnacle), odds can be up to 5 minutes old, and there are no player props or alternate lines. So value and confidence are rougher than with The Odds API, and the **Books needed** filter drops to 2 when the free source is chosen. FanDuel's lines sometimes appear on TheRundown only close to game day. If **Player props** is ticked, props still come from The Odds API and use credits; **More bets** always uses The Odds API. Leagues TheRundown doesn't cover for free (e.g. tennis) say so in the scan message. Choose **The Odds API (uses credits)** for the sharper comparison.

## Smart: every odds source, cheapest first

**Odds from → Smart: cheapest first** (the default when a free source is set up) uses all the odds sources together to spend as few credits as possible:

- **Main lines**, league by league: ParlayAPI (about 10 books, 3 of its monthly credits) while it has more than 150 credits left, otherwise TheRundown (free daily points), otherwise The Odds API. If one fails, the next is tried.
- **Player props**, game by game: ParlayAPI first. The Odds API is asked only for the bet types where ParlayAPI had no FanDuel price (its FanDuel props fill in as the game gets close), so a game it covers fully uses no Odds API credits.
- **Props scanned in the last hour are reused**, not paid for again, when you scan the same leagues.
- **More bets** works the same way: ParlayAPI first for each game, The Odds API for the rest.

The status line after a scan says which sources were used. Each bet remembers where its odds came from (shown on All props and in Bot results' **By odds source** table).

## Main lines from ParlayAPI (free credits)

With a free ParlayAPI key in `config.json` (`"parlay_key": "..."`; sign up at parlay-api.com, no card), **ParlayAPI (free credits)** appears in the **Odds from** menu. Its free plan has 1,000 credits a month. A scan loads one league's moneylines, spreads and totals for every game, comparing FanDuel with about 9 other sportsbooks (DraftKings, BetMGM, Caesars, BetRivers, Bovada, Fanatics, Hard Rock, bet365 and Novig, a no-margin exchange that counts a bit more), for **3 credits a league**. So that's about 330 league scans a month, with far more books than TheRundown's 2, but no Pinnacle. The credits left this month show under the Scan button. Games are matched to The Odds API's game list (free), so ids, names, saved picks and results stay the same. It covers the NBA, NHL, NFL, MLB, college football and basketball, MLS, the Champions League and the big European soccer leagues.

Its FanDuel player props are often missing (on Nov 28 it had one FanDuel prop for a game where The Odds API had ten players' points), so if **Player props** is ticked, props still come from The Odds API and use its credits. Automatic scans and the chat's own odds checks still use TheRundown.

## Adding another sportsbook later

Add it to `TARGET_BOOKS` in `app.py`, using The Odds API's bookmaker key, for example `"draftkings": "DraftKings"`.

## Limits

- The estimate comes from the betting market. It's not a guarantee. A positive EV only pays off on average over many bets.
- Odds move fast. Check the line in the FanDuel app before you bet.
- Futures and outrights (for example "who wins the championship") are not included.

## Team logos and player photos

Logos and photos come from [TheSportsDB](https://www.thesportsdb.com), a free, community-run sports database. Each name is looked up once, about one every 2.5 seconds because of the free plan's limits, and saved in `images.json`. The first scan of a new league fills its pictures in over a minute or so; after that they load instantly. Names it can't find show initials instead.

Team logos are trademarks of their teams and leagues. They're fine to show in a personal tool like this, but get permission before using them on a public or paid site.

## Stats second opinion

Next to the market's win chance, each moneyline, spread and total in the NFL, NBA, NHL and MLB also gets a **stats win chance** worked out from past games (`stats.py`):

- **Past results:** final scores for last season and this season come from ESPN's public scoreboard feeds, which are free and need no key. They're saved in `data/`, so only new games are downloaded. The very first start takes a minute or two to fill it.
- **Moneyline:** each team has a strength rating (Elo) that rises with wins and falls with losses, adjusted for opponent strength, margin and home advantage.
- **Spread:** the rating gap gives an expected winning margin, and the typical spread of real results around it gives the chance of covering.
- **Totals:** each team's points scored and allowed give an expected game total.
- **Tuning and testing:** settings are tuned on last season and tested on this season, so the accuracy check is honest. See **How accurate are the stats?** on the page. A league or bet type that tests poorly isn't given a stats number.

Bets get a **Market + stats agree** badge when both opinions say the chance of winning is higher than FanDuel's price implies. The stats don't know about injuries or news, so treat them as a check on the market rather than a replacement. Player props, soccer and college sports aren't covered by the stats yet.

### Soccer

The EPL, La Liga, Serie A, Bundesliga and Ligue 1 get a stats opinion from a **goals model** instead of team ratings, because draws are common: each team has an attack and a defense strength (updated after every match), expected goals = league average × attack × the opponent's defense, and the chance of every score follows from that (with a small draw boost tuned on last season). It covers win/draw/loss, goal spreads and totals, but not quarter-goal lines (−0.25, +0.75).

Tested on this season's matches against simple base rates, results were predicted 3–14% better in every league and over/under 2.5 goals 1–5% better, so all five are used. Samples are still small (76–115 matches per league). The Champions League has too few matches per team to test (22), so it stays on the market opinion. Domestic league results are graded automatically; Champions League results and quarter-goal lines aren't (extra time and split results), so you mark those. Soccer player props stay market-only.

### Player props (NBA, NHL, NFL)

Player props also get a stats opinion where it has proven itself (`props_stats.py`):

- **Expected stat** = expected playing time (minutes in the NBA, ice time in the NHL, one game in the NFL) × the player's rate per unit of playing time (recent games weighted more) × how much of that stat the opponent allows compared with an average team.
- **Chance of going over** comes from how far real results landed from the prediction in past games.
- **Data:** each game's box score from ESPN's free game summaries, saved in `data/` and downloaded once.
- **NBA game context:** the NBA model also adjusts for rest (back-to-back, 3 games in 4 nights, normal, 3+ days off) and for how the opponent defends the player's role (big man, ball handler or wing, judged from his own rebound and assist rates). Each effect is learned from how real results differed from the prediction in that situation, and pulled toward "no effect" until there's plenty of evidence. It's only used if it predicts last season better than the model without it, rechecked every update: on this season's test it made points, rebounds and assists a little more accurate (against the player's recent hit rate: points +3.0% → +3.1%, rebounds +3.0% → +3.1%, assists +2.8% → +3.0%). It didn't help the NHL or NFL, so they don't use it. A back-to-back shows up in the bet's reasons.
- **Honest gate:** tuned on last season, tested on this season at lines a sportsbook would offer (the player's recent average). A stat is only used if it beats both a coin flip and the player's recent hit rate. The test reruns every time the model updates. Current results:

| League | Used | Not used |
|---|---|---|
| NBA | points (+3.1%), rebounds (+3.1%), assists (+3.0%), pts + reb + ast (+2.7%), pts + reb (+2.6%), pts + ast (+3.5%), reb + ast (+3.4%) | 3-pointers |
| NHL | points (+3.7%), shots on goal (+3.2%) | |
| NFL | rushing yards (+3.1%), receiving yards (+2.3%), receptions (+2.5%) | passing yards |

## Injury report

For the NBA, NHL and NFL the page checks ESPN's free injury report (refreshed at most every 20 minutes; ESPN has none for soccer). A player prop whose player is listed gets a warning tag on its row (red for **Out**, injured reserve or suspended; amber for **Doubtful**, **Questionable** or **Day-To-Day**) and lower confidence: Out drops it to Low, Doubtful or Questionable lowers it a step or two. The bet's pop-up shows the player's status and ESPN's note, and game bets (moneyline, spread, total) list both teams' injured players. Injury news is a warning only: it isn't part of the chance of success, because it hasn't been tested against past results. NHL starting goalies aren't on the report.

The bot results tracker also keeps each bet's **starting price** (the odds when the bot first saw it) next to the latest one, so line movement and closing prices can be measured once a few weeks of data have built up.

## All props

**All props** in the menu shows every player prop you've scanned (from Find bets and More bets) on one page: one row per player, stat and line, with **both sides** side by side (price, chance of success, value; the best-value side is outlined, the likelier side is marked). Each row also has hit rates like BettingPros' prop pages: how often the player went over the line in his **last 5, 10 and 15 games, this season and against tonight's opponent** (green 60%+, red 40% or less), the average, and bars for his last 15 games with the line across them. A sidebar filters by league, game and stat (each with how many props it has; on a phone they become rows of buttons), plus a search box and **Value bets only**; buttons above the props sort by game time, best value, likeliest, last-15 hit rate or name. It opens as **cards** (photo, stat, big line number, both prices, the bot's side in green for Over or red for Under, chance, value and last-15 hit rate) or a **list**; the choice is remembered. Click a side for its full details: the key numbers and (for player props) the hit rates come first, with the price comparison, other lines and the numbers behind it folded underneath. The details of any player prop link to the player's prop page.

Each side has a ☆ to save it to **My picks** (on cards, the ☆ saves the bot's side). Click a player (card or name) for his **prop page**, which also shows his **position, whether he's been starting** (e.g. "starter, all of his last 15" or "came off the bench last game") and **his minutes** (last 15, last 5 and last game; NBA and NHL, since NFL box scores don't record playing time), plus each game's minutes and starter/bench in the game log: tabs for each of his scanned props (with both prices), key numbers (line, bot's side, chance, value, confidence, last-15 hit rate), both sides to click for full details, a **line picker** (− / + to see how often any other line, like an alt line, would have hit in each range), a **matchup** box (where tonight's opponent ranks in that stat allowed, e.g. "8th most points allowed of 30 teams, +6% vs league average", and for the NBA how players in his role have done against them compared with expectations), a large **prop analysis** chart of his games with the line across it (L5, L10, L15, this season or against tonight's opponent; green bars are games where the bot's side would have won), notes (injury, what the stats expect, back-to-back or rest, his role, best value vs likelier side, home/away and opponent averages, where the odds came from) and a game log. Hit rates, positions, starts and minutes come from the saved box scores, so they're free (this season's games saved before positions were kept are downloaded again once, in the background). The chat's recent-form answers include the last 15 games and this season too.

**Team pages.** Click a team's name (in a bet's details or on a player's prop page) for its **past games and results**: this season's record, home and away records, last 10, points scored and allowed, the current streak, a chart of how much it won or lost by (or each game's total) over the last 5, 10 or 20 games, this season or against tonight's opponent, head-to-head results, last season, and a game log with each score. Opened from a game bet (moneyline, spread or total), it also shows **how often that bet would have hit** in each range, and the game log marks each game Hit or Miss. Tabs switch between the two teams, and any past opponent in the log opens its own page. A game bet's details also show both teams' last 5 results. It uses the same free saved results the stats learn from (NBA, NHL, NFL, MLB and the soccer leagues the stats cover).

## Search

The search box above the bet list finds specific bets: type any words from the bet, like `LeBron points`, `Knicks`, `over 224.5` or `Jokic reb` (accents and case don't matter; pts, reb, ast and ml are understood). While searching, both sides of each bet are shown.

## Best value / Most likely to win

Find bets and More bets show **one side per bet** (not both the Over and the Under), chosen by the tab above the list:

- **Best value** (default): the side that's the better deal at FanDuel's price, sorted by value.
- **Most likely to win:** the side the bot gives the higher chance of success, sorted by chance. Bets whose price pays less than their chance is worth get a **⚠ Poor price** tag: likely to win, but losing money over many bets.

The **Only when best value and most likely agree** filter keeps only bets where both tabs choose the same side. Each bet's pop-up lists the **other side** (tap to open it), and both sides are still tracked in Bot results, which has a matching **Pick and favorite agree** option. More bets also has **More player props**: NBA points + rebounds + assists, points + rebounds, points + assists, rebounds + assists, blocks, steals, blocks + steals and turnovers; NHL goals, assists, goalie saves, blocked shots and power-play points; NFL passing TDs, completions, attempts, interceptions, rush attempts and rush + receiving yards; MLB RBIs, runs, hits + runs + RBIs, pitcher outs and hits allowed. The NBA combos also get a stats opinion (they pass the same honest test as points, rebounds and assists). And **Milestone player lines (15+, 20+…)**: FanDuel's alternate prop lines like LeBron 15+ points, for the games you pick (credits, like other props). In More bets, **One pick per bet** keeps the best line and one side of each bet.

## No qualifying picks
When none of the bets scanned in the current tab has positive value with at least medium confidence, Find bets says **No qualifying picks right now** above the list. The list still shows everything, best value first; sitting out is a fine choice.

## More bets

The **More bets** switch at the top opens a separate section for alternate lines, team totals, halves/quarters/periods, over/under player props and yes/no props (anytime touchdown, double-double, home run…). Nothing there uses credits until you ask:

1. Pick a league. Its list of upcoming games loads for free.
2. Tick the games (up to 10) and the bet types you want. The Scan button shows the most credits it can use: about 1 per bet type per game.
3. Filter the results by league, game, player or team, bet type and confidence. Click any bet for the full explanation.

Results are saved in your browser until the games start. Alternate lines and team totals also get a stats opinion. Yes/no props where books only offer "Yes" can't have their margin removed exactly, so the bot estimates it (about 10%) and marks them Low confidence.

## Files

- `app.py`: the server: downloads odds, values every bet, and serves the page.
- `stats.py`: the stats second opinion from past results.
- `injuries.py`: ESPN's injury report for the NBA, NHL and NFL.
- `rundown.py`: free main-line odds from TheRundown.
- `chatbot.py`, `static/chat.js`: the chat.
- `static/index.html`, `static/app.css`, `static/app.js`: the page's layout, styling and behavior.
- `static/calc.js`: the page's calculations (chance of success, confidence, best line per bet).
- `tests/`: automated tests.

## Tests

Run every test with one command. It needs no internet or API key; the page tests need Node.js.

```bash
./run_tests.sh
```

They check the valuation math (margin removal, value, matching lines across books, yes/no margins), bet labels, the stats model, the page's calculations, and the More bets safety checks.

## Saved scans

Your last scan of each league, and your More bets scans, are saved by the bot in `data/scans.json`. They're still there after you restart the bot or the browser, so you don't have to scan again (and spend credits) to see them. Rescanning a league replaces its saved bets; games that have started are dropped automatically. Scans aren't backed up: they're temporary copies of the odds.

## Menu, My picks and Bot results

The **☰** button at the top left opens the menu: **Find bets** (main lines and more bets), **My picks**, **My wagers** and **Bot results**.

### My picks
Click the ☆ next to any bet, or **Save pick** in its details (you can add a stake). My picks has two tabs: **Unsettled** (waiting for a result) and **Settled** (won, lost or push).

- **Automatic results:** moneylines, spreads, totals and team totals (including alternate lines) in the NFL, NBA, NHL and MLB are checked after the game from the same free ESPN scores the stats use. Opening the page or pressing **Check results** looks for new ones and uses no credits.
- **NBA, NHL and NFL player props** (points, rebounds, assists, 3-pointers, shots on goal, yards, receptions) are also checked automatically, from the player's real stats in the box score. If an NBA or NHL player didn't play, the bet is a push (sportsbooks void it). NFL box scores only list players who recorded a stat, so if an NFL player isn't listed you mark that one yourself.
- **Marking results yourself:** other player props, quarter/half/period bets and other sports get Won / Lost / Push buttons once the game has started. **Undo** puts a pick back to unsettled.
- **Summary:** your record, how often your picks won compared with the bot's expected chance, the profit if you'd bet $100 on each, your real profit where you entered a stake, and a breakdown by confidence.

### My wagers
A log of the bets you actually placed. For each one, enter the date, an optional note (e.g. "Lakers -3.5"), the amount you wagered, and whether it won (plus how much you won, not counting your stake), lost, pushed, or is still **pending** (set the result later with **Set result**). Every wager can be changed later with **Edit**. While you type what you bet on (e.g. `lebron over 24.5` or `Knicks -4.5`), matching bets from your scans appear underneath: click one (or press Enter for the first) to fill it in with its odds, and it's saved to My picks too so its result is checked automatically. Parlay legs work the same way. Or choose a saved pick from **My picks** (it fills in the name, game date, any stake you saved, the result if it's already graded, and the amount won from its odds) or type your own. Pending bets are kept out of your profit and record and shown as money at stake. For a **parlay** (one bet on several legs), click **Make this a parlay**: add 2 to 15 legs with **+ Add leg**, each chosen from My picks or typed in. When every leg comes from My picks, the page shows the combined odds (the legs' odds multiplied, e.g. three -110 legs pay about +596) and works out the amount won; once every leg is graded it fills in the result (any lost leg loses the parlay; a pushed leg drops out of the odds). The parlay counts as one wager, listed with its legs underneath. Use **+ Add another wager** to log several at once (if any row has a mistake, none are saved and the message says which row). The page shows your net profit or loss, total won, total lost, win rate and record, total wagered, return on money wagered, average bet, biggest win, biggest loss, current streak and money at stake on pending bets, for the last 7 days, last 30 days, this month or all time. Entries are saved in `data/wagers.json` and backed up to iCloud Drive and GitHub with your picks.

#### Bankroll
At the top of My wagers, **Set up bankroll** asks for the money you've set aside for betting. The page then shows your **balance** the way a sportsbook does: placing a bet takes its stake out right away (while it is pending), a win adds the amount won (the full payout, stake included, as FanDuel shows it), a push puts back the stake, and a loss keeps it. It also shows how much is on current bets, your **profit** in dollars (settled bets only), and a chart of your balance after each day with a wager. Below the summary, tabs split your wagers into **Current** (pending), **Won**, **Lost**, **Pushed** (when there are any) and **All**, each with a count; the page remembers the last tab, and a new wager switches to the tab it belongs in. Every bet's pop-up shows a **suggested stake**: quarter Kelly by default (Kelly sizes a bet by its edge: (chance x decimal odds - 1) / (decimal odds - 1)), halved again for low-confidence bets, and never more than 2% of your balance. A bet with no edge gets $0. Optional limits (maximum stake, daily loss limit, and a cap on money waiting on pending bets) show a warning when you add a wager that goes past them; they never stop you. **+ Add money** and **− Withdraw** record deposits and withdrawals (amount, date, optional note; each can be deleted): they change your balance and chart but not your profit. **✎ Edit balance** sets the balance to what your sportsbook shows: it saves the difference as a correction in the same list (delete it to undo), which changes the balance but not your profit. Settings are saved in `data/bankroll.json` and backed up with your wagers. No bet is a sure thing: the suggestions only size bets so a losing streak can't wipe out the bankroll.

### Bot results
Every moneyline, spread, total and team total the bot shows for the NFL, NBA, NHL and MLB, and every NBA, NHL and NFL player prop it can check, is logged automatically when you scan (once per bet; a rescan updates it to the latest price) and checked after the game. Both sides of every bet are logged (Over and Under, both teams), but by default the page counts only **the bot's side** of each bet: the side with the better value, the one ranked higher in Find bets (one pick per bet, even if the line moved between scans). The **Show results for** menu has: **Bot's pick** (the better-value side, the default), **Bot's favorite** (the side it thinks is most likely to win), **Value bets only**, and **Both sides of every bet** (where the win rate sits near 50% by design, since one side always wins). A **Beat the closing price?** table shows closing line value (CLV): the price when the bot first saw a bet, measured against the market's fair price just before the start (+2% means the bet was priced 2% better than the market finally said it was worth). Beating the close is the best early sign of real value, showing in a few hundred bets where wins and losses take thousands. Closing prices come from free TheRundown checks every 5 minutes for tracked moneylines, spreads and totals starting within 15 minutes (while the bot is running, if a TheRundown key is set), or from your own scans within an hour of the start; bets first seen less than an hour before the close are left out. Profit cards and the CLV table also say whether a result is **more than luck** or **too early to tell**, with a likely range (about 95%). A **By odds source** table splits results into bets priced from the free odds (2 books) and from The Odds API (about 10 books). A **Which side won?** table compares, in finished bets where one side won and the other lost, how often the bot's side, the higher chance of success, the market's side, the stats' side and the sportsbook favorite chose the winner, and $100 on each choice. The page shows:

- how often finished bets won compared with what the bot expected
- the profit if you'd bet $100 on every **good-value** bet, on every **market + stats agree** bet, and on every bet for comparison
- **When the bot said…**: whether bets the bot gave 50–60% actually won about 55% of the time, and so on
- results by confidence, league and bet type, and the most recent results
- a **Games from** filter (last 7 days, last 30 days, this season, all time) and **Clear history**
- the stats model's own accuracy report

The history is kept (about 1–3 MB a year) in `data/track.json`; saved picks are in `data/picks.json`. Both stay on your computer and off GitHub, and demo mode uses separate files.

## Backups

Your saved picks and the bot's track record are backed up to **iCloud Drive** automatically, a few minutes after anything changes, in a folder called **Odd Finder backups**. Only the latest copy is kept there, so it stays tiny; the GitHub backup below keeps every older version.

If `data/picks.json` or `data/track.json` is missing when the bot starts (for example, the `data` folder was deleted), it's restored from the latest backup automatically and Terminal says so. Your API key (`config.json`) is never backed up. The menu shows when the last backup happened.

To use a different folder, such as Dropbox or Google Drive, add it to `config.json`:

```
"backup_folder": "~/Dropbox/Odd Finder backups"
```

### GitHub backup (optional)

Picks and results can also be saved to a **private** GitHub repo, which keeps every version. Create an empty private repo and add its link to `config.json`:

```
"github_backup": "https://github.com/your-name/your-private-repo.git"
```

Once an hour (and when the bot starts), if anything changed, the bot commits and pushes `picks.json` and `track.json` there. If those files are missing on start, they're restored from iCloud Drive first, then from GitHub. Never use a public repo for this: anyone could see your bets.

Demo mode doesn't make backups.
