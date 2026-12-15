<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="logo_dark.png">
    <img src="logo_light.png" alt="Monte" width="120">
  </picture>
</p>

<h1 align="center">Monte</h1>

<p align="center"><em>A dynasty fantasy football desk for Sleeper leagues.</em></p>

Monte reads your Sleeper leagues, values every roster against a dynasty rankings
sheet and the FantasyCalc trade market, and simulates the rest of the season to tell you where
your picks land. It runs as an Electron desktop app (built and used on Windows) and an Expo phone
app (built for Android), both on the same shared core. There is no server: everything runs on your machine or phone.

## What it does

Both apps share one design (the hybrid "2b" handoff: warm palette, dark first) and the same five
sections: League, My team, Trade, Players and Picks, plus a page for every player.

- **League.** Every team ranked by total value, starter strength and record, with contender
  tiers and each roster in detail (a side panel on desktop, its own page on the phone). The phone
  also has the value-vs-starters map. Its Rules tab lists the league's settings from Sleeper: format,
  roster, waivers, trades, playoffs and everything that scores.
- **My team.** Your own team's page. It opens on Matchup, where each week's lineup is set: this
  week's off the sheet's weekly boards (the best swap, a win probability against your opponent, and
  Set in Sleeper), later weeks off Sleeper's projections. Roster and Schedule are its other tabs. A player's page puts him on your Sleeper trade block or takes him
  off, and moves him on or off your taxi squad; every roster marks who is on the block.
- **Trade.** Your side valued on the sheet, theirs on the market at an adjustable blend.
  Verdicts on effective value (one star beats a bundle of the same raw total), deals Monte found
  where both sides win, roster value by position after the trade, and Send in Sleeper. Fill one
  side in Build and Monte offers options for the other: deals you both gain from, or its closest guess
  when there are none.
- **Players.** The sheet's superflex board matched to who rosters each player (Value), and usage vs
  projection, PWOPR (Usage): who is out-earning or under-earning his role. Players your sheet
  leaves out are listed below it at their market value, and search finds anyone in the NFL.
- **Player.** Three tabs. Overview: sheet against market, trade actions, and his injury override.
  Stats: his schedule and games from Sleeper. News: recent stories about him from Sleeper's feed.
- **Picks.** A Monte Carlo of the rest of the season projects the draft order and where each of
  your picks lands, with what-if picks for next week's matchups. Each league sets how its draft is
  ordered (Draft order › Change): max points for, record, or playoff elimination, in which case
  the bracket is simulated too. And the rookie draft: a live
  board, pick grades against the sheet, and team grades.
- **Games.** The NFL week with live scores (the sidebar on desktop, the field icon in the phone's
  header). A game's page has the scoreboard, a field in perspective that plays back each of the last
  20 plays (runs as arrows on the turf, passes and kicks as arcs, the ball-carrier's headshot where
  it ended), the fantasy points each play was worth, and every player's score in your league's scoring.
- **This week.** League opens on what needs you: offers to answer with Monte's read, lineup problems
  you can still fix, IR fixes (a player who no longer qualifies blocks every add; an injured
  starter can free a spot), a stale sheet, and unrostered players worth a look. Below that, the
  league's waivers: your budget, the last run, winning bids, recent moves, and your pending claims,
  each with its bid to change and a cancel. A player's page adds him, with a bid and a drop: at once
  if he's a free agent, as a claim if he's on waivers.
- **Answer offers.** Accept, reject or counter from the Trades tab. New offers notify you: on desktop
  while Monte is open, on the phone from a background check Android schedules.
- **Messages.** Every Sleeper DM and league chat in one inbox, on desktop and phone. Reading is
  quiet: Monte sends no read receipt, so nobody sees that you've looked, and what's new is tracked
  in Monte. Send messages and reactions from here (sending marks the chat read in Sleeper, as does
  "Mark read in Sleeper"). Trade offers in a chat show Monte's values and its read when their
  league is the open one, and say whether the offer is still open and, for yours, whether it's been seen. A league chat's waivers, trades
  and roster moves are cards, one per event. New messages notify you on desktop (checked every minute while Monte
  runs; clicking one opens the chat) and, if you turn it on, on the phone.
- **Me.** Your avatar (the sidebar on desktop, the header on the phone) opens what is yours across
  every league. Portfolio: how many of your leagues you hold each player in, with the ones you are
  heavy on marked. Notes: private notes on a player or a league, kept per league and never sent to
  Sleeper; write them on a player's page or on This week. Scouting: your own trading habits. The
  phone's Settings open from here.
