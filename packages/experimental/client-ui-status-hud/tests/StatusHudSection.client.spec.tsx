// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { StatusHudView } from '../src/types.ts'
import type { StatusHudBroadcastState } from '../src/client/controller.ts'
import { StatusHudSection } from '../src/client/StatusHudSection.tsx'
import { zh, type StatusHudKey } from '../src/client/locales.ts'

afterEach(cleanup)

function translate(key: StatusHudKey, vars?: Record<string, string | number>): string {
  let out: string = zh[key]
  if (vars !== undefined) {
    for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v))
  }
  return out
}

function renderSection(hud: StatusHudView | undefined, overrides?: Partial<{
  broadcast: StatusHudBroadcastState
  setAutoBroadcast: (next: boolean) => void
  speakCurrentSummary: () => void
  replayAnnouncement: (entry: StatusHudView['announcements'][number]) => void
  stopSpeaking: () => void
  watchSession: () => () => void
}>) {
  const broadcast: StatusHudBroadcastState = overrides?.broadcast ?? {
    autoBroadcast: true,
    speaking: false,
    supported: true,
    lastSpokenSeq: null,
  }
  const setAutoBroadcast = overrides?.setAutoBroadcast ?? vi.fn()
  const speakCurrentSummary = overrides?.speakCurrentSummary ?? vi.fn()
  const replayAnnouncement = overrides?.replayAnnouncement ?? vi.fn()
  const stopSpeaking = overrides?.stopSpeaking ?? vi.fn()
  const watchSession = overrides?.watchSession ?? vi.fn(() => () => {})

  render(
    <StatusHudSection
      sessionId={brandString<SessionId>('session-1')}
      presentation="docked"
      dismissOverlay={vi.fn()}
      useSession={(() => undefined) as never}
      useProjection={(() => hud) as never}
      useBroadcast={((selector?: (state: StatusHudBroadcastState) => unknown) =>
        selector === undefined ? broadcast : selector(broadcast)) as never}
      watchSession={watchSession}
      setAutoBroadcast={setAutoBroadcast}
      speakCurrentSummary={speakCurrentSummary}
      replayAnnouncement={replayAnnouncement}
      stopSpeaking={stopSpeaking}
      t={translate as never}
    />,
  )
  return { setAutoBroadcast, speakCurrentSummary, replayAnnouncement, stopSpeaking, watchSession }
}

describe('StatusHudSection', () => {
  it('renders nothing before the statusHud projection arrives', () => {
    const { container } = render(
      <StatusHudSection
        sessionId={brandString<SessionId>('session-1')}
        presentation="docked"
        dismissOverlay={vi.fn()}
        useSession={(() => undefined) as never}
        useProjection={(() => undefined) as never}
        useBroadcast={((selector?: (state: StatusHudBroadcastState) => unknown) => {
          const state: StatusHudBroadcastState = { autoBroadcast: true, speaking: false, supported: true, lastSpokenSeq: null }
          return selector === undefined ? state : selector(state)
        }) as never}
        watchSession={() => () => {}}
        setAutoBroadcast={vi.fn()}
        speakCurrentSummary={vi.fn()}
        replayAnnouncement={vi.fn()}
        stopSpeaking={vi.fn()}
        t={translate as never}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('shows running summary, todo progress bar, current action, and handles controls', () => {
    const announcement = {
      seq: 3,
      time: new Date('2026-12-19T06:20:00Z').getTime(),
      kind: 'milestone' as const,
      priority: 'normal' as const,
      detail: 'Run unit tests',
      completedTodos: 2,
      totalTodos: 4,
    }
    const hud: StatusHudView = {
      phase: 'running',
      turn: 1,
      step: 4,
      turnStartedAt: Date.now() - 84_000,
      updatedAt: Date.now(),
      currentAction: 'bash pnpm test',
      attentionReason: null,
      lastAssistantExcerpt: null,
      lastErrorMessage: null,
      todos: { completed: 2, total: 4, activeItem: 'Run unit tests' },
      announcements: [announcement],
    }

    const actions = renderSection(hud)
    expect(actions.watchSession).toHaveBeenCalledTimes(1)
    expect(screen.getByText('运行中 · 第 4 步')).toBeTruthy()
    expect(screen.getByText('已完成 2/4 项：Run unit tests')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50')
    expect(screen.getByText('当前动作: bash pnpm test')).toBeTruthy()

    fireEvent.click(screen.getByRole('switch'))
    expect(actions.setAutoBroadcast).toHaveBeenCalledWith(false)

    fireEvent.click(screen.getByRole('button', { name: '试听' }))
    expect(actions.speakCurrentSummary).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /重播/ }))
    expect(actions.replayAnnouncement).toHaveBeenCalledWith(announcement)
  })

  it('shows Stop button while speaking and disables controls when speech is unsupported', () => {
    const hud: StatusHudView = {
      phase: 'error',
      turn: 2,
      step: 1,
      turnStartedAt: 1_000,
      updatedAt: 5_000,
      currentAction: null,
      attentionReason: null,
      lastAssistantExcerpt: null,
      lastErrorMessage: 'API timeout',
      todos: null,
      announcements: [],
    }
    const speakingActions = renderSection(hud, {
      broadcast: { autoBroadcast: true, speaking: true, supported: true, lastSpokenSeq: null },
    })
    fireEvent.click(screen.getByRole('button', { name: '停止' }))
    expect(speakingActions.stopSpeaking).toHaveBeenCalledTimes(1)

    cleanup()
    renderSection(hud, {
      broadcast: { autoBroadcast: true, speaking: false, supported: false, lastSpokenSeq: null },
    })
    expect(screen.getByText('当前浏览器不支持语音合成')).toBeTruthy()
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '试听' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
