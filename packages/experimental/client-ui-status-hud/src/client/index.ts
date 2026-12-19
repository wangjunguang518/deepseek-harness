/**
 * Browser plugin entry: registers the `statusHud` summary card and title badge in
 * `ui-session-panel` and manages the Web Speech broadcast controller lifetime.
 * @module @deepseek-ai/dsh-client-ui-status-hud/client
 */

import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
// Type-only: pulls Session Controller service declaration (`ctx.sessions`).
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: pulls locale service declaration (`ctx.locale`).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls slot registry declaration (`ctx.slots`).
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: pulls Session standard `useProjection` merge.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// Type-only: pulls Session panel section slot declarations.
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { createStatusHudController } from './controller.ts'
import { createWebSpeechAdapter } from './speech.ts'
import { StatusHudSection, StatusHudTitleBadge, type StatusHudSectionInjected } from './StatusHudSection.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh } from './locales.ts'

export type {} from './locales.ts'
export type {} from '../types.ts'

const SECTION_ID = 'status-hud'

/** Required Client services for slot registration, live Session projection reads, and copy. */
export const inject = ['slots', 'sessions', 'locale']

/**
 * Mount the status HUD dictionaries, broadcast controller, and Session panel entries.
 * @param ctx - Client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-status-hud: dictionaries')
  const t = ctx.locale.bind(NS)
  const controller = createStatusHudController({
    sessions: ctx.sessions,
    t,
    getLocaleId: () => ctx.locale.getSnapshot().active,
    adapter: createWebSpeechAdapter(),
    storage: typeof globalThis.localStorage === 'undefined' ? undefined : globalThis.localStorage,
  })
  ctx.effect(() => () => { controller.dispose() }, 'ui-status-hud: controller')

  const sectionFace = (sessionId: SessionId): StatusHudSectionInjected => ({
    hooks: {
      broadcast: controller.observable,
    },
    watchSession: () => controller.watchSession(sessionId),
    setAutoBroadcast: (next) => { controller.setAutoBroadcast(next) },
    speakCurrentSummary: () => { controller.speakCurrentSummary(sessionId) },
    replayAnnouncement: (entry) => { controller.replayAnnouncement(entry) },
    stopSpeaking: () => { controller.stopSpeaking() },
  })

  ctx.slots.inject('conversation.session.panel.section', function* () {
    yield ctx.slots.register({
      name: 'conversation.session.panel.section',
      id: SECTION_ID,
      order: 50,
      label: () => t('section.title'),
      locale: NS,
      inject: sectionFace,
    }, StatusHudSection)
    yield ctx.slots.register({
      name: 'conversation.session.panel.section.actions',
      key: SECTION_ID,
      locale: NS,
    }, StatusHudTitleBadge)
  })
}