- **Trade grades.** League's Trades tab grades every completed trade on your sheet and on the
  market, and By manager adds up each manager's record.
- **Playoffs.** The bracket, with the consolation games under it: League's Playoffs tab on desktop,
  under Matchups on the phone.
- **Scouting.** Every other team has a Scouting tab: how its manager trades in every league they play
  in, read from Sleeper's public data. Their guys and fades, how they bid on waivers, what they take
  in rookie drafts, and how their trades did against the market on the day. Trades and ideas are
  priced for the person, Build says how to pitch the offer, and This week notes what league-mates
  just did in their other leagues. Settings › Track record scores these reads on trades they never saw.
- **Welcome.** The first time Monte opens it says what sets it apart and how to connect Sleeper;
  Settings brings it back.
- **Guest mode.** Look at a friend's leagues as theirs from the league switcher (a username or a
  league link). Reads only: nothing is sent to Sleeper or saved as yours.
- **Hide names** for sharing screenshots, and injury overrides that feed
  every model.

## Repository layout

| Path | What it is |
|---|---|
| `src/` | Desktop app: Electron main process, preload, and the React renderer |
| `packages/core/` | Shared data layer: Sleeper and FantasyCalc fetching, screen builders, trade and draft maths, trade proposals |
| `mobile/` | Phone app (Expo / React Native, Expo Router), five tabs. See [mobile/README.md](mobile/README.md) |
| `scripts/` | Parity checks against the reference tools, and `smoke.cjs`, which walks every screen of the built app |
| `resources/` | Desktop app icons |

## Getting started

Monte depends on the [sleeperStandings](https://github.com/blackarmchair/sleeperTool) engine
(pick-odds simulation and PWOPR), checked out **next to** this repo and built:

```
your-folder/
  monte/             ← this repo
  sleeperStandings/  ← git clone https://github.com/blackarmchair/sleeperTool.git sleeperStandings
```

```sh
cd sleeperStandings && npm install && npm run build && cd ..
```

You also need a dynasty rankings sheet, downloaded as Excel (.xlsx). It isn't in
this repo. No sheet of your own? Each release carries `Monte-Rankings-Template.xlsx`, a blank
workbook in the layout Monte reads: fill in your dynasty board (at least 150 players) and, for
Lineup, the weekly QB / RB / WR / TE tabs. `python scripts/make-template.py` builds it (needs
openpyxl).

### Desktop

```sh
cd monte
npm install
npm run dev        # run with hot reload
npm run build      # production build into out/
npm run dist       # Windows installer: dist/Monte-Setup-<version>.exe
npm run typecheck
npm test           # core checks: Sleeper writes, picks, trade maths, settings (no network)
```

The installer is unsigned, so Windows SmartScreen asks once (More info → Run anyway). Installing
a newer version over an old one keeps your settings.

Installed copies check GitHub Releases when they open and every 6 hours, and offer newer versions
in the sidebar and in Settings. To release one:

1. Bump `version` in package.json and run `npm run dist`.
2. Publish a GitHub release tagged `v<version>` (not a draft or prerelease), with three files from
   `dist/`: `Monte-Setup-<version>.exe`, its `.blockmap` and `latest.yml`.

To reach phones too, attach the release APK as `Monte-<phone version>.apk` (the `version` in
`mobile/app.json`). The phone looks for that name on the newest release and offers it in Settings.

Without `latest.yml` installed copies can't update; without the `.blockmap` they download the
whole installer instead of the difference.

On first launch, enter your Sleeper username and point Monte at the rankings .xlsx. Monte
watches the file and reloads when you download a newer copy. Or paste the sheet's Google Sheets link
in Settings, if anyone with the link can view it, and Monte keeps it current by itself.

### Mobile

```sh
cd monte/mobile
npm install
npx expo start     # then open in Expo Go (SDK 57)
```

Installing a signed Android build, picking the rankings sheet on the phone, and connecting
Sleeper to send trades are all covered in [mobile/README.md](mobile/README.md).

## Credits

- Rankings: a dynasty rankings sheet you supply (.xlsx).
- League data: the [Sleeper API](https://docs.sleeper.com/).
- Market values: [FantasyCalc](https://www.fantasycalc.com/).

Monte is a personal project and isn't affiliated with Sleeper, FantasyCalc or any rankings provider.
Sending trades uses Sleeper's undocumented API, which can change without notice.
