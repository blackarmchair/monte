import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { allNotes, leagueNote, NOTE_MAX, noteCount, notedPlayers, playerNote, setLeagueNote, setPlayerNote } from '../src/notes.ts'

const white = { id: '8136', name: 'Rachaad White', pos: 'RB', team: 'TB' }

describe('notes', () => {
  it('keeps a player note to its own league', () => {
    const s = { playerNotes: setPlayerNote({}, 'L', white, '  stash  ', 5) }
    assert.deepEqual(playerNote(s, 'L', '8136'), { text: 'stash', at: 5, name: 'Rachaad White', pos: 'RB', team: 'TB' })
    assert.equal(playerNote(s, 'M', '8136'), null)
    assert.deepEqual([...notedPlayers(s, 'L')], ['8136'])
    assert.equal(notedPlayers(s, 'M').size, 0)
  })

  it('replaces a note, and empty text takes it and its league away', () => {
    let s = { playerNotes: setPlayerNote({}, 'L', white, 'one', 1) }
    s = { playerNotes: setPlayerNote(s, 'L', white, 'two', 2) }
    assert.equal(playerNote(s, 'L', '8136')?.text, 'two')
    s = { playerNotes: setPlayerNote(s, 'L', white, '   ', 3) }
    assert.deepEqual(s.playerNotes, {})
  })

  it('cuts a note off at the limit', () => {
    const s = { leagueNotes: setLeagueNote({}, 'L', 'x'.repeat(NOTE_MAX + 50), 1) }
    assert.equal(leagueNote(s, 'L')?.text.length, NOTE_MAX)
  })

  it('sets and clears a league note without touching another league', () => {
    let s = { leagueNotes: setLeagueNote({}, 'L', 'trade for a TE', 1) }
    s = { leagueNotes: setLeagueNote(s, 'M', '1 TEP', 2) }
    s = { leagueNotes: setLeagueNote(s, 'L', '', 3) }
    assert.equal(leagueNote(s, 'L'), null)
    assert.equal(leagueNote(s, 'M')?.text, '1 TEP')
  })

  it('lists every note, the league with the newest first', () => {
    const s = {
      leagueNotes: setLeagueNote({}, 'L', 'old league note', 1),
      playerNotes: setPlayerNote({ playerNotes: setPlayerNote({}, 'M', white, 'a', 4) }, 'M', { id: '2', name: 'B' }, 'b', 9),
    }
    const all = allNotes(s)
    assert.deepEqual(all.map(l => l.leagueId), ['M', 'L'])
    assert.deepEqual(all[0].players.map(p => p.id), ['2', '8136'])
    assert.equal(all[1].league?.text, 'old league note')
    assert.equal(noteCount(s), 3)
    assert.deepEqual(allNotes(null), [])
  })
})
