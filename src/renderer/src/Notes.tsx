// Your private notes (core notes.ts): one on a player in the open league, one on the league itself.
// They stay on this computer and nobody else sees them. With Hide names on they aren't drawn, so a
// screenshot never carries one; a guest's leagues have none.
import { useEffect, useState } from 'react'
import { leagueNote, NOTE_MAX, playerNote, setLeagueNote, setPlayerNote, type Note } from '@monte/core/notes'
import { useApp } from './store'
import { Btn, Link } from './ui'

const when = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })

/** A note shown as text with Edit, or a box to write it in. Saving empty text removes it. */
export function NoteBox({ note, placeholder, add, onSave }: { note: Note | null; placeholder: string; /** the button's words when there is no note yet */ add: string; onSave: (text: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(note?.text ?? '')
  // Another league's note, or one changed elsewhere, replaces what's in the box.
  useEffect(() => {
    setText(note?.text ?? '')
    setEditing(false)
  }, [note?.text, note?.at])
  const save = () => {
    onSave(text)
    setEditing(false)
  }
  if (!editing)
    return note ? (
      <div className="stack" style={{ gap: 6, padding: '12px 16px', borderRadius: 6, background: 'var(--surf)' }}>
        <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{note.text}</span>
        <span className="row" style={{ gap: 14 }}>
          <span className="small mute" style={{ flex: 1 }}>
            Only you see this · {when(note.at)}
          </span>
          <Link label="Edit" onClick={() => setEditing(true)} />
          <Link label="Delete" onClick={() => onSave('')} />
        </span>
      </div>
    ) : (
      <div>
        <Btn size="sm" label={add} onClick={() => setEditing(true)} />
      </div>
    )
  return (
    <div className="stack" style={{ gap: 8 }}>
      <textarea
        autoFocus
        value={text}
        maxLength={NOTE_MAX}
        placeholder={placeholder}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save()
          if (e.key === 'Escape') setEditing(false)
        }}
        style={{ width: '100%', minHeight: 84, padding: '12px 16px', borderRadius: 6, border: 0, outline: 'none', resize: 'vertical', background: 'var(--surf)', color: 'var(--ink)', font: 'inherit' }}
      />
      <span className="row" style={{ gap: 8 }}>
        <Btn kind="primary" size="sm" label="Save" disabled={text.trim() === (note?.text ?? '')} onClick={save} />
        <Btn
          size="sm"
          label="Cancel"
          onClick={() => {
            setText(note?.text ?? '')
            setEditing(false)
          }}
        />
        <span className="small mute" style={{ flex: 1, textAlign: 'right' }}>
          Only you see this. Kept on this computer.
        </span>
      </span>
    </div>
  )
}

/** Whether notes are on show at all: not with Hide names on, and not on a friend's leagues. */
export function useNotesOn(): boolean {
  const { hide, guest } = useApp()
  return !hide && !guest
}

/** Your note on this player in the open league. */
export function PlayerNoteCard({ id, name, pos, team }: { id: string; name: string; pos?: string; team?: string }) {
  const { context, settings, setSettings } = useApp()
  const on = useNotesOn()
  const leagueId = context?.league.league_id
  if (!on || !leagueId) return null
  return <NoteBox note={playerNote(settings, leagueId, id)} add="Add a note" placeholder={`A note on ${name} in ${context.league.name}, e.g. “throw-in, sell if he pops”`} onSave={text => void setSettings({ playerNotes: setPlayerNote(settings, leagueId, { id, name, pos, team }, text) })} />
}

/** Your note on the open league. */
export function LeagueNoteCard() {
  const { context, settings, setSettings } = useApp()
  const on = useNotesOn()
  const leagueId = context?.league.league_id
  if (!on || !leagueId) return null
  return <NoteBox note={leagueNote(settings, leagueId)} add="Add a league note" placeholder="A note on this league, e.g. “1 TEP, look to trade for a TE”" onSave={text => void setSettings({ leagueNotes: setLeagueNote(settings, leagueId, text) })} />
}
