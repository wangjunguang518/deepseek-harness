/** Session panel section rendering the rule-based status HUD summary card and broadcast controls. */

import { useEffect, useState, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button, IconSpeakerOutlineRegular, IconStopFillRegular, StateDot, Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  HostObservable, InjectFace, PropsLocale, PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: pulls Session standard `useProjection` and `sessionId` runtime props.
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
// Type-only: pulls Session panel section slot declarations.
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { StatusHudAnnouncement } from '../types.ts'
import type { StatusHudBroadcastState } from './controller.ts'
import {
  formatAnnouncementText, formatClockTime, formatElapsed, formatHeadlineSummary,
  formatPhaseLabel, phaseToDotState,
} from './format.ts'
import type { NS } from './locales.ts'
import css from './StatusHud.module.css'

/** Maximum recent broadcast items shown inside the compact panel card. */
const VISIBLE_ANNOUNCEMENTS = 4

/** Business face injected into the `status-hud` Session panel section. */
export interface StatusHudSectionInjected {
  /** Shared broadcast toggle and speaking-state observable; bound as `useBroadcast`. */
  readonly hooks: {
    readonly broadcast: HostObservable<StatusHudBroadcastState>
  }
  /** Subscribe live broadcast watching for the mounted Session; returns its release callback. */
  readonly watchSession: () => () => void
  /** Persist and update automatic broadcast on key milestones. */
  readonly setAutoBroadcast: (next: boolean) => void
  /** Speak the current Session summary immediately for testing or glance-free check-ins. */
  readonly speakCurrentSummary: () => void
  /** Replay one logged announcement entry. */
  readonly replayAnnouncement: (entry: StatusHudAnnouncement) => void
  /** Stop any speech synthesis utterance currently in progress. */
  readonly stopSpeaking: () => void
}

/** Composed props for the `status-hud` Session panel section component. */
export type StatusHudSectionProps =
  PropsRuntime<'conversation.session.panel.section'>
  & InjectFace<StatusHudSectionInjected>
  & PropsLocale<typeof NS>

/** Composed props for the compact status badge in the section title row. */
export type StatusHudTitleBadgeProps =
  PropsRuntime<'conversation.session.panel.section.actions'>
  & PropsLocale<typeof NS>

/**
 * Render the compact status label beside the section title.
 * @param props - Session standard props and bound translator.
 * @returns a status badge or `null` when idle or unloaded.
 */
export function StatusHudTitleBadge({ useProjection, t }: StatusHudTitleBadgeProps): ReactNode {
  const hud = useProjection('statusHud')
  if (hud === undefined) return null
  switch (hud.phase) {
    case 'running':
      return <span className={clsx(css.titleBadge, css.titleBadgeRunning)}>{t('badge.running')}</span>
    case 'attention':
      return <span className={clsx(css.titleBadge, css.titleBadgeAttention)}>{t('badge.attention')}</span>
    case 'done':
      return <span className={clsx(css.titleBadge, css.titleBadgeDone)}>{t('badge.done')}</span>
    case 'error':
      return <span className={clsx(css.titleBadge, css.titleBadgeError)}>{t('badge.error')}</span>
    case 'idle':
    case 'aborted':
      return null
  }
}

/**
 * Render the Session status HUD summary card, progress bar, current action line,
 * broadcast switch, preview/stop button, and replayable recent broadcast list.
 * @param props - runtime props, broadcast controls, and bound translator.
 * @returns the HUD section body, or `null` before the `statusHud` projection arrives.
 */
export function StatusHudSection({
  useProjection,
  useBroadcast,
  watchSession,
  setAutoBroadcast,
  speakCurrentSummary,
  replayAnnouncement,
  stopSpeaking,
  t,
}: StatusHudSectionProps): ReactNode {
  const hud = useProjection('statusHud')
  const broadcast = useBroadcast(state => state)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => watchSession(), [watchSession])

  const isActive = hud !== undefined && (hud.phase === 'running' || hud.phase === 'attention')
  const turnStartedAt = hud?.turnStartedAt ?? null

  useEffect(() => {
    if (!isActive || turnStartedAt === null) return
    setNowMs(Date.now())
    const timer = setInterval(() => { setNowMs(Date.now()) }, 1000)
    return () => { clearInterval(timer) }
  }, [isActive, turnStartedAt])

  if (hud === undefined) return null

  const phaseLabel = formatPhaseLabel(hud.phase, t)
  const statusText = hud.step > 0 ? `${phaseLabel} · ${t('step.label', { step: String(hud.step) })}` : phaseLabel
  const headline = formatHeadlineSummary(hud, t)
  const progressRatio = hud.todos !== null && hud.todos.total > 0
    ? Math.min(100, Math.round((hud.todos.completed / hud.todos.total) * 100))
    : null
  const detailLine = hud.phase === 'attention' && hud.attentionReason !== null
    ? `${t('attention.label')}: ${hud.attentionReason}`
    : hud.currentAction !== null
      ? `${t('action.label')}: ${hud.currentAction}`
      : null
  const elapsed = hud.turnStartedAt !== null
    ? formatElapsed(hud.turnStartedAt, isActive ? nowMs : (hud.updatedAt ?? hud.turnStartedAt))
    : null
  const recent = hud.announcements.slice(-VISIBLE_ANNOUNCEMENTS).reverse()

  return (
    <div className={css.root} data-status-hud-phase={hud.phase}>
      <div className={css.controlsRow}>
        <span className={css.toggleLabel}>
          <Switch
            checked={broadcast.autoBroadcast}
            onChange={setAutoBroadcast}
            label={t('broadcast.aria')}
            disabled={!broadcast.supported}
            title={broadcast.supported ? undefined : t('broadcast.unsupported')}
          />
          <span>{t('broadcast.label')}</span>
        </span>
        {broadcast.speaking
          ? (
            <Button
              variant="outline"
              size="sm"
              icon={<IconStopFillRegular />}
              onClick={stopSpeaking}
            >
              {t('broadcast.stop')}
            </Button>
          )
          : (
            <Button
              variant="outline"
              size="sm"
              icon={<IconSpeakerOutlineRegular />}
              disabled={!broadcast.supported}
              title={broadcast.supported ? undefined : t('broadcast.unsupported')}
              onClick={speakCurrentSummary}
            >
              {t('broadcast.test')}
            </Button>
          )}
      </div>

      {!broadcast.supported && (
        <span className={css.unsupportedNote}>{t('broadcast.unsupported')}</span>
      )}

      <div className={css.statusRow}>
        <span
          className={clsx(
            css.statusPill,
            hud.phase === 'attention' && css.statusPillAttention,
            hud.phase === 'error' && css.statusPillError,
            hud.phase === 'done' && css.statusPillDone,
          )}
        >
          <StateDot state={phaseToDotState(hud.phase)} />
          <span className={css.statusText}>{statusText}</span>
        </span>
        {elapsed !== null && <span className={css.elapsed}>{elapsed}</span>}
      </div>

      <div
        className={clsx(
          css.summaryCard,
          hud.phase === 'attention' && css.summaryCardAttention,
          hud.phase === 'error' && css.summaryCardError,
        )}
      >
        <p className={css.headline}>{headline}</p>
        {progressRatio !== null && (
          <div
            className={css.progressTrack}
            role="progressbar"
            aria-valuenow={progressRatio}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={css.progressFill} style={{ width: `${progressRatio}%` }} />
          </div>
        )}
        {detailLine !== null && <p className={css.actionLine} title={detailLine}>{detailLine}</p>}
      </div>

      <div className={css.recentSection}>
        <span className={css.recentHeader}>{t('broadcast.recent')}</span>
        {recent.length === 0
          ? <p className={css.recentEmpty}>{t('broadcast.empty')}</p>
          : (
            <ul className={css.recentList}>
              {recent.map((entry) => {
                const spoken = formatAnnouncementText(entry, t)
                return (
                  <li key={`${entry.seq}-${entry.kind}`}>
                    <button
                      type="button"
                      className={css.recentButton}
                      disabled={!broadcast.supported}
                      aria-label={t('broadcast.replayAria', { text: spoken })}
                      onClick={() => { replayAnnouncement(entry) }}
                    >
                      <span className={css.recentIcon} aria-hidden="true">
                        <IconSpeakerOutlineRegular />
                      </span>
                      <span className={css.recentTime}>{formatClockTime(entry.time)}</span>
                      <span className={css.recentText}>{spoken}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
      </div>
    </div>
  )
}
