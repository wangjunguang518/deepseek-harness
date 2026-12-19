/**
 * Pure, synchronous, deterministic `statusHud` projection folding Session lifecycle,
 * tool calls, todo snapshots, approvals, and assistant excerpts into a compact wire view.
 */

import { z } from 'zod'
import type { AssistantMessage } from '@deepseek-ai/dsh-llm'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
// Type-only augmentations so SessionEvent narrows `todo/write`, `approval/asked`, and `approval/decided`.
import type {} from '@deepseek-ai/dsh-tool-todo/types'
import type {} from '@deepseek-ai/dsh-user-approval/types'
import type {
  StatusHudAnnouncement,
  StatusHudAnnouncementKind,
  StatusHudAnnouncementPriority,
  StatusHudPhase,
  StatusHudTodoProgress,
  StatusHudView,
} from './types.ts'

/** Maximum number of recent announcements retained in the projection state and view. */
const MAX_ANNOUNCEMENTS = 10
/** Minimum interval between consecutive todo milestone announcements, in milliseconds. */
const MILESTONE_THROTTLE_MS = 15_000
/** Character ceiling for the target portion of a formatted tool action. */
const MAX_TOOL_TARGET_CHARS = 48
/** Character ceiling for the concise excerpt taken from an assistant message. */
const MAX_EXCERPT_CHARS = 80
/** Argument keys inspected in order when summarizing a tool call. */
const TOOL_TARGET_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'url'] as const

interface PendingTool {
  readonly callId: string
  readonly label: string
}

interface PendingApproval {
  readonly id: string
  readonly toolName: string
  readonly reason: string | null
}

/** Internal persisted projection state for checkpointing and suffix replay. */
export interface StatusHudState {
  readonly phase: StatusHudPhase
  readonly turn: number
  readonly step: number
  readonly turnStartedAt: number | null
  readonly updatedAt: number | null
  readonly lastAssistantExcerpt: string | null
  readonly lastErrorMessage: string | null
  readonly todos: StatusHudTodoProgress | null
  readonly announcements: readonly StatusHudAnnouncement[]
  readonly pendingTools: readonly PendingTool[]
  readonly pendingApprovals: readonly PendingApproval[]
  readonly lastMilestoneTime: number | null
}

const phaseSchema: z.ZodType<StatusHudPhase> = z.enum(['idle', 'running', 'attention', 'done', 'error', 'aborted'])
const announcementKindSchema: z.ZodType<StatusHudAnnouncementKind> = z.enum([
  'attention', 'completed', 'error', 'aborted', 'milestone',
])
const announcementPrioritySchema: z.ZodType<StatusHudAnnouncementPriority> = z.enum(['normal', 'high'])

const todoProgressSchema: z.ZodType<StatusHudTodoProgress> = z.object({
  completed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  activeItem: z.string().nullable(),
}).strict()

const announcementSchema: z.ZodType<StatusHudAnnouncement> = z.object({
  seq: z.number().int().nonnegative(),
  time: z.number().nonnegative(),
  kind: announcementKindSchema,
  priority: announcementPrioritySchema,
  detail: z.string().nullable(),
  completedTodos: z.number().int().nonnegative(),
  totalTodos: z.number().int().nonnegative(),
}).strict()

const pendingToolSchema: z.ZodType<PendingTool> = z.object({
  callId: z.string().min(1),
  label: z.string(),
}).strict()

const pendingApprovalSchema: z.ZodType<PendingApproval> = z.object({
  id: z.string().min(1),
  toolName: z.string(),
  reason: z.string().nullable(),
}).strict()

const stateSchema: z.ZodType<StatusHudState> = z.object({
  phase: phaseSchema,
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  turnStartedAt: z.number().nonnegative().nullable(),
  updatedAt: z.number().nonnegative().nullable(),
  lastAssistantExcerpt: z.string().nullable(),
  lastErrorMessage: z.string().nullable(),
  todos: todoProgressSchema.nullable(),
  announcements: z.array(announcementSchema),
  pendingTools: z.array(pendingToolSchema),
  pendingApprovals: z.array(pendingApprovalSchema),
  lastMilestoneTime: z.number().nonnegative().nullable(),
}).strict()

const viewSchema: z.ZodType<StatusHudView> = z.object({
  phase: phaseSchema,
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  turnStartedAt: z.number().nonnegative().nullable(),
  updatedAt: z.number().nonnegative().nullable(),
  currentAction: z.string().nullable(),
  attentionReason: z.string().nullable(),
  lastAssistantExcerpt: z.string().nullable(),
  lastErrorMessage: z.string().nullable(),
  todos: todoProgressSchema.nullable(),
  announcements: z.array(announcementSchema),
}).strict()

const viewCache = new WeakMap<StatusHudState, StatusHudView>()

