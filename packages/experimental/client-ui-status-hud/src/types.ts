/**
 * Shared pure types for the Session status HUD projection and browser broadcast panel.
 * Free of runtime imports so both Host and Client programs consume the same definitions.
 * @module @deepseek-ai/dsh-client-ui-status-hud/types
 */

import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'

/** High-level execution phase shown on the status HUD badge and headline. */
export type StatusHudPhase = 'idle' | 'running' | 'attention' | 'done' | 'error' | 'aborted'

/** Event category that produces a short spoken and logged announcement. */
export type StatusHudAnnouncementKind = 'attention' | 'completed' | 'error' | 'aborted' | 'milestone'

/** Delivery urgency for an announcement; `high` marks items requiring human attention or failure handling. */
export type StatusHudAnnouncementPriority = 'normal' | 'high'

/** Summarized progress of the latest `todo/write` snapshot in a Session. */
export interface StatusHudTodoProgress {
  /** Number of items marked `completed`. */
  readonly completed: number
  /** Total number of items in the list. */
  readonly total: number
  /** First `in_progress` item text, or the first `pending` item when none is active. */
  readonly activeItem: string | null
}

/** One key-milestone event retained for the recent broadcast list and spoken dedup watermark. */
export interface StatusHudAnnouncement {
  /** Monotonic Session event sequence number used to avoid re-speaking history. */
  readonly seq: number
  /** Unix epoch milliseconds when the source event was logged. */
  readonly time: number
  /** Category selecting the localized announcement template. */
  readonly kind: StatusHudAnnouncementKind
  /** Urgency level for optional filtering or emphasis on downstream devices. */
  readonly priority: StatusHudAnnouncementPriority
  /** Verbatim factual context (tool name, error message, active todo, or assistant excerpt). */
  readonly detail: string | null
  /** Completed todo count at the moment of the announcement. */
  readonly completedTodos: number
  /** Total todo count at the moment of the announcement. */
  readonly totalTodos: number
}

/** Wire-safe summary snapshot delivered to the Web panel and reusable by smart-glasses clients. */
export interface StatusHudView {
  /** Current coarse lifecycle phase. */
  readonly phase: StatusHudPhase
  /** Active or most recent turn number (`0` before the first turn). */
  readonly turn: number
  /** Active or most recent step number within the current turn (`0` before the first step). */
  readonly step: number
  /** Epoch milliseconds when the active or most recent turn started. */
  readonly turnStartedAt: number | null
  /** Epoch milliseconds of the last folded HUD-relevant event. */
  readonly updatedAt: number | null
  /** Concise label of the latest in-flight tool call, when any. */
  readonly currentAction: string | null
  /** Pending approval reason or tool name when `phase === 'attention'`. */
  readonly attentionReason: string | null
  /** Short plain-text excerpt of the latest assistant message. */
  readonly lastAssistantExcerpt: string | null
  /** Latest turn error message when the turn failed. */
  readonly lastErrorMessage: string | null
  /** Latest todo list progress, or `null` before the first `todo/write`. */
  readonly todos: StatusHudTodoProgress | null
  /** Chronological list of the latest milestone announcements (newest last, capped at 10). */
  readonly announcements: readonly StatusHudAnnouncement[]
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Concise Session status summary and key-milestone announcements for the HUD panel and voice broadcast. */
    statusHud: SessionProjectionSummaryExcluded<StatusHudView>
  }
}
