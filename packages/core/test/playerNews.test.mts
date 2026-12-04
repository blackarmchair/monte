import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { newsAge, slimNews } from '../src/playerNews.ts'

describe('player news', () => {
  const row = (over: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({
    metadata: { title: 'Scores twice', description: 'He  ran for\n two touchdowns.', analysis: 'Start him.', url: 'https://example.com/a', ...meta },
    published: 1000,
    source: 'fantasy_pros',
    source_key: '1',
    ...over,
  })

  it('reads a row, tidies its text and names the source', () => {
    assert.deepEqual(slimNews([row()]), [
      { id: 'fantasy_pros:1', title: 'Scores twice', body: 'He ran for two touchdowns.', analysis: 'Start him.', source: 'FantasyPros', url: 'https://example.com/a', published: 1000 },
    ])
  })

  it('sorts newest first, drops repeats and empty rows', () => {
    const items = slimNews([row(), row(), row({ source_key: '2', published: 3000 }), row({ source_key: '3' }, { title: '', description: '' }), null])
    assert.deepEqual(items.map(i => i.id), ['fantasy_pros:2', 'fantasy_pros:1'])
  })

  it('survives missing pieces', () => {
    const [i] = slimNews([row({ source: 'some_outlet' }, { title: undefined, analysis: undefined, url: 'javascript:alert(1)' })])
    assert.equal(i.title, 'He ran for two touchdowns.')
    assert.equal(i.body, '')
    assert.equal(i.analysis, '')
    assert.equal(i.url, null)
    assert.equal(i.source, 'Some Outlet')
    assert.deepEqual(slimNews(undefined), [])
  })

  it('says how old a story is', () => {
    const now = Date.UTC(2026, 11, 4, 12)
    assert.equal(newsAge(now - 30_000, now), 'just now')
    assert.equal(newsAge(now - 12 * 60_000, now), '12m ago')
    assert.equal(newsAge(now - 5 * 3600_000, now), '5h ago')
    assert.equal(newsAge(now - 3 * 86400_000, now), '3d ago')
    assert.match(newsAge(now - 30 * 86400_000, now), /Nov/)
  })
})
