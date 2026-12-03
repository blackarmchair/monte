# Scouting: reading your league-mates from everything they do on Sleeper

Written 2026-12-03.

**Status (2026-12-03):** Phase 0 and Phase 1 are built on both apps: the crawler and its caches
(`packages/core/src/scout/`), the daily market archive, the six price-free reads, and the Scouting
tab on Team (your own team included). Not yet built from those phases: the whole-league background
crawl (a manager is read when their tab is opened), a Scouting section in Settings, and the lineup
neglect part of the activity read. `scripts/scout-probe.mts` prints a manager's dossier from live data.

**Phase 2 (2026-12-03):** built on both apps. Scouting feeds `demandModel` (`scout/lean.ts`), so
Build's verdict, "How they see it" and every idea price the person; Build has "How to pitch it";
a player of yours lists who pays most for him; the open league is scanned in the background
(Settings, Scout the league: on by default on desktop, off on the phone, where only your trade
partner is read). Not built: per-partner Market influence (that is Phase 5's fitted lean) and the
acceptance read as three levels.

**Phase 3 (2026-12-03):** built. The radar (`scout/radar.ts`) puts league-mates' moves in other
leagues into This week on both apps: a buyer for a player you hold, a seller of one they hold here,
and free agents several of them just picked up. Radar alerts are desktop-only and opt-in (Settings),
checked hourly. A player's page shows his recent real trades ("Around the market").

**Correction to the data table below:** past prices ARE available. FantasyCalc's
`/trades/implied/<fantasycalc player id>` returns `historicalValues`, his value on every day of the
current year, and `impliedValues`, up to 1,000 real trades with him in them. (`/trades?playerId=`
does not filter by player; it is only the latest 50 trades of any kind.) So Phase 5's price-based
reads can be built now for this season's trades, without waiting for Monte's own archive; the
archive still matters for earlier seasons and as a second source. `marketTrades.ts` parses both.

**Phase 5 (2026-12-03):** built for this year's trades (`scout/prices.ts`). Each dynasty trade is
valued at FantasyCalc's price on the day it was made, in effective value. The Scouting tab gains
"Against the market" (came out ahead / behind, typical edge, distance from the market, what their
guys cost them); the pitch says when a manager wins most trades or trades far from the market; and
the lean for their guys is sized by what they actually paid, within 3–12%. Not built: a fitted
per-partner Market influence (distance from the market is shown and pitched, but it is not the
same thing as agreeing with your sheet, so the slider is left alone), and triggers (trades after a
loss, an injury, near the deadline).

**Phase 6 (2026-12-03):** built. `scout/backtest.ts` hides each manager's last 90 days of dynasty
trades, rebuilds the trade-based reads from what came before, and scores each on the hidden trades
against a baseline that knows nothing about that manager. It runs in the app over every manager
read this session (Settings, Track record, "Scouting, tested") and from
`scripts/scout-backtest.mts`. Standings shows each manager's label and a one-line read of the room.

First result, one 12-team league (227 hidden trades):

| Read | Result | What Monte does with it |
|---|---|---|
| Their guys (traded for in 2+ leagues) | holds: 10% against 4% with another manager's list (2.5×) | prices and pitches on it |
| Their fades | holds: 8% against 4% (1.8×) | prices and pitches on it |
| Pick buyers | holds: gained picks in 64% of hidden trades against 45% | prices and pitches on it |
| They pay up for their guys | too few priced trades (13) to say; the direction so far is against it | the lean for their guys was cut to +4/6% and worded as "a likely buyer", not "expect to overpay"; a per-manager measured premium still replaces it |
| Consolidators | fails: 26% against 27% | shown as history; removed from the pitch, the headline and the labels |
| Who sends the offer | fails to weak: 67% against 63% | shown as history; the advice ("don't wait for one") removed |

Not testable this way: anything read from what they hold today (held on several teams, the
positions, ages and NFL team they collect), since rosters can't be wound back. Those leans stay
small (3–4%) and should be treated as unproven. One league is a small base: the in-app version
re-scores on whichever managers have been read.

**Phase 4 (2026-12-03):** built, except the live draft board. League records now carry each
league's FAAB budget and its finished rookie drafts (a record saved before this is re-read in
place). `scout/habits.ts` reads how a manager bids (every bid, won or lost, as a share of the
budget; throwaway bids counted but left out of the typical bid) and what they take in rookie drafts
(positions against the drafts they were in, and the latest class they drafted). The Scouting tab
shows both; the bid box on a claim says what league-mates usually bid on that position in this
league's dollars. The backtest gained "Big bidders": holds, modestly (62% of hidden bids over the
room's typical bid, against 52%).

