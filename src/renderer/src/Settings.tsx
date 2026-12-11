// Settings (sidebar), in groups: the rankings sheet and how its numbers show; display; the model
// (simulations, scouting, injury overrides set on a player's Injury tab and listed here, the track
// record); notifications under one master switch; the Sleeper connection and account; the app version.
import type { BigPlayMode } from '@shared/bigPlays'
import { injuryLabel, injurySeason, isAvailableOverride, isCurrentInjury, isExpiredInjury } from '@shared/injuries'
import TrackRecord from './TrackRecord'
import { useState } from 'react'
import { useApp } from './store'
import { SleeperConnect } from './SleeperSend'
import { UpdateRow } from './Update'
import { Btn, Link, Seg, Toggle } from './ui'

const daysOld = (iso: string) => (Date.now() - Date.parse(iso)) / 86400000
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const line: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderRadius: 6, background: 'var(--surf)' }
const block: React.CSSProperties = { padding: 18, borderRadius: 6, background: 'var(--surf)', display: 'flex', flexDirection: 'column', gap: 8 }

/** A group's heading. */
const Group = ({ title }: { title: string }) => (
  <span className="title-l" style={{ fontSize: 18, paddingTop: 16 }}>
    {title}
  </span>
)

/** One setting: its name and what it does, with the control beside it, or under it when the control is a wide one. */
function Row(props: { title: string; sub?: React.ReactNode; control: React.ReactNode; under?: boolean; dim?: boolean; onClick?: () => void; checked?: boolean }) {
  const body = (
    <>
      <span className="stack" style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <span style={{ fontWeight: 600 }}>{props.title}</span>
        {props.sub && (
          <span className="small mute" style={{ textWrap: 'pretty' }}>
            {props.sub}
          </span>
        )}
      </span>
      {props.control}
    </>
  )
  const style: React.CSSProperties = { ...line, padding: '14px 18px', width: '100%', opacity: props.dim ? 0.5 : 1, ...(props.under ? { flexDirection: 'column', alignItems: 'stretch', gap: 10 } : null) }
  return props.onClick ? (
    <button style={style} onClick={props.onClick} role="switch" aria-checked={props.checked}>
      {body}
    </button>
  ) : (
    <div style={style}>{body}</div>
  )
}

