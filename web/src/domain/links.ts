/** The https link as a clean href, or '' when it is empty, not https, or carries a login in the URL. */
export function httpsLink(url: string | undefined): string {
  try {
    const u = new URL((url ?? '').trim())
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''
  } catch {
    return ''
  }
}

/** Which of Deck, Video and App have no usable https link. */
export function missingLinks(t: { deckUrl?: string; videoUrl?: string; appUrl?: string }): string[] {
  return [['Deck', t.deckUrl], ['Video', t.videoUrl], ['App', t.appUrl]].filter(([, u]) => !httpsLink(u)).map(([n]) => n as string)
}