Not built: predictions on the live Draft board ("likely gone before your pick"). There is no draft
to test them against in December; the reads they need (positional lean, the class each manager has
already drafted elsewhere) are in the dossier, so this is board work for when rookie drafts open.
The bid guidance uses each manager's habit, not what they have left to spend in this league.

## The idea

Every manager in your league is also a manager in other leagues, and Sleeper publishes what they do
in all of them: trades, waiver bids, rookie picks, rosters. Monte already models what the *average*
manager pays (the market) and nudges it by a team's situation (`demandModel` in `strategy.ts`).
Scouting replaces "the average manager in this situation" with "this person": what they have
actually paid for, proposed, accepted, bid and drafted, across every league they play in.

The advantage is in three places, and the plan is organised around them:

1. **Price.** What this manager pays for this asset, not what the market pays.
2. **Pitch.** Who to send it to, when, and in what shape, so it gets accepted.
3. **Warning.** Knowing what they are about to want before they ask you for it.

## What the data really gives us (checked 2026-12-03)

Checked against the live APIs, on one of the user's leagues:

| Source | What's there | Checked |
|---|---|---|
| Sleeper `/user/{id}/leagues/nfl/{season}` | Any user's leagues, any season, no login | yes (guest mode uses it) |
| Sleeper `/league/{id}/transactions/{week}` | Completed trades with **`creator`** (who proposed), **`consenter_ids`**, **`created` and `status_updated`** (how long the offer sat), **`settings.is_counter`**, FAAB moved in the trade (`waiver_budget`) | yes |
| same | Waiver claims **including the losing ones**, each with `settings.waiver_bid` and a failure note | yes |
| Sleeper league | `previous_league_id` (walk a league back through its seasons), `settings.type` (2 = dynasty) | yes |
| Sleeper drafts | `/league/{id}/drafts`, `/draft/{id}/picks` with `picked_by` | already used by Draft |
| FantasyCalc `/trades?playerId=` | The 50 most recent real trades involving a player, with dates and league shape | yes |
| FantasyCalc / KeepTradeCut **value history** | Nothing found. The history endpoints tried on FantasyCalc return 404; one guess at a KTC player page 404'd too | not available so far |

Three things follow:

- **Proposer and response time are visible.** This is better than expected: we can tell a manager
  who makes offers from one who only answers them, how fast they answer, and whether they counter.
- **Losing waiver bids are visible.** So a manager's whole bidding habit is readable, not just wins.
- **Past prices are not available.** A trade from 14 months ago can't be priced as of that day.
  The plan handles this three ways: (a) Monte starts keeping its own daily market snapshot now, so
  history accrues from the day this ships; (b) anything price-based only uses trades recent enough
  to price (inside the archive, or the last ~45 days at today's values); (c) most signals are
  built so they don't need prices at all (who owns whom, positions, ages at the time, picks against
  players, counts, timing).

Also to correct something said earlier: Monte does **not** currently learn how market-like a league
is. "Market influence" is a slider you set per league (`settings.marketBeta`). Learning it per
manager is new work, in Phase 3.

Not visible, and no plan to get it: offers that were rejected or left to expire, and anyone's
pending claims. Everything here is read from accepted trades and processed claims. That is a real
bias (we see what people said yes to) and the UI says so wherever it matters.

## Principles

- **Public data only, kept on the device.** No logins but your own, nothing uploaded. Same footing
  as guest mode.
- **Every claim shows its evidence.** "Pays up for young WRs" opens the six trades behind it.
  A read with no drill-down doesn't ship.
- **Sample size is part of the read.** Reuse the Usage board's Thin / Fair / Solid dots
  (`sampleOf` in `usageRead.ts`). Under a floor (say 3 events) a signal is not shown at all.
- **It changes numbers only modestly, and says why.** Scouting feeds `demandModel` as more
  `parts`, inside the existing cap, each with its sentence. No black box multiplier.
