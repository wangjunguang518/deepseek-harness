import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { StatusHudView } from '../src/types.ts'
import { AUTO_BROADCAST_STORAGE_KEY, createStatusHudController, type KeyValueStorage } from '../src/client/controller.ts'
import { zh, type StatusHudKey } from '../src/client/locales.ts'
import type { SpeechBroadcastAdapter } from '../src/client/speech.ts'

function translate(key: StatusHudKey, vars?: Record<string, string | number>): string {
  let out: string = zh[key]
  if (vars !== undefined) {
    for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v))
  }
  return out
}

function createFakeAdapter(supported = true): SpeechBroadcastAdapter & {
  spoken: { text: string; localeId: string }[]
  stops: number
  emitSpeaking: (value: boolean) => void
} {
  const listeners = new Set<(speaking: boolean) => void>()
  const adapter = {
    spoken: [] as { text: string; localeId: string }[],
    stops: 0,
    isSupported: () => supported,
    speak: (text: string, localeId: string) => {
      adapter.spoken.push({ text, localeId })
    },
    stop: () => {
      adapter.stops += 1
    },
    subscribeSpeaking: (listener: (speaking: boolean) => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    emitSpeaking: (value: boolean) => {
      for (const listener of listeners) listener(value)
    },
  }
  return adapter
}

function createMemoryStorage(initial?: Record<string, string>): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value) },
  }
}

function createFakeProjectionFace(initial: StatusHudView | undefined) {
  let current = initial
  const listeners = new Set<() => void>()
  return {
    face: {
      getSnapshot: () => current,
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    publish: (next: StatusHudView) => {
      current = next
      for (const listener of listeners) listener()
    },
    listenerCount: () => listeners.size,
  }
}

const BASE_VIEW: StatusHudView = {
  phase: 'idle',
  turn: 0,
  step: 0,
  turnStartedAt: null,
  updatedAt: null,
  currentAction: null,
  attentionReason: null,
  lastAssistantExcerpt: null,
  lastErrorMessage: null,
  todos: null,
  announcements: [],
}

describe('createStatusHudController', () => {
  const sessionId = brandString<SessionId>('s-1')

  it('never speaks historical announcements on initial attach, and speaks only new ones', () => {
    const adapter = createFakeAdapter()
    const storage = createMemoryStorage()
    const projection = createFakeProjectionFace({
      ...BASE_VIEW,
      phase: 'done',
      announcements: [{
        seq: 5,
        time: 1_000,
        kind: 'completed',
        priority: 'normal',
        detail: 'old task',
        completedTodos: 1,
        totalTodos: 1,
      }],
    })
    const controller = createStatusHudController({
      sessions: { binding: () => ({ session: { projections: { faceOf: () => projection.face } } }) } as never,
      t: translate as never,
      getLocaleId: () => 'zh',
      adapter,
      storage,
    })

    const unwatch = controller.watchSession(sessionId)
    expect(adapter.spoken).toEqual([])

    projection.publish({
      ...BASE_VIEW,
      phase: 'attention',
      announcements: [
        {
          seq: 5,
          time: 1_000,
          kind: 'completed',
          priority: 'normal',
          detail: 'old task',
          completedTodos: 1,
          totalTodos: 1,
        },
        {
          seq: 9,
          time: 2_000,
          kind: 'attention',
          priority: 'high',
          detail: 'bash',
          completedTodos: 1,
          totalTodos: 2,
        },
      ],
    })
    expect(adapter.spoken).toEqual([{ text: '需要确认操作：bash', localeId: 'zh' }])
    expect(controller.observable.getSnapshot().lastSpokenSeq).toBe(9)

    unwatch()
    expect(projection.listenerCount()).toBe(0)
    controller.dispose()
  })

  it('respects autoBroadcast preference persisted in storage and supports manual preview/replay/stop', () => {
    const adapter = createFakeAdapter()
    const storage = createMemoryStorage({ [AUTO_BROADCAST_STORAGE_KEY]: 'false' })
    const projection = createFakeProjectionFace(BASE_VIEW)
    const onNotify = vi.fn()
    const controller = createStatusHudController({
      sessions: { binding: () => ({ session: { projections: { faceOf: () => projection.face } } }) } as never,
      t: translate as never,
      getLocaleId: () => 'zh',
      adapter,
      storage,
    })
    controller.observable.subscribe(onNotify)
    controller.watchSession(sessionId)
    expect(controller.observable.getSnapshot().autoBroadcast).toBe(false)

    projection.publish({
      ...BASE_VIEW,
      phase: 'error',
      lastErrorMessage: 'boom',
      announcements: [{
        seq: 12,
        time: 5_000,
        kind: 'error',
        priority: 'high',
        detail: 'boom',
        completedTodos: 0,
        totalTodos: 0,
      }],
    })
    expect(adapter.spoken).toEqual([])

    controller.speakCurrentSummary(sessionId)
    expect(adapter.spoken[0]?.text).toBe('任务执行出错：boom')

    controller.replayAnnouncement({
      seq: 12,
      time: 5_000,
      kind: 'error',
      priority: 'high',
      detail: 'boom',
      completedTodos: 0,
      totalTodos: 0,
    })
    expect(adapter.spoken[1]?.text).toBe('任务出错：boom')

    adapter.emitSpeaking(true)
    expect(controller.observable.getSnapshot().speaking).toBe(true)

    controller.setAutoBroadcast(false)
    expect(adapter.stops).toBe(1)

    controller.setAutoBroadcast(true)
    expect(storage.data.get(AUTO_BROADCAST_STORAGE_KEY)).toBe('true')
    expect(onNotify).toHaveBeenCalled()

    controller.dispose()
  })
})
