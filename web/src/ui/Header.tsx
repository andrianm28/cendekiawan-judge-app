import type { ReactNode } from 'react'
import { useEvent } from '../event/context'

/**
 * Navy brand header used on every screen, laid out like the event's key visuals: the event logo on the
 * left, the partner logos on the right (config.brand).
 */
export function Header({ children, hero }: { children?: ReactNode; hero?: ReactNode }) {
  const { brand } = useEvent()
  return (
    <header className="header">
      <div className="brand">
        {brand.logo && <img src={brand.logo} alt={brand.logoAlt} className="logo-cendekiawan" />}
        <span className="partners">
          {brand.partnerLogos.map((l, i) => <img key={l.src + i} src={l.src} alt={l.alt} className={i === 0 ? 'logo-aws' : 'logo-elitery'} />)}
        </span>
      </div>
      {hero}
      {children && <div className="header-row">{children}</div>}
    </header>
  )
}

/** The event title block on the login and home screens. */
export function EventHero() {
  const { event } = useEvent()
  const sub = [event.venue, event.dateRange].filter(Boolean).join(' · ')
  return (
    <div className="hero">
      <span className="eyebrow">{event.name}</span>
      <h1>{event.title}</h1>
      {sub && <span className="sub">{sub}</span>}
      {event.subtitle && <span className="sub">{event.subtitle}</span>}
    </div>
  )
}
