import { describe, expect, it } from 'vitest'
import { dynamoVoteStore } from './dynamoStore'

// A fake client: checks the conditions the store sends and maps DynamoDB's refusals. Real DynamoDB is not used.
const fake = (fail?: (cmd: any) => Error | undefined) => {
  const sent: any[] = []
  const client = { send: async (cmd: any) => { sent.push(cmd); const e = fail?.(cmd); if (e) throw e; return {} } } as never
  return { sent, store: dynamoVoteStore('T', client) }
}
const err = (name: string, extra: object = {}) => Object.assign(new Error(name), { name, ...extra })
const vote = { voterId: 'a', teamId: 'f2', affiliation: 'none', at: 'x' }

describe('dynamoVoteStore', () => {
  it('writes a vote with a not-exists condition, so a repeat is refused', async () => {
    const ok = fake()
    expect(await ok.store.castVote(vote)).toBe('ok')
    expect(ok.sent[0].input.ConditionExpression).toBe('attribute_not_exists(pk)')
    expect(await fake(() => err('ConditionalCheckFailedException')).store.castVote(vote)).toBe('voted')
  })
  it('uses one transaction for vote and code, and tells the two refusals apart', async () => {
    const ok = fake()
    expect(await ok.store.castVote(vote, 'ABC234')).toBe('ok')
    expect(ok.sent[0].input.TransactItems).toHaveLength(2)
    const reasons = (a: string, b: string) => err('TransactionCanceledException', { CancellationReasons: [{ Code: a }, { Code: b }] })
    expect(await fake(() => reasons('ConditionalCheckFailed', 'None')).store.castVote(vote, 'ABC234')).toBe('voted')
    expect(await fake(() => reasons('None', 'ConditionalCheckFailed')).store.castVote(vote, 'ABC234')).toBe('bad_code')
  })
  it('counts an attempt with a cap condition and reports the cap', async () => {
    const f = fake()
    expect(await f.store.hit('ip#1', 5)).toBe(true)
    expect(f.sent[0].input.ConditionExpression).toContain('n < :cap')
    expect(await fake(() => err('ConditionalCheckFailedException')).store.hit('ip#1', 5)).toBe(false)
  })
})