- **Hide names holds.** Dossiers obey it; other leagues' names never appear when it is on.
- **Prove it.** A backtest (Phase 6) has to show scouting predicts their next trade better than
  the market alone, or the price adjustments come back out.

## Architecture

### Core (`packages/core/src/scout/`)

- `crawl.ts`: for one user, list dynasty leagues for this season and back N seasons (default 2),
  following `previous_league_id`; pull transactions by week, drafts and picks, rosters. A finished
  week never changes, so each league-week is fetched once and cached (the pattern `trackRecord`
  already uses with `host.cacheRead/cacheWrite`). Only the current week of the current season is
  re-read.
- `budget.ts`: a request queue with a ceiling well under Sleeper's limit (about 1,000 calls a
  minute per IP; aim for 5 a second), cancel on league switch, and a per-manager cost estimate. One
  manager with 8 leagues over 3 seasons is roughly 450 calls cold, a handful warm. A whole 12-team
  league cold is 4,000–5,000 calls: about 15 minutes in the background on desktop, once.
- `events.ts`: normalise everything into one event log per manager: `trade` (reusing
  `normaliseTrade`, plus proposer, lag, counter flag, each side's ages and positions *at the time*),
  `claim` (bid, budget left, won or lost, who beat them), `pick` (slot, player, position, pool
  rank), `hold` (a roster snapshot). All signals are pure functions of this log, so they are
  testable from fixtures with no network.
- `signals/*.ts`: one file per signal below, each returning `{ value, sample, evidence[] }`.
- `dossier.ts`: assemble a manager's signals, pick the 3–4 that are both strong and useful, write
  the headline sentence and the archetype.
- `marketArchive.ts`: one slim market snapshot a day (the rows Monte already downloads), kept for
  two years. This is the only way past prices ever become available.

### Service and hosts

- `service.dossier(userId, opts)`, `service.leagueScouting(leagueId)` (all managers, progressive),
  `service.radar(userId)` (new events since last seen).
- Desktop: crawl in the main process on the existing 5-minute timer's idle time; results pushed to
  the renderer as they land, so cards fill in. Phone: crawl only the manager whose page is open
  plus whoever you are building a trade with; the whole league only on request or on Wi-Fi while
  charging. Depth defaults to 1 season back on phone.
- Settings: Scouting on/off, seasons back, "refresh now", cache size and clear.

### Cost control

Order the crawl by usefulness: the manager you are looking at, then your current trade partner,
then the teams Monte's ideas point at, then everyone else. Current season before past seasons.

## The signals

Grouped by what they need. Each one names where the advantage comes from.

### A. No prices needed (ship first)

1. **Their guys.** Players held in a large share of their leagues, weighted by how he got there:
   traded for > drafted > claimed > inherited with a startup. Also the mirror, **their fades**:
   players they have sold or cut in several leagues. *Advantage: they pay over market for their
   guys and won't sell them; they discount their fades.*
2. **Types they collect.** Shares against the base rate for their league formats: by position, by
   age band, rookies and second-years, one NFL team (homerism), one college. *Advantage: the shape
   of asset to offer.*
3. **Proposer or responder.** Share of their trades they proposed, share that were counters, median
   time to accept, the hours and weekdays they accept at. *Advantage: who to wait for and who to
   chase, and when an offer gets read.*
4. **Activity.** Trades per league per season; days since their last move anywhere; lineups left
   with a bye or an Out player in it. *Advantage: don't spend your best offer on someone who has
   checked out; do pick off an inactive team's waiver wins.*
5. **Shape of their trades.** Consolidator (2-for-1, gets the best player) or spreader; buys picks
   or sells them, and how far out; gets younger or older in the average trade; which positions
   flow in and out. *Advantage: offer the shape they have said yes to before.*
6. **Portfolio posture.** Contending or rebuilding in each league (`teamMode` already works this
   out for one league). Someone rebuilding in five of six leagues buys picks by temperament even
   where their record says contend.
7. **Circle.** Who they trade with repeatedly, in this league and others (some league-mates share
   several leagues). *Advantage: knowing a deal you want is likely to go to their usual partner
   first.*
8. **FAAB habit.** Bid as a share of budget left, by position and by week; how often they bid the
   minimum; whether they spend early or hoard; win rate; how often they are outbid and by how much.
   *Advantage: a number for "what do I need to bid to beat him".*
9. **Draft habit.** Positions taken against where the pool had them (the positional differential
   `draftGrade.ts` already computes), trades up or down, need or best available. And the strong
   one: **rookies they have already drafted in other leagues this year.** *Advantage: who will be
   gone before your pick.*

### B. Needs recent prices (after the archive has some depth)

10. **Market lean.** For each recent trade, how good was it for them on the market's numbers and on
    yours? A manager whose accepted trades look fair on the market and bad on the sheet follows the
    market; the reverse has their own board. Fitted as a per-manager `beta`, shrunk toward the
    league's slider value when the sample is thin.
11. **Premium for their guys.** How much over market they gave when they went and got someone.
    Turns signal 1 from a label into a number.
12. **Win rate at the table.** Who tends to come out ahead in their trades, at the prices of the
    day. *Advantage: a sharp who wins most deals is a bad counterparty for marginal offers; a
    manager who routinely overpays is where to take the best assets.*
13. **What changes them.** Trades clustered after a loss, after an injury to their starter, near
    the deadline, in the week before the rookie draft. *Advantage: timing.*

### C. Synthesis

14. **Archetype and headline.** One line built from the strongest signals, like the Team page's
    existing `headline(row)`: "Proposes most of his trades, consolidates, and has paid up for
    young WRs four times. Answers offers within a few hours, usually at night." Archetypes are
    short and plain (Collector, Consolidator, Pick buyer, Market follower, Own board, Quiet).
15. **Acceptance read.** Not a fake-precise percentage: three levels (Likely, Coin flip, Unlikely),
    from the existing `et` plus scouting terms, with the reasons listed.

## Where it shows up

No new section in the sidebar. Scouting is context for decisions Monte already helps with, so it
appears where those decisions are made. The one new surface is a tab on Team.

### Team page: a "Scouting" tab

Beside All / QB / RB / WR / TE / Picks / Schedule. Not shown on your own team (see Mirror below).

- **Headline card** in the team's gradient: archetype, the one-line read, sample dots, and "from
  7 leagues, 41 trades, 3 seasons" so the weight of evidence is visible at a glance.
- **Their guys / Their fades**: two rows of headshots with "5 of 7" under each, the existing
  HeatChip for the premium once prices exist. One you own is ringed in accent: that is a sell.
- **How they trade**: four StatTiles (Proposes 70% · Answers in ~4h · Trades 6 a season ·
  Consolidates), then the flows as small bars: positions in and out, picks in and out, age.
- **Waivers**: typical bid by position as a range, with the league's own median for scale.
- **Draft**: positional lean, and this year's rookies they have taken elsewhere.
- **Evidence**: every tile and sentence opens the trades or bids behind it, drawn with the same
  TradeCard the Trades tab uses, with the other league's format on each (its name only when Hide
  names is off).
