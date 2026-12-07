// The event configuration as React sees it. App.tsx loads it (server: GET /config, kept fresh by the
// configVersion in /state; local mode and offline fallback: the cached copy or the seed preset) and provides it
// with <EventCtx.Provider value={{ ev, version, reload }}>.
import { createContext, useContext, useEffect } from 'react'
import { defaultConfig } from './presets'
import type { EventConfig } from './types'

export interface EventCtxValue { ev: EventConfig; version: number; reload: () => void }

export const EventCtx = createContext<EventCtxValue>({ ev: defaultConfig(), version: 0, reload: () => undefined })

/** The live configuration (the seed preset outside a provider, e.g. in tests). */
export const useEvent = (): EventConfig => useContext(EventCtx).ev
export const useEventCtx = (): EventCtxValue => useContext(EventCtx)

/** Reload the configuration when the server reports a different version than this screen has. */
export function useConfigVersion(version: number | undefined) {
  const { version: have, reload } = useContext(EventCtx)
  useEffect(() => { if (version !== undefined && version !== have) reload() }, [version, have, reload])
}
