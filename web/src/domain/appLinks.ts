// The link to each team's live app is team.appUrl in the event configuration (QR code on the stage screen).

/** The link as people would type it: no scheme, no trailing slash. */
export const shortUrl = (url: string): string => url.replace(/^https?:\/\//, '').replace(/\/$/, '')
