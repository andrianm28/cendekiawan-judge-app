import { describe, expect, it } from 'vitest'
import { shortUrl } from './appLinks'
import { UM_OCT_2026 as UM } from '../event/presets/um-oct-2026'

describe('app links', () => {
  it('preset links are absolute https URLs', () => {
    for (const t of UM.teams) if (t.appUrl) expect(new URL(t.appUrl).protocol).toBe('https:')
  })

  it('shortens a link for display', () => {
    expect(shortUrl('https://dewanai.my/')).toBe('dewanai.my')
    expect(shortUrl('http://a.example.com/app')).toBe('a.example.com/app')
  })
})
