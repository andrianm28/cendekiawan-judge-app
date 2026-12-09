import { describe, expect, it } from 'vitest'
import { orderForJudge } from './domain/judgeOrder'

const e = (id: string, teamName: string) => ({ id, teamName })
const list = ['Zed', 'Yo', 'Xi', 'Wu', 'Vu', 'Un', 'Ty', 'Sa'].map((n, i) => e(`e${i}`, n))

describe('orderForJudge (web copy of the judge list order)', () => {
  it('is stable for one judge and differs between judges', () => {
    const a = orderForJudge(list, 'j1', 'shuffle').map((x) => x.id)
    expect(orderForJudge([...list].reverse(), 'j1', 'shuffle').map((x) => x.id)).toEqual(a)
    expect(a).not.toEqual(list.map((x) => x.id))
    expect(orderForJudge(list, 'j2', 'shuffle').map((x) => x.id)).not.toEqual(a)
  })
  it('alpha sorts by team name; an undefined mode (old config) shuffles', () => {
    expect(orderForJudge(list, 'j1', 'alpha').map((x) => x.teamName)).toEqual(['Sa', 'Ty', 'Un', 'Vu', 'Wu', 'Xi', 'Yo', 'Zed'])
    expect(orderForJudge(list, 'j1', undefined).map((x) => x.id)).toEqual(orderForJudge(list, 'j1', 'shuffle').map((x) => x.id))
  })
  it('does not change its input', () => {
    const copy = [...list]
    orderForJudge(list, 'j1', 'shuffle')
    expect(list).toEqual(copy)
  })
})
