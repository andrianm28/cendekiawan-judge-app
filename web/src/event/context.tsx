// The event configuration as React sees it. App.tsx loads it (server: GET /config, kept fresh by the
// configVersion in /state; local mode and offline fallback: the seed preset) and wraps the screens in the provider.
import { createContext, useContext, useEffect, type ReactNode } from 'react'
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

/** Reload the configuration when the server reports a different version than this screen has. */
export function useConfigVersion(version: number | undefined) {
  const { version: have, reload } = useContext(EventCtx)
  useEffect(() => { if (version !== undefined && version !== have) reload() }, [version, have, reload])
}
