/** Pure formatting helpers turning `StatusHudView` snapshots into concise display and spoken text. */

import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { StatusHudAnnouncement, StatusHudPhase, StatusHudView } from '../types.ts'
import type { StatusHudKey } from './locales.ts'

type HudTranslate = Translate<StatusHudKey>

/**
 * Map a HUD phase to the shared `StateDot` visual state.
 * @param phase - current HUD phase.
 * @returns matching `StateDotState`.
 */
export function phaseToDotState(phase: StatusHudPhase): StateDotState {
  switch (phase) {
    case 'running':
      return 'ongoing'
    case 'attention':
      return 'warning'
    case 'done':
      return 'done'
    case 'error':
      return 'error'
    case 'aborted':
    case 'idle':
      return 'idle'
  }
}

/**
 * Format the localized single-line badge label for a HUD phase.
 * @param phase - current HUD phase.
 * @param t - bound `statusHud` translator.
 * @returns localized phase label.
 */
export function formatPhaseLabel(phase: StatusHudPhase, t: HudTranslate): string {
  switch (phase) {
    case 'idle':
      return t('phase.idle')
    case 'running':
      return t('phase.running')
    case 'attention':
      return t('phase.attention')
    case 'done':
      return t('phase.done')
    case 'error':
      return t('phase.error')
    case 'aborted':
      return t('phase.aborted')
  }
}

/**
 * Build the headline summary shown inside the focal HUD card.
 * @param view - current HUD projection snapshot.
 * @param t - bound `statusHud` translator.
 * @returns concise localized headline sentence.
 */
export function formatHeadlineSummary(view: StatusHudView, t: HudTranslate): string {
  switch (view.phase) {
    case 'idle':
      return t('summary.idle')
    case 'running': {
      if (view.todos !== null && view.todos.total > 0) {
        if (view.todos.activeItem !== null) {
          return t('summary.runningWithActive', {
            completed: String(view.todos.completed),
            total: String(view.todos.total),
            active: view.todos.activeItem,
          })
        }
        return t('summary.runningWithTodos', {
          completed: String(view.todos.completed),
          total: String(view.todos.total),
        })
      }
      return t('summary.running')
    }
    case 'attention':
      return view.attentionReason !== null
        ? t('summary.attention', { reason: view.attentionReason })
        : t('summary.attentionGeneric')
    case 'done':
      if (view.lastAssistantExcerpt !== null) {
        return t('summary.doneWithExcerpt', { excerpt: view.lastAssistantExcerpt })
      }
      if (view.todos !== null && view.todos.total > 0) {
        return t('summary.doneWithTodos', {
          completed: String(view.todos.completed),
          total: String(view.todos.total),
        })
      }
      return t('summary.done')
    case 'error':
      return view.lastErrorMessage !== null
        ? t('summary.error', { message: view.lastErrorMessage })
        : t('summary.errorGeneric')
    case 'aborted':
      return t('summary.aborted')
  }
}

/**
 * Format one announcement entry into a short sentence suitable for speech and the recent log.
 * @param entry - announcement recorded by the `statusHud` projection.
 * @param t - bound `statusHud` translator.
 * @returns localized spoken sentence.
 */
export function formatAnnouncementText(entry: StatusHudAnnouncement, t: HudTranslate): string {
  switch (entry.kind) {
    case 'attention':
      return entry.detail !== null
        ? t('announce.attention', { detail: entry.detail })
        : t('announce.attentionGeneric')
    case 'completed':
      if (entry.detail !== null) return t('announce.completed', { detail: entry.detail })
      if (entry.totalTodos > 0) {
        return t('announce.completedWithTodos', {
          completed: String(entry.completedTodos),
          total: String(entry.totalTodos),
        })
      }
      return t('announce.completedGeneric')
    case 'error':
      return entry.detail !== null
        ? t('announce.error', { detail: entry.detail })
        : t('announce.errorGeneric')
    case 'aborted':
      return t('announce.aborted')
    case 'milestone':
      return entry.detail !== null
        ? t('announce.milestone', {
          completed: String(entry.completedTodos),
          total: String(entry.totalTodos),
          detail: entry.detail,
        })
        : t('announce.milestoneGeneric', {
          completed: String(entry.completedTodos),
          total: String(entry.totalTodos),
        })
  }
}

/**
 * Format elapsed duration as `MM:SS` (or `H:MM:SS` once an hour passes).
 * @param startedAt - turn start epoch milliseconds.
 * @param nowMs - current epoch milliseconds.
 * @returns compact timer text.
 */
export function formatElapsed(startedAt: number, nowMs: number): string {
  const totalSeconds = Math.max(0, Math.floor((nowMs - startedAt) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

/**
 * Format an event epoch timestamp as local `HH:MM`.
 * @param epochMs - Unix epoch milliseconds.
 * @returns local 24-hour clock string.
 */
export function formatClockTime(epochMs: number): string {
  const date = new Date(epochMs)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}
