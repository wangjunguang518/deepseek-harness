---
description: "Opt-in Session status HUD summary card and Web Speech voice broadcast panel for the Web Session panel."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-status-hud

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-client-ui-status-hud` registers a rule-based `statusHud` Session projection on the Host and adds a compact status HUD card with browser voice broadcast controls to the right-side [Session panel](../../client/ui-session-panel/README.md) (`order: 50`, directly below Environment). It summarizes lifecycle state, step count, elapsed turn time, todo progress, active tool action, pending approvals, and key milestone announcements without extra model calls.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Build the package, then start `dsh web` with its opt-in patch layer:

```sh
pnpm dsh web --patch packages/experimental/client-ui-status-hud/cordis.patch.yml
```

Once a Session is open in Chat view, the Session panel displays **Status HUD · Broadcast** directly below **Environment**:

- **Auto broadcast switch**: persisted in `localStorage` under `dsh.statusHud.autoBroadcast` (enabled by default). Only new live milestone announcements trigger speech; historical announcements already present when opening or switching Sessions never replay automatically.
- **Test / Stop button**: speaks the current Session headline summary immediately (or stops in-flight speech).
- **Status pill and elapsed timer**: displays `idle`, `running`, `attention`, `done`, `error`, or `aborted`, current step number, and elapsed time for the active turn.
- **Summary card**: shows a single concise headline, a todo progress bar when `todo/write` data exists, and the latest in-flight tool action or approval reason.
- **Recent broadcasts**: lists up to four recent key milestones (`attention`, `completed`, `error`, `aborted`, and throttled `milestone` updates). Click any row to replay it.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

| File | Role |
|---|---|
| [`src/types.ts`](src/types.ts) | Pure shared wire types (`StatusHudView`, `StatusHudAnnouncement`, `StatusHudPhase`) and the `SessionProjectionMap` augmentation |
| [`src/projection.ts`](src/projection.ts) | Pure synchronous `statusHud` fold (`stateVersion: 1`, `summary: false`) with WeakMap view memoization for `Object.is` stability |
| [`src/index.ts`](src/index.ts) | Host plugin registering `statusHudProjectionDefinition` on `ctx.sessionProjections` |
| [`src/client/speech.ts`](src/client/speech.ts) | `SpeechBroadcastAdapter` seam and default browser Web Speech API implementation |
| [`src/client/format.ts`](src/client/format.ts) | Pure localization helpers for phase badges, headlines, spoken announcements, elapsed timers, and clock labels |
| [`src/client/controller.ts`](src/client/controller.ts) | Per-Session watermark deduplication, `localStorage` persistence, and broadcast actions |
| [`src/client/StatusHudSection.tsx`](src/client/StatusHudSection.tsx) | Session panel section and title-row status badge |
| [`src/client/locales.ts`](src/client/locales.ts) | Dictionaries for all eight shipped languages |

The `statusHud` projection sets `wire.summary: false` and marks its map entry with `SessionProjectionSummaryExcluded<StatusHudView>`, so session-list payloads stay compact while opened Sessions receive live updates over the existing projection stream.

</details>

-----

<a id="model-experience"></a>
## Model Experience

None. The plugin reads committed Session events into a read-only client view and speaks text through the browser without modifying model inputs, tools, prompts, or Session history.

#### KV Cache effect

No effect; no model request, message, or Session event changes.

-----

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- Speech synthesis uses the browser Web Speech API (`window.speechSynthesis`), so voice quality and availability depend on the browser and OS; browsers may also require a prior user gesture before allowing automatic speech.
- Summaries are strictly rule-based from Session events, `todo/write` snapshots, approvals, and short assistant excerpts; LLM-rewritten spoken summaries are not included.
- Routing the `statusHud` wire payload and spoken text to external smart-glasses hardware (WebSocket/BLE) or DSH [`text-to-speech`](../text-to-speech/README.md) is deferred to a follow-up adapter.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
