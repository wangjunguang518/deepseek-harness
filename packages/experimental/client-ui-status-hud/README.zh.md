---
description: "可选的会话状态看板卡片与浏览器语音播报面板，嵌入 Web 会话面板。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-status-hud

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-client-ui-status-hud` 在 Host 侧注册纯规则的 `statusHud` 会话投影（Session Projection），并在 Web 界面右侧的[会话面板](../../client/ui-session-panel/README.zh.md)（`order: 50`，紧邻「环境」下方）渲染紧凑的状态看板卡片与浏览器语音播报控件。插件在不增加额外模型调用的前提下，实时提炼运行状态、步数、耗时、任务进度、当前工具动作、待确认事项与关键节点播报记录。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

构建后通过可选补丁层启动 `dsh web`：

```sh
pnpm dsh web --patch packages/experimental/client-ui-status-hud/cordis.patch.yml
```

在对话视图中打开会话后，右侧会话面板会在「环境」下方显示**状态看板 · 语音播报**：

- **自动播报开关**：状态持久化在 `localStorage` 的 `dsh.statusHud.autoBroadcast`（默认开启）。仅在打开会话后新增的关键节点事件会触发自动播报，打开或切换会话时已存在的历史记录不会重播。
- **试听 / 停止按钮**：立即朗读当前会话的一句话总结，或停止正在播放的语音。
- **状态标签与耗时**：展示 `待命`、`运行中`、`待确认`、`已完成`、`出错`、`已中止`、当前步数及本轮耗时。
- **摘要卡片**：展示浓缩后的单句状态摘要、存在 `todo/write` 数据时的进度条，以及最新的工具动作或待审批原因。
- **最近播报**：保留最近 4 条关键节点（`待确认`、`已完成`、`出错`、`已中止` 及节流后的任务进度里程碑），点击任意一条可重新播报。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

| 文件 | 职责 |
|---|---|
| [`src/types.ts`](src/types.ts) | 前后端共享的纯类型定义（`StatusHudView`、`StatusHudAnnouncement`、`StatusHudPhase`）与 `SessionProjectionMap` 扩展 |
| [`src/projection.ts`](src/projection.ts) | 纯同步 `statusHud` 折叠逻辑（`stateVersion: 1`、`summary: false`），使用 `WeakMap` 缓存视图保证 `Object.is` 引用稳定 |
| [`src/index.ts`](src/index.ts) | Host 插件入口，向 `ctx.sessionProjections` 注册 `statusHudProjectionDefinition` |
| [`src/client/speech.ts`](src/client/speech.ts) | `SpeechBroadcastAdapter` 语音输出抽象层与默认浏览器 Web Speech API 实现 |
| [`src/client/format.ts`](src/client/format.ts) | 纯格式化函数：状态标签、摘要文案、播报文案、耗时与时钟 |
| [`src/client/controller.ts`](src/client/controller.ts) | 按会话维护播报水位去重、`localStorage` 持久化与播报操作 |
| [`src/client/StatusHudSection.tsx`](src/client/StatusHudSection.tsx) | 会话面板区块与标题栏状态徽标组件 |
| [`src/client/locales.ts`](src/client/locales.ts) | 全部 8 种内置语言字典 |

`statusHud` 投影设置 `wire.summary: false` 并以 `SessionProjectionSummaryExcluded<StatusHudView>` 标记类型，因此会话列表摘要载荷保持精简，而打开的会话通过现有投影流实时接收更新。

</details>

-----

<a id="model-experience"></a>
## 模型体验

无。本插件仅将已提交的会话事件折叠为只读视图并通过浏览器播报，不修改模型输入、工具、提示词或会话历史。

#### KV Cache 影响

无影响；不改变任何模型请求、消息或会话事件。

-----

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- 语音合成默认使用浏览器 Web Speech API（`window.speechSynthesis`），音质和可用性取决于浏览器与操作系统；部分浏览器在用户首次点击页面前会拦截自动播放语音。
- 状态摘要完全基于事件规则、任务列表、审批记录与助手回复摘录生成，不包含额外的小模型口语润色。
- 将 `statusHud` JSON 状态与播报文案推送到智能眼镜端（WebSocket / BLE）或接入 DSH [`text-to-speech`](../text-to-speech/README.zh.md) 留待后续适配层完成。

-----

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
