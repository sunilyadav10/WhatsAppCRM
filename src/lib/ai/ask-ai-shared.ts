/**
 * Browser-safe constants for the Ask AI step / node. The runtime lives
 * in `./ask-ai` (server only); validators and builders import from here.
 */
export type AskAiOutput = 'reply' | 'save'

export const ASK_AI_MAX_INSTRUCTIONS = 1000
/** Longest value kept from a `save` answer. Keeps variables tidy and
 *  stops a runaway answer from bloating run state. */
export const ASK_AI_MAX_SAVED = 500
/** Variable names: letters, digits and underscores, so they work in
 *  `{{ vars.name }}` and in flow `{{vars.name}}` interpolation. */
export const ASK_AI_VAR_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/
export const ASK_AI_DEFAULT_VAR = 'ai_answer'