function truncate(value: string, maxChars: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxChars) return collapsed
  return `${collapsed.slice(0, maxChars - 1)}…`
}

/**
 * Format a model tool call into a short display action for the HUD card.
 * @param name - tool name requested by the model.
 * @param rawArgs - raw JSON arguments string produced by the model.
 * @returns concise `name target` label or just `name` when args carry no recognized target.
 */
function formatToolAction(name: string, rawArgs: string): string {
  let parsed: object | null = null
  try {
    const candidate = JSON.parse(rawArgs)
    if (typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)) {
      parsed = candidate as Record<string, object | string | number | boolean | null | undefined>
    }
  } catch (parseError) {
    // Model-produced arguments may be truncated or invalid JSON; fall back to the tool name.
    void parseError
  }
  if (parsed === null) return name
  const record = parsed as Record<string, string | number | boolean | object | null | undefined>
  for (const key of TOOL_TARGET_KEYS) {
    const value = record[key]
    if (typeof value === 'string' && value.trim().length > 0) {
      return `${name} ${truncate(value, MAX_TOOL_TARGET_CHARS)}`
    }
  }
  return name
}

/**
 * Extract a short single-line excerpt from an assistant message without fenced code blocks.
 * @param message - finalized assistant message event payload.
 * @returns concise excerpt, or `null` when no readable prose remains.
 */
function extractAssistantExcerpt(message: AssistantMessage): string | null {
  const parts: string[] = []
  for (const block of message.content) {
    if (block.type === 'text') parts.push(block.text)
  }
  if (parts.length === 0) return null
  const stripped = parts.join(' ').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim()
  if (stripped.length === 0) return null
  const sentenceEnd = stripped.search(/[。！？!?\n]/)
  const firstClause = sentenceEnd >= 0 ? stripped.slice(0, sentenceEnd + 1) : stripped
  return truncate(firstClause, MAX_EXCERPT_CHARS)
}

function appendAnnouncement(
  list: readonly StatusHudAnnouncement[],
  entry: StatusHudAnnouncement,
): readonly StatusHudAnnouncement[] {
  const next = [...list, entry]
  return next.length <= MAX_ANNOUNCEMENTS ? next : next.slice(next.length - MAX_ANNOUNCEMENTS)
}

function todoCounts(todos: StatusHudTodoProgress | null): { completed: number; total: number } {
  return todos === null ? { completed: 0, total: 0 } : { completed: todos.completed, total: todos.total }
}

/**
 * Build a concise view object from state, caching per state reference so unchanged
 * states keep `Object.is` identity for downstream projection consumers.
 * @param state - current projection state.
 * @returns wire-safe HUD view.
 */
function deriveView(state: StatusHudState): StatusHudView {
  const cached = viewCache.get(state)
  if (cached !== undefined) return cached
  const latestTool = state.pendingTools[state.pendingTools.length - 1]
  const latestApproval = state.pendingApprovals[state.pendingApprovals.length - 1]
  const view: StatusHudView = {
    phase: state.phase,
    turn: state.turn,
    step: state.step,
    turnStartedAt: state.turnStartedAt,
    updatedAt: state.updatedAt,
    currentAction: latestTool?.label ?? null,
    attentionReason: latestApproval === undefined ? null : (latestApproval.reason ?? latestApproval.toolName),
    lastAssistantExcerpt: state.lastAssistantExcerpt,
    lastErrorMessage: state.lastErrorMessage,
    todos: state.todos,
    announcements: state.announcements,
  }
  viewCache.set(state, view)
  return view
}

