import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createAssistantMessage, createToolResultMessage, MessageId, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset, SessionSeq, type SessionEvent, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session'
import { ApprovalRequestId } from '@deepseek-ai/dsh-user-approval/types'
import { statusHudProjectionDefinition, type StatusHudState } from '../src/projection.ts'

const HEADER: SessionHeader = {
  version: 4,
  id: brandString<SessionId>('session-hud-test'),
  createdAt: 1_000,
  isSeeded: false,
}

function initState(): StatusHudState {
  return statusHudProjectionDefinition.init(HEADER, SessionLogOffset(0))
}

function makeEvent<K extends SessionEvent['type']>(
  seq: number,
  time: number,
  type: K,
  data: Extract<SessionEvent, { type: K }>['data'],
): SessionEvent {
  return { seq: SessionSeq(seq), time, type, data } as SessionEvent
}

function fold(events: readonly SessionEvent[], start: StatusHudState = initState()): StatusHudState {
  let state = start
  for (const event of events) {
    state = statusHudProjectionDefinition.apply(state, event)
  }
  return state
}

describe('statusHud projection', () => {
  it('folds a full lifecycle including tools, todos, approvals, excerpt, and completion', () => {
    const callId = ToolCallId('call-1')
    const approvalId = ApprovalRequestId('approval-1')
    const assistantMsg = createAssistantMessage({
      id: MessageId('msg-1'),
      content: [
        { type: 'text', text: 'Updated auth timeout logic.\n```ts\nconst x = 1\n```' },
      ],
      source: { kind: 'model', provider: 'deepseek', model: 'deepseek-chat' },
    })

    const events: SessionEvent[] = [
      makeEvent(0, 10_000, 'turn/start', { turn: 1 }),
      makeEvent(1, 10_100, 'step/start', { turn: 1, step: 1 }),
      makeEvent(2, 10_200, 'todo/write', {
        todos: [
          { content: 'Inspect logs', status: 'completed' },
          { content: 'Fix OAuth timeout', status: 'in_progress' },
          { content: 'Run unit tests', status: 'pending' },
        ],
      }),
      makeEvent(3, 10_300, 'tool/call', {
        turn: 1,
        step: 1,
        callId,
        name: 'bash',
        arguments: JSON.stringify({ command: 'pnpm test src/auth.spec.ts' }),
      }),
      makeEvent(4, 10_400, 'approval/asked', {
        id: approvalId,
        toolName: 'bash',
        callId,
        reason: 'Needs shell approval',
      }),
    ]

    const waiting = fold(events)
    const waitingView = statusHudProjectionDefinition.wire.view(waiting)
    expect(waitingView.phase).toBe('attention')
    expect(waitingView.turn).toBe(1)
    expect(waitingView.step).toBe(1)
    expect(waitingView.currentAction).toBe('bash pnpm test src/auth.spec.ts')
    expect(waitingView.attentionReason).toBe('Needs shell approval')
    expect(waitingView.todos).toEqual({
      completed: 1,
      total: 3,
      activeItem: 'Fix OAuth timeout',
    })
    expect(waitingView.announcements.map(a => a.kind)).toEqual(['milestone', 'attention'])

    const settled = fold([
      makeEvent(5, 11_000, 'approval/decided', { id: approvalId, outcome: 'allowed-once' }),
      makeEvent(6, 11_500, 'tool/result', {
        turn: 1,
        step: 1,
        message: createToolResultMessage({
          id: MessageId('msg-tool-1'),
          callId,
          content: [{ type: 'text', text: 'ok' }],
        }),
      }),
      makeEvent(7, 12_000, 'assistant/message', {
        turn: 1,
        step: 1,
        message: assistantMsg,
        stream: [],
      }),
      makeEvent(8, 12_500, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ], waiting)

    const doneView = statusHudProjectionDefinition.wire.view(settled)
    expect(doneView.phase).toBe('done')
    expect(doneView.currentAction).toBeNull()
    expect(doneView.attentionReason).toBeNull()
    expect(doneView.lastAssistantExcerpt).toBe('Updated auth timeout logic.')
    expect(doneView.announcements.map(a => a.kind)).toEqual(['milestone', 'attention', 'completed'])
    expect(doneView.announcements[2]?.detail).toBe('Updated auth timeout logic.')
  })

  it('keeps state and view references stable for unrelated events', () => {
    const start = fold([makeEvent(0, 1_000, 'turn/start', { turn: 1 })])
    const view1 = statusHudProjectionDefinition.wire.view(start)
    const afterUnrelated = statusHudProjectionDefinition.apply(
      start,
      makeEvent(1, 1_100, 'request/context', { provider: 'deepseek', model: 'deepseek-chat' }),
    )
    expect(afterUnrelated).toBe(start)
    expect(statusHudProjectionDefinition.wire.view(afterUnrelated)).toBe(view1)
  })

  it('falls back to the tool name when tool/call arguments are invalid JSON', () => {
    const state = fold([
      makeEvent(0, 1_000, 'turn/start', { turn: 1 }),
      makeEvent(1, 1_100, 'tool/call', {
        turn: 1,
        step: 1,
        callId: ToolCallId('call-bad'),
        name: 'read_file',
        arguments: '{"path":',
      }),
    ])
    expect(statusHudProjectionDefinition.wire.view(state).currentAction).toBe('read_file')
  })

  it('throttles consecutive todo milestones within 15 seconds and caps announcements at 10', () => {
    const events: SessionEvent[] = [
      makeEvent(0, 10_000, 'turn/start', { turn: 1 }),
      makeEvent(1, 11_000, 'todo/write', {
        todos: [
          { content: 'a', status: 'completed' },
          { content: 'b', status: 'pending' },
          { content: 'c', status: 'pending' },
        ],
      }),
      makeEvent(2, 15_000, 'todo/write', {
        todos: [
          { content: 'a', status: 'completed' },
          { content: 'b', status: 'completed' },
          { content: 'c', status: 'pending' },
        ],
      }),
    ]
    const throttled = fold(events)
    expect(throttled.announcements).toHaveLength(1)

    const manyApprovals = Array.from({ length: 12 }, (_, idx) => makeEvent(
      idx + 10,
      30_000 + idx * 1000,
      'approval/asked',
      { id: ApprovalRequestId(`a-${idx}`), toolName: `tool-${idx}` },
    ))
    const capped = fold(manyApprovals, throttled)
    expect(capped.announcements).toHaveLength(10)
    expect(capped.announcements[0]?.detail).toBe('tool-2')
    expect(capped.announcements[9]?.detail).toBe('tool-11')
  })

  it('records error and aborted turn endings accurately', () => {
    const failed = fold([
      makeEvent(0, 1_000, 'turn/start', { turn: 1 }),
      makeEvent(1, 2_000, 'turn/end', {
        turn: 1,
        reason: { kind: 'error', error: { message: 'Network timeout', code: 'NETWORK' } },
      }),
    ])
    const failedView = statusHudProjectionDefinition.wire.view(failed)
    expect(failedView.phase).toBe('error')
    expect(failedView.lastErrorMessage).toBe('Network timeout')
    expect(failedView.announcements[0]?.priority).toBe('high')

    const aborted = fold([
      makeEvent(2, 3_000, 'turn/start', { turn: 2 }),
      makeEvent(3, 4_000, 'turn/end', { turn: 2, reason: { kind: 'aborted', reason: 'user' } }),
    ], failed)
    const abortedView = statusHudProjectionDefinition.wire.view(aborted)
    expect(abortedView.phase).toBe('aborted')
    expect(abortedView.announcements[1]?.kind).toBe('aborted')
  })

  it('produces identical state after JSON checkpoint restore plus suffix replay', () => {
    const prefix = [
      makeEvent(0, 10_000, 'turn/start', { turn: 1 }),
      makeEvent(1, 10_100, 'step/start', { turn: 1, step: 1 }),
      makeEvent(2, 10_200, 'todo/write', {
        todos: [
          { content: 'One', status: 'completed' },
          { content: 'Two', status: 'in_progress' },
        ],
      }),
    ]
    const suffix = [
      makeEvent(3, 30_000, 'approval/asked', {
        id: ApprovalRequestId('ap-1'),
        toolName: 'bash',
      }),
      makeEvent(4, 31_000, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ]

    const full = fold([...prefix, ...suffix])
    const checkpoint = statusHudProjectionDefinition.stateSchema.parse(
      JSON.parse(JSON.stringify(fold(prefix))),
    )
    const resumed = fold(suffix, checkpoint)
    expect(resumed).toEqual(full)
    expect(statusHudProjectionDefinition.wire.viewSchema.parse(
      statusHudProjectionDefinition.wire.view(resumed),
    )).toEqual(statusHudProjectionDefinition.wire.view(full))
  })
})
