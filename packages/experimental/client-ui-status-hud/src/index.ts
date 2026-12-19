/**
 * Host entry for the opt-in status HUD plugin: registers the `statusHud` projection
 * unit on `ctx.sessionProjections` so live Sessions stream compact summary snapshots
 * to the browser panel without extra model calls.
 * @module @deepseek-ai/dsh-client-ui-status-hud
 */

import type { Context } from '@deepseek-ai/cordis'
// Type-only: resolves the required ctx.sessionProjections service declaration.
import type {} from '@deepseek-ai/dsh-session-projection'
import { statusHudProjectionDefinition } from './projection.ts'

export type * from './types.ts'

/** Cordis plugin name. */
export const name = 'client-ui-status-hud'
/** Projection registry required to publish `statusHud` snapshots. */
export const inject = ['sessionProjections']

/**
 * Register the `statusHud` projection unit on the calling fiber; unloading removes it.
 * @param ctx - Host context carrying `sessionProjections`.
 * @returns when registration completes.
 */
export async function apply(ctx: Context): Promise<void> {
  await ctx.sessionProjections.register(statusHudProjectionDefinition)
}