/** The `statusHud` projection definition registered on `ctx.sessionProjections`. */
export const statusHudProjectionDefinition = {
  key: 'statusHud',
  stateVersion: 1,
  stateSchema,
  init: (): StatusHudState => ({
    phase: 'idle',
    turn: 0,
    step: 0,
    turnStartedAt: null,
    updatedAt: null,
    lastAssistantExcerpt: null,
    lastErrorMessage: null,
    todos: null,
    announcements: [],
    pendingTools: [],
    pendingApprovals: [],
    lastMilestoneTime: null,
  }),
  apply: (state, event): StatusHudState => {
    switch (event.type) {
      case 'turn/start':
        return {
          ...state,
          phase: 'running',
          turn: event.data.turn,
          step: 0,
          turnStartedAt: event.time,
          updatedAt: event.time,
          lastErrorMessage: null,
          pendingTools: [],
          pendingApprovals: [],
        }

      case 'step/start':
        return {
          ...state,
          phase: state.pendingApprovals.length > 0 ? 'attention' : 'running',
          turn: event.data.turn,
          step: event.data.step,
          updatedAt: event.time,
        }

      case 'tool/call': {
        const callId = String(event.data.callId)
        if (state.pendingTools.some(item => item.callId === callId)) return state
        return {
          ...state,
          updatedAt: event.time,
          pendingTools: [
            ...state.pendingTools,
            { callId, label: formatToolAction(event.data.name, event.data.arguments) },
          ],
        }
      }

      case 'tool/result': {
        const callId = String(event.data.message.source.callId)
        const pendingTools = state.pendingTools.filter(item => item.callId !== callId)
        if (pendingTools.length === state.pendingTools.length) return state
        return {
          ...state,
          updatedAt: event.time,
          pendingTools,
        }
      }

      case 'approval/asked': {
        const id = String(event.data.id)
        if (state.pendingApprovals.some(item => item.id === id)) return state
        const counts = todoCounts(state.todos)
        return {
          ...state,
          phase: 'attention',
          updatedAt: event.time,
          pendingApprovals: [
            ...state.pendingApprovals,
            { id, toolName: event.data.toolName, reason: event.data.reason ?? null },
          ],
          announcements: appendAnnouncement(state.announcements, {
            seq: event.seq,
            time: event.time,
            kind: 'attention',
            priority: 'high',
            detail: event.data.toolName,
            completedTodos: counts.completed,
            totalTodos: counts.total,
          }),
        }
      }

      case 'approval/decided': {
        const id = String(event.data.id)
        const pendingApprovals = state.pendingApprovals.filter(item => item.id !== id)
        if (pendingApprovals.length === state.pendingApprovals.length) return state
        return {
          ...state,
          phase: pendingApprovals.length === 0 && state.phase === 'attention' ? 'running' : state.phase,
          updatedAt: event.time,
          pendingApprovals,
        }
      }

      case 'todo/write': {
        const items = event.data.todos
        const completed = items.filter(item => item.status === 'completed').length
        const total = items.length
        const inProgress = items.find(item => item.status === 'in_progress')
        const nextPending = items.find(item => item.status === 'pending')
        const activeItem = inProgress?.content ?? nextPending?.content ?? null
        const prevCompleted = state.todos?.completed ?? 0
        const nextTodos: StatusHudTodoProgress = { completed, total, activeItem }
        const canAnnounceMilestone = completed > prevCompleted
          && total > 0
          && completed < total
          && (state.lastMilestoneTime === null || event.time - state.lastMilestoneTime >= MILESTONE_THROTTLE_MS)
        if (!canAnnounceMilestone) {
          return {
            ...state,
            updatedAt: event.time,
            todos: nextTodos,
          }
        }
        return {
          ...state,
          updatedAt: event.time,
          todos: nextTodos,
          lastMilestoneTime: event.time,
          announcements: appendAnnouncement(state.announcements, {
            seq: event.seq,
            time: event.time,
            kind: 'milestone',
            priority: 'normal',
            detail: activeItem,
            completedTodos: completed,
            totalTodos: total,
          }),
        }
      }

      case 'assistant/message': {
        const excerpt = extractAssistantExcerpt(event.data.message)
        if (excerpt === null) return state
        return {
          ...state,
          updatedAt: event.time,
          lastAssistantExcerpt: excerpt,
        }
      }

      case 'turn/end': {
        const counts = todoCounts(state.todos)
        const base: StatusHudState = {
          ...state,
          updatedAt: event.time,
          pendingTools: [],
          pendingApprovals: [],
        }
        switch (event.data.reason.kind) {
          case 'completed':
          case 'max-tokens':
            return {
              ...base,
              phase: 'done',
              announcements: appendAnnouncement(state.announcements, {
                seq: event.seq,
                time: event.time,
                kind: 'completed',
                priority: 'normal',
                detail: state.lastAssistantExcerpt,
                completedTodos: counts.completed,
                totalTodos: counts.total,
              }),
            }

          case 'error':
            return {
              ...base,
              phase: 'error',
              lastErrorMessage: event.data.reason.error.message,
              announcements: appendAnnouncement(state.announcements, {
                seq: event.seq,
                time: event.time,
                kind: 'error',
                priority: 'high',
                detail: event.data.reason.error.message,
                completedTodos: counts.completed,
                totalTodos: counts.total,
              }),
            }

          case 'aborted':
          case 'interrupted':
          case 'blocked':
            return {
              ...base,
              phase: 'aborted',
              announcements: appendAnnouncement(state.announcements, {
                seq: event.seq,
                time: event.time,
                kind: 'aborted',
                priority: 'normal',
                detail: null,
                completedTodos: counts.completed,
                totalTodos: counts.total,
              }),
            }

          case 'forked':
          default:
            // Merge-extensible TurnEndReasonMap: forked seeds and unknown reasons return to idle without speaking.
            return {
              ...base,
              phase: 'idle',
            }
        }
      }

      default:
        return state
    }
  },
  wire: {
    viewSchema,
    view: deriveView,
    summary: false,
  },
} satisfies ProjectionDefinition<'statusHud', StatusHudState>
