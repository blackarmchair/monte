// The welcome, shown once after the first league loads (Settings › About brings it back): what sets
// Monte apart, and how to connect Sleeper. Connect Sleeper swaps the body for the sign-in itself.
import { useState } from 'react'
import { WELCOME } from '@monte/core/welcome'
import { SleeperConnect } from './SleeperSend'
import { useApp } from './store'
import { Btn } from './ui'
import logoDark from './assets/logo-dark.png'

export default function Welcome() {
  const { settings, setSettings, settingsSaved, showToast } = useApp()
  const [connecting, setConnecting] = useState(false)
  const done = () => void setSettings({ welcomed: true })
  const connected = !!settings.sleeperLink
  return (
    <div className="scrim" role="dialog" aria-modal="true" aria-label={WELCOME.title}>
      <div className="modal wide" style={{ width: 620, maxHeight: '90%', padding: 28, gap: 16, overflow: 'hidden' }}>
        <div className="row" style={{ gap: 12 }}>
          <img src={logoDark} alt="" width={40} height={40} style={{ borderRadius: 6 }} />
          <span style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-.02em' }}>{connecting ? 'Connect Sleeper' : WELCOME.title}</span>
        </div>
        {connecting ? (
          <>
            <SleeperConnect
              onDone={s => {
                settingsSaved(s)
                showToast('Sleeper connected')
                done()
              }}
            />
            <div className="row" style={{ gap: 10, paddingTop: 4 }}>
              <Btn label="Back" onClick={() => setConnecting(false)} />
              <Btn label="Not now" onClick={done} />
            </div>
          </>
        ) : (
          <>
            {/* The body scrolls; the buttons under it stay in view on a short window. */}
            <div className="stack" style={{ gap: 14, overflowY: 'auto', minHeight: 0, paddingRight: 6 }}>
            <div className="sub" style={{ fontSize: 15, textWrap: 'pretty' }}>
              {WELCOME.lead}
            </div>
            <span className="title-l">{WELCOME.pointsTitle}</span>
            <div className="stack" style={{ gap: 10 }}>
              {WELCOME.points.map(p => (
                <div key={p.title} className="stack" style={{ gap: 2 }}>
                  <span style={{ fontWeight: 700 }}>{p.title}</span>
                  <span className="sub" style={{ textWrap: 'pretty' }}>
                    {p.text}
                  </span>
                </div>
              ))}
            </div>
            <span className="title-l" style={{ paddingTop: 4 }}>
              {WELCOME.connectTitle}
            </span>
            <div className="sub" style={{ textWrap: 'pretty' }}>
              {connected ? 'Sleeper is already connected, so Monte can act for you. Disconnect any time in Settings.' : WELCOME.connectLead}
            </div>
            {!connected && (
              <ol className="stack" style={{ gap: 6, margin: 0, paddingLeft: 20 }}>
                {WELCOME.steps('encrypted on this computer').map(s => (
                  <li key={s} style={{ textWrap: 'pretty' }}>
                    {s}
                  </li>
                ))}
              </ol>
            )}
            <span className="small mute">{WELCOME.sheetNote}</span>
            </div>
            <div className="row" style={{ gap: 10, paddingTop: 4, flex: 'none' }}>
              {!connected && <Btn kind="primary" size="lg" label="Connect Sleeper" onClick={() => setConnecting(true)} />}
              <Btn kind={connected ? 'primary' : 'secondary'} size="lg" label={connected ? 'Got it' : 'Maybe later'} onClick={done} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
