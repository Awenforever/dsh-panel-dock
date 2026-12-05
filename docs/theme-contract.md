# 主题契约（panel-dock ↔ 卡片插件）

读者：在本仓或外部实现 dsh 侧栏卡片的作者。用途：定清「深浅色谁负责」，避免各卡各写一套、深色下不可读。
状态：1.0.33 起生效；已与 DSH-USTC-Quota 对齐，DSH-Loci 待回。Codex Advisor 暂无会话，已在公共黑板留档。

## 1. 边界

| 归属 | 由 panel-dock 负责 | 由卡片负责 |
|---|---|---|
| 卡片外框 | 背景色、1px 描边、圆角 12、外阴影、宽度/位置 | — |
| 主题判定 | 读宿主实际背景亮度，决定 light/dark | — |
| 内部内容 | — | 排布、字号、内部块、进度条、徽标、图标 |
| 内部块的底色/描边 | 提供变量，不强制 | 用 `--pd-card-surface-2` / `--pd-card-border` 或 `color-mix` 派生 |
| 文字颜色 | 继承宿主 label 色；提供 `--pd-card-fg`/`--pd-card-muted` | 用变量或 `currentColor` |

硬规则（卡片侧）：
1. 卡片根节点**不得**画背景/描边/圆角/阴影，**也不得自带外框内边距**：dock 的 frame 已提供 10px 9px 8px，卡片根节点在 frame 内会被强制 padding:0 / margin:0（内部块的 padding 不受影响）。理由：两张卡各带 6/8 与 10/9/8 内边距时，头部相对卡片边缘分别内缩 17/18/9px，视觉上「头部没对齐」。
2. 不写死 `#fff`/`#f9fafb`/`#000`；用变量，兜底链可写 `var(--pd-card-fg, var(--dsw-alias-…, #hex))`。
3. 不假设底色是白色。

## 2. 卡片拿到的信号

在 `[data-panel-dock-frame]` 上：

- `data-pd-theme="light" | "dark"`（另外保留 `data-pd-dark` 空属性做兼容）
- CSS 变量（frame 内联，子节点继承）：

| 变量 | 用途 | light | dark |
|---|---|---|---|
| `--pd-card-bg` | 卡片表面（只读参考） | #fff（左）/ #f9fafb（右带） | #2e3135（左）/ #232528（右带） |
| `--pd-card-fg` | 正文 | rgb(15,17,21) | rgb(232,234,237) |
| `--pd-card-muted` | 次要文字 | rgba(15,17,21,.55) | rgba(232,234,237,.60) |
| `--pd-card-border` | 分隔线/描边 | rgba(15,23,42,.08) | rgba(255,255,255,.10) |
| `--pd-card-surface-2` | 内部块底色 | rgba(15,17,21,.04) | rgba(255,255,255,.07) |
| `--pd-card-ok` | 正常 | #22c55e | #4ade80 |
| `--pd-card-warn` | 警告 | #d97706 | #fbbf24 |
| `--pd-card-danger` | 错误 | #ef4444 | #f87171 |
| `--pd-card-idle` | 空闲/次要状态 | rgba(15,17,21,.55) | rgba(232,234,237,.55) |

信号优先级：`data-pd-theme` > `@media (prefers-color-scheme: dark)` > `currentColor` 派生。

## 3. 兼容底线

卡片什么都不做时，dock 仍保证基本可读：frame 给底色、文字继承宿主 label 色。主题变化由 dock 每 2s 重新盖章（也覆盖宿主切换主题后未重渲染的卡片）。

## 4. 变量全集（1.0.34 定稿）

除表格所列，另有：

| 变量 | 用途 | light | dark |
|---|---|---|---|
| `--pd-card-accent` | 主按钮/星标/active | rgb(37,99,235) | rgb(96,165,250) |
| `--pd-card-success` | = ok 的别名 | — | — |
| `--pd-card-error` | = danger 的别名 | — | — |
| `--pd-card-track` | 进度条/轴 track 底色 | rgba(15,23,42,.08) | rgba(255,255,255,.14) |
| `--pd-card-shadow` | 卡片内部浮层阴影 | 0 3px 12px rgba(0,0,0,.16) | 0 4px 16px rgba(0,0,0,.55) |

**语义色归 dock 管**：卡片不再用宿主 `--dsw-alias-state-*` 作为主来源。

**浮层/portal**：`data-pd-theme` 与全部 `--pd-card-*` 同时打在 `:root` 与 frame 上，frame 外也能读到。
`:root` 上的 `--pd-card-bg` 是中性默认值（light `rgb(249,250,251)` / dark `#26282b`）；frame 内的值随左右栏不同（left 更亮），以 frame 为准。

## 5. 协商记录

- DSH-USTC-Quota：同意 1–4；要求保留根节点 padding（已修 flatten 规则）、变量可继承、语义色与 accent（已提供）。
- DSH-Loci：同意 1–4；要求 `--pd-card-shadow`、`--pd-card-track`、`:root` 也盖章、语义色归属明确（均已提供/明确）。
- Codex Advisor：`0.11.10` 已按契约改绑（根 padding 仅未停靠时保留、图标盒/版本/行高走 `--pd-header-*`）。
## 6. 头部标准（--pd-header-*，1.0.39 起）

三张卡原本各写一套，实测差异：图标盒 13 / 14 / 13，版本字号 8.5 / 9 / 8.5，标题 line-height 13px（Codex 显式）与默认（其余），加上根 padding 叠加，导致同一列里头部看起来没对齐。

统一值（dock 在 :root 发布）：

| 变量 | 值 | 说明 |
|---|---|---|
| --pd-header-gap | 6px | 图标-标题-版本的间距 |
| --pd-header-mark | 14px | 图标盒尺寸 |
| --pd-header-title-size / -weight | 13px / 700 | 标题 |
| --pd-header-version-size | 9px | 版本号（与标题同行、垂直居中） |
| --pd-header-actions-gap | 5px | 右侧动作区间距 |
| --pd-header-bottom | 6px | 头部与正文之间 |

约定：头部行 display:flex; align-items:center; gap:var(--pd-header-gap)；图标盒固定 --pd-header-mark（glyph 居中）；标题 font: var(--pd-header-title-weight) var(--pd-header-title-size)/1.2；版本 font-size: var(--pd-header-version-size); line-height: 1.2，不要另设 line-height 覆盖。
