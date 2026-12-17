/** The public page of one team (/?team=<id>): Deck, Video, App and the Vote button. Built on the address of the open page. */
export const publicTeamPage = (teamId: string): string => `${window.location.origin}${window.location.pathname}?team=${encodeURIComponent(teamId)}`
export const teamPageUrl = (teamId: string): string => `?team=${encodeURIComponent(teamId)}`
export const voteListUrl = (): string => `?vote=1`
