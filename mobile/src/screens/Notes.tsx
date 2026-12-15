// Your private notes (core notes.ts): one on a player in the open league, one on the league itself.
// They stay on this phone and nobody else sees them. With Hide names on they aren't drawn, so a
// screenshot never carries one; a guest's leagues have none.
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { leagueNote, NOTE_MAX, playerNote, setLeagueNote, setPlayerNote, type Note } from '@monte/core/notes'
import { useApp } from '@/lib/store'
import { Btn, Card, Field, Row, T } from '@/ui/kit'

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
  if (!editing)
    return note ? (
      <Card gap={6} pad={14}>
        <T>{note.text}</T>
        <Row gap={18}>
          <T v="small" c="mute" lines={1} style={{ flex: 1 }}>
            Only you see this · {when(note.at)}
          </T>
          <Btn kind="link" label="Edit" onPress={() => setEditing(true)} />
          <Btn kind="link" label="Delete" onPress={() => onSave('')} />
        </Row>
      </Card>
    ) : (
      <Btn size="sm" label={add} onPress={() => setEditing(true)} />
    )
  return (
    <View style={{ gap: 8 }}>
      <Field autoFocus multiline value={text} maxLength={NOTE_MAX} placeholder={placeholder} onChangeText={setText} autoCorrect style={{ minHeight: 84, textAlignVertical: 'top' }} />
      <Row gap={8}>
        <Btn
          kind="primary"
          size="sm"
          label="Save"
          disabled={text.trim() === (note?.text ?? '')}
          onPress={() => {
            onSave(text)
            setEditing(false)
          }}
        />
        <Btn
          size="sm"
          label="Cancel"
          onPress={() => {
            setText(note?.text ?? '')
            setEditing(false)
          }}
        />
      </Row>
      <T v="small" c="mute">
        Only you see this. Kept on this phone.
      </T>
    </View>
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
  if (!on || !leagueId || !settings) return null
  return <NoteBox note={playerNote(settings, leagueId, id)} add="Add a note" placeholder={`A note on ${name} in this league, e.g. “throw-in, sell if he pops”`} onSave={text => void setSettings({ playerNotes: setPlayerNote(settings, leagueId, { id, name, pos, team }, text) })} />
}

/** Your note on the open league. */
export function LeagueNoteCard() {
  const { context, settings, setSettings } = useApp()
  const on = useNotesOn()
  const leagueId = context?.league.league_id
  if (!on || !leagueId || !settings) return null
  return <NoteBox note={leagueNote(settings, leagueId)} add="Add a league note" placeholder="A note on this league, e.g. “1 TEP, look to trade for a TE”" onSave={text => void setSettings({ leagueNotes: setLeagueNote(settings, leagueId, text) })} />
}