- A footnote, always: "Read from completed trades and processed claims. Offers they turned down
  aren't public."

On the phone it is the same tab on the Team page, tiles two across.

### Trade

- **Build.** Under the partner's name, a one-line pitch from scouting: "He proposes rarely but
  answers fast. Has taken 2-for-1s for the best player five times: lead with one asset." When an
  asset on the Get side is one of their guys: "He holds this player in 5 of 7 leagues. Expect to
  overpay." When one on the Give side is: "One of his guys: ask for more."
- **The verdict** gains the acceptance read and lists scouting reasons with the others.
- **Ideas.** `demandModel` gets scouting `parts` (their guy +, their fade −, shape and type
  matches), inside the existing ±20% cap, so ideas re-rank toward managers who actually want what
  you are selling. Each idea already prints its "Partner." reasons; scouting reasons print there.
- **Per-partner market influence.** The slider stays as the league default; a partner with a
  fitted lean uses theirs, shown as "his trades follow the market about 80%".
- **Best time to send**, as a quiet line by Send in Sleeper: "He usually answers 8–11pm."

### Player page

- **Who pays most for him here.** League-mates ranked by scouting demand for this player: owns him
  elsewhere, collects his type, has bought his position lately. For your own players this is the
  "sell him to" list; with Trade for / Offer buttons already on the row.
- **Around the market.** His last few real trades from FantasyCalc's feed, as a sanity check on
  the price ("went for a 2027 1st in a 12-team SF league yesterday").

