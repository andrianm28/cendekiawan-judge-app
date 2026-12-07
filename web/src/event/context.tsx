// The event configuration as React sees it. App.tsx loads it (server: GET /config, kept fresh by the
// configVersion in /state; local mode and offline fallback: the seed preset) and wraps the screens in the provider.
import { createContext, useContext, type ReactNode } from 'react'
import { defaultConfig } from './presets'
import type { EventConfig } from './types'

interface Ctx { ev: EventConfig; version: number; reload: () => void }
const seed: Ctx = { ev: defaultConfig(), version: 0, reload: () => undefined }
const EventCtx = createContext<Ctx>(seed)

export function EventProvider({ ev, version = 0, reload = () => undefined, children }: { ev: EventConfig; version?: number; reload?: () => void; children: ReactNode }) {
  return <EventCtx.Provider value={{ ev, version, reload }}>{children}</EventCtx.Provider>
}

/** The live configuration (the seed preset outside a provider, e.g. in tests). */
export const useEvent = (): EventConfig => useContext(EventCtx).ev
export const useEventCtx = (): Ctx => useContext(EventCtx)
