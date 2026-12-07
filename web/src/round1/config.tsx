// The configuration the Round 1 screens read: every label, text and timing comes from here.
// Before the server answers, the defaults module is the fallback (the only place with literal values).
import { createContext, useContext } from 'react'
import { defaultConfig, type Round1Config, type TextKey } from './domain/defaults'
import { fmt } from './domain/text'

export interface ConfigValue { config: Round1Config; version: number }

export const ConfigContext = createContext<ConfigValue>({ config: defaultConfig(), version: 0 })

/** The current configuration and a text lookup with {placeholders}. */
export function useCfg() {
  const { config } = useContext(ConfigContext)
  const t = (key: TextKey, vars?: Record<string, string | number>) => fmt(config.texts[key], vars)
  return { c: config, t }
}
