/**
 * Client broadcast controller: persists the auto-broadcast preference, tracks per-Session
 * announcement watermarks so historical events never speak on load or switch, and routes
 * new milestones through a {@link SpeechBroadcastAdapter}.
 */

import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { HostObservable, Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { StatusHudAnnouncement, StatusHudView } from '../types.ts'
import { formatAnnouncementText, formatHeadlineSummary } from './format.ts'
import type { StatusHudKey } from './locales.ts'
import type { SpeechBroadcastAdapter } from './speech.ts'

/** `localStorage` key storing whether automatic voice broadcast is enabled. */
export const AUTO_BROADCAST_STORAGE_KEY = 'dsh.statusHud.autoBroadcast'

/** Observable UI snapshot for broadcast controls and status. */
export interface StatusHudBroadcastState {
  /** Whether new live milestones automatically trigger speech output. */
  readonly autoBroadcast: boolean
  /** Whether the speech adapter is currently speaking. */
  readonly speaking: boolean
  /** Whether the active environment supports speech output. */
  readonly supported: boolean
  /** Highest announcement sequence spoken so far, or `null` before speaking. */
  readonly lastSpokenSeq: number | null
}

/** Narrow storage face so tests inject an in-memory double cleanly. */
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Controller options wired in `apply()` or unit tests. */
export interface StatusHudControllerOptions {
  /** Client Session directory providing live `statusHud` projection faces. */
  readonly sessions: Pick<ISessions, 'binding'>
  /** Bound `statusHud` translator used for spoken phrases. */
  readonly t: Translate<StatusHudKey>
  /** Read the currently active UI locale id. */
  readonly getLocaleId: () => string
  /** Speech output implementation. */
  readonly adapter: SpeechBroadcastAdapter
  /** Optional persistence backing for the auto-broadcast switch. */
  readonly storage?: KeyValueStorage | undefined
}

/** Public handle owned by the plugin lifetime and passed narrowly into UI slots. */
export interface StatusHudController {
  /** Reference-stable broadcast state observable for slot hooks. */
  readonly observable: HostObservable<StatusHudBroadcastState>
  /** Start watching a Session's live `statusHud` projection; returns its release callback. */
  watchSession(sessionId: SessionId): () => void
  /** Persist and apply the auto-broadcast toggle. */
  setAutoBroadcast(next: boolean): void
  /** Speak the current summary of one Session (for manual test/preview). */
  speakCurrentSummary(sessionId: SessionId): void
  /** Replay one historical announcement item on user click. */
  replayAnnouncement(entry: StatusHudAnnouncement): void
  /** Stop any utterance currently playing. */
  stopSpeaking(): void
  /** Release all active subscriptions and stop speech output. */
  dispose(): void
}

function readAutoBroadcast(storage: KeyValueStorage | undefined): boolean {
  if (storage === undefined) return true
  try {
    const raw = storage.getItem(AUTO_BROADCAST_STORAGE_KEY)
    return raw === null ? true : raw === 'true'
  } catch (storageError) {
    // Restricted browser contexts may throw on localStorage access; default to enabled.
    void storageError
    return true
  }
}

function writeAutoBroadcast(storage: KeyValueStorage | undefined, value: boolean): void {
  if (storage === undefined) return
  try {
    storage.setItem(AUTO_BROADCAST_STORAGE_KEY, String(value))
  } catch (storageError) {
    // Quota or privacy restrictions must not break toggling in memory.
    void storageError
  }
}

function highestSeqOf(announcements: readonly StatusHudAnnouncement[]): number {
  let max = -1
  for (const item of announcements) {
    if (item.seq > max) max = item.seq
  }
  return max
}

/**
 * Create a per-plugin broadcast controller with watermark deduplication across Sessions.
 * @param options - dependencies for projection reads, localization, speech, and storage.
 * @returns the controller handle; call `dispose()` on plugin unload.
 */
export function createStatusHudController(options: StatusHudControllerOptions): StatusHudController {
  const { sessions, t, getLocaleId, adapter, storage } = options
  const listeners = new Set<() => void>()
  const watermarks = new Map<SessionId, number>()
  const activeWatchers = new Map<SessionId, { count: number; unsubscribe: () => void }>()
  let disposed = false

  let state: StatusHudBroadcastState = {
    autoBroadcast: readAutoBroadcast(storage),
    speaking: false,
    supported: adapter.isSupported(),
    lastSpokenSeq: null,
  }

  const updateState = (patch: Partial<StatusHudBroadcastState>): void => {
    const next: StatusHudBroadcastState = { ...state, ...patch }
    if (
      next.autoBroadcast === state.autoBroadcast
      && next.speaking === state.speaking
      && next.supported === state.supported
      && next.lastSpokenSeq === state.lastSpokenSeq
    ) {
      return
    }
    state = next
    for (const listener of listeners) listener()
  }

  const stopSpeakingListener = adapter.subscribeSpeaking((speaking) => {
    if (!disposed) updateState({ speaking })
  })

  const readView = (sessionId: SessionId): StatusHudView | undefined => {
    const face = sessions.binding(sessionId)?.session.projections.faceOf('statusHud')
    return face?.getSnapshot() as StatusHudView | undefined
  }

  const observeSnapshot = (sessionId: SessionId, view: StatusHudView | undefined): void => {
    if (disposed || view === undefined) return
    const latestSeq = highestSeqOf(view.announcements)
    const previous = watermarks.get(sessionId)
    if (previous === undefined) {
      // Seed watermark silently on first sight so reopening or switching Sessions never replays history.
      watermarks.set(sessionId, latestSeq)
      return
    }
    if (latestSeq <= previous) return
    watermarks.set(sessionId, latestSeq)
    if (!state.autoBroadcast || !adapter.isSupported()) return
    const fresh = view.announcements.filter(item => item.seq > previous)
    const chosen = fresh[fresh.length - 1]
    if (chosen === undefined) return
    updateState({ lastSpokenSeq: chosen.seq })
    adapter.speak(formatAnnouncementText(chosen, t), getLocaleId())
  }

  const observable: HostObservable<StatusHudBroadcastState> = {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }

  return {
    observable,
    watchSession: (sessionId) => {
      if (disposed) return () => {}
      const existing = activeWatchers.get(sessionId)
      if (existing !== undefined) {
        existing.count += 1
      } else {
        const face = sessions.binding(sessionId)?.session.projections.faceOf('statusHud')
        if (face === undefined) return () => {}
        observeSnapshot(sessionId, face.getSnapshot() as StatusHudView | undefined)
        const unsubscribe = face.subscribe(() => {
          observeSnapshot(sessionId, face.getSnapshot() as StatusHudView | undefined)
        })
        activeWatchers.set(sessionId, { count: 1, unsubscribe })
      }
      let released = false
      return () => {
        if (released) return
        released = true
        const current = activeWatchers.get(sessionId)
        if (current === undefined) return
        current.count -= 1
        if (current.count <= 0) {
          activeWatchers.delete(sessionId)
          current.unsubscribe()
        }
      }
    },
    setAutoBroadcast: (next) => {
      if (disposed) return
      writeAutoBroadcast(storage, next)
      if (!next && state.speaking) adapter.stop()
      updateState({ autoBroadcast: next })
    },
    speakCurrentSummary: (sessionId) => {
      if (disposed || !adapter.isSupported()) return
      const view = readView(sessionId)
      const text = view === undefined ? t('summary.idle') : formatHeadlineSummary(view, t)
      adapter.speak(text, getLocaleId())
    },
    replayAnnouncement: (entry) => {
      if (disposed || !adapter.isSupported()) return
      updateState({ lastSpokenSeq: entry.seq })
      adapter.speak(formatAnnouncementText(entry, t), getLocaleId())
    },
    stopSpeaking: () => {
      if (disposed) return
      adapter.stop()
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      stopSpeakingListener()
      for (const watcher of activeWatchers.values()) watcher.unsubscribe()
      activeWatchers.clear()
      listeners.clear()
      adapter.stop()
    },
  }
}