export default function Settings() {
  const { settings, setSettings, settingsSaved, sheet, sheetError, chooseSheet, setSheetLink, resync, hide, switchUser, context, openPlayer, guest, exitGuest } = useApp()
  const [link, setLink] = useState(settings.sheetLink ?? '')
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const saveLink = async (value: string | null) => {
    setLinkBusy(true)
    setLinkError(null)
    const error = await setSheetLink(value)
    setLinkBusy(false)
    setLinkError(error)
    if (!error && !value) setLink('')
  }
  const [connecting, setConnecting] = useState(false)
  const [askDisconnect, setAskDisconnect] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const injuries = settings.injuries ?? []
  const week = context?.week ?? 0
  const season = context?.league.season
  const expired = injuries.filter(i => isExpiredInjury(i, season, week))
  const sorted = [...injuries].sort((a, b) => (a.returnWeek ?? 99) - (b.returnWeek ?? 99) || a.name.localeCompare(b.name))
  const doImport = async () => {
    const r = await window.monte.bundledInjuries()
    if (!r.ok) return setMsg(r.error)
    const have = new Set(injuries.map(i => i.id))
    const fresh = r.value.filter(i => !have.has(i.id))
    await setSettings({ injuries: [...injuries, ...fresh] })
    setMsg(`Imported ${fresh.length} of ${r.value.length}.`)
  }

  const connected = !!settings.sleeperLink
  const alertsOn = connected && settings.notifyOffers !== false

  return (
    <div className="page stack" style={{ maxWidth: 720, gap: 10 }}>
      <Group title="Rankings sheet" />
      <div style={{ ...block, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <span className="stack" style={{ flex: 1, gap: 2, minWidth: 0 }}>
          {sheet ? (
            <>
              <span className="trunc" style={{ fontWeight: 700, fontSize: 16 }} title={hide ? undefined : sheet.path}>
                {hide ? 'Your rankings sheet' : sheet.name}
              </span>
              <span className="sub" style={{ fontSize: 14 }}>
                Synced {clock(sheet.syncedAt)}. Monte watches the file and reloads when you download a newer copy.
              </span>
              {daysOld(sheet.modifiedAt) > 7 && (
                <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--warn)' }}>Downloaded {Math.floor(daysOld(sheet.modifiedAt))} days ago. Re-download for this week's ranks.</span>
              )}
            </>
          ) : (
            <span className="sub" style={{ fontSize: 14 }}>
              None yet. In Google Sheets: File → Download → Microsoft Excel, then choose the file.
            </span>
          )}
          {sheetError && <span style={{ fontSize: 14, color: 'var(--neg)' }}>{sheetError}</span>}
        </span>
        <span className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
          <Btn size="sm" kind={sheet ? 'secondary' : 'primary'} label={sheet ? 'Choose another' : 'Choose the .xlsx'} onClick={chooseSheet} />
          {sheet && <Link label="Resync" onClick={resync} />}
        </span>
      </div>
      <div style={block}>
        <span style={{ fontWeight: 600 }}>Keep the sheet current</span>
        <span className="sub" style={{ fontSize: 14 }}>
          {settings.sheetLink
            ? 'Monte checks your linked Google Sheet every 6 hours and updates when its data changes.'
            : 'Paste the Google Sheets link and Monte keeps the sheet current for you. The link must be viewable by anyone who has it.'}
        </span>
        <label className="field on-surf">
          <input placeholder="https://docs.google.com/spreadsheets/d/…" value={link} onChange={e => setLink(e.target.value)} />
        </label>
        {linkError && <span style={{ fontSize: 14, color: 'var(--neg)' }}>{linkError}</span>}
        <div className="row" style={{ gap: 8 }}>
          <Btn size="sm" label={linkBusy ? 'Checking…' : 'Use this link'} disabled={linkBusy || !link.trim()} onClick={() => void saveLink(link.trim())} />
          {settings.sheetLink && <Btn size="sm" label="Stop using the link" disabled={linkBusy} onClick={() => void saveLink(null)} />}
        </div>
      </div>
      <Row
        under
        title="Which board"
        sub="The sheet has a board with a TE premium and one without. This picks the one behind the ranks on Players and player pages."
        control={
          <Seg<'league' | 'tep' | 'plain'>
            onSurf
            value={settings.rankBoard ?? 'league'}
            onChange={rankBoard => void setSettings({ rankBoard })}
            options={[
              { value: 'league', label: 'Match the league' },
              { value: 'tep', label: 'TE premium' },
              { value: 'plain', label: 'No TE premium' },
            ]}
          />
        }
      />
      <Row
        title="Show beside a player"
        sub="His value (7.8k), or his place on the sheet it comes from (#17 · QB3). Totals stay in value."
        control={
          <Seg<'value' | 'sheet'>
            onSurf
            value={settings.valueDisplay ?? 'value'}
            onChange={valueDisplay => void setSettings({ valueDisplay })}
            options={[
              { value: 'value', label: 'Value' },
              { value: 'sheet', label: 'Sheet rank' },
            ]}
          />
        }
      />
      <Row
        title="Value my side of a trade by"
        sub="The sheet as it is, or the sheet rescaled to the market’s level within each position."
        control={
          <Seg<'relative' | 'raw'>
            onSurf
            value={settings.tradeDelta ?? 'raw'}
            onChange={tradeDelta => void setSettings({ tradeDelta })}
            options={[
              { value: 'raw', label: 'The sheet' },
              { value: 'relative', label: 'Within position' },
            ]}
          />
        }
      />

      <Group title="Display" />
      <Row title="Hide names" sub="Teams show as Team #n, leagues as League #n." control={<Toggle on={hide} />} onClick={() => void setSettings({ hideNames: !hide })} checked={hide} />

      <Group title="Model" />
      <Row
        title="Simulations"
        sub="More is smoother and slower."
        control={
          <Seg<number>
            onSurf
            value={settings.sims}
            onChange={sims => void setSettings({ sims })}
            options={[
              { value: 1000, label: '1k' },
              { value: 3000, label: '3k' },
              { value: 10000, label: '10k' },
            ]}
          />
        }
      />
      <Row
        title="Scout the league"
        sub="Reads how every manager in the open league trades in their other leagues, in the background, so trades and ideas are priced for the person. Off, only the manager you’re trading with is read."
        control={<Toggle on={settings.scoutLeague !== false} />}
        onClick={() => void setSettings({ scoutLeague: settings.scoutLeague === false })}
        checked={settings.scoutLeague !== false}
      />
      <div style={block}>
        <span style={{ fontWeight: 600 }}>Injury overrides</span>
        {sorted.length === 0 ? (
          <span className="sub" style={{ fontSize: 14 }}>
            None. Monte is using Sleeper's tags and ESPN's return estimates. Set one from a player's page, under Injury status.
          </span>
        ) : (
          <>
            {sorted.map(i => (
              <div key={i.id} className="row" style={{ gap: 10, minHeight: 48, padding: '0 14px', borderRadius: 6, background: 'var(--surf2)' }}>
                <button className="stack" style={{ flex: 1, minWidth: 0, padding: '6px 0' }} onClick={() => openPlayer(i.id, i.name)}>
                  <span className="trunc" style={{ fontWeight: 600 }}>
                    {i.name} <span className="small mute">{i.pos} · {i.team}</span>
                  </span>
                  <span className="small" style={{ color: expired.includes(i) ? 'var(--mute)' : isAvailableOverride(i) ? 'var(--pos)' : 'var(--warn)' }}>
                    {injuryLabel(i)}
                    {!isCurrentInjury(i, season) && ` (${injurySeason(i)})`}
                    {expired.includes(i) && ' · expired, no longer applied'}
                  </span>
                </button>
                <Link label="Remove" onClick={() => void setSettings({ injuries: injuries.filter(x => x.id !== i.id) })} />
              </div>
            ))}
            <span className="small mute">Set or change one from a player's page, under Injury status.</span>
          </>
        )}
        <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          {expired.length > 0 && <Link label={`Clear ${expired.length} expired`} onClick={() => void setSettings({ injuries: injuries.filter(i => !expired.includes(i)) })} />}
          {sorted.length === 0 && <Link label="Import the bundled injury list" onClick={doImport} />}
        </div>
        {msg && <span className="small mute">{msg}</span>}
      </div>
      <TrackRecord style={block} />

      <Group title="Notifications" />
      {/* One switch for all of them, with the kinds under it; they all need the Sleeper session. */}
      <Row
        title="Notifications"
        sub={
          connected
            ? 'New trade offers and offers about to end, starters who are hurt or on bye, empty lineup slots, waiver results, claims that will fail and trade deadlines, in any league. Checked every 5 minutes while Monte runs.'
            : 'Connect Sleeper below to turn these on: Monte reads them with your Sleeper session.'
        }
        dim={!connected}
        control={<Toggle on={alertsOn} />}
        onClick={connected ? () => void setSettings({ notifyOffers: settings.notifyOffers === false }) : undefined}
        checked={alertsOn}
      />
      <Row
        title="Messages"
        sub="A new Sleeper DM or league chat message, checked every minute. Clicking one opens the chat. Sleeper’s own posts (waivers, trades, reports) never notify."
        dim={!alertsOn}
        control={<Toggle on={settings.notifyMessages !== false} />}
        onClick={() => void setSettings({ notifyMessages: settings.notifyMessages === false })}
        checked={settings.notifyMessages !== false}
      />
      <Row
        under
        title="Big plays"
        sub="As it happens, when one of yours scores a touchdown, gains 20 yards or more on a catch, run or return (40 for a passer), makes a field goal from 50 or more, or turns the ball over. Checked every half minute while their game is on."
        dim={!alertsOn}
        control={
          <Seg<BigPlayMode>
            onSurf
            value={settings.bigPlays ?? 'starters'}
            onChange={bigPlays => void setSettings({ bigPlays })}
            options={[
              { value: 'starters', label: 'Starters' },
              { value: 'roster', label: 'Whole roster' },
              { value: 'tds', label: 'TDs only' },
              { value: 'off', label: 'Off' },
            ]}
          />
        }
      />
      <Row
        title="Radar"
        sub="When a league-mate trades, in another league, for a player you hold: they’re a buyer for yours. Checks your dynasty leagues hourly; the first check reads every league-mate and takes a while."
        dim={!alertsOn}
        control={<Toggle on={!!settings.radarAlerts} />}
        onClick={() => void setSettings({ radarAlerts: !settings.radarAlerts })}
        checked={!!settings.radarAlerts}
      />
      <Row
        title="Keep running in the tray"
        sub="Closing the window leaves Monte running, so notifications still arrive. Quit from the tray icon."
        control={<Toggle on={!!settings.keepRunning} />}
        onClick={() => void setSettings({ keepRunning: !settings.keepRunning })}
        checked={!!settings.keepRunning}
      />

      <Group title="Sleeper" />
      <div style={block}>
        <span style={{ fontWeight: 600 }}>Connection</span>
        {settings.sleeperLink ? (
          <>
            <span className="sub" style={{ fontSize: 14 }}>
              Connected{settings.sleeperLink.name && !hide ? ` as ${settings.sleeperLink.name}` : ''}. Monte can send trade offers and set your lineup in Sleeper.
              {settings.sleeperLink.expiresAt ? ` The session ends ${new Date(settings.sleeperLink.expiresAt).toLocaleDateString()}.` : ''}
            </span>
            {askDisconnect ? (
              <>
                <span className="small" style={{ color: 'var(--warn)', fontWeight: 600 }}>Disconnect? Offers, lineups, messages and notifications stop working until you connect again.</span>
                <div className="row" style={{ gap: 8 }}>
                  <Btn
                    size="sm"
                    label="Yes, disconnect"
                    onClick={async () => {
                      setAskDisconnect(false)
                      settingsSaved(await window.monte.disconnectSleeper())
                    }}
                  />
                  <Btn size="sm" label="Stay connected" onClick={() => setAskDisconnect(false)} />
                </div>
              </>
            ) : (
              <div>
                <Link label="Disconnect Sleeper" onClick={() => setAskDisconnect(true)} style={{ color: 'var(--neg)' }} />
              </div>
            )}
          </>
        ) : connecting ? (
          <SleeperConnect
            onDone={s => {
              settingsSaved(s)
              setConnecting(false)
            }}
          />
        ) : (
          <>
            <span className="sub" style={{ fontSize: 14 }}>
              Not connected. Connect Sleeper to send trade offers and set lineups straight from Monte.
            </span>
            <div>
              <Btn size="sm" label="Connect Sleeper" onClick={() => setConnecting(true)} />
            </div>
          </>
        )}
      </div>
      <div style={{ ...line, padding: '14px 18px' }}>
        <span className="stack" style={{ flex: 1 }}>
          <span className="small mute">{guest ? 'Guest mode' : 'Sleeper account'}</span>
          <span style={{ fontWeight: 700 }}>{guest ? `Looking at ${hide ? 'a friend' : guest.name}’s leagues` : hide ? 'You' : settings.displayName}</span>
        </span>
        {guest ? <Btn size="sm" label="Back to my leagues" onClick={exitGuest} /> : <Btn size="sm" label="Switch user" onClick={switchUser} />}
      </div>

      <Group title="About" />
      <UpdateRow />
      <Row title="Welcome" sub="What sets Monte apart, and how to connect Sleeper." control={<Btn size="sm" label="Show it again" onClick={() => void setSettings({ welcomed: false })} />} />
    </div>
  )
}
