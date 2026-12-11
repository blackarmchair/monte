// The welcome shown once, the first time Monte opens on a league: what sets it apart, and how to
// connect Sleeper. One copy for both apps; `where` is the only part that differs between them.

export const WELCOME = {
  title: 'Welcome to Monte',
  lead: 'Your Sleeper leagues, read against your own rankings. Everything runs here: there is no Monte server, and nothing about your leagues leaves this device except to Sleeper.',
  pointsTitle: 'What Monte does that Sleeper doesn’t',
  points: [
    { title: 'Your sheet against the market', text: 'Every roster is valued twice: on your dynasty rankings sheet and on the FantasyCalc trade market. Where the two disagree is where the trades are.' },
    { title: 'Trades read from both sides', text: 'Build an offer and Monte says who gains and whether they would take it, suggests the other half, and finds deals around the league that both sides win.' },
    { title: 'Where your picks land', text: 'A simulation of the rest of the season projects the draft order, with what-ifs for this week’s games.' },
    { title: 'It scouts your league-mates', text: 'How each manager trades, bids and drafts across all their leagues, so offers are priced and pitched for the person.' },
    { title: 'Quiet reading', text: 'Read every league chat and DM without sending a read receipt.' },
  ],
  connectTitle: 'Connecting Sleeper',
  connectLead: 'Monte already reads your leagues from Sleeper’s public data. Connect your account when you want it to act for you: send and answer trade offers, set your lineup, place waiver claims and bids, and read and send messages.',
  /** `where`: how the session is kept on this kind of device */
  steps: (where: string) => [
    'Press Connect Sleeper below, or do it any time from Settings.',
    'Sign in on Sleeper’s own page, which Monte opens for you. Monte never sees your password.',
    `Monte keeps the session ${where} and uses it only for what you do from Monte. Disconnect any time in Settings.`,
  ],
  sheetNote: 'One more thing to set up: add your rankings sheet when Monte asks for it. Values, trades and lineups all come from it.',
} as const
