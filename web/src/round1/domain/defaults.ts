// Event defaults for Round 1, in one place. Shared by the API (api/src/round1) and the web app.
// shortcut: these are compile-time constants; a later task replaces this module with
// admin-edited event config (k, cut sizes, categories, stages, ...). Read event values from
// here, never inline them elsewhere.

/** Judges per entry when the operator does not choose k. */
export const DEFAULT_K = 5

/** Size of the cut line (Top N) when the caller does not pass one. */
export const DEFAULT_TOP_N = 30

/** Entry categories: id (stored, validated on import) and label (shown). */
export const CATEGORIES = [
  { id: 'education', name: 'Education' },
  { id: 'health', name: 'Health' },
  { id: 'environment', name: 'Environment' },
  { id: 'finance', name: 'Finance' },
  { id: 'govtech', name: 'GovTech' },
] as const

/** What the operator types to reset Round 1 data, before and after the lock. */
export const RESET_PHRASE = 'RESET'
export const RESET_LOCKED_PHRASE = 'RESET LOCKED ROUND'
