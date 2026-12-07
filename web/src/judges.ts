// A judge as screens see them (no PIN). `group` is the position of the category the judge owns (0 = none).
export interface Judge {
  id: string
  group: number
  name: string
  /** Role and organisation, shown on the judge's tablet so tablets are not swapped. */
  title?: string
  /** Category id the judge owns for tie-breaks ('' = none). */
  category?: string
}
