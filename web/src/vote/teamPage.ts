/** The public page of one team: the audience (QR) page, scrolled to that team's card with its Deck, Video and App buttons. */
export const publicTeamPage = (teamId: string): string => `${window.location.origin}${window.location.pathname}?vote=1#team-${encodeURIComponent(teamId)}`