### League: This week, and a radar

- **Radar** items in the This week inbox, as notes with an action, from events in *other* leagues:
  "Team 4's manager traded for Drake Maye in another league yesterday. You have him: open a
  trade." "Three league-mates added the same RB elsewhere before your waivers run." Only about
  players you hold, players on your league's wire, or managers you have a trade open with, so it
  stays short.
- Desktop and phone alerts for the first kind, through the existing alerts path (`alerts.ts`,
  `seenAlerts`), under the same on/off switch plus its own.

### League: Standings map

The phone's value-vs-starters map and the desktop standings get an optional overlay: each team's
archetype as a small tag, and a "Room" summary line ("Four pick buyers, two who never trade, one
sharp"). It answers "who in this league is worth my time" in one look.

### Waivers (Claim)

Next to the bid box: "Two managers here usually bid 15–22% on RBs like him; the league's median
winning bid is $22." A suggested bid with its reasoning, never set for you.

### Draft

On the live board, each upcoming pick before yours gets "likely" names from that manager's lean
and their picks elsewhere this year, and each player you are watching gets "about 60% to reach
you" as a range. Uses the same slot-odds plumbing as Pick odds.

### Mirror (your own team)

Your own Scouting tab is the same analysis pointed at you: what your league-mates could read. "You
have proposed 80% of your trades and never countered: people can wait you out." Useful on its own
and it is the honest test of whether the reads are any good, since you know the truth.

### Guest mode

A guest's leagues get all of this for free, since the dossier is keyed on user id. "Scout a
friend's league for them" becomes a real report.

## Phases

Each phase ships on both apps and is useful by itself.

| Phase | What ships | Depends on |
|---|---|---|
| **0. Foundations** | Crawler, request budget, event log, caches, market archive starts recording, settings switch. Fixtures and tests for the event log. No UI but a debug count in Settings. | — |
| **1. Dossier v1** | Signals 1–6 (their guys, types, proposer/responder, activity, shape, posture). Scouting tab on Team with evidence drill-down. Mirror. | 0 |
| **2. Trade integration** | Pitch line and their-guy warnings in Build, scouting parts in `demandModel` and Ideas, "who pays most" on Player, best time to send. | 1 |
| **3. Radar** | Cross-league events in This week, alerts, FantasyCalc recent trades on Player. | 0, 1 |
| **4. Waivers and Draft** | FAAB habit and bid guidance on Claim; draft habit, rookies taken elsewhere, "reaches you" odds on Draft. | 0 |
| **5. Prices** | Market lean per manager, premium for their guys, win rate, triggers. Needs a few weeks of archive first, which Phase 0 starts. | 0 + time |
| **6. Proof and polish** | Backtest: hide each manager's latest trades, predict partner and direction with and without scouting, show the result on Track record. Archetypes and the Room overlay, tuned on what the backtest says works. | 1–5 |

Phase 1 is the first thing you would notice; Phase 2 is where it starts winning trades.

## Risks and how the plan answers them

- **Small samples read as certainty.** Floors, sample dots, shrinkage toward the league default,
  and the acceptance read kept to three levels.
- **Hindsight pricing.** Section B signals only use trades inside the archive or the last ~45 days.
- **Survivorship (only accepted trades).** Stated in the UI; signals are worded as "has said yes
  to", never "wants".
- **Request volume.** Cache finished weeks forever, crawl in priority order, cap the rate, phone
  crawls on demand.
- **Startup drafts and orphan takeovers** pollute "their guys". Weight by how the player arrived
  and ignore holdings from a roster's first weeks under a new owner.
- **Co-owners** make a roster two people. Dossier per user id; a co-owned roster is flagged and its
  signals marked mixed.
- **Format differences.** Shares are compared to the base rate for the league's format; prices go
  through the existing `scoringAdj`.
- **Sleeper changing its API.** Everything used is the documented public read API except
  `creator`/`status_updated`, which are present today; the event log tolerates their absence and
  the affected signals just don't show.

## Decisions (2026-12-03)

1. Two seasons back by default.
2. Redraft leagues count for behaviour only (proposer/responder, activity, FAAB habit), never for
   player preferences.
3. Radar alerts are opt-in.
4. The Room overlay goes on Standings.
