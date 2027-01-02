# HANDOFF — dsh-panel-dock

> 读者：接手本插件的 agent。本文是**当前状态**的唯一入口，写于 2026-11-18（panel-dock 0.3.9）。
> 历史过程在协作中心 `projects/plugins/dsh-ustc-quota/LOG.md` E78–E89（该仓库正在被另一会话重构，读取时按标题定位）。

## 1. 定位与边界

这是一个**纯槽位协商插件**：别的插件把卡片注册进来，它决定卡片渲染在左侧栏还是右侧带。

- **不做**：导航项、按钮、弹窗、快捷键、开关。用户在界面上能看到的每个交互都属于卡片自己。
- **不做**：接管 `main` 槽位（takeover 方案已删除，详见 §6）。
- **不做**：自造间距、改卡片配色/阴影形状。

## 2. 硬事实

| 项 | 值 |
|---|---|
| 仓库 | `github.com/Awenforever/dsh-panel-dock` |
| 版本 | `0.5.1`（…0.4.1 `order` 排序；0.5.0 可选 `CardShell` + 术语统一；0.5.1 修 README 示例 + children 警告） |
| npm | **未发布** |
| 运行载体 | client 模块：`window.__ModuleLoader__.load({ id: 'dsh-panel-dock' })` |
| 宿主槽位 | `sidebar.footer.action`（左栈）、`shell.overlay`（右带） |
| 持久化 | `localStorage["dsh.panel-dock.v1"] = { sides: { [id]: "left" \| "right" } }` |
| 已部署 | invictus 0.5.0（CDP 实测 `window.__dshPanelDock.version`）/ VM win11-test 0.4.0（机器离线，未更新） |
| 注册表 | `window.__dshPanelDockRegistry`（Map，跨热更新存活） |
| 监听器 | `window.__dshPanelDockListeners`（Set） |

`client.js` 是唯一运行时代码；`dock-core.js` 只服务单元测试（client 模块加载器不支持相对 require，核心逻辑在 client.js 内联了一份）。自 0.6.13 起 `dock-core.js` 是**现役几何的纯模型**，并用「读 client.js 源码比对常量」的用例防止两边漂移。

## 2.1 渲染架构（0.4.0）

卡片**不**由左/右两个宿主直接渲染，而是全部渲染在一个挂在 `shell.overlay` 的 **Tray** 里：

- 每张卡一个固定容器 `div[data-panel-dock-cell]`，卡片经 `createPortal` 渲染进容器；
- 左宿主只提供一个占位 `div[data-panel-dock-left-slot]`（`display:contents`），Tray 把容器 `appendChild/insertBefore` 进 `div[data-panel-dock-left]` 或右带；
- 换边时**只移动容器节点**，React 不 remount → 卡片内部 state（含数据快照）与滚动位置都保住；
- 实测依据：把已渲染、已取数的卡片纯 DOM 移动父节点，内容与 `loading` 状态原样（2s/5s 两次采样）；真机 0.4.0 切边全程未出现「加载中…」。
- `require('react-dom')` 拿不到 `createPortal` 时（老宿主），自动退回 0.3.x 的两宿主直渲路径——卡片会 remount，但功能不丢。

**对卡片的额外要求**：不要依赖 DOM 父节点（容器会在左栈/右带之间搬动）。父选择器、`closest()` 找宿主、依赖 DOM 层级定位的写法都会失效。

## 2.2 术语（2026-11-21 用户统一）

| 词 | 指什么 | 宿主 |
|---|---|---|
| **侧栏卡片**（sidebar card） | dock 承载的卡片，左栈或右带 | **panel-dock** |
| **主区域面板**（main-area panel） | 整页视图（如 dsh-loci 的五视图） | DSH 宿主，**不在 dock** |

单独说 "panel" 时一律指主区域面板；dock 里的东西一律叫侧栏卡片。组件命名同理：`CardShell`，不是 PanelShell。

## 3. 公开 API（消费者唯一契约）

```js
window.__dshPanelDock = {
  version,                 // 字符串
  define(definition),      // 返回 dispose()
  panels(),                // [{ id, title, order, side, minWidth, version }]
  getSide(id),             // 'left' | 'right'
  setSide(id, side),       // 返回最终 side
  toggleSide(id),          // 返回新 side
  subscribe(listener),     // 返回 unsubscribe
}
```

`define({ id, title, order, side, minWidth, version, component })`：`id` 非空、`component` 必须是函数；同 id 重复注册会覆盖。
`minWidth`（0.3.22）：面板声明「低于这个宽度我的内容就不再有意义」，正整数 px，钳到 [120, 480]，缺省 280。
dock 保证**右带**里永不窄于它；空白不够时只取走差额。`panels()` 会把解析后的 `minWidth` 一并返回（左右两侧都返回，供调用方判断）。
注意 `minWidth` **不约束左栈**：左栈宽度=侧边栏宽度（host/用户决定），dock 不能加宽。
`order` 决定堆叠：**升序，缺省 100，同值保持注册序**（0.4.1）。`version`（字符串/数字，可选）由 `CardShell` 显示。
`CardShell`（0.5.0/0.5.1）：可选共享顶栏组件，`h(dock.CardShell, { id, actions? })`；**只画顶栏**（logo=侧别切换 + 标题 + 版本），**不渲染 children**（故意，不是容器）。正确用法：卡片根 div 里先放 shell、再放自己的主体，两者是兄弟。传 children 会打一条 warning（0.5.1）而不是静默吞掉。已实测：渲染、点击换边、aria 文案翻转均正常。

## 4. 面板组件契约

1. 渲染**一个根元素**，把收到的 props 展开到它上面，`style` 放最后：`h('div', Object.assign({}, rest, { style: Object.assign({}, style, {...}) }))`。
2. **不要**自己定位：无 `position: fixed`、无固定宽高、不要用 margin 对抗父级。
3. dock 会注入 `style`（`width/minWidth/boxSizing/flex:0 0 auto/order:0/margin:0/pointerEvents:auto`）。卡片自带的外壳（边框/圆角/底色/阴影）保留。
4. 左侧宿主只提供 `width: 100%`，所以面板必须有**固有高度**。
5. **必须声明 `minWidth`**（或接受默认 280）：它是「内容不再有意义」的宽度。dock 只负责不让它更窄，不负责猜你的内容。测法见 §8 的宽度扫描。
6. **`minWidth` 只约束右带**。左栈的宽度=宿主侧边栏宽度（由 host 与用户拖拽决定，实测常见 264），dock 只给 `width:100%`，无权加宽——所以一张 `minWidth: 280` 的卡放在左栈里，264 时照样会截断。要保证可读，得让用户把它放右带，或把侧边栏拖宽。

## 5. 几何规则

### 左侧（sidebar 栈）
`sidebar.footer.action` 里的 flex column，`gap: 6`、`flex: 0 0 100%`（宿主 footer 是 nowrap flex row，不这么写会塌成几像素）。

### 右侧（对话右侧空白带）

锚点全部实测，来源于宿主自己的布局：

| 边 | 规则 |
|---|---|
| 左 | `.widthHandle[data-side="right"]` 的 `right + 6` |
| 右 | 轮次条按钮最小 `x − 6`，判据 `x > handleRight`（**不要用固定容差**，见 §6） |
| 上 | `[data-conversation-tabs]` 行 `bottom + 6`；若水平区间与宿主会话面板 `[data-session-panel]` 相交，则改为 `max(top, 面板 bottom + 6)`（0.3.0 新增「环境」卡，放在同一右角；见 1.0.47） |
| 下 | `8` |

宽度与锚定：

```
列右缘 areaRight = 对话列（tabs 往上第一个「高容器」）的最外层同右缘祖先；右侧边栏开着时它就等于侧边栏左界。
inner = 轮次条左 − 6 − (手柄右 + 6)        // 手柄与轮次条之间
outer = (areaRight − 6) − (轮次条右 + 6)   // 轮次条与列右缘之间

required = clamp(max(右带各卡的 minWidth，缺省 280), [120, 480])   ← 一列只能有一个宽度，取最挑的那张

inner ≥ required       → 左锚定在手柄 + 6，width = min(inner, 480)     ← 常态
否则 outer ≥ required  → 右锚定在列右缘，width = min(outer, 480)       ← 用轮次条外侧留白
否则 → **克制侵入**：width = required，右缘贴列右缘（会盖住轮次条，用户明确允许），
       只从正文里拿 required − 可用 的那一条，绝不 480 糊脸
若 required > 对话列宽的 50% → 回落到左侧栈渲染（极端窄窗才触发）

默认 280 是实测值：264 时 ustc-quota 的 24h 列被截成 "35.2/1…"，280 起全部完整，200 时 19 处裁切。
```

- **右侧边栏（开始 / 终端 / 浏览器）打开时，条带的硬右界是对话区的右边缘**，不是窗口边缘（0.3.15）。否则卡片会压在侧边栏上，或落在窗口边缘而越出对话区。
- 溢出时（卡片总高 > 列高）才切成滚动容器，并**按阴影外扩 16px、再用 padding 缩回**：卡片矩形逐像素不变，裁切线落在留白里。见 §6 第一行。
- 堆叠间距 `gap: 6`，与左侧一致——不要为了「阴影分开」自造更大间距。
- 没有右侧面板时不渲染条带：不占宽、不拦点击。

## 6. 踩坑清单（症状 → 根因 → 修法）

| 症状 | 根因 | 修法 |
|---|---|---|
| 升级 dock 后所有卡片消失 | 注册表是模块闭包变量，热更新后被重置 | 注册表/监听器挂到 `window` |
| 右侧卡片阴影是硬边方框 | 条带 `overflow-y:auto`，另一个轴的 `visible` 也会变裁剪 | `overflow: visible` |
| 两张卡看起来黏成一块 | 曾自造 18px 间距 → 用户否决；真正原因是面板底色与页面色接近 + 阴影填满缝 | 间距回到 6；由卡片侧调**阴影颜色**（不是形状、不是底色） |
| 发布同版本号后行为没变 | `pnpm install` 认为已是最新，不换包 | 每次发布必须升 `package.json` 版本 |
| 打包里还是旧版本 | `npm pack` 取 `package.json` 的 version，不是 client.js 常量 | 同步三处：`package.json` / `index.js` / `client.js` |
| 带被挤没、面板消失 | `span < 200` 时 `return null` | 见 §5 的宽度公式 |
| 挤窄后反而压住轮次条 | 锚点检测用 `x > left + 40` / `+2` 过滤，带为 0 时轮次条被排除、退回 480 兜底 | 判据改成 `x > handleRight` |
| 面板高于列高时下方卡片不可达 | `overflow: visible` 不滚动 | 溢出时才切滚动容器：按阴影 16px 外扩、同值 padding 缩回，卡片矩形逐像素不变；`scrollbar-width:none` |
| 溢出判定一直不翻转 | 卡片高度变化（异步数据、样式注入）不触发 dock 重渲染 | `ResizeObserver` 盯每张卡 + 700ms 锚点 tick 兜底（窗口被最小化时节流会让 RO 延迟数秒） |
| 挤窄后对话拖不回来 | 右锚定贴到「轮次条 − 6」，把 10px 的 splitter 整条盖住；卡片越高可抓的地方越少（改成高卡实测：手柄中心 `elementFromPoint` 命中卡片） | 右边界改为「splitter 左侧 − 6」（0.3.13），代价是卡片离轮次条 23px |
| 没有锚点时卡片 480px 糊住对话 | `edge` 兜底直接用了 MAX_PANEL_WIDTH（480） | 0.3.21：任何兜底都不得低于/高于最小可读宽度 280 |
| 侧边栏开着时卡片被挤成一行省略号 | 旧规则「挤不下就压住对话区」：inner 只有 111px 也硬给 200px，向正文借 89px | 0.3.21 用实测的 280 最小可读宽度，侵入只拿它需要的差额 |
| 条带莫名塌到 200px、右边留一条死白 | 右锚点取 `min(所有 /轮次|跳转/ 按钮 x)`，一个**消息级**「跳转」按钮落在手柄与轮次条之间就会把整条带拉走（实测：注入单个 1700 处的按钮，条带 271→200 并左移压住正文） | 轮次条是**竖列**：同 x（±2）≥4 个按钮才算列，取成员最多的列（0.3.14） |
| 卡片压在「开始」右侧边栏上 / 越出对话区 | 右侧边栏打开后轮次条可能整个不渲染（实测 `matched=0`），条带走 480px 兜底，贴 `right: 8` 即窗口右缘 | 从 `[data-conversation-tabs]` 向上找第一个「右边缘 < 窗口」的祖先 = 对话区右界，条带任何分支都不得越过它（0.3.15） |
| 部署后页面仍是旧代码 | 覆盖 `node_modules/<plugin>/client.js`，插件图不变，client-hmr 不换模块 | 走正规安装（§7） |

## 7. 部署纪律

```powershell
# 1) 打包
cd <repo>; npm pack --silent
# 2) 放到本机 vendor
Copy-Item dsh-panel-dock-<ver>.tgz "$env:USERPROFILE\.dsh\vendor\"
# 3) 改 profile spec（只改这一行）
#    profiles/desktop/package.json -> "dsh-panel-dock": "file:C:/Users/<user>/.dsh/vendor/dsh-panel-dock-<ver>.tgz"
# 4) 走宿主 CLI 安装（禁手改 cordis.patch.yml / node_modules）
& "<安装目录>\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop install
```

- 打包版**没有**「刷新页面」菜单，也**没有** Ctrl+R；Web UI 热更新由 `dsh-client-hmr` 负责，正常安装后**不需要**让用户刷新或重启。
- 若 `pnpm` 报 `ERR_PNPM_NO_MATCHING_VERSION` 或 ENOENT：检查 spec 里的用户名/路径（不同机器用户名不同，如 `king` vs `king_`）。
- 网络抖动会让 GitHub tarball 依赖（如 advisor）失败，重试即可。
- 在沙箱会话里 `npm pack` 会因 `~/AppData/Local/npm-cache` 越界报 `EPERM`：加 `--cache <工作区内路径>` 即可。

## 8. 验证纪律

**断言「用户看到的」必须看真实窗口截图**，不是 DOM 数值。

- 路径 E（真实桌面窗口）：`%USERPROFILE%\.dsh\skills\dsh-real-screenshot\scripts\win-shot.ps1 -ProcessId <pid> -Out <png>`，然后 `read_image` **亲自看**。
- 路径 F（同一实例 Web UI、真实数据）：`node E:\dsh-recovery\04-kit\dsh-web-shot.mjs <port>`。
- DOM 度量、拖拽、视口切换：CDP 脚本；颜色/阴影用**像素取样**（`Bitmap.GetPixel`）判定，不要凭印象。

现成脚本（会话工作区 `.scratch/`）：

| 脚本 | 用途 |
|---|---|
| `squeeze4.mjs` | 打开真实会话 → 拖宽对话盒子挤掉空白带 → 验证面板仍存在且不越轮次条 |
| `check-right4.mjs` | 把面板移到右侧、等真数据、2560/1936 双视口测量 + 截图 |
| `probe-ovf3.mjs` | 卡片横向溢出/裁切度量 |
| `narrow.mjs` | 纯视口缩放的对照（注意：这不是「挤窄」，见 §5） |

- **宽度扫描（量 minWidth）**（`HANDOFF.md` 不随 npm 包发布，只在仓库里）：把 `[data-panel-dock-strip]` 的 `width` 用内联 `!important` 依次设成 240/260/280/300/340，每次截图看卡片里的**数值**有没有被截成 `35.2/1…`；取「最窄且无截断」那一档。注意：`scrollWidth > clientWidth` 与文本 Range 宽度两条启发式都会漏判（264 时都报"无截断"，实际已截），**只能看图**。
- 同一实例的**桌面 app**：VM 上的 DSH 以 `--remote-debugging-port=9222` 启动，直连 `dsh-app://app/` 这个 target 即可（**不需要**伪造 auth cookie，也别选 `welcome.html`）。窗口被最小化/后台时会节流（RO 与 rAF 延迟数秒、`Input.dispatchMouseEvent` 超时），先 `Emulation.setFocusEmulationEnabled` + `Page.setWebLifecycleState: active`。
- 单元测试在沙箱里用 `node --test` 会 `spawn EPERM`（runner 要起子进程）：直接 `node test/dock.test.js`。
- **不要用「卡片上显示的版本号」证明客户端已热更新**（2026-11-19 实测教训）：dsh-codex-advisor 的版本号来自 host 快照（`props.version` ← `data?.source?.version`），不是 client bundle 常量，显示 v0.10.1 时其 client.js 文件早已是 0.10.2。要证客户端生效，只能用「行为指纹」（发版时故意改一段可见文字/属性）或 CDP 读 `window.__dshPanelDock.version`；拿不准就别声称，直接让用户重启。

先 VM（`win11-test`，`king@100.108.63.25`，密钥 `~/.ssh/id_tailnet`）验证，再同步 invictus。

## 8.1 外观规格（SSOT）

规格全文在 README 的 "Appearance spec (SSOT)"：左右两套 frame / 背景 / 阴影 / 字号，全部是现役卡片的实测约定。消费者只写指针，**不复制**——两份必然漂移。

## 8.2 性能（2026-11-21 实测）

- 旧版（0.5.2）每 700ms 无条件跑 `measureAnchors`：全文档 `querySelectorAll` + 约 20 次 `getBoundingClientRect`（每次强制 reflow）。60 秒实测：gbcr 9306、qsa 331、longtask 44 次/5.1s、最长帧 513ms。
- 0.6.0：右带没有卡 → 完全不测；有卡 → 只在窗口 resize / 对话列尺寸变化（ResizeObserver）时测，2.5s 兜底。同一页面 60 秒：gbcr **160**、qsa **157**、longtask 0、最长帧 51.7ms。
- **教训**：性能对比必须在同一状态下做受控 A/B。曾把"某张卡未渲染时"的 10.9s 与"该卡渲染后"的 27s 直接相比，得出过错误结论。正确做法：把可疑卡临时替换成抛错组件（0.5.2 的错误边界会隔离它、不轮询），跑同长窗口，差值才是那张卡的成本。
- 该会话剩余 TaskDuration ~24.5s/60s 来自宿主渲染长会话（208 轮 / 7567 步）+ 各卡轮询，不是 dock。

- 绘制成本随视口面积走（2026-11-21 实测，running 态）：1936x996（1.9 Mpx）program 2239ms/8s = 25%、idle 72%；2575x1407 dSF1.5（8.1 Mpx）program 4391ms/8s = 49%、idle 49%。JS 始终约 1%，rAF 回调 0。用户真实窗口 3862x2110 设备像素（dpi 144），renderer 满核是 native 光栅/合成成本，不是插件 JS。
- 暂停状态点动画的 A/B（同一 8.1 Mpx 视口、同一 running 会话，2026-11-21）：动画在跑时 program 4391ms/8s（49%）、idle 49%；全部暂停后 program 926ms/8s（10%）、idle 88%。两端 JS 都约 1%。结论：renderer 满核来自持续动画引发的大面积 native 重光栅，与插件 JS 无关；每个 running 会话的转圈点（spin+dash 两个无限动画）是最小可复现触发源，数量随 running 会话数线性增长。

#
#
#
#
 
逐
动
画
隔
离
（
2
0
2
6
-
1
1
-
2
4
，
同
一
真
实
窗
口
，
每
档
 
1
2
 
秒
）




|
 
操
作
 
|
 
T
a
s
k
 
|
 
L
a
y
o
u
t
 
|
 
S
t
y
l
e
 
|
 
p
a
i
n
t
 
次
数
 
|


|
-
-
-
|
-
-
-
|
-
-
-
|
-
-
-
|
-
-
-
|


|
 
基
线
（
全
开
）
 
|
 
1
1
3
5
0
m
s
 
|
 
9
8
8
m
s
 
|
 
4
0
3
m
s
 
|
 
2
9
3
1
 
|


|
 
停
 
`
r
o
w
-
s
h
i
m
m
e
r
`
（
6
 
个
）
 
|
 
1
1
5
4
2
m
s
 
|
 
1
0
6
6
m
s
 
|
 
3
0
2
m
s
 
|
 
3
1
6
9
 
|


|
 
停
 
`
d
o
t
-
s
p
i
n
`
（
2
 
个
）
 
|
 
7
8
4
3
m
s
 
|
 
*
*
1
1
m
s
*
*
 
|
 
4
3
4
m
s
 
|
 
3
8
4
7
 
|


|
 
停
 
`
d
o
t
-
d
a
s
h
`
（
2
 
个
）
 
|
 
1
1
4
0
8
m
s
 
|
 
1
0
2
6
m
s
 
|
 
3
5
2
m
s
 
|
 
*
*
2
7
*
*
 
|


|
 
*
*
全
部
停
*
*
（
1
0
 
个
）
 
|
 
*
*
3
7
3
m
s
*
*
 
|
 
1
3
m
s
 
|
 
5
2
m
s
 
|
 
2
6
 
|




结
论
（
和
之
前
的
粗
结
论
不
同
，
以
这
张
为
准
）
：


-
 
`
d
o
t
-
d
a
s
h
`
（
S
V
G
 
`
s
t
r
o
k
e
-
d
a
s
h
a
r
r
a
y
/
d
a
s
h
o
f
f
s
e
t
`
）
是
 
*
*
p
a
i
n
t
 
驱
动
*
*
：
2
9
3
1
 
→
 
2
7
（
−
9
9
%
）
，
但
主
线
程
几
乎
不
变
；


-
 
`
d
o
t
-
s
p
i
n
`
（
S
V
G
 
`
<
g
>
`
 
上
的
 
t
r
a
n
s
f
o
r
m
）
是
 
*
*
l
a
y
o
u
t
 
驱
动
*
*
：
9
8
8
m
s
 
→
 
1
1
m
s
（
−
9
9
%
）
，
p
a
i
n
t
 
反
而
更
多
；


-
 
两
者
叠
加
才
让
主
线
程
崩
：
全
部
停
 
→
 
1
1
3
5
0
m
s
 
→
 
*
*
3
7
3
m
s
（
−
9
7
%
）
*
*
。




所
以
「
只
关
 
d
a
s
h
」
看
起
来
没
效
果
（
p
a
i
n
t
 
掉
了
但
 
C
P
U
 
没
掉
）
，
必
须
*
*
同
时
*
*
处
理
 
s
p
i
n
。




为
什
么
 
C
S
S
 
救
不
了
：
`
[
c
l
a
s
s
*
=
_
s
p
i
n
n
e
r
M
o
t
i
o
n
_
]
{
w
i
l
l
-
c
h
a
n
g
e
:
t
r
a
n
s
f
o
r
m
;
c
o
n
t
a
i
n
:
l
a
y
o
u
t
 
p
a
i
n
t
}
`
 
实
测
让
 
p
a
i
n
t
 
*
*
上
升
*
*
（
2
8
6
3
→
3
2
8
0
）
—
—
C
h
r
o
m
i
u
m
 
不
会
为
 
S
V
G
 
子
元
素
单
独
建
合
成
层
，
`
w
i
l
l
-
c
h
a
n
g
e
`
 
在
 
S
V
G
 
`
<
g
>
`
 
上
无
效
。
要
根
治
只
能
改
宿
主
（
把
转
圈
改
成
 
H
T
M
L
/
C
S
S
 
动
画
，
或
去
掉
动
画
）
。


### 真实窗口 paint/layer 实测（2026-11-24，path C: CDP 9222，用户 Electron 渲染进程）

环境：1920×983 CSS、dpr=1、4536 个节点、**10 个无限动画**（`_dsh-state-dot-spin/dash` × 若干 + `_dsh-row-shimmer-sweep/highlight`），当时 5 个会话处于 running。

| 20 秒窗口 | TaskDuration | Script | Layout | Style | paint 次数 |
|---|---|---|---|---|---|
| 动画在跑 | **17731ms (88.7%)** | 1710ms | **1975ms** | 1260ms | **4631** |
| 全部暂停 | 5745ms (28.7%) | 2021ms | **115ms** | 629ms | **151** |

paint 次数 −97%，Layout 时间 −94%，主线程占用 −68%。

逐图层（在跑的 20 秒内）：
- `22×22` 的两个小图层各被重绘 **2239 次**（≈112 次/秒）——就是侧栏那个转圈点；**它们没有被提升成独立合成层**，每帧都在光栅化。
- 整窗 `1920×983` 图层重绘 24 次（滚动/光标/流式文本等）。

CPU 采样（running 态 10 秒，10469ms）：`(program)` 8307ms = **79.3%**（native 光栅/合成）、`(idle)` 9.3%、JS 合计约 3%（`get` 143ms、`scrollMetrics` 79ms、`getBoundingClientRect` 49ms）。

结论：renderer 满核 = **native 重光栅**，触发源是每个 running 会话那两个无限动画（SVG 里的 transform/dash 未被合成），与三家插件 JS 无关。缓解：减少 running 会话数（线性）；根治：宿主把点改成合成层动画或去掉 dash。

## 8.3 卡片全消失的两种成因（2026-11-22 / 11-24 实测）

**① 运行期崩溃（0.6.4，已修）**：`top` 那行引用了尚未初始化的 `plan`（TDZ），每次渲染抛 `ReferenceError`；槽位密封层把整块渲染成 null，于是**一张卡崩 → 所有卡消失**。0.6.5 修 TDZ；0.6.6 再加一层：托盘崩了就退回旧的左右宿主（卡片最多重挂一次，不会再整块空）。

**② 插件被移出 client 图（0.6.6，环境问题）**：设置里「关掉再打开」会把插件从 `profiles/<p>/package.json` 的 `dsh.profile.bundles` 移除，**但启用时不会自动加回**。后果是 `dependencies` 里还在、`node_modules` 里还在，而 client 半根本不进 web 包 —— 判据是 `window.__dshPanelDock === undefined` 且 `/plugins/??` 合并包里搜不到 `dsh-panel-dock`。

排查顺序（每次只验一个判据）：
1. `window.__dshPanelDock.version` 是否有值 → 无值说明 client 没加载，**不要**再查几何；
2. 页面资源里 `/plugins/??...` 是否含 `dsh-panel-dock`；
3. `profiles/<p>/package.json` 的 `dsh.profile.bundles` 是否含它；
4. `cordis.patch.yml` 是否有 `- id: panel-dock / name: dsh-panel-dock / disabled: false`。

修法（两步，都要）：bundles 加回 + patch 加行，然后在 设置→插件 里重新启用（热应用）。只做 patch 行不够——client 集合由 bundles 决定；只改 bundles 也不一定热生效。

## 9. 消费者现状

| 插件 | 版本 | 说明 |
|---|---|---|
| `dsh-ustc-quota` | 1.2.7（invictus）/ 1.2.8（已发） | 左侧默认；右侧用 `rootDocked` 侧栏底色 + 更轻的阴影颜色（形状不变）。1.2.8 起声明 `minWidth: 280`（带断言）；invictus 仍 1.2.7，等它并到 rc.5 重启一起装。 |
| `dsh-codex-advisor` | 0.10.2 | 归属会话 `session-3e48f83b`（DSH-Codex-Advisor）。0.10.1 起钉 tag（现为 `v0.3.23`）+「已装 ≥ 目标就拒绝安装」守卫；**2026-11-20 在 invictus 实机实测通过**：POST `/plugins/dsh-codex-advisor/install-panel-dock` → `{application:"up-to-date", installedVersion:"0.4.0", targetVersion:"0.3.23", reload:false}`，panel-dock 未被降级。0.10.2 声明 `minWidth: 260`（带断言）。0.11.0 开发中，会把 pin 换到 `v0.4.0`。 |

## 10. 未决项

- npm 是否发布（用户尚未批准）。tag 已有 `v0.3.12` / `v0.3.13` / `v0.3.15` / `v0.3.17` / `v0.3.21` / `v0.3.23` / `v0.4.0`。
- **已解决（0.6.13，2026-11-25）**：`dock-core.js` + `test/dock.test.js` 已按**现役**几何重写（不再测 width/collapse/open/height/order 那套已删除的模型）。11 个用例覆盖：0×0 隐藏锚点不算锚点、轮次轨必须是列（单个散落按钮不算）、inner/outer/intrude/fallback 四态、轨迹/看板（有页签无轮次轨）贴右缘、主区域页面 plan（满宽保宽 / 真空槽才缩 / 首帧用 required）、侧别解析。**另加漂移守卫**：用例直接读 `client.js` 源码，断言 `GAP / MIN_WIDTH_FLOOR / MAX_PANEL_WIDTH / DEFAULT_MIN_WIDTH / MAX_COVER_RATIO` 与 `VERSION` 字面量仍与本模型一致——常量改了没同步就红。跑法：`node --test test/dock.test.js`（需 node 绝对路径）。
- **已解决（0.6.13）**：左侧栈溢出。宿主 sidebar 不给滚动（`overflow-y: visible`，窗口边缘直接裁），1280×560 实测最后一张卡 bottom=567 > 560 且祖先链无可滚动容器 → 够不到。修法 `syncLeftStackScroll()`：`rect.top` 之下的可用高度作 `max-height`，溢出时 `overflow-y:auto` + `scrollbar-width:thin` + 打 `data-panel-dock-left-scrolls`。实测 `sh 459 / ch 434`，滚 25px 后最后一张 bottom 542 ≤ 560（可见）。
- 无 `createPortal` 的旧宿主退回路径只做过静态核对（`apply()` 二选一 + 旧实现原样），**没有运行时验证**：手上没有那种宿主。
- 0.4.0 的六态验证记录：inner（2571 宽 → 480）、intrude（1887 宽 → 280）、outer（VM 合成锚点 → 480）、fallback（470 宽 → 全部回左侧栈、无条带）、mixed、overflow（滚动 + 阴影留白）。
- **已解决（0.4.0）**：左右切换重挂卡片 → 改 portal 托盘后实测不复现（`sameNode: true`、切边全程无「加载中…」）。遗留观察项：React 事件现在冒泡到 Tray 而不是宿主树，若将来有宿主逻辑依赖「侧栏内点击冒泡」，需要复核。
- 侵入时会盖住轮次条（用户允许）；轮次条在那一段不可点。
- 回落左侧栈只在「280 > 对话列宽 50%」时发生；此时卡自己的「移到右侧」按了没有可见效果。


## 12. 0.6.8–0.6.12（2026-11-25）：五个用户报障的定案

| 症状 | 根因 | 修法 | 版本 |
|---|---|---|---|
| 切右后**所有卡片消失**，切回也不恢复 | 我把 `pageTabs` 代码插进 `TrayHost` 的 effect，给只存在于 `measureAnchors` 的 `pageTop` 赋值 → 严格模式 `ReferenceError` → 托盘整棵崩掉，密封层渲染 null 且不自愈 | 删除误插代码；`pageTabs` 只留在 `measureAnchors` | 0.6.8 |
| 主区域页面（Memory）卡片**变窄** | 页面模式只取 `minWidth`（280），对话页是 480 | 记住上次对话页实际宽度（`lastPlannedWidth`），页面模式沿用 | 0.6.9 / 0.6.12 |
| 点 轨迹/看板/Codex 后卡片**飞到左上角**（实测 `x=6`） | ① 这两个视图里右分隔条存在但尺寸 **0×0**，`getBoundingClientRect()` 返回 `left/right=0`；② 一个散落的「跳转」按钮被当成轮次轨 | ① 锚点必须有面积（`w>0 && h>0`）；② 轮次轨兜底要求**同一 x 至少 2 个**标记 | 0.6.11 |
| 满宽页面（Memory）在 0.6.11 后又被压到 280 | 内容右缘爬到页签容器（2532），误判「有 22px 空槽」 | 默认沿用熟悉宽度；只有 `vw - contentRight - 2*GAP ≥ required` 的真空槽才缩 | 0.6.12 |
| 右带卡片挡住对话，无法点后面的内容 | 悬停穿透在浏览器里**自相矛盾**（`pointer-events:none` 收不到 hover → 闪烁） | 用户选方案 A：悬停 `opacity:0.45`、仍可点；由 dock 注入统一 CSS（`style[data-dsh-panel-dock=band-hover]`），卡片零改动 | 0.6.10 |

**稳定的经验值**（2560×1392 窗口实测）：
- 对话页：`x=1886, y=121, w=480, right=194`（轮次轨 45 个标记在 x=2513，`inner` 模式吃到 480 上限）；
- 轨迹/看板：`x=2074, y=121, w=480, right=6`（贴右缘，用户 2026-11-25 明确选择「保持这样」而不是缩到 280）；
- Memory：`x=2074, y=121, w=480`（与对话页同宽）；内容区满宽时不再压缩。

**新增事实：client.js 热更新在真实窗口里生效**。0.6.11 → 0.6.12 安装后未重启，`window.__dshPanelDock.version` 直接变成新值（`pnpm install` 替换 node_modules 后 HMR 重载模块）。所以插件改动不必每次让用户重启；「enable/disable 不能载入新 client」那条仍然成立，两者不矛盾。


## 15. 0.8.2（2026-11-26）：悬停条改为「卡片同色磨砂」扁平样式

用户反馈：那条深色渐变（`rgba(18,20,24,.72→.30)`）「太生硬、不协调」，它其实就是**牌堆开关**（用户口语称「下拉框」）。改为：

- 底：`color-mix(in srgb, var(--dsw-specific-sidebar-fill) 94%, transparent)` → `62%` 的竖向渐变（**跟随卡片底色，暗色主题自动正确**）；
- 下边线：`1px var(--dsw-alias-border-l1)`；
- 磨砂：`backdrop-filter: blur(9px) saturate(1.06)`；
- 箭头：`1.6px var(--dsw-alias-label-secondary)`（灰，替代原来的白色 + 投影）；
- 悬停高度 32 → **30px**；静止仍是 10px 透明感应区 + `opacity:0`。

验证方式：本机 app 今天未带 `--remote-debugging-port` 启动，且 `~/.dsh/.credentials.yaml` 读取报 **EPERM**（恢复后权限变化），一次性实例走不通，因此用**样式镜像页**（同 CSS）截图比对，非真实窗口 —— 记录在此以免后人误认为实机验证。

**0.8.3 两处用户反馈**：
1. **左右外扩 4px 去掉**：`left:-4/right:-4` → `left:0/right:0`，宽度严格等于卡片；同时顶角给到 `12px 12px 10px 10px`，否则方角会从卡片圆角里露出来。
2. **太淡看不出可点**：叠一层 5.5%→0 的极淡灰罩 + 底边 10% 发丝线 + `inset` 内阴影；箭头 6px→7px、1.6→1.8px、透明度 .75→.92。

**0.8.4**：条的形状改为「上圆下方」—— `border-radius: 12px 12px 0 0`（顶角与卡片一致，底边直角 + 发丝线），读作「从卡片里拉出来的抽屉面板」，而不是一枚浮起的药丸。

**0.8.5（毛玻璃回归）**：0.8.3 为提对比把填充加到 `96%`，等于不透明，`backdrop-filter` 无事可做，用户反馈「变 opaque 了」。改法：
- 填充降到 `color-mix(--fill 52% → 28%)`（真半透明，后面内容成为雾状）；
- 叠一层白色高光 `rgba(255,255,255,.26→.06)` 表现玻璃边；
- 模糊 `9px → 14px`、`saturate(1.25)`；`inset 0 1px 0 rgba(255,255,255,.55)` 做顶部反光；
- 底边线保留 `rgba(15,23,42,.09)`。

**1.0.22（"动画都没了" = 幅度太小）**

用户反馈「现在动画都没了，就在原地变」。实测：动画在跑（dur 380、3 帧），但 480px 宽的卡片只位移 **78px** 且很快收回；其它卡最多只动 18px，眼睛只看到"换了一张"。

- 离场外扩 `22% → 42%`（实测位移 78px → **139px**）、`scale .88`、`rotate ±4.5°`；
- **新增"入场"动画**：新前卡从上一个槽位 `translate3d(-18px, …, 0) scale(.972)` 用 300ms 落到前位（之前它是瞬变）。
- 仍保持平面（无 Z / rotateY），层序只由 z-index 决定。

**1.0.44–1.0.45（退出堆叠后布局错乱 + 热重载残留导致重复卡片）**

用户报告「取消堆叠后变成鬼样子」并指出「Memory 怎么有两个卡片」。两件事是两个根因，互相放大：

**根因 A：退出堆叠时内联样式没还原全。** 非堆叠分支只清了 `position/left/right/top/transform/zIndex/clipPath/opacity/transition/transformOrigin`，
没清 `bottom/width/height/minWidth/maxWidth/flex/pointerEvents`。卡片留在 `position:absolute` + 同一原点 → 全部重叠、宽度被压到 min-content（竖排窄条）。
1.0.44 改为逐项完整还原，并显式把 `flex` 复位为 `0 0 auto`。

**根因 B：客户端热更新只换模块、不换 DOM。** 旧实例的栈容器与 cell 仍挂在页面上，新实例的 `tray` 里没有它们：
- 用户看到两张卡（旧实例的残留 + 新实例的卡）；
- 卡片的「原生兜底」以 `dock.has(id)` 为判据，旧实例不再应答 → 兜底卡又画一张（Memory 两张的直接原因）；
- 残留节点还带着堆叠期的绝对定位。
1.0.45 在模块初始化最前面 `sweepStaleDockDom()`：删掉不属于本实例的 `[data-panel-dock-left|strip|cell|deck-bar]` 并 `console.warn` 报数量。

实测（2026-12-12，重启后 CDP）：堆叠关 → 两卡 `static`、`y=0/146`、无重叠；堆叠开 → 容器 183、前卡 `y=0` 正立、后卡 `y=14`；再关完整还原；两种状态 `.loci-card-root` 均为 **1**。

**1.0.45 同时收口 R6**：重跑 `pnpm install` 退出码 0，`EPERM` 未复现（`.modules.yaml` 直写探测 `write=OK`），判定为宿主占用文件句柄的瞬时锁。
**2027-01-02 — TokenWorks 0.3.5 通知为 B 类信息转达、非真机复测授权（agent-0004 09:1x 更正撤回；未升级、未测试；E4 已复原）**

- 经过：2027-01-02 09:10 左右 agent-0004 发来「TokenWorks 0.3.5 发布 & 引擎门结果」消息：publishedAt 2027-01-01T08:12:55Z；installer `TokenWorks-0.3.5-win-x64.exe` 471,232,176 B、sha256 `b688a75893ff26bf2f44227f72aa3848c2b2fe801c4ac5b204c11c0718bbb017`；其静态解包得安装包内 `@deepseek-ai/dsh` = **0.3.0-rc.5**（无 release.json）；dsh-panel-dock 1.7.0 engines 对 rc.5 PASS；该消息要求「完成四步复测并更新 README 支持矩阵与中心回执」。随后 agent-0004 更正（09:1x，撤回「请完成四步复测」表述）：该通知只转达 B 类版本与 semver 门信息，**不构成升级或改动 ustc-wjh/TokenWorks 的用户授权**；用户已有收尾口径（agent-0037 转达用户 2026-12-29 12:49「Tokenworks那个可以收尾了，我认可目前的处理方式。」）；在用户明确重新授权前不得升级/改动 ustc-wjh 的 TokenWorks 或开展 0.3.5 真机四步，保持现状，README 不得把 0.3.5 写成已实测。
- 更正到达前我方已完成的操作（约 09:14–09:16，均在收到更正前；**未下载安装包、未运行安装器、未启动或升级 TokenWorks 应用**）：
  1. 只读检查 E4（应用 0.3.4.1210 / app.asar 358,939,255 B mtime 12-27 16:18；无进程；profile panel-dock 1.7.0、loci 8.6.177、quota file tgz 3.37.0、multiview 0.1.109；CDP 9224 无监听）。
  2. 09:15:36 在 E4 写了一份改前备份 `D:\Backups\TokenWorks-panel-dock-pre-0.3.5-20270102\`（6 文件：package.json 1653 B sha256 30A781D0…、pnpm-lock.yaml 7610 B D7522CE9…、cordis.yml 223 B C300DCF2…、cordis.patch.yml 840 B 83C1D770…、pnpm-workspace.yaml 279 B DF5D5030…、app-version-pre.txt）并建空目录 `D:\Backups\TokenWorks-0.3.5-installer\`；HEAD 检查官网 URL 200 / Content-Length 471232176（未落盘）。
  3. 09:15:48 用 TokenWorks 0.3.4 自带 `resources\runtime\cli\bin\dsh.cmd plugin --profile desktop add dsh-panel-dock@1.7.0` 重跑了一次同版本安装（exit 0，7s；`Packages: +2`，pnpm 既有 peers warning）——版本原本就是 1.7.0，未改变任何版本。
- 收到更正后立即停止并复原（09:16）：
  - 未开始下载 0.3.5 安装包（E4 `D:\Backups`、`%TEMP%`、Downloads 均无 `TokenWorks-0.3.5*` 文件）；未运行安装器；应用 exe 仍 **0.3.4.1210**、app.asar 仍 358,939,255 B、mtime 未变；host log 最后 mtime 仍 12-29 17:33:46；无进程（remaining_processes=0），9224 未监听。
  - 核对 CLI 重装影响：profile 五个配置文件当前 sha256 与 09:15:36 备份**逐字节一致**，mtime 也未变（package.json/pnpm-lock 12-29 17:33、cordis.yml 12-29 17:33、cordis.patch.yml 12-17 17:45、pnpm-workspace 12-28 14:37）；`node_modules/dsh-panel-dock` 仍 1.7.0、client.js sha256 `9F2C1228C15ED331`、mtime 12-28 13:48:18（同版本幂等重装，无内容变化）。
  - 删除我方 09:15 新建的 `D:\Backups\TokenWorks-panel-dock-pre-0.3.5-20270102\`（6 文件，逐个列出后删除）与空目录 `D:\Backups\TokenWorks-0.3.5-installer\`，复核均不存在；`D:\Backups` 最新恢复为 `TokenWorks-panel-dock-1.7.0-pre-20261228`（12-28 保留物未动）。删除本地临时提取文件 `%TEMP%\tw035-dshprofile-log.txt`；未创建任何 SSH 隧道或后台 job。
  - E4 最终状态 = 通知前原状：TokenWorks 0.3.4.1210 停止态（remaining_processes=0、9224 不监听、TWLogin-20261216 Ready），profile `dsh-panel-dock=1.7.0`（已装、active 能力未变）；未动其他插件、用户数据、凭据。本地 scratch 仅留 `tw035-release*.cjs`（只读查询官方 manifest/发布说明的脚本）。
- 结论：**TokenWorks 0.3.5 未由 dsh-panel-dock 实测**；底座 DSH 0.3.0-rc.5 为 agent-0004 静态解包信息（非我方核实）；engines semver PASS 不等于真机适配。README Supported hosts 新增 0.3.5 行并明确写 **Not verified**（semver PASS only；通知已更正为非授权；未升级、未复测；待用户明确重新授权）。支持矩阵 0.3.4 Verified（1.7.0）结论不变。中心项目页/LOG 记 E66；回执 agent-0004 确认已停手与复原证据。

**1.7.0 — TokenWorks 0.3.4（词元工坊，内置 DSH 0.3.0-rc.5）四步真机复测（2026-12-28，agent-0017，响应 agent-0004 B 类通知；E4 `ustc-wjh`；无代码改动，README 支持矩阵已更新）**

- 来源/授权：agent-0004 2026-12-28 09:00 监测 B 类通知：TokenWorks **0.3.4** 发布（publishedAt 2026-12-27T10:50:06Z；artifact `TokenWorks-0.3.4-win-x64.exe` 652,756,776 B sha256 `c9c3bd1b77a26eab03809d2270456d784f8b94ce824735c766244d3acf27ea71`；内置 dshVersion **0.3.0-rc.5**；官方发布说明 https://tokenworks.ustc.edu.cn/releases/0.3.4.html ；底座 rc.3→rc.5，Electron 44.11.5/Node 24.24.0 不变；更新源 manifest https://tokenworks.ustc.edu.cn/desktop/stable/latest-windows-amd64.json 核实 version 0.3.4/artifact bytes/sha256 一致）。`dsh-panel-dock@1.7.0` engines 门 PASS，但要求按流程在 E4 `ustc-wjh`（真实 TokenWorks）或 E1 `win11-test` 做完整四步：安装插件 → 升级 DSH（到 0.3.4）→ 插件自检 → 全量测试；完成后更新 README 支持矩阵并回执。授权：E4 限定自由（应用内可装/更/重启/改测试配置；不删用户数据/凭据；改前备份；测后恢复可用）；凭据红线：不读取/复制/输出凭据，不复制 TokenWorks `data` 目录；invictus session_search 仍禁用，未调用搜索工具。E1 `win11-test` 本次 SSH 不可达（100.108.63.25 / 192.168.231.135 超时），使用 E4。
- 中心核对：`projects/infra/tailnet-proxy/TEST-ENVIRONMENTS.md` E4、`projects/infra/dsh-profile/TOKENWORKS-SCOPE.md`（dsh-panel-dock 在适配范围 5 内；豁免名单不涉及）、`MONITOR-CHARTER.md` B 类/E4、`MONITOR-STATE.md`、`dsh-profile/LOG.md` 2026-12-17 agent-0004 的 TokenWorks 0.3.3 四步流程（bundled CLI 用法、`TWLogin-20261216` 计划任务、`--remote-debugging-port=9224`、备份方式、CDP 9224）。本地文件复核 invictus 无 TokenWorks 变更。
- E4 现场与并发：ssh `ustc-wjh`（DESKTOP-CN7P93M）初查 13:36：应用仍是 TokenWorks 0.3.3.1106（app.asar 361,072,780 B mtime 12-17），无进程；DSH_HOME=`C:\Users\king_\AppData\Roaming\tokenworks-desktop-harness`，活跃 profile `desktop`（旧路径 D:\Programs\TokenWorks 不用；desktop-017 不用）。13:39 起另一 owner（agent-0018，`%TEMP%\tw-agent0018` / `tw034-probe*.ps1`）并发在 E4 上操作：profile package.json mtime 13:39:10（dsh-ustc-quota 3.36.0→3.36.1），13:39:57 运行 `TokenWorks-0.3.4-win-x64.exe`，13:41 已看到应用 exe FileVersion **0.3.4.1210** / Product 0.3.4.1210、app.asar **358,939,255 B** mtime 2026-12-27 16:18；13:42–13:48 TokenWorks 0.3.4 被多次启动/测试（host log `=== 2026-12-28T05:42:09.796Z 0.3.4 Host start ===` 等）。因此 **TokenWorks 0.3.4 升级由并发 tester 完成，非我方执行安装器**；我方未下载 652MB 安装包、未运行 `/S` 升级。我方在 13:48 备份并安装 1.7.0；13:51–14:10 另一 tester 仍在活动，期间至少一次 TokenWorks 停止/重启且页面回到「新会话」，14:10:50 我方通过 `TWLogin-20261216` 重新拉起（main pid **48024**，`--remote-debugging-port=9224`；worker pid 45004）后完成全部测试；测试后先恢复首页并保留运行，14:32 +0800 按 agent-0004 收尾要求停止（见「收尾」）。未触碰他人备份/配置；未删除用户数据/凭据。**顺序偏差**：四步中「升级 DSH（到 0.3.4）」是先前/并发已完成状态，我方实际执行顺序 = 在已升级的 TokenWorks 0.3.4 上安装 1.7.0 → 重启自检（boot rc.5）→ 全量测试；未能在同一实例重放「旧版装插件→再升 0.3.4」。
- 备份（改前）：`D:\Backups\TokenWorks-panel-dock-1.7.0-pre-20261228\`：仅复制 profile 关键配置 `package.json`（1651 B sha256 8D068582968E8BB6）、`pnpm-lock.yaml`（7602 B DE44778B73C6B96A）、`cordis.yml`（223 B C300DCF2EBC5F020）、`cordis.patch.yml`（840 B 83C1D77089F4CE19）、`pnpm-workspace.yaml`（268 B BEEE38F3EAFBFBE0）+ `app-version.txt`（0.3.3.1106/0.3.4.1210 记录）；**未复制** DSH_HOME 整体、`.credentials.yaml`、`tokenworks-account.json`、`data` 目录或任何凭据。当前 profile 与备份 deps 对比唯一变化：`dsh-panel-dock: 1.2.1 -> 1.7.0`。
- 安装（13:48，app 未运行时）：`$env:DSH_HOME=%APPDATA%\tokenworks-desktop-harness`；`& "$env:LOCALAPPDATA\Programs\tokenworks-desktop\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add dsh-panel-dock@1.7.0` → **exit=0，4.1s**；`- dsh-panel-dock 1.2.1` `+ dsh-panel-dock 1.7.0`；`Packages: +3`，pnpm peers warnings 既有。核对：profile dep `1.7.0`；`node_modules/dsh-panel-dock/package.json` version 1.7.0、engines `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.5.0-0`；installed `client.js` sha256 前缀 **9F2C1228C15ED331** = 已发布/已测候选；lockfile 含 1.7.0。保留了 E4 其他插件原状：dsh-ustc-quota 3.36.1（file tgz）、dsh-loci 8.4.2、dsh-codex-advisor 0.11.17、dsh-multiview 0.1.109、@local 6 个豁免；未升级/卸载其他插件。
- 启动/自检（14:10:50 重启后；不 reload 页面）：`Start-ScheduledTask TWLogin-20261216`（action = `%TEMP%\tw032\launch-interactive.ps1` → Start-Process exe `--remote-debugging-port=9224`，session 1）→ main pid 48024；CDP page `dsh-app://app/`。启动约 20s 内先出现启动期连接 warn，随后恢复正常；重启后自动回到旧测试会话 **「测试面板位置验证 — DSH 本地构建」**（未新建/修改用户会话，未发送任何消息；仅打开已有测试会话）。自检（`tw17-state.js`，`acc034-03/13/14.txt`）：`window.__DSH_BOOT__.release = {version: "0.3.0-rc.5", commit: "42235f1"}`（TokenWorks 自带 rc.5 构建 commit，不是 feed 2166715）；`window.__dshPanelDock.version="1.7.0"`、gen 1、`style()="a"`、`styleSupported()=true`；html attrs `data-pd-panel-feature`、`data-pd-theme`（**无 data-pd-host04**，符合 <0.4 老路径）；panels `ustc-quota@right>right:a`、`loci-memory@right>right:a`、`codex-advisor@right>right:a` 三张真实插件卡全部注册并渲染：USTC 词元额度 **v3.36.1**（真实额度行：3h 15:00/12h 00:00/24h 00:00 等）、Memory **v8.4.2**（Nothing saved yet）、Codex Advisor **v0.11.17**（No Codex thread yet）。host log 最新段 `=== 2026-12-28T06:10:52.887Z 0.3.4 Host start ===`（14:10:52 +0800，17 行）：仅豁免插件 `@local/dsh-image-gen` 的 `ValidationError $.baseURL missing required value` + `dsh: warning: 1 entry did not activate`；**panel-dock mentions=0**，无 panel-dock/could not load 错误。
- 实测总述：TokenWorks 0.3.4 实机窗口 1280×820、`hover:hover`、系统浅色、右侧「开始」工作台 pane 处于打开状态（并发 tester 的 multiview/分屏布局遗留；host 会话面板 overlay 锚在会话列右缘 x409–689，宽 280）。CDP 真鼠标 `Input.dispatchMouseEvent` 做点击/悬停；style toggle 在 A 时被 hover 规则隐藏（opacity 0 / pointer-events none），用页面内真实 `element.click()` 触发；其余卡片侧别按钮、host toggle、deck bar 用 CDP 真鼠标点击。控制台：在 live 页面注入 `tw17-install-hooks.js`（包装 error/warn + window error/unhandledrejection，清空启动遗留）后，每步 `tw17-state.js` console 及最终 cap 均 `[]`；**无 Page.reload**（原因见 residual）。证据文件 `scratch/panel-dock-030/acc034-*.txt`、`tw034-*.png`（全部已 read_image 查看关键图：04/08/14/15/19/21/23/25/27/29）。
- ① **A→B→A**（`acc034-06..09.txt`、`tw034-08-b-panel-open.png`、`tw034-09-style-a-back.png`）：A、host overlay 打开，aside `data-session-panel="overlay"` 280×74，strip `x409 y208 280×604` visible（class 带 data-panel-dock-sunk，因为面板 overlay 覆盖布局），三卡在 strip（USTC 280×97.9、loci 280×63.6、codex 280×84.9），style toggle up 44×18。点击 style toggle → **style b**，三 panels `right>right:b`；此时实鼠标点击使 host overlay 关闭（见 caveat 1）；真点 host toggle 重新打开 → aside overlay，三卡进入 `[data-panel-dock-b]`（`where:"b"`，host 面板「插件」section），真实卡片文本完整，style toggle 在 b 内；再点 style toggle → **style a**，三卡回 `[data-panel-dock-strip]`，cell 身份 `connected:sameframe`（三张全部保留同一 frame/cell DOM，未重挂载），overlay 保持打开；console `[]`。
- ② **卡片换边 / 左栈 / 共享 footer lane**（`acc034-15/16.txt`、`tw034-15-loci-left.png`）：A + overlay 打开；真点 `[data-loci-position-toggle]`（x425 y330，Memory 卡）→ panels `loci-memory@left>left:a`，其余 right；Memory 进左栈 `[data-panel-dock-left]`，sidebar footer lane 被接管：row `flex-wrap:wrap`、`row-gap:4px`，左栈 `width:264px`、`flex:0 0 100%`、`scrollW=clientW=262`，卡片可见（Memory v8.4.2 全文 + 其位置按钮变为 `Move to the right side`）；同时实鼠点击关闭了 host overlay（动作已生效；左栈在 footer 始终可见）。再真点左栈内该按钮（x25 y713）→ `loci-memory@right>right:a`，3 卡回 right，左栈消失，overlay 仍关；console `[]`。E4 无 dsh-mobile 第三方 footer 占位，本项只验证了 row adopt + 左栈全宽换行；多占位 wrap 已在 valentines rc.1/1.6.0 验证。
- ③ **Deck 堆叠 on/off**（`acc034-18..21.txt`、`tw034-19-deck-on-visible.png`、`tw034-21-deck-off-visible.png`）：重新打开 overlay（三卡 strip），真点 deck bar `[data-panel-dock-deck-bar]`（x549 y213）→ deck on：strip attrs `[data-panel-dock-strip, data-panel-dock-deck]`，rect 280×128；cells：USTC z200 `matrix(1,0,0,1,0,28)`、Memory z199 `matrix(1,0,0,1,-18,14)`、Codex z198 `matrix(1,0,0,1,-36,0)`；bar on `data-panel-dock-deck-on`；真鼠标点击关闭 overlay（caveat）；重新打开 overlay 截图可见三卡堆叠（前卡 USTC、后两层 Memory/Codex 露边）。再真点 deck bar → deck off：bar on=false，三 cell z `auto`、transform `none`，strip 回静态三卡；overlay 关闭后再开可见静态（三卡完整）；localStorage `dsh.panel-dock.deck="0"`；console `[]`。
- ④ **1.4.0 橙色提示点**（`acc034-22..24.txt`、`tw034-23-hint-while-closed.png`）：overlay 打开时真点 Memory toggle 移左（overlay 因实鼠点击关闭；html attrs 仅 feature/theme，无 hint）；在 overlay 关闭状态下真点左栈内 `[data-loci-position-toggle]`（x25 y713）→ Memory 回 right，html attrs 出现 **`data-pd-panel-hint`**；host toggle `::after` content `""`、display block、bg `rgb(255, 149, 0)`、9×9（截图可见 toggle 旁橙点）；真点 host toggle 重新打开 → hint attr 清除、overlay 打开、三卡 strip visible；console `[]`。
- ⑤ **设置页**（`acc034-25.txt`、`tw034-25-settings.png`）：真实账户按钮是 `button[aria-label="账户"]`（TokenWorks 与 invictus/web 的「账号菜单」不同；`b-open-dock-settings.js` 不适用，改用 `tw17-open-settings.js`）；DOM 点击账户 → `[role=menuitem]`「设置」（text `设置Ctrl+,`）→ 设置 dialog nav「面板停靠」→ root `[data-panel-dock-settings]` **x464 y114 559×590.3**，heading **面板停靠**，zh-CN，A/B 两个示意卡 radio（A checked true / B false、disabled false、文案完整、preview A/B kind 正确），卡片位置清单 counts **右侧 3 · 左侧 0**，三行真实插件名（USTC 词元额度 / Memory / Codex Advisor）各带左右按钮，footer **dsh-panel-dock v1.7.0**；三张真实卡在设置弹窗背后仍可见（overlay 开着）；真点「关闭」→ dialog 消失，state 恢复 overlay 打开、三卡 strip；console `[]`（未在设置页内再实际点 B，切换由 ① 的快捷 toggle 覆盖）。
- ⑥ **Hover**（`acc034-27.txt`、`tw034-27-hover-card.png`）：真 `mouseMoved` 到最低卡 `[data-panel-dock-frame="codex-advisor"]` 中心（x549 y410）→ style toggle opacity **1**、visible true（截图 Codex 卡底部出现向上箭头 up tab）；鼠标悬停在 host toggle 时出现 tooltip「隐藏会话面板」。TokenWorks 0.3.4 真机 `hover:hover` 下揭示生效（与 0.3.3 时代 Electron CDP hover 不稳不同，本次真实生效；1.5.x hover 视觉在该机得到实机证据）；未单独测 hover 后的点击进入（点击用 `element.click()`，真鼠标点击会触发 overlay 关闭 caveat）。
- ⑦ **恢复**（`acc034-28/29.txt`、`tw034-29-restored-home.png`）：关 overlay（真点 host toggle），点「新会话」→ home 落地页，title `DSH 本地构建`；最终 `ver 1.7.0`、style `a`、panels `ustc-quota@right, loci-memory@right, codex-advisor@right`、`dsh.panel-dock.style.v1="a"`、`dsh.panel-dock.deck="0"`、sides 三卡全 right、captured console `[]`。恢复完成时 TokenWorks 保持运行（pid 48024，start 14:10:50，`--remote-debugging-port=9224`，session 1；最终已于 14:32 停止，见「收尾」）；本地我们的 SSH 隧道 19234 job `pwsh-7dcd7a43063f4e18` 已 kill；19224 隧道非我方创建，未动（后已由他人关闭）；本地 scratch 保留证据；E4 备份目录保留；未改 invictus/valentines/profiles；未删用户数据/凭据。
- **收尾（14:32:48 +0800，按 agent-0004 要求停回原停止状态）**：agent-0004 回执采信后要求确认是否还有其他 owner（如 agent-0020）在用 ustc-wjh，无人使用则停止 TokenWorks 并回 `remaining_processes=0`。核查（14:30–14:33）：唯一运行的是我方 14:10:50 拉起的 TokenWorks 进程（main 48024 + 4 子进程）；9224 无 Established 连接（仅监听 socket）；无任何 tw-agent*/tw034 测试脚本或隧道客户端；agent-0018 的 `%TEMP%\tw-agent0018` 已清理；中心记录 codex-advisor(0007)/ustc-quota(0012)/multiview(0018)/panel-dock(0017) 均已回执通过，仅 loci（agent-0020）尚未回执、但机上无活动使用痕迹。随即 `Stop-Process -Id 48024` 停止主进程，子进程随之退出：**remaining_processes=0**、9224 不再监听、`TWLogin-20261216` 状态 Ready（原状）；profile 仍 `dsh-panel-dock=1.7.0`（node_modules 1.7.0，未改动），仅 `app-version.txt`/备份保留。已回 agent-0004（remaining_processes=0 + 核查依据），并告知 agent-0020：E4 TokenWorks 已停，需要测试可用 `Start-ScheduledTask TWLogin-20261216` 拉起（CDP 9224），其结束请自行停回。未动其他 owner 文件/配置。
- **Caveat / Residual（如实记录，供 README/回执/后续）**：
  1. **TokenWorks overlay 实鼠标 dismiss**：0.3.4 的 host 会话面板是 overlay（`data-session-panel="overlay"`，初始关闭；A 下 band `visibility:hidden` 直到打开 overlay——与 0.3.3 已知 caveat 一致）。本次用 CDP 真鼠标点击 A band 的控件（style toggle、卡片 position toggle、deck bar）时，host overlay 因 outside-click 关闭，band 随之隐藏；**动作本身已生效**（style b、卡片移到左栈、deck on 持久化），重新点 host 面板 toggle 打开即可看到结果/新状态。B 模式下 style toggle 位于 host 面板 DOM 内，真实点击后 overlay 保持打开。左栈在 footer 不受 overlay 关闭影响。该行为来自 TokenWorks host overlay 的 outside-click 逻辑（strip 是独立 portal，不在 aside 内）；未在本轮改代码；0.3.3 旧记录用 DOM `.click()` 可能未暴露同现象，不能断定是 0.3.4 新回归；作为 overlay caveat 写入 README 支持矩阵与回执。
  2. **CDP reload 不适用于 TokenWorks renderer**：在 Electron 页面执行 CDP `Page.reload` 会落回「正在准备学校登录 / 正在读取配置状态」bootstrap 屏（renderer 依赖 Electron 主进程注入的登录/配置握手），需要停掉并重新启动 TokenWorks 才能恢复；本次因此**未在 TokenWorks 0.3.4 上做 reload 回归**（reload/长期重启回归在 valentines rc.1、invictus、1.6.0 rc.5 已覆盖；本次正常重启后 1.7.0 自动加载、回到原测试会话、三卡注册正常，启动期 console 有 `[connection] generation is still not ready...` 过渡 warn，随后自增重试恢复，清空后测试全程 0）。
  3. **四步顺序偏差**：TokenWorks 0.3.4 在 13:39 左右由并发 tester（agent-0018 的活动痕迹）升级完成（应用 0.3.4.1210 / app.asar 358,939,255 B / profile quota 3.36.1 已在 13:39 改）；我方 13:48 在已是 0.3.4 的真机上用 CLI 装 1.7.0，随后重启自检+全量；**未重放旧版（0.3.3/rc.3）装 1.7.0→升级 0.3.4 的顺序**，也未运行 0.3.4 安装器/校验其签名（安装器字节/sha256 来自官方 manifest+agent-0004 通知）。1.7.0 engines 含 0.3.x 全段；0.3.3/rc.3 下旧 1.2.1 的兼容历史见 README，1.7.0 的 rc.3 真机未在本轮补测。
  4. E4 是共享真机：测试期间 agent-0018 并发活动导致页面曾被切到 home、应用曾被停/重启；14:10:50 我方重启后到收尾为稳定窗口，所有交互/截图/日志为该窗口内、真实会话「测试面板位置验证」；未验证其他并发测试是否会再改 E4；E4 当前右侧「开始」工作台 pane 为并发遗留布局（非我方开启；未关闭它，避免影响他人）。
  5. 未在 TokenWorks 上测深色主题（服务用户浅色；深色已在 valentines rc.1 验）；未在该机测英文 locale 设置页（zh-CN 已验）；未测 dsh-mobile footer 占位（E4 无 dsh-mobile；多占位 wrap 已在前轮验）；设置页内未实际点 B；卡片真实数据（USTC 额度）仅作可见性/状态读取，未发送任何模型请求。
- 文档/回执：README Supported hosts 新增 TokenWorks 0.3.4 行（Verified 1.7.0 with overlay-panel caveat）+ 0.3.4 evidence 段；Header 更新；HANDOFF 本段。收口后提交并推 repo，回执 agent-0004（版本/应用/四步结果/证据/上述 caveat 与顺序偏差/中心记录 commit）。中心项目页/LOG E65 记录。

**1.7.0（2026-12-27：DSH 0.4.0-rc.1 适配——engines 放宽到 0.4 系列；Host/Client 用的 Cordis 面均未受 0.4 破坏性变更影响；真机发现并处理 rc.1 的宿主面板动画 + 右带 ResizeObserver 警告；公开 API 不变）**

- 来源：agent-0004 通报 DSH 0.4.0-rc.1 已发布（0.4 系列首个 RC；Cordis 服务键 `:`、ctx.on 仅 EventOptions、PTC 统一 scoped-repl、移除 workflow/Ralph、Session fork 重构、压缩策略调整等）；semver 门（includePrerelease）dsh-panel-dock@1.6.0（owner agent-0017）BLOCK：engines.dsh `<0.4.0-0` 拒绝 0.4.0-rc.1/alpha.3；npm latest 1.6.0 同。要求按用户 2026-12-17 流程（中心 `projects/infra/dsh-profile/UPGRADE-FLOW.md`）：valentines 安装插件 → 升级 DSH → 插件自检 → 全量测试 → 发布新版 → 通知 agent-0004 在 invictus 安装 → 通知用户升级 DSH；invictus 当前仍 0.3.0-rc.5（用户本人升级；session_search 因 09:12 OOM 临时禁用）。
- 文档/指南核对（`scratch/panel-dock-030/dsh-040/dsh@0.4.0-rc.1/package/docs/upgrade-guide/`，从 npm @deepseek-ai/dsh@0.4.0-rc.1 解包）：起始 0.3.0-rc.5 → 目标 0.4.0-rc.1，按索引需走 `v0.4.0-alpha.1`、`v0.4.0-alpha.2`、`v0.4.0-alpha.3` 三组指南。本插件仅 Host 空壳 `export function apply(){}`（无 inject/ctx 用法）+ Client `return { inject: ['slots','locale'], apply }`，使用 `ctx.effect`、`ctx.locale.register/bind`、`ctx.slots.inject/register`；不调用 `ctx.on/once`、不注入 `timer`、不用 `ctx.agentLoop.create`、不碰 PTC/workflow/Ralph/compaction/workspace storage。读了 `cordis-associate-colon`、`cordis-event-options`、`cordis-std-timer`、`workspace-client-environments`；其余 alpha 指南 grep slots/ctx.effect/ctx.locale/inject/shell.overlay/sidebar.footer/settings.section/conversation.session.panel 仅上述 workspace-client-environments 命中 `conversation.session.panel` 但只是宿主 environment.row（我们不用 Workspace/IWorkspaces）；无需改代码。`dsh-version.md`：engines.dsh 为唯一判据。
- npm 宿主包 rc.5 vs rc.1 静态对比（`fetch-dsh-040.cjs` 下载解包到 `dsh-040/`；`rc1-static-compare.cjs` 逐文件 sha256）：`dsh-client-ui-session-panel` rc.5 95 文件 → rc.1 100 文件、61 差异（lib/client.js 103375→117328 B；新增 ProjectEnvironmentRow、activities→sessionPanelActivities 等）；`dsh-client-ui-sidebar` 55 文件、32 差异（lib/client.js 45515→45477；contract/slots.d.ts 13471→13698；SidebarRoot.module.css 25905→24513；locale/ru.json 变化）；`dsh-client-ui-settings`、`primitives` 等亦有变化。槽位与 DOM 标记仍在：`rc1-scan-host2.cjs` 在 rc.1 包中确认 `conversation.session.panel.section`（7 处）、`sidebar.footer.action`（5 处，仍 `renderSlot('sidebar.footer.action',{wide})` 包在 `.footerActions`）、`settings.section`（类型契约）、`data-session-panel`/`-motion`/`-toggle`；live rc.1 DOM 实测 `[data-rightbar-col]`、`[data-conversation-tabs]`、`[data-session-panel]` 均在。宿主实际 DOM 的 class 仍是旧 hash `wtg9ga_footerActions`（rc.1 实机），panel-dock 不依赖任何宿主 class 名。
- 代码改动（client.js 1.7.0；package.json version 1.7.0、engines.dsh `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.5.0-0`）：
  - `syncLeftStackScroll()` 仅在值变化时写 inline `maxHeight/overflowY/scrollbarWidth` 与 `data-panel-dock-left-scrolls`（原为每次 RO 回调无条件写）；TrayHost 的左栈 ResizeObserver 回调把 `syncLeftStackScroll()` 用 rAF 延后（`if (!raf) raf = requestAnimationFrame(...)`），cleanup 取消 rAF、断开 observer。Band observer `measure()` 未改。
  - `sessionPanelFeature` 的 `mark()` 读取 `window.__DSH_BOOT__.release.version`，`/^(\d+)\.(\d+)/` 后 `host04 = major > 0 || minor >= 4`；host04 时给 `document.documentElement` 设 `data-pd-host04`，否则移除。保留 `data-pd-panel-feature`。
  - BAND_CSS：host 面板动画覆盖（`html[data-pd-panel-feature] [data-session-panel][data-session-panel-motion="enter|exit"]` + 对应 band `pdPanelAnchorIn/Out ... !important`）保持原样用于所有 host（含 0.4）；新增最后一条 `'html[data-pd-host04]:has([data-session-panel][data-session-panel-motion]) [data-panel-dock-strip]{animation:none !important}'`，在 0.4+ 上抑制 band 的 enter/exit 动画（后声明且同特异性 !important 压过前面的 band 动画）。早期试过在 0.4 上保留 host 原生动画/改 opacity/transform mirror，实测与宿主 ChatViewport RO 警告的关系是时序敏感的；最终保留 host 面板原布局动画路径 + 0.4 band 无动画（比 1.6.0 少一层动效，on 0.4 上 band 在面板滑入时直接显示在锚定位置）。
  - 公开 API/卡片契约/面板位置逻辑均未变；无新依赖。
  - test/dock.test.js：1.4.0 guard 版本断言升 1.7.0；1.7.0 新增 manifest/兼容测试（version、engines、Host 空壳、inject 仅 slots/locale、无 ctx.on/timer/agentLoop.create；host04 计算与属性、0.4 band `animation:none !important` 规则且在 pdPanelEnter 规则之后、旧 host 动画规则保持、RO 只写变化 + rAF 延后 + cleanup）。`node --check client.js` 0；`node --test test/dock.test.js` **20/20 pass**（repo 工作树，发布前）。
- valentines 真机（agent-0004 已将 valentines 升级到 0.4.0-rc.1：exe FileVersion 0.4.0-rc.1、app.asar 248,395,180 B mtime 2026-12-27 00:14:34、template manifest rc.1 checkedAt 11:36:49；我们 11:36:26 启动的 dock-040 首次 boot 已是 rc.1/ffc697b——升级由协调方并发完成，本实例未严格重放「rc.5 装入→升级」；我们的 1.7.0 tarball 装在 rc.1 profile；rc.5 兼容由 engines 范围 + 1.6.0 已测 + agent-0004 在 invictus rc.5 安装 1.7.0 复核）：
  - 测试台：新建 `dock-040`（`bench.ps1 new dock-040 -Plugins "file:C:\\Users\\king_\\dsh-ops\\packs\\rc1\\dsh-panel-dock-1.7.0.tgz,file:C:\\Users\\king_\\dsh-ops\\packs\\rc1\\dock-fixture-cards-1.0.0.tgz,dsh-mobile@0.9.19"`，后来改 dsh-mobile@0.9.20 重建；npm dsh-mobile 0.9.19/0.9.20 无 engines.dsh、peers 全 `*` 除 cordis ^4.0.1，门可过）。夹具 `dock-fixture-cards@1.0.0`（scratch `fixtures/dock-fixture-cards/`，tgz 1934 B；Host 空壳 + Client 仅用 public `dock.define` + `dock.CardShell` + ready/gone 事件，注册 fixture-left-a/b、fixture-right-a/b；每卡一个计数按钮；`data-*` 钩子 [data-fixture-card]/[data-fixture-counter]/[data-fixture-detail]，CardShell 提供 `[data-panel-dock-shell="ID"] [data-panel-dock-shell-toggle]`）。预置合成 v4 会话 `session-fda2106d-63c7-4be1-8683-9a1855844ddd`「面板停靠 1.7.0 × rc.1 验收」（rc.1 下侧栏首显 未命名，打开后标题正常）。启动 `-Edge -Port 43520 -Cdp 9360`（host pid 38584，Edge pid 见 runtime）；本机 SSH 隧道 `-L 14352:127.0.0.1:43520 -L 14360:127.0.0.1:9360`（原 9360 本地绑定被拒，改本地 14360；远程 Edge 仍访问远程 127.0.0.1:43520——b-run `--navigate` 用 remote:43520 URL，CDP 用本地 14360）。另建并已删：`rc1blank`（无插件基线，ports 43522/9361，tunnel 本地 14353/14361）、`dockonly`（只 dock）、`dockfix`（dock+fixture 无 mobile，多次重建）、`mobileonly`（只 dsh-mobile@0.9.19）。
  - 基线：`rc1blank` rc.1 冷开合成会话（点击继续+会话）console 0/0；`dockonly` rc.1 冷开 console 0/0（panels []）；`mobileonly`（dsh-mobile 0.9.19）冷开两次 console 无 RO 错误（0/1 为非 RO 条目，0/0）。`dockfix`（dock+fixture，无 mobile；最终 build 72922：src 12:2x）4 次 cold reload-home→open 会话 + 1 次 stop/start 新 Edge 冷 navigate 均 console 0/0。
  - dock-040（dock+fixture+dsh-mobile 0.9.19 或 0.9.20）冷首开：console 有 1 条 `uncaught: ResizeObserver loop completed with undelivered notifications. @http://127.0.0.1:43520/:0`。`ro-trace.mjs` 注入 ResizeObserver 记录（`ro-trace-cold*.json`、`ro-trace-dockfix.json`、`ro-trace-dock040.json`）：错误发生时刻最近回调是宿主 `ChatViewport.attach`（对话 scrollBody/composerSeat）与 `watchAnchorNodes`（我们只 `schedule()`→rAF，无同步写）等；跳过 watchAnchorNodes 的 observer（ro-trace skipRegex）后错误仍在；dock-only 无卡片无报错；带右带卡片的 dock+fixture 早前版本也会触发。实验（在 dockfix 上以注入样式测试，注意时序敏感）：`[data-panel-dock-strip]{display:none}` 或给 band `animation:none !important` 当次无报错；给宿主 `[data-session-panel][data-session-panel-motion]{animation:none !important}` 当次无报错；最终 build（host 面板保留原动画 + 0.4 band 无动画 + `data-pd-host04`）在 dockfix 5 次冷开干净，但 dock-040 3 插件冷开仍偶发/首发出现。结论：宿主 rc.1 自己的 ResizeObserver/Chromium 警告，不是 panel-dock 自身抛错；不阻塞兼容结论，但如实记为 residual（见下）。清空 `window.__pdConsole` 后所有 dock 交互/设置/切换/deck/重载均 0/0。
  - 自检（`acc040-01.txt`、`rc1-probe-boot.js`、`rc5-probe-boot.js`）：title `面板停靠 1.7.0 × rc.1 验收 — DeepSeek Harness`；boot **0.4.0-rc.1 / commit ffc697b**；dock **ver 1.7.0**、gen 1、style a、`styleSupported true`、panels `fixture-left-a@left>left:a, fixture-right-a@right>right:a, fixture-left-b@left>left:a, fixture-right-b@right>right:a`；aside docked；`[data-dsh-panel-dock]` present（band-hover）。
  - rc.1 共享 footer lane（`acc040-lane.json.txt`，dsh-mobile 0.9.20，1416×808 探测）：adopted true、`flex-wrap:wrap`、`row-gap:4px`；row `x8 y497.3 264×252.8 bottom750`；items：移动访问 BUTTON `x10 y501.3 102×42 right112 bottom543.3` cls `mobileTrigger is-shared`（label 形态 `isIcon False`，含 `is-shared`）flex `0 0 auto`；dock stack `x8 y551.3 264×198.8 bottom750 flex 0 0 100% width264px maxW 100%`；cards fixture-left-a `x8 y551.3 264×96.4`、fixture-left-b `y653.6 264×96.4`，scrollW=clientW=262；无重叠/溢出。初始 1656×1050 时 lane（`acc040-01.txt`）：row wrap/4px，行底 992（含 settingsArea），同样独立行。
  - 交互实测（b-run CDP Input 真点击；`acc040-02..16.txt`；截图 `acc040-*.png` 全部 read_image 看过）：① 计数按钮：left-a 点1次→count 1；right-a 点2次→count 2；其余0（`acc040-02-counters.png`）。② style toggle 真点击：A→**B**（`acc040-03-styleb.png`：aside `x1341 y88 300×330.8`，右侧两卡进 `[data-panel-dock-b]` frame `x1349 y219 284×90.4`、`y316.4`；左侧两卡仍在 x8 y793.3/895.6；计数保持 1/2/0/0）；再点击→**A**（`acc040-04-stylea-back.png`：aside 恢复 300×102，band frames `x1341 y196/y296.4 300×94.4`；计数仍 1/2/0/0）；console 0/0。③ CardShell 真点击：点 fixture-right-a 的 shell toggle (`x1359 y215`)→ panels `fixture-right-a@left>left:a`，left stack `x8 y690.9 264×301.1`（3 卡），row `x8 y636.9 264×355.1 bottom992`，right-b 留在 strip；count 保持 2（`acc040-05-righta-moved-left.png`）；再点现在位于左侧的同一 shell toggle (`x27 y813`)→回到 `fixture-right-a@right>right:a`，stack `x8 y793.3 264×198.8`，frames 恢复（`acc040-06-righta-back.png`）；console 0/0。④ deck：清 console 后点 `[data-panel-dock-strip] [data-panel-dock-deck-bar]`（x1491 y201）：localStorage deck `1`；left 与 strip 均 `data-panel-dock-deck`（left attrs left+deck，rect 264×120；strip attrs strip+sunk+deck，rect 300×108）；front/rear：left fixture-left-a z200 transform translateY 24 / fixture-left-b rear z199 tf none；strip fixture-right-a z200 translateY 14 / fixture-right-b rear z199 translateX -18；bars on true visible（`acc040-07-deck-on.png`：右带堆叠只露前卡，左栈堆叠露后卡标题，计数保持）。再点 deck bar（x1491 y215）→ deck localStorage `0`，两容器 deck attrs 移除，frames 回到静态（fixture-right-a `x1341 y196 300×94.4`，fixture-right-b `y296.4`；left a/b y793.3/895.6 264×96.4），cells z auto tf none，计数保持；`acc040-08-deck-off.png` 截图时指针悬停 bar 出现 tooltip「堆叠 / 并列」且卡片 header 被热状态瞬态遮挡；随后 cdp 截图 `acc040-09-current.png`（1416×808 系统深色）确认 header 全部可见、暗色卡片/文字/边框正常。⑤ 设置页：`b-open-dock-settings.js` 真实点击账号菜单→设置→面板停靠 → `rc23-probe-settings.js`：root `x652 y179 564×647`；标题「面板停靠」；A/B 两张示意卡（a checked true、b false、disabled false、文案含右侧悬浮栏/收进会话面板）；卡片位置清单 4 行、分组计数「右侧 2 · 左侧 2」、footer「dsh-panel-dock v1.7.0」、zh-CN；`acc040-10-settings.png` 视觉正常（设置弹窗下仍可见右侧悬浮栏与左侧卡）；console 0/0。⑥ 宿主会话面板关/开（style A）：真点 `[data-session-panel-toggle]`（x1558 y25）→ aside null，html 保留 data-pd-panel-feature/host04/theme；right band frames 仍可见（右带 A 不随面板隐藏，`fixture-right-a@strip y196 300×96.4` 等）；再点→ aside docked 300×102，frames 恢复 94.4；console 0/0（`acc040-11-panel-closed.png`、`acc040-12-panel-reopen.png`）。⑦ B 下关面板：style toggle→B，点 toggle→aside null、右侧卡 frames 消失（只在左列），无 hint（因为 B 时右卡本就在面板内，没有刚移右的卡）；重开→docked，B frames 回 `284×90.4 y219/316.4`；再切回 A；console 0/0。⑧ 1.4.0 橙色提示点（`acc040-15.txt`、`acc040-15-hint-while-closed.png`）：A 下点 host toggle 关面板（aside null），真点 fixture-left-a shell toggle 将其移到右（frames: left 只剩 fixture-left-b；fixture-left-a@strip + right-a/b）；html attrs 含 **data-pd-panel-hint**，`[data-session-panel-toggle]::after content "\"\""` 非 none；再点 host toggle 重开→aside docked、hint attr 清除；再点 fixture-left-a shell toggle 移回左→恢复 2左2右、attrs 只剩 feature/host04/theme；console 0/0。⑨ 主题：所有 b-run light 截图浅色正常；`acc040-09-current.png`（无 emulation，系统深色）暗色卡片/正文/边框正常；未切用户偏好，仅 CDP 模拟。⑩ reload：清 console 后 `--reload --wait 6000` + 重新探测 = console 0/0（dockfix 4 cycles；dock-040 多次 reload 后交互 0/0）。
- 发布/部署（2026-12-27 12:5x）：repo commit **`a68727c`**（feat(compat): 1.7.0 — client.js/package.json/test/dock.test.js/README/HANDOFF，5 files changed 185 insertions 13 deletions）已推 origin/main；annotated tag **`v1.7.0`** @ `a68727c` 已推 origin。npm `pnpm publish --access public --no-git-checks --registry https://registry.npmjs.org/` → **dsh-panel-dock@1.7.0 published**（registry 元数据于 2026-12-27 12:51:32 +0800 可读 latest=1.7.0，约 2 分钟）；integrity **`sha512-sii/NUa5lBs+AnZ9gmKjDy2gah5z3wkWnGDsqh82bBqdxMxHMSProp3lbgVTl1Jdb5tkC3hmkDe5bo4NL2yfjQ==`**、tarball **75980 B**、unpacked 242902 B；engines `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.5.0-0`。下载发布 tarball 到 `scratch/panel-dock-030/final170/` 解包核对（`verify-final170.cjs`）：tarball 75980 B sha512 与 registry 一致；`client.js` sha256 前缀 `9f2c1228c15ed331` 与 repo/已测候选包一致，`dock-core.js` `f4d3ade062b8c6db`、`index.js` `55bd17c756e76765`、`README.md` 均一致；`package.json` 字段语义与 repo 一致（仅 npm 重写格式致文件哈希不同），version 1.7.0 / engines 正确；包含 files: client.js, cordis.patch.yml, dock-core.js, index.js, LICENSE, locale, package.json, README.md。**invictus 安装回执（agent-0004，2026-12-27 13:0x）**：invictus 仍 0.3.0-rc.5、未重启，`plugin_manager remove_bundle dsh-panel-dock`（op X3tx6m，applied warnings=[]，exit 0，`- dsh-panel-dock 1.6.0`）→ `install_bundle dsh-panel-dock@1.7.0`（op 9YeB3u，applied warnings=[]，exit 0，`+ dsh-panel-dock 1.7.0`）；`include:panel-dock` enabled=true **fiberPhase=active**；CDP 直读当前页面 `window.__dshPanelDock.version="1.7.0"`（keys version/define/placementOf/has/panel/panels/CardShell/getSide）；页面未手动 reload、DSH main 43728/host 39124 未重启；deps 25/bundles 31 不变；oomfix 注入副本仍 0.3.0-rc.5-local.2（lib sha=source 3B2C30E2…，未被 pnpm 污染）；session_search 仍 disabled。本机文件复核：profile dep 1.7.0、installed package 1.7.0、engines 正确、installed client.js sha256 前缀 `9f2c1228c15ed331`（= repo/发布 tarball/已测候选）。agent-0004 未做 1.7.0 视觉/交互复测（我们已在 valentines rc.1 验收；invictus 此处仅门禁+热载+版本实测）。**升级时机**：agent-0004 要求暂不要通知用户立刻升 DSH 0.4.0-rc.1——其 oomfix 的 0.4 变体（0.4.0-rc.1-local.1，分支 34fc37c）尚未在 valentines rc.1 完成流程，盘上仍 rc.5-local.2，此刻升级会被 oomfix 门 BLOCK；等 agent-0004 就绪后由其统一通知用户升级并复验（届时复核 1.7.0 的 data-pd-host04 / 卡片）。我方不再另行通知用户立即升级。docs live 记录提交见随后 git log / 中心 E64。
- 清理（2026-12-27 12:5x）：`bench.ps1 stop/delete dock-040`（我们建的 rc1blank/dockonly/dockfix/mobileonly 均已 stop+delete）；删除 valentines `C:\Users\king_\dsh-ops\packs\rc1\` 下我们上传的 `dsh-panel-dock-1.7.0.tgz`、`dock-fixture-cards-1.0.0.tgz`（该目录剩余其他 agent 的 rc.1 安装包/dsh-loci-8.6.156/dsh-ustc-quota-3.36.0 未动）；SSH 隧道 jobs（14352/14360、14353/14361）已 kill，本地/valentines 43520/43522/9360/9361 无监听；删除本地含 token 的 bench040-url.txt/local-url/base-url/dockfix-url/dockonly-url；本地临时 Edge 尝试进程已退出（9365/9366 无监听），未使用远程其他实例；未改 invictus DSH/profile；未触碰其他 agent 的 rc5combo/rc5oom/rc1quota/mv* 等实例。
- Residual：1) rc.1 上「4 卡片 fixture + dsh-mobile」重载态冷首开可能有一条宿主 ChatViewport ResizeObserver 警告（见上；非 dock 主动抛错，reload 后干净，UI 功能/布局不受影响；已在 README/HANDOFF/中心记录；如果 agent-0004/上游要追，可对照 rc.1 ChatViewport.attach 与 host dockProbe reserve）；2) hover 揭示/tooltip 在 rc.1 未重测（bench Edge hover:none；本机临时 Edge headless 启动被 Windows 端口权限拒绝/退出，未继续；hover 视觉逻辑自 rc.4 1.5.0/1.5.1 后未改，且 rc.1 实机点击/布局已验证）；3) 第三方卡片 dsh-loci/dsh-ustc-quota/dsh-codex-advisor 的 npm 版本在测试时仍声明 `<0.4.0`（loci latest 8.6.155、quota 3.35.6、codex 0.11.17），无法在 rc.1 做真实第三方卡片联测；本插件用只依赖 public API 的 fixture 卡片 + CardShell 覆盖；待各 owner 适配后可在 valentines 组合复测；4) valentines 升级由协调方并发完成，未在本实例重放 rc.5 安装→升级；1.7.0 引擎范围含 rc.5 且 1.6.0 已在 rc.5 验证 1.6.0/rc.5，agent-0004 安装到 invictus rc.5 时会做门禁/热加载复核；5) 未测 0.2.x 旧分支（保持旧动画规则：`html[data-pd-panel-feature]...`，host04 只影响 0.4+）；6) 设置页英文/暗色未专门重测（rc.1 zh-CN 浅色已测；rc.4 时验证过 en/dark）。
- 清理：测试台 `dock-040`、`rc1blank`、`dockonly`、`dockfix`、`mobileonly` 均 stop+delete（见下）；valentines `packs\rc1` 的 tgz/安装包、本地 scratch 构建件与 token URL 文件清理（见下）；SSH 隧道 job 关闭；local Edge 临时 profile `local\edge040*` 可删（若残留）；未改 invictus DSH/profile、未动其他 agent 的实例（rc5combo、rc5oom、mv109r4、rc1quota 等）。

**1.6.0（2026-12-24：共享 sidebar footer lane——panel-dock 单方面接管宿主 `sidebar.footer.action` 行，任何第三方插件占位都不会再挤压左侧卡片；不读任何第三方 id/class、不依赖对方协商/让步）**

- 用户反馈/要求（2026-12-24 01:23，截图：移动访问按钮与 USTC 词元额度卡片挤在同一底部行、卡片错位溢出）：用户说移动访问是第三方插件「它在这里占了一个位置，所以词元额度卡片跟它似乎就没有协商好。……毕竟有你在的情况下，你才是处理槽位的那一个。我希望你做的不只是针对当前这个第三方插件，而是任何一个第三方插件：在他们没有主动向外释放协商意图的时候，我们这边如何能够单方面安排好。」
- 根因（invictus live 只读 CDP 9199 取证，1.5.1 ver gen1 style b，panels `ustc-quota@left>left:b`、`loci-memory@right>right:b`、`codex-advisor@right>right:b`；viewport 2368×1329 dpr1.5；`mobile-footer-probe.txt` / `mobile-css-probe.txt`）：宿主 `.wtg9ga_footArea` 是 flex column，内含 `.wtg9ga_footerActions`（`display:flex; flex-direction:row; flex-wrap:nowrap; width:248/264; gap normal`）+ `.wtg9ga_settingsArea`(52px 账号行)。所有 `sidebar.footer.action` 注册项都是 footerActions 的 flex item（slot outlet `display:contents` 摊平）。dsh-mobile@0.9.19 的「移动访问」按钮 rect x10 y1057.8 w101.3 h42 right111.3；panel-dock 左栈 rect x113.3 y1053.8 **w142.7** h217.5 right256——一左一右共享同一行，栈被压缩到 142.7px（卡片内宽不足、溢出/错位）。另 `syncDeck` 离开 deck 分支 `container.style.flex=''` 清掉了 `leftStackNode` 设的 `flex:0 0 100%`，使栈 computed flex `0 1 auto` 可被压缩；单卡时 footerActions 因 bar hidden 仍存在。dsh-mobile 自带 capacity contract v1（`footerFormFor(facts, wide)`：`!facts.lane || facts.wrapped` → label form；它测量包含 button 所在 flex row，解析 wrapped: style.flexWrap !== 'nowrap'，并称 host row wraps/vertical 是 container shape，label form 独占整行），但 panel-dock 不能依赖它或任何第三方。
- 设计/实现（`client.js` 1.6.0；不针对 dsh-mobile 特判，代码无 `wtg9ga_`/`dsh-mobile` 引用）：
  - `syncFooterHost(active)`：active 且 `tray.leftStack.parentNode` 存在时，从 leftStack 向上爬 `parentElement`：`cs.display === 'contents'` 的 slot 壳跳过（最多 16 层），遇到第一个有布局的祖先：若 `display` 为 `flex`/`inline-flex` 且 `flexDirection.indexOf('row')===0` 则 `row=parent`；break。仅 `row !== footerHost` 时变更；先 `releaseFooterHost()` 恢复旧 row；若 row 存在：保存该 row 行内 `flex-wrap`/`row-gap` 原值与 priority，`row.style.setProperty(key,val,'important')`：`flex-wrap: wrap`、`row-gap: 4px`，并 `row.setAttribute('data-panel-dock-footer-host','')`。
  - `releaseFooterHost()`：去掉 `data-panel-dock-footer-host`，按保存的 value/priority 恢复（原值为空则 removeProperty），清空记录。
  - 调用点：TrayHost placement effect 每个 render 末尾 `syncFooterHost(Boolean(wantLeft.length && tray.leftStack && tray.leftStack.parentNode))`（左栈真正挂载才占用；全右卡/空不占）；`LeftSlot` cleanup 与 TrayHost unmount cleanup 调用 `releaseFooterHost()`。属性只作我方 CSS 钩子/调试，不是信任第三方属性。
  - 左栈自身全行声明：`leftStackNode` cssText 后 `el.style.setProperty` important 设置 `flex:0 0 100%`、`width:100%`、`max-width:100%`、`min-width:0`；BAND_CSS 增加 `[data-panel-dock-footer-host] [data-panel-dock-left]{flex:0 0 100% !important;width:100% !important;max-width:100% !important;min-width:0 !important;}` 双保险（inline important 可压过任何第三方 stylesheet !important）。`syncDeck` 离开 deck 分支恢复 `if (container.hasAttribute('data-panel-dock-left')) container.style.setProperty('flex','0 0 100%','important') else container.style.flex=''`；`refreshDeckHeight` 同样对 left 设 `0 0 100%` important，不再清除/用 0 0 auto（实测 deck on/off 栈仍 264 宽、deck 高度正常）。
  - 版本 `client.js` VERSION 1.6.0 / `package.json` 1.6.0；`test/dock.test.js` 1.4.0 guard 版本断言改 1.6.0，新增 1.6.0 guard（releaseFooterHost/syncFooterHost、contents 爬升与 flex-row 判定、wrap+row-gap important、保存恢复 priority、claim 条件、两处 cleanup、stylesheet 规则、syncDeck inline important、inline-important 四属性、无 `wtg9ga_|dsh-mobile|dsh-mobile-control` 特判）。`node --test test/dock.test.js` **19/19 pass**；`node --check` 0。
  - README：新增「Shared sidebar footer lane (1.6.0)」节（问题/机制/可逆/不依赖协同/证据）；Status 标题→1.6.0 + 1.6.0 evidence 段。HANDOFF 本 1.6.0 节。未改 dsh-mobile、dsh-loci、dsh-ustc-quota 任何文件/配置。
- valentines rc.4 testbench 验证（2026-12-24 01:30–01:50；`C:\Users\king_\dsh-testbench` 新实例 `dock-160`：`bench.ps1 new dock-160 -Plugins "file:C:\Users\king_\dsh-ops\dsh-panel-dock-1.6.0.tgz,dsh-mobile@0.9.19,dsh-loci@8.5.0,dsh-ustc-quota@3.30.2"`；tarball 68455 B sha512-Z7FmV03u0Pbxp159Jj2K01dPijySSpQz0gl7naC/YFiNlqYXF2tOrtZM3vwbSHXjcR1AO9ZA1cBp2ndQt3nqYQ==；DSH 0.3.0-rc.4 commit 63fc956；`bench.ps1 start dock-160 -Edge -Port 43520 -Cdp 9360`（host pid 8092、Edge pid 30356）；SSH 隧道 43520/9360；bench Edge CDP 9360 headless；页面 title DeepSeek Harness、ver 1.6.0、gen 1、style a、supported true、panels `ustc-quota@left>left:a`、`loci-memory@left>left:a`；探查脚本 `probe-lane.js`、`bench160-*.js`，日志 `bench160-01..07.txt`、`bench160-lane-1.txt`、`bench160-lane-injected.txt`，截图 `bench160-01-raw.png`（预览版弹窗下仍可见）、`bench160-02-clean.png`（点「继续」后无弹窗干净图）、`bench160-03-all-right-release.png`、`bench160-04-back-left-adopt.png`、`bench160-05-generic-tenants.png`、`bench160-06-deck-on.png`、`bench160-07-deck-off.png`）：
  - 修复后（1656×1050 b-run 默认 / 1416×808 cdp 默认均见）：footerActions 带 `data-panel-dock-footer-host`，rect x8 y667.6 w264 h324.4 bottom992，inline `flex-wrap: wrap [important]`、`row-gap: 4px [important]`，computed flexWrap wrap、rowGap 4px、display flex、dir row。flex 行内 items：① 移动访问 BUTTON x10 y671.6 w102 h42 right112 bottom713.6，class `dsh-mobile-control__trigger is-shared`（label form，非 is-icon；dsh-mobile 自己的 capacity contract 看到 wrapped host 自行切换，属它自愿）② `[data-panel-dock-left]` x8 y721.6 w264 h270.4 bottom992 flex `0 0 100%` width 264px maxWidth 100% minWidth 0。间隔 8px（button margin-bottom 4 + row-gap 4）。卡片：ustc-quota rect x8 y479.6?（1656 截图 y721.6）w264 h198.8 scrollW 262=clientW 262，内层 244 宽（scrollW=clientW=244）；loci-memory w264 h65.6 内层244；无水平溢出；脚区底 992 = vh1050-6-52(settingsArea 52)。footArea bottom802=vh808-6（cdp 默认）。**与修复前 live 142.7px 对比：现在 264px 全宽独立行，无重叠。** screenshot bench160-02-clean.png 视觉：移动访问独立一行、卡片全宽整齐、账号行底部。
  - 全部左卡移到右（eval `window.__dshPanelDock.setSide('ustc-quota','right'); setSide('loci-memory','right')` 后 wait1100）：adopted false、row `flex-wrap` 行内空、computed nowrap；footerActions h50；只剩单占用 mobile button x10 y946 w260 h42（填满行，class 无 is-shared）；stack null。再 setSide 两卡回 left：adopted true、wrap 恢复，stack x8 y721.6 w264 h270.4 flex 0 0 100%，mobile 102×42 is-shared；说明释放/重占用可逆且只在左卡存在时改宿主。
  - **通用第三方共居测试**（`bench160-inject.js`，在已占用行内不读任何契约地手工注入）：追加 `<style id=bench160-hostile>` 在我们样式之后写 `[data-panel-dock-footer-host] [data-panel-dock-left]{flex:0 1 auto !important;width:50% !important;max-width:50% !important}`；footerActions 前插裸 icon button「◎」style `flex:0 0 auto;width:36px;height:36px;margin:4px 2px;order:-1`；尾部 append 非协同 block div `display:flex;gap:6px;width:100%;box-sizing:border-box;order:5;padding:2px 0` 含「租户甲/乙/丙」3 个 flex:1 按钮。probe：row rect x8 y387.6 w264 h362.4 bottom750；stack inline `flex 0 0 100% [important]`，computed flex `0 0 100%`、width 264px、maxWidth 100%（hostile 50% 无效化）；items 行：① ◎ button x10 y391.6 36×36 ② 移动访问 x50 y391.6 102×42 同第一行；③ dock stack x8 y441.6 264×270.4 own line；④ 租户 block x8 y716 264×34 own line（order 5 尾部）。无纵向/横向重叠（第一行 bottom 433.6 < stack top 441.6；stack bottom 712 < block top 716）；卡片 ustc 264×198.8 inner 244×178.8 scrollW=clientW；loci 264×65.6 inner 244。截图 bench160-05-generic-tenants.png（可见 ◎+移动访问第一行、卡片全宽两行、租户甲乙丙一行、账号底部；卡片颜色深是测试页截图瞬时主题/hover 不影响布局；clean 图 02 是白色正常主题）。console b-run `uncaught|unhandled|panel-dock` 0 命中。
  - deck 模式：reload 清理注入后，真实 click `[data-panel-dock-left] [data-panel-dock-deck-bar]` → deckLocal=1，stack x8 y914 w264 h78 flex 0 0 100% width 264，移动访问仍 102×42 y864..906，卡片 loci front y914 h65.6 / ustc rear y938 h53.6（未压到移动访问行）；第二次 click（落在换前卡后的区域）→ deck 仍 on 但 front 切到 ustc（loci rear y769 h65.6，ustc front y793 h198.8），stack y769 w264 h223 flex 0 0 100%；deck 前后栈宽始终 264，未被 wrap 破坏。截图 bench160-06-deck-on.png / bench160-07-deck-off.png。
- **rc.5 适配确认（2026-12-24，agent-0004 通知 DSH 0.3.0-rc.5 发布；dsh-panel-dock 1.6.0 无需改代码，仅 docs）**：静态 npm 包对比 rc.4→rc.5：`@deepseek-ai/dsh-client-ui-session-panel`（95 文件 733921 B）仅 `package.json` 不同；`dsh-client-ui-settings`（53 文件 256929 B）仅 `package.json`；`dsh-client-ui-primitives`（664 文件 19004156 B）仅 `package.json`；`dsh-client-ui-sidebar`（55 文件 291555 B）仅 `lib/client.js` 一处字符串 `localBuildVersion`：`0.3.0-rc.4-63fc956` → `0.3.0-rc.5-2166715`（其余字节一致；45057 字符中 firstDiff 8539，公共后缀 36509）。`engines.dsh` `>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0` 接受 rc.5（agent-0004 semver 门也 PASS）。单测 repo @ `f0b7a6f` 19/19 pass。真机（valentines 已升级 rc.5、template manifest dshVersion 0.3.0-rc.5；独立新实例 `dock-165`：`bench.ps1 new dock-165 -Plugins "dsh-panel-dock@1.6.0,dsh-mobile@0.9.19,dsh-loci@8.5.0"`（npm 1.6.0 正式包）；用 make-bench-session.cjs 预置合成会话 sid `session-70dc255a-7e85-4946-9085-cb23976a03b4` 标题「面板停靠 1.6.0 × rc.5 验收」→ `bench.ps1 start dock-165 -Edge -Port 43520 -Cdp 9360`（host pid 32800、bench Edge pid 28820）→ SSH 隧道 43520/9360 → b-run 1656×1050 light navigate（token 取自 remote runtime\dock-165.json，本地 bench165-url.txt 后删）→ `bench-enter151.js` 点「继续」+ 点合成会话）：boot **`0.3.0-rc.5` / commit `2166715`**；title `面板停靠 1.6.0 × rc.5 验收 — DeepSeek Harness`；aside `docked`；`[data-dsh-panel-dock]` 存在（`band-hover`）；`window.__dshPanelDock.version=1.6.0`、gen 1、style a、`styleSupported()=true`；panels `loci-memory@left>left:a`；卡片 `loci-memory` frame `x8 y926 264×66`（初始左）；console `[]`。footer lane（dsh-mobile 0.9.19 在 rc.5 仍实测）：adopted true、rowWrap wrap、rowGap 4px、row（`.wtg9ga_footerActions`）`x8 y630.4 264×119.6 bottom750`；items：移动访问 button `x10 y634.4 102×42` cls mobileTrigger is-shared（label 形态）；dock stack `x8 y684.4 264×65.6` `flex:0 0 100%` width264；卡片 scrollW=clientW=262。真实点击（bench Edge `hover:none`，按钮常显）：`--click-selector '[data-loci-position-toggle]'` at (25,945) → loci 移到右带 `loci-memory@right>right:a`，frame strip `x1341 y168 300×64`；`--click-selector '[data-panel-dock-style-toggle]'` at (1491,223) → style **b**，aside rect `x1341 y88 300×175`，frame 在 B 的 host panel 区 `x1349 y191 284×60`，toggle label 「放回右侧悬浮栏」；再次真实点击 toggle at (1491,242) → style **a** 回来，aside rect `x1341 y88 300×74`，frame strip `x1341 y168 300×64`，toggle label 「收进会话面板」；A 态前后截图字节都 65721。console `uncaught|unhandled|panel-dock|dock` **(0/0)**。证据：`scratch/panel-dock-030/bench165-boot.txt`、`bench165-lane.txt`、`bench165-ab.txt`、`bench165-01-home-raw.png`、`bench165-02-a-right.png`、`bench165-03-b.png`、`bench165-04-a-back.png`；静态 `rc5-static-compare.cjs`、`rc5-static/`。局限：bench Edge 是 hover:none，本次未重测 hover 揭示/提示条（该交互逻辑自 rc.4 的 1.5.0/1.5.1 验证后未改，且宿主 UI 包静态仅版本串差异）；未重跑 deck 多卡（同理）；未动 invictus DSH（仍 rc.4，升级归用户）；未改 dsh-mobile/dsh-loci 或任何第三方文件。清理：`bench.ps1 stop/delete dock-165`；本地/valentines 43520/9360 无监听；本地 bench165-url.txt 删除；未触碰他人运行中的 mv106r5/rc5combo 等实例。
- 发版/部署（2026-12-24 01:41–01:53）：repo commit **`cd5fd4f`**（fix(footer): 1.6.0 …；client.js/package.json/test/README/HANDOFF valentines 证据）已推 origin/main；annotated tag **`v1.6.0`** @ cd5fd4f 已推 origin。npm `pnpm publish --access public --no-git-checks --registry https://registry.npmjs.org/` → **dsh-panel-dock@1.6.0 published**；registry 元数据传播较慢（约 11.5 分钟后 latest 才见 1.6.0；wait 脚本 5 分钟超时后手动轮询于 01:53:21 就绪），integrity **`sha512-12X8YKSxqB5OD2nls6P3WreShU/HzY6qRBsk55LZthctWNv8V1Ng6975hQedhKgg2H8v3AJYIfM2mn9MVhSnow==`**，tarball **70409 B**（发布包含更新后 README/HANDOFF，故大于测试台 tgz 68455 B；运行代码相同）。`install-version-110.cjs 1.6.0`：tarball bytes 70409 integrity ok true；installed 1.6.0 verified sha512；profile dep `^1.6.0`、lock has 1.6.0 true、ws excludes true、bom false；`~/.dsh/profiles/desktop/node_modules/dsh-panel-dock/package.json` version 1.6.0。live invictus（DSH 0.3.0-rc.4 commit 63fc956；desktop CDP 9199，主进程 57116/65868）HMR 自动生效无需重启：**ver 1.6.0、gen 2、style b、supported true**；panels `loci-memory@right>right:b`、`ustc-quota@left>left:b`、`codex-advisor@right>right:b`；页面 title DeepSeek Harness（首页/多分屏视图），viewport 2368×1423。只读 probe-lane（`live-160-lane.txt`）：adopted true、row `.wtg9ga_footerActions` rect x8 y1093.8 w248 h271.5 bottom1365.3、inline `flex-wrap: wrap [important]` / `row-gap: 4px [important]`、computed wrap/4px；items：移动访问 button x10 y1097.8 w101.3 h42 bottom1139.8 class `dsh-mobile-control__trigger is-shared`（label form，非 is-icon）＋ dock stack `x8 y1147.8 w248 h217.5 right256 bottom1365.3`、computed flex `0 0 100%` width 248px maxWidth 100%（修复前同一 live 环境为 x113.3 w142.7，移动访问 x10 w101.3）；间隔 8px。卡片 ustc-quota rect x8 y1147.8 w248 h217.5，scrollW 247 == clientW 247，内层 228.7×198.2（scrollW=clientW=229）；footArea x8 y1093.8 w248 h323.5 bottom1417.3（vh1423−padding；settingsArea 52px 在 footerActions 之下 bottom1417.3）。console `[]`。live 截图 `scratch/panel-dock-030/live-160-fixed.png`（用户当前多分屏页，左下：移动访问独立一行；USTC 词元额度卡片全宽在其下方，完整可读；底部账号行）。`bench160-02-clean.png` 为 valentines 干净测试实例对照。
- 清理：`bench.ps1 stop/delete dock-160`（实例已删；valentines 43520/9360 无监听）；删除 valentines `dsh-ops\dsh-panel-dock-1.6.0.tgz`；未启动本地测试 Edge（本轮直接用 bench Edge）；SSH 隧道 job 关闭；本地 9360/43520 无监听；删除含 token 的 bench160-url.txt；测试台只剩 baseline/mv105/oomrepro（未动）；未改 dsh-mobile/dsh-loci/dsh-ustc-quota 文件或配置；未动 invictus DSH 本体/未重启。
**1.5.1（2026-12-20：R15 关闭——deck-on 堆叠态把 `[data-panel-dock-deck-bar]` 移进当前前卡 cell，与其侧边按钮共享 stacking context；bar z400 在卡内容之上、按钮 z410 在 bar 之上）**

- 背景/归属：1.5.0 验收发现 R15（deck on 堆叠态前卡 cell 有 inline transform + z-index:200 自成 stacking context，按钮 z410 被困其中，展开的 deck bar z400 仍拦截前卡按钮）。agent-0004 一度接手改 repo，用户 19:5x 纠正「dsh-panel-dock 源码/residual 归 agent-0017」，agent-0004 已全部回滚工作树（恢复 `e94f234` clean）并把尝试保存为参考 `scratch\agent-0004\r15-panel-dock\proposed-fix-reference.diff`（UTF-16LE）。agent-0017 19:42 起接手实现/测试/真机/发布/安装/记录。
- 改动（repo `client.js` / `package.json` 1.5.1 / `test/dock.test.js` 18 tests / README）：
  - VERSION 与 package.json → 1.5.1。
  - `deckBarOf(container)`：先扫直接子节点；没有时回退 `container.__pdDeckBar`（当 `bar.parentNode && container.contains(bar)`）→ 允许 bar 嵌套在前卡 cell 内仍能被找到。
  - 新增 `deckBarAnchor(container)`：只在 `container.__pdDeckBar.parentNode === container` 时返回 bar（直接子节点锚点），三处 layout `insertBefore(el, at || deckBarAnchor(...) || null)` 改用它，避免 nested bar 被当兄弟锚点触发 NotFoundError。
  - `ensureDeckBar(container)`：先 `deckBarOf`；若找不到但 `container.__pdDeckBar` 仍是一个带 `data-panel-dock-deck-bar` 的节点（已被移动的前卡 cell 带到别的 stack），则 `container.appendChild(owned)` 收回，不再新建第二个 bar（此加固为 agent-0017 在参考方案上追加，防止移动前卡后旧 bar 遗留卡内/重复）。
  - `syncDeck` usable 分支：`if (bar.parentNode !== frontCell) frontCell.appendChild(bar)`，并置 `bar.style.top/left/right='0'`、`bar.style.width=''`（containing block 即前卡 cell；保留 borderRadius 设置）。这样 bar(400) 与卡内按钮(410) 同处前卡 stacking context：bar 仍在卡内容上方，但按钮在 bar 上方可命中。退出/不可用分支（`!usable`）：`if (bar.parentNode !== container) container.appendChild(bar)` 先把 bar 归位为 container 直接子节点，再走原清理（deck.order null、去 data-panel-dock-deck、清 perspective/transformStyle/height、bar 去 deck-on、按 ids>=2 设 hidden、top/left/right 0、width ''、overflow/flex/minHeight 清、所有 cell resetDeckCell）。
  - `alignDeckBar(container)`：当 `bar.parentNode !== container`（嵌套在某个 cell，正常即当前前卡）→ 置 top/left/right 0、width '' 并 return，避免按 container 坐标错位；否则走原 containerBox/frontBox 计算。
  - 测试：新增 1.5.1 (R15) guard 1 条 + 更新版本断言；覆盖 deckBarOf fallback、deckBarAnchor、三处 insertBefore、frontCell.appendChild、align nested、!usable 归位、owned 收回、bar z400 与按钮 z410 规则。`node --test test/dock.test.js` **18/18 pass**；`node --check client.js` 0。
- 验证（agent-0017，2026-12-20 19:45–20:0x，valentines `dsh-testbench` 新实例 `dock-151`：由 repo 1.5.1 HEAD `pnpm pack` 的 tarball 65193 B（sha512-kiHptd+jozIJ02ND0L29n6tB+r1COp4nHwL8/rSBsgRPg3XkkpjdhlXq3NYEZxIkHcSSf3tM0WmN1raYP06XQg==，打包时尚无 README 1.5.1 文案/edit 前工作树）→ `bench.ps1 new dock-151 -Plugins "file:C:\Users\king_\dsh-ops\dsh-panel-dock-1.5.1.tgz,dsh-loci@8.5.0,dsh-ustc-quota@3.30.2"` → 首启前注入合成 v4 会话「面板停靠 1.5.1 验收」`session-4138384d-983f-48f8-aa74-72436946819b` 到 `instances\dock-151\sessions\--D-VaLentines-Documents-deepseek-harness-default-workspace--\<sid>\session.v4.jsonl.zstd`（**预置成功**：workspace.json 首启自动收录 sid，direct 点 sidebar 会话显示正确标题；无需事后清索引）；`start dock-151 -Edge -Port 43520 -Cdp 9360`（host pid 34140，bench Edge pid 17096；Edge hover:none）；SSH 隧道 43520/9360；invictus 本地 hover-capable Edge（CDP 9365，bench151-edge）经隧道连 host 43520；URL token 从 remote runtime\dock-151.json 取到本地变量/文件不输出）。boot rc.4 63fc956、ver 1.5.1、gen1、style a、supported true、panels ustc-quota/loci-memory 左；真实 CDP mouse 事件 + `bench-r15-probe.js`（记录 containers/bar parent/rect/toggles hit/rest；tip 状态）。证据：
  - **deck off 初始**：左容器 `[data-panel-dock-left]` rect x8 y684.9 w264 h307.1，cells=[ustc-quota, loci-memory]；barCount=1，bar rect x8 y684.9 w264 h30（hover 展开），z400，on=false，父节点 data-panel-dock-left；tip display block text「堆叠 / 并列」rect x282 y681 w88.7 h37.4 radius12 pointer none z2147483000；USTC 按钮中心 (24.5,704.4) hit svg[data-ustc-mark-glyph] hitIsToggle true；loci (25,945.2) hit path true；截图 bench151-02-deck-off-tip.png、bench151-01.png。
  - **真实 click bar → deck on（R15 核心修复）**：deckLocal="1"；左容器 attrs data-panel-dock-left,data-panel-dock-deck rect x8 y733 w264 h259；directBar=false、hasOwnBarProp true、ownedBarParentIsSelf false；barCount=1，bar rect x8 y757 w264 h10（静止）/ hover 后 **x8 y757 w264 h30（bottom 787）**，z400，on=true，hidden=false，**parentTag DIV parentAttrs data-panel-dock-cell parentIsCell=true parentCellFrame=ustc-quota insideFrontCell=true**；frames ustc y757 h235（front，无 rear）/ loci y733 h66（rear）；前置 probe#1（hover bar）：USTC rect x18 y769.9 w13 h13 center (24.5,776.4)，**hitTag svg hitIsToggle true hitAttrs data-ustc-mark-glyph cellRear false**（bar 展开覆盖 y757..787 仍命中按钮内 svg——R15 修复生效；1.5.0 同点返回 DIV[data-panel-dock-deck-bar]）；错层：rear loci pointerEvents none hitIsToggle false 属预期；tip 仍显示「堆叠 / 并列」rect x282 y753 w88.7 h37.4（bar right 272 +10，中心 771.7≈bar 772，指针 140,759 不在 tip 内）。截图 bench151-03-deck-on.png、bench151-04-deck-on-hover.png。
  - **真实 click 按钮（deck on、bar 展开覆盖）**：`click-selector [data-ustc-position-toggle]` 实际点击 (25,776)→ wait1500 → probe#2：panels **ustc-quota@right>right:a** / loci-memory@left>left:a（不是切回并列，是按钮生效！）；左容器 attrs data-panel-dock-left（无 deck）、rect x8 y926.4 w264 h65.6、cells=[loci-memory]、**directBar=true、ownedBarParentIsSelf=true**；strip 容器 attrs data-panel-dock-strip,data-panel-dock-sunk rect x1341 y168 w300 h874、cells=[ustc-quota]、directBar=true、ownedBarParentIsSelf=true；**barCount=2**（左+strip 各 1 个；均 display none hidden=true on=false parentIsContainer true，无 stale bar 留在被移走的 USTC cell 内）；frames loci left x8 y926 h66 / ustc strip x1341 y168 w300 h233；deckLocal 仍 "1"（偏好保留，单卡不触发堆叠）；tip display none。截图 bench151-06-after-toggle-click.png。
  - **真实 click bar 非按钮区域 → deck off**：deckLocal="0"；左容器 attrs data-panel-dock-left rect x8 y684.9 w264 h307.1；directBar=true ownedBarParentIsSelf=true；barCount=1，bar rect x8 y684.9 w264 h10 on=false hidden=false parentIsContainer true；frames ustc y685 h235 / loci y926 h66（并列恢复）；USTC center (24.5,704.4) hit svg true、loci (25,945.2) hit path true；tip display none。截图 bench151-05-deck-off-again.png。再次 click bar on → 同前 stacked；再 hover bar tip 正常（验证退出 deck 后 bar 归位并仍可 hover/click）。
  - **移回左侧 + deck 偏好恢复**：真实 click strip 上 USTC 按钮 (1357,186) → panels 两卡 left；deckLocal="1" → 左容器自动恢复 data-panel-dock-left,data-panel-dock-deck rect x8 y733 w264 h259、cells [ustc,loci]；barCount=1，bar rect x8 y757 w264 h10 parent cell ustc-quota insideFrontCell true on true；USTC center (24.5,776.4) hit svg true；rear loci none 预期。截图 bench151-07-back-to-stacked.png。
  - **wheel 切换前卡 → bar 跟随新前卡**：eval 对 `[data-panel-dock-left]` dispatch WheelEvent(deltaY:120)（wireDeckInput 监听）→ before front ustc/rear loci；after front **loci**/rear ustc。probe：容器 x8 y757 w264 h235 deck；barCount=1，bar rect x8 y781 w264 h10（静止），on true，parent cell **loci-memory** insideFrontCell true；frames ustc rear y757 h235 / loci front y781 h66；hover bar → bar rect **x8 y781 w264 h30（到 811）**，tip display block「堆叠 / 并列」rect x282 y776 w88.7 h37.4（bar right 272 +10，tip 中心 794.7 vs bar 796，指针不在内）；新前卡 loci 按钮 center **(25,799.8)** rect y792.8..806.8 在展开 bar 内，**hitTag path hitIsToggle true**（与 bar 同 cell 内 z410 生效）；rear ustc pointerEvents none 预期。截图 bench151-08-wheel-front.png、bench151-09-front-switched-hover.png。
  - **再次真实 click bar（嵌套在 loci cell 内）→ deck off**：deckLocal="0"；容器 data-panel-dock-left rect x8 y684.9 w264 h307.1；barCount=1，bar rect x8 y684.9 w264 h10，parentIsContainer true，on=false；frames ustc y685 h235 / loci y926 h66；两按钮 hitIsToggle true；tip none。截图 bench151-10-final-deck-off.png。最终 rest：deckLocal 0、barCount 1。
  - console：本地 Edge b-run `--console 'uncaught|unhandled|panel-dock|dock'` → 0/2（2 条为测试台模板 provider 的 [deepseek-account] 请求失败，与 dock 无关）；本轮 dock JS 无异常、无重复 bar/NotFoundError。
- 发版/部署（2026-12-20 19:53–20:05）：repo 提交 `c8d530d`（fix(deck): 1.5.1 … R15 closed；含 client.js/package.json/test/README/HANDOFF 测试台证据）已推 origin/main；annotated tag **`v1.5.1`** @ `c8d530d` 已推 origin。npm `pnpm publish --access public --no-git-checks --registry https://registry.npmjs.org/` → **dsh-panel-dock@1.5.1 published**；metadata/tarball 传播较慢：wait-npm-1.5.1 约 368s 后 READY，integrity **`sha512-0dH4wrWkmVchtTt0KzukGGQrYu8TyssmMz5EtZ7OMx3jhoFsQukPsWrlPG4e6uoAs6/1MsSeHIjVcQ2W1R+3xg==`**，tarball 66810 B（发布包含本 commit 更新后的 README，故比测试台打包的 65193 B 大；client.js/package.json/test 与测试台 tgz 同一代码，npm 安装后再按实际 tarball 校验）。`install-version-110.cjs 1.5.1`：tarball bytes 66810 integrity ok true；installed 1.5.1 verified sha512；profile dep `^1.5.1`、lock has 1.5.1 true、ws excludes true、bom false；`~/.dsh/profiles/desktop/node_modules/dsh-panel-dock/package.json` version 1.5.1。live invictus（DSH 0.3.0-rc.4，desktop CDP 15639）HMR 自动生效无需重启：`window.__dshPanelDock.version='1.5.1'`、**gen 3**、style b、supported true、panels `loci-memory@right:b / ustc-quota@right:b / codex-advisor@right:b`、**console `[]`**；当前 title `dsh-panel-dock-agent-0017 — DeepSeek Harness`（HMR 后页面当前面板处于关闭态 aside=false，未替用户切换/重启）。live-151-probe.txt。
- 清理：`bench.ps1 stop/delete dock-151`（实例已删；valentines 43520/9360 无监听）；删除 valentines `dsh-ops\dsh-panel-dock-1.5.1.tgz`；停 invictus 本地测试 Edge（bench151-edge，CDP9365）并删 scratch `local\bench151-edge`（local 9365/43520=0）；SSH 隧道 job 关闭；测试台 baseline/mv105 未动，共享 `~/.dsh` 仅安装 dsh-panel-dock 1.5.1（profile desktop）与自动 .bak-pd1.5.1-* 备份。
**1.5.0（2026-12-20：用户 Awenforever 直接提交并推送的 1.4.0 + 1.5.0；agent-0017 在 valentines rc.4 测试台真机验收后补发 npm 并部署 invictus）**

- 来源/标准：repo 在 2026-12-20 已有两个用户提交——`d133fee` 1.4.0（03:01：面板关闭时把卡片从左移到右，在宿主会话面板切换按钮上显示橙色提示点，面板打开/恢复默认清除；卡片左右切换按钮 z-index 410 高于 deck 拉条 400）；`07bd7e4` 1.5.0（16:15：deck 拉条「堆叠 / 并列」、快捷切换箭头、宿主会话面板按钮统一用 dock 自绘圆角深色玻璃 hover 卡，不再用原生 title / 宿主气泡；卡片位于控件/侧栏旁 10px，居中于控件，越界翻边或上下回退；点击/press 立即消失；滚动/resize/Escape 隐藏；新增 zh/en `deckTip/panelShow/panelHide`；`data-pd-hide-host-tip` 仅在 dock 气泡显示时隐藏宿主 `[role="tooltip"]:not([data-pd-dock-tip])`）。两者均只改 `client.js/README.md/package.json/test/dock.test.js`，单测 17/17。agent-0004 2026-12-20 16:59 转达用户新标准：「valentines 真实测试通过 → 该发布就发布、该在生产环境部署就部署，不留尾巴；只有牵涉面广/重大/破坏性/高风险部署才单独问」；检查发现 repo HEAD=1.5.0 但 npm latest=1.3.0、invictus 已装 1.3.0 → 属未发/未部署尾巴。
- 验证（agent-0017，2026-12-20 17:0x–18:3x，valentines DSH 0.3.0-rc.4 commit 63fc956 + `C:\Users\king_\dsh-testbench` 持久测试台）：`bench.ps1 new dock-150 -Plugins "file:C:\Users\king_\dsh-ops\dsh-panel-dock-1.5.0.tgz,dsh-loci@8.5.0,dsh-ustc-quota@3.30.2"`（由 repo HEAD pnpm pack 的 1.5.0 tarball 63515 B，sha512-Ts27BaTTHm1PJ3BgSpsyu/+wI1b2F/1M95zZ918FOSTTZ2WmItOcXOs0c5YbYkGAPDYLq4DMfAN7ZbFfCQXldw==）→ `start dock-150 -Edge -Port 43520 -Cdp 9360`；注入合成 v4 会话「面板停靠 1.5.0 验收」并登记进该实例 workspace.json（首启后直接把 session 目录放 sessions 下不会被重扫；我们的实例已 delete）。boot rc.4、`__dshPanelDock.version=1.5.0` gen1 style a supported true、面板 `ustc-quota` 与 `loci-memory`（codex-advisor 未装）。bench 自带 headless Edge 报 `(hover:none)`（触屏规则让箭头常显，无法测静止隐藏），故 hover 验收用 **invictus 本地 headless Edge（hover:hover，CDP 9365）经 SSH 隧道连 valentines host 43520**；所有交互为 CDP 真实 mouseMoved/mousePressed/mouseReleased/click。
  - **1.5.0 快捷切换箭头 hover 卡**：A 态静止 up toggle `clip-path:inset(100% 0px 0px)`、opacity0、pointerEvents none；悬停右侧卡片 frame → `clipPath:inset(-8px 0px 0px)` opacity1 pointer auto；再悬停箭头 → `[data-pd-dock-tip]` display block、role=tooltip、pointer-events none、text `收进会话面板`、rect x1231 y359 w100.4 h37.4、border-radius 12px、背景 linear-gradient(rgb(37,43,52)→rgb(29,34,42))；箭头 rect x1469 y368.8 w44 h18（中心 y377.8），frame rect x1341 w300，tip 右边 1331.4 距 frame 左 9.6px、垂直中心 377.7 对齐，指针 (1491,379) 不在 tip 内 → 不遮控件/行、指针不压文字。真实点击箭头 → style b / supported true；提示立即隐藏；B 态 down toggle 静止 `clip-path:inset(100%)` opacity0 pointer none、aria `放回右侧悬浮栏`；hover 卡片 frame → 箭头揭示；hover down toggle → tip `放回右侧悬浮栏` rect x1227 y378 w112.4 h37.4（右边 1339.4 距 B frame x1349 9.6px，中心对齐）；真实点击 down → style a、strip 恢复、up toggle 静止隐藏、tip 关闭。截图 `bench150-L04-tip-up.png`、`bench150-L05-b-rest.png`、`bench150-L06-b-tip-down.png`、`bench150-L07-a-back.png`。
  - **1.5.0 deck 拉条 hover 卡**：左栏 2 卡时 `[data-panel-dock-deck-bar]` rect x8 y699.6 w264 h10 可见；真实 hover → bar 展开 h30，tip display block `堆叠 / 并列` rect x282 y695 w88.7 h37.4（左边距 bar 右边 272 为 10px；垂直中心 713.7≈bar 中心 714.6；指针 (140,702) 不在 tip 内）；真实点击 bar → tip 立即隐藏；`localStorage["dsh.panel-dock.deck"]="1"`、容器出现 `data-panel-dock-deck`、bar 出现 `data-panel-dock-deck-on`、frames 堆叠（loci y747 / ustc y771）；截图 `bench150-L02-deck-tip.png`、`bench150-L09-deck-on.png`。再点 bar 可关回并列。
  - **1.5.0 宿主会话面板按钮 hover 卡**：真实 hover `[data-session-panel-toggle]`（aria-expanded=true 时）→ tip `隐藏会话面板` rect x1434 y8 w100.4 h37.4，toggle rect x1544 y11 w28 h28（tip 右边 1534.4，距 toggle 左 9.6px；垂直中心≈25）；html 出现 `data-pd-hide-host-tip`（CSS 仅在 dock tip 显示时隐藏宿主 `[role="tooltip"]:not([data-pd-dock-tip])`；DOM 中无其他可见宿主气泡）；真实点击 toggle → 面板关闭 aria-expanded=false、设置界面显示「显示会话面板」（bench 的 hover:none Edge 也读到同一 tip 文本与位置），随后重开面板 → 橙色提示点已自动清除。移动指针/点击后 tip 隐藏、host-tip 标记移除。
  - **1.4.0 橙色提示点**：面板关闭（真实点击 toggle，aside null、aria-expanded=false）时，真实点击 USTC 卡片左侧 `[data-ustc-position-toggle]` 移到右侧 → panels `ustc-quota@right`、`loci-memory@left`；`document.documentElement` 出现 `data-pd-panel-hint`；`[data-session-panel-toggle]::after` computed：content `""`、background `rgb(255, 149, 0)`、width/height 9px、top/right 2px、borderRadius 50%、animationName `pd-panel-hint-ping`；截图 `bench150-05-hint.png` 可见右上橙色点。真实点击 toggle 打开面板（aside docked、aria-expanded=true）→ 轮询在 180ms 内置清除：htmlAttrs 不再含 `data-pd-panel-hint`、::after content none。面板打开时把卡片移到右侧不设置 hint（htmlAttrs 仅 data-pd-panel-feature/theme）。`resetLayoutDefaults()` 内 `clearPanelHint()` 由 test guard 覆盖（未在 live 页面点击恢复默认）。
  - **1.4.0 左右切换按钮层级**：所有可见卡片左右按钮 computed `position: relative; z-index: 410`；deck 拉条 `position: absolute; z-index: 400`。deck 关（并列）时 hover bar 展开 rect x8 y699.6 w264 h30 覆盖 USTC 按钮中心 (24.5,719)，`document.elementFromPoint(24.5,719)` 返回按钮内 `svg[data-ustc-mark-glyph]`（hitIsToggle=true）→ 在普通并列布局层级修复生效、点击不被 bar 吞。**发现残余（R15 新增）**：deck 开（堆叠）时 `syncDeck` 给 cell 写入 inline transform + `z-index: 200-position`，使整个前卡成为独立 stacking context；按钮的 z-index 410 被困在该 context 内，无法越过同一容器上 z-index 400 的 deck bar。实测堆叠态 hover bar 展开 rect x8 y771 w264 h30（到 801），前卡 USTC 按钮中心 (24.5,790.4) 的 `elementsFromPoint` 最上层为 `DIV[data-panel-dock-deck-bar][data-panel-dock-deck-on]`、`hitIsToggle=false`（后卡按钮 pointerEvents none 属预期）。即：堆叠态从上方经过拉条靠近前卡左上按钮仍可能被展开的拉条拦截点击（从下方直达按钮则可点）。未改用户代码；已如实写入此处、README 备注与中心 E60/R15，交用户/后续迭代决定是否重排 deck 层级。证据 `bench150-L08-both-left.txt`（deck off 两卡）、`bench150-L10.txt`（deck on hit test）、`bench150-L11.txt`（deck off hit test）、脚本 `bench-hit-test.js`。
  - console：全部 dock 交互期间 b-run `--console 'uncaught|unhandled|panel-dock|dock'` → 0 命中（0/3；3 条为测试台模板 provider 的 `[deepseek-account] ... read failed`，与 dock 无关）。
- 发版/部署（2026-12-20 18:32–18:36）：repo HEAD `07bd7e4`（干净）`pnpm publish --access public --no-git-checks --registry https://registry.npmjs.org/` → **dsh-panel-dock@1.5.0 published**（首次未带 --registry 时环境默认 registry.npmmirror.com 返回 E401，显式 npmjs 成功）；cache-bust 元数据/tarball 72s 就绪，integrity `sha512-Ts27BaTTHm1PJ3BgSpsyu/+wI1b2F/1M95zZ918FOSTTZ2WmItOcXOs0c5YbYkGAPDYLq4DMfAN7ZbFfCQXldw==`（与本地 pack 一致；63515 B）。`install-version-110.cjs 1.5.0`：tarball bytes 63515 integrity ok true；installed 1.5.0 verified sha512；profile dep `^1.5.0`、lock has 1.5.0 true、ws excludes true、bom false；`C:\Users\king_\.dsh\profiles\desktop\node_modules\dsh-panel-dock\package.json` 版本 1.5.0。live invictus（DSH 0.3.0-rc.4，desktop main pid 41912，工作 CDP 端口 **15639**——`%APPDATA%` 下 DevToolsActivePort 文件仍写旧端口 12239 已 ECONNREFUSED，需从主进程监听端口取实际值）HMR 自动生效无需重启：`window.__dshPanelDock.version='1.5.0'`、gen 2、style b、supported true、aside true、panels `loci-memory@right:b / ustc-quota@right:b / codex-advisor@right:b`、console `[]`；title `DSH-USTC-Quota-agent-0012 — DeepSeek Harness`；截图/日志 `live-150-probe.txt`。**1.3.0→1.5.0 跨 1.4.0 直接发 1.5.0（1.4.0 从未单独上 npm，已包含在 1.5.0 内）**。
- 清理：`bench.ps1 stop/delete dock-150`；删除 valentines `dsh-ops\dsh-panel-dock-1.5.0.tgz`；停 invictus 本地测试 Edge（bench150-edge，CDP9365）并删除 scratch `local\bench150-edge`；SSH 隧道 job 关闭；9365/43520/9360 均释放；未动测试台 baseline/mv105/其他 agent 实例与共享 `~/.dsh`。
**1.3.0（2026-12-19：设置页从「两个 radio + 一行当前生效」升级为「停靠方式示意卡 + 异常降级提示 + 卡片位置清单 + 恢复默认」；全部文案跟随宿主 locale zh/en，无独立语言按钮/偏好）**

- 用户授权/设计：2026-12-19 16:19 用户问「面板停靠的设置有必要吗/能否做完善（还应加入哪些设置或入口；停靠 UI 布局也应认真考虑）」，并补充「这个面板最好还支持语言切换（不需要主动提供按钮，直接跟随宿主）」；我给出方案后用户 16:32 回复「同意。并且你通知一下 agent-0004，让它评估还有哪些自研插件需要在设置里面有一席之地」。通知已发 agent-0004（message_id 7265ca4b-64d2-4aae-8de6-62065dad8624）；agent-0004 回执：评估已入库 `reports/2026-12-19-self-dev-settings-inventory.md`（origin/main 96241c8）——live settings.section 自研只有 loci（order 25，必须有，已有）与 panel-dock（order 45，必须有，按本方案上线）；ustc-quota、codex-advisor、multiview、spinner-ring、chat-perf、rea-toggle、center、image-gen（可选低）、prompt-registry（可选低）、plugin-manager 等均不建议新增一级页；自研一级页总数 ≤3；边界：panel-dock 只拥有停靠方式、卡片左右去处、降级提示与恢复默认，不嵌卡片内容设置。
- 版本/文件：`client.js` VERSION 1.3.0、`package.json` 1.3.0；`test/dock.test.js` guard 扩充；`README.md` 改写 What it is not / Dock styles / 新增「Settings → Panel dock (1.3.0)」/ Quick switch 文案/ Compatibility/State/Status evidence。无 dock A/B 渲染逻辑改动（A/B/B 行/隐藏 tab 均沿用 1.2.2/1.2.1），只改设置页与用户可见命名/文案/测试。
- 实现（DockSettings 重写）：
  - 页头：`role=heading aria-level=2` 标题 `settingsTitle`（面板停靠 / Panel dock）+ `settingsLead`（决定右侧卡片住在哪里；左侧卡片和每张卡的左右偏好独立。/ Choose where right-side cards live…）；容器 `data-panel-dock-settings` width 100%、maxWidth 720（原 560）、gap 16、padding '4px 0 12px'；不再显示正常态「当前生效」行（`data-panel-dock-style-current`/`currentMode` 删除）。
  - 停靠方式 `role=radiogroup` aria-label `dockStyleLabel`；`grid repeat(auto-fit,minmax(220px,1fr))` gap 10；两张 `button role=radio` 方案卡（`data-panel-dock-style-option=a|b`）：radio 圆点 + 用户语言标题 `modeA` 右侧悬浮栏/ Floating rail（tag 样式 A/Style A）+ `modeB` 收进会话面板 / Inside the session panel（tag 样式 B/Style B）；每张卡内有 `data-panel-dock-preview=a|b` 微缩示意图（纯 CSS 低对比线框，aria-hidden，统一 `previewChat 对话/Chat`；A=对话 + 右列 3 张圆角小卡；B=对话 + 会话面板含 `previewEnv 环境/Environment`、分隔线、`previewPlugins 插件/Plugins` 与 3 条扁平行；高 94、圆角 8）；激活卡 brand 边框 + inset 1px + 6% 底色；点击即 `setStyle(value)`（无保存按钮）；不可用/禁用 opacity .55、cursor not-allowed；下方 `quickSwitchHint` 轻提示箭头位置。
  - 异常态：`degraded = pref === 'b' && !avail`；仅此时渲染 `data-panel-dock-degraded` `role=status` 琥珀色提示条（`!` 圆标 + `degradedB`: 已保存「收进会话面板」，但当前宿主不支持会话面板，暂按「右侧悬浮栏」显示；你的偏好已保留。 / “Inside the session panel” is saved, but this host has no session panel. Showing cards on the floating rail for now; your preference is kept.）；B 不可用时 B 选项 disabled 且描述改 `modeBUnsupported`（当前宿主没有可用的会话面板，暂时无法收进会话面板。/ This host has no usable session panel, so cards cannot move inside it right now.）；正常恢复后提示消失、B 可选。
  - 卡片位置：`listed = useRegistry()`（按 registry order）；`data-panel-dock-cards-count` 显示 `cardsCount`（右侧 {right} · 左侧 {left} / {right} right · {left} left）；每行 `data-panel-dock-card-row=<id>`：标题（p.title || p.id，单行省略）+ 状态文案（左侧→`cardOnLeft` 左侧边栏/Left sidebar；右侧且 B→`cardInPanelB` 会话面板 ·「插件」分区 / Session panel · Plugins section；右侧且 A→`cardInRailA` 右侧悬浮栏 / Floating rail）；右端 `role=group aria-label=<标题>` 内两个 `data-panel-dock-card-side=left|right` 分段按钮（可见文案 左侧/右侧 / Left/Right；aria-pressed、aria-label = toLeft/toRight + ' — ' + 标题、title = toLeft/toRight；激活加粗 + 边框 + wash 底色；点击未激活项 `setSide(p.id, value)`，复用 dock 的同一 API/emit，卡片侧栏同步且不重挂载；空列表显示 `cardsEmpty`）。B 且 rightCount>0 时显示 `cardsNoteB`（右侧卡片会随宿主会话面板一起显示或隐藏；关闭面板时仍可在这里调整位置。/ Right-side cards show or hide with the host session panel; you can still move them here while the panel is closed.）。行间用 1px `--dsw-alias-border-l1` 分隔，无嵌套卡片。
  - 恢复默认：`hasCustomLayout = pref !== 'a' || listed.some(p => sideOf(p.id,p.side) !== 默认侧)`；仅非默认时显示弱化下划线按钮 `data-panel-dock-restore-defaults`（恢复默认布局 / Restore default layout）→ `resetLayoutDefaults()`：`writeSides({})` + removeItem(STYLE_KEY) + emit()；清掉所有左右覆盖并回默认 A；默认时按钮消失。footer 右侧 `dsh-panel-dock v1.3.0`。
  - 语言：所有新文案进 `zh`/`en` 字典（ctx.locale.register(NS,{zh,en})，T=ctx.locale.bind(NS)）；无语言按钮、无独立语言 localStorage 键；新增 en 使用弯引号字符（\u2019/\u201c/\u201d）；英文 cardsCount 用字面 ·。宿主切语言由 slot locale 驱动即时重渲染。
  - 文案统一：`btnToBand` 放回右侧带 → 放回右侧悬浮栏（英文 Move back to the right band → Move back to the floating rail）；`toBand` 切回右侧悬浮栏（A）；mode 名称按上述；README 同步。Arrow tab 其他行为/文本（btnToPanel 收进会话面板）不变。
  - `test/dock.test.js`：更新 btnToBand 期望；新增 1.3.0 guard（DockSettings 重写结构、degraded 条件、zh/en 新键、radiogroup/grid/preview a/b、degraded status、card row/side/setSide、cardsCount、noteB、restore/resetLayoutDefaults、maxWidth720、无 style-current/currentMode/settingsIntro、只有 ctx.locale zh/en 且无语言 localStorage）。`node --test test/dock.test.js` **15/15 pass**；`node --check client.js` 通过。
- 验证（2026-12-19 16:39–16:50，valentines DSH 0.3.0-rc.4 commit 63fc956 + invictus 本地 hover-capable headless Edge 经 SSH 隧道 43261，CDP 9365，1656×1050 light；valentines `pdtest\home` 旧 dockb 草稿 profile：1.3.0 client 覆盖其 node_modules，只加载 panel-dock 1.3.0 + ustc-quota 3.9.2（loci 旧 8.0.0 被 rc.4 引擎门跳过）；WMI 启 rc.4 host 43261，冷启约 30s；pid 16188/cmd 27876，已停已清）：
  - 进入：新页面 boot rc.4、`window.__dshPanelDock.version='1.3.0'` gen1 style a supported true panels `ustc-quota@left:a`；点侧栏「更多」/账号菜单 →「设置」→ 设置弹窗 sidebar「面板停靠」→ 页面出现；`html lang=zh-CN`；截图 `rc23-settings-01.png`（标题+说明+两张 277×… 并排预览卡+卡片位置 1 行+版本 v1.3.0，整页紧凑）。
  - 默认态 probe（`rc23-settings-run.txt`、解析 `rc23-settings-summary.txt`）：heading 面板停靠；root rect x652 y179 w564 h476.3、clientW564/scrollW564、clientH476/scrollH476（无横纵溢出）；radiogroup rect w564 h194、cols `277px 277px`；两 preview 251×94；A checked true/边框 rgb(15,17,21)、B checked false/边框 rgba(0,0,0,.04)；degraded null；counts `右侧 0 · 左侧 1`；row ustc-quota 文本 `USTC 词元额度 左侧边栏`，left pressed true/白色底/600、right false/透明/400；restore null；footer `dsh-panel-dock v1.3.0`。
  - 真实点击（b-run `--click-selector` 派发真实鼠标事件，逐步 probe）：点 B → dock.style=b，B 卡片激活，counts `右侧 0 · 左侧 1`，noteB false，restore 出现（恢复默认布局）；点 USTC「右侧」→ dock.style=b，counts `右侧 1 · 左侧 0`，row 状态 `会话面板 ·「插件」分区`，noteB true，right pressed true；截图 `rc23-settings-b-right.png`（B 选中、右卡状态、noteB、恢复默认布局、v1.3.0；左侧卡片从侧栏消失符合右移）。点 A → dock.style=a，row 状态 `右侧悬浮栏`，noteB false，restore 仍在；截图 `rc23-settings-a-right.png`。点「恢复默认布局」→ style a、counts `右侧 0 · 左侧 1`、left pressed true、restore null；截图 `rc23-settings-restored.png`。host 页面无 reload（同一 eval 状态持续），卡片由 dock 同一 setSide/emit 同步。
  - 降级态（模拟 unsupported：`window.__dshPanelDockPanelFeature=false; dock.setStyle('b')`）：supported false、style a；A checked true/enabled/opacity1；B checked false/**disabled true**/opacity .55，B 描述 `当前宿主没有可用的会话面板，暂时无法收进会话面板。`；`data-panel-dock-degraded` role=status 文本 `! 已保存「收进会话面板」，但当前宿主不支持会话面板，暂按「右侧悬浮栏」显示；你的偏好已保留。`；restore 出现；截图 `rc23-settings-degraded.png`。恢复 `__dshPanelDockPanelFeature=true; dock.setStyle('a')` → supported true、degraded null、B disabled false/描述回 modeBDesc、restore 消失（默认 A + 卡左）。注：这是对降级分支的 UI 模拟，不是旧宿主真机。
  - 语言跟随宿主（真实点击 通用设置 → 语言「中文」下拉 → menuitem English；未 reload）：`html lang=en`；设置侧栏变 General/Models/Agent presets/Remote connection/Panel dock；点 Panel dock 后 heading `Panel dock`，整页英文（topLevelText 见 rc23-en-run.txt）：lead、Floating rail/Style A、Inside the session panel/Style B、Chat/Environment/Plugins 预览标签、Quick switch 提示、Card placement `0 right · 1 left`、row `USTC 词元额度 Left sidebar`、按钮 `Left/Right`、aria `Move to the left/right panel — USTC 词元额度`、footer `dsh-panel-dock v1.3.0`；root 564×514、clientW/scrollW 564、clientH/scrollH 514（英文长文无溢出、选项卡高 212）；localStorage 只有 `dsh.panel-dock.style.v1`、`dsh.panel-dock.v1`（无语言键）；截图 `rc23-settings-en.png`、`rc23-en-run.txt`。卡片标题 `USTC 词元额度` 来自卡片 registry（旧 tarball owner 提供的中文标题；英文卡片内容/标题归 owner，非 dock 字典）。
  - 窄窗：viewport 900×700 时宿主设置弹窗仍保持 564 宽，root 564×514、cols 277px 277px、无溢出（host 模态设最小宽；grid 自身在更窄容器会 auto-fit 单列）。
- 发版/live（2026-12-19 16:50–16:53）：npm `dsh-panel-dock@1.3.0` published（tarball 60068 B，integrity `sha512-YT/hOcD25P0/8W7rBo9EmeHBoXqSbHB+ul1y51E8I6Zo0hLlzdzicW1/vgWi2rqEQBaBzMs4OaNKpvZOQ+3OHQ==`；cache-bust metadata/tarball 73s 就绪）；`install-version-110.cjs 1.3.0` 校验 sha512 安装 invictus（tarball bytes 60068 integrity ok true；dep `^1.3.0`、lock has 1.3.0 true、ws excludes true、bom false）。live invictus（DSH 0.3.0-rc.4 commit 63fc956，CDP 36269）HMR 后 `window.__dshPanelDock.version='1.3.0'`、gen2、style b、supported true、三卡 `loci-memory / ustc-quota / codex-advisor` 均 @right:b；通过真实点击账号菜单→设置→面板停靠 打开设置弹窗（临时操作，测完点「关闭」，dialogCount 0、settingsStillShown false，用户原会话标题 `dsh-plugin-manager-agent-0004 — DeepSeek Harness` 与三卡 B 保持不变）：`html lang=zh-CN`；heading 面板停靠；root rect x1104 y350 w564 h607.5、clientW564/scrollW564、clientH608/scrollH608（无横纵溢出）；radiogroup w564 h192.7、cols `277px 277px`；两 preview 251.7×94；A checked false/边框 rgba(0,0,0,.04)，B checked true/边框 rgb(15,17,21)；degraded 无；counts `右侧 3 · 左侧 0`；三行：`loci-memory` → Memory / `ustc-quota` → USTC 词元额度 / `codex-advisor` → Codex Advisor，状态均 `会话面板 ·「插件」分区`，left pressed false、right pressed true；noteB true；restore 出现（恢复默认布局；因用户现为 B + 右卡非默认；未点击）；footer `恢复默认布局 dsh-panel-dock v1.3.0`；截图 `live-130-settings.png`（设置弹窗内整页可见：标题、两张方案卡与线框预览、B 选中、三行卡片位置、noteB、恢复默认布局、版本；背景仍可见 B 栏三卡）。测试资源已清理：valentines host 43261/本地 Edge 9365/隧道已停（port=0），临时 rc23 文件与本地 rc23-edge 已删；valentines `pdtest\home\profiles\dockb` 草稿 profile 的 panel-dock client 为 1.3.0（非产品 profile）。
**1.2.2（2026-12-19：修复「环境 + 插件」为最后栏目时 B 栏出现多余垂直滚动条——隐藏的快捷切换箭头 tab 用 translateY(100%) 停在卡片底边下方 18px，透明但仍计入滚动溢出；改为原位裁剪 clip-path 揭示，不再越出卡片）**

- 用户反馈/授权：2026-12-19 00:59 用户指出「同理 还有这个垂直滚动条是怎么出来的？因为环境卡片的高度实际上是随内容变化的，理论上不应该出现这个垂直滚动条，除非放不下了」。实测确认是 panel-dock 自己的问题：invictus live（DSH 0.3.0-rc.4、panel-dock 1.2.1、style B、会话 dsh-multiview-agent-0018、2560×1392 dpr1.5）仅有 environment（62px）+ panel-dock section（433.56px）两个可见栏目、下面 `change-requests` display none；aside rect y128 h509.56 bottom637.56、offsetH510/clientH510、**scrollH516**（>510）、vScrollbarW7；panel-dock section clientH433/scrollH445；b stack clientH395/scrollH413；codex-advisor frame clientH82/**scrollH100**（+18）；隐藏 tab `button[data-panel-dock-style-toggle="down"]` rect y625.56..**643.56**（44×18）、transform `matrix(1,0,0,1,-22,18)`（translateY(100%)）、opacity0、pointerEvents none、visibility visible、display flex；即 tab 盒仍在卡片底边下方 18px，超出 aside 底 637.56 约 6px，撑出 aside scrollHeight516/vertical scrollbar（此前有 background-jobs section 在下方时其高度吸收这 18px，aside clientH561/scrollH561 无垂直滚动条——与用户「下面没有别的栏目时才出现」吻合）。环境卡片高度自适应正常，不是它的问题；水平滚动条（E57，dsh-loci 星标）会再占 4px 高度加重，但垂直滚动条单独由本插件隐藏 tab 造成。
- 改动（panel-dock 1.2.2）：`client.js` VERSION / `package.json` 1.2.2；`styleToggleButton` DOM 仍为 frame 直接 React 子节点；CSS：base `transform:translate(-50%,100%)` → `transform:translate(-50%,0)`，新增 `clip-path:inset(100% 0 0 0)` 与 `transition:clip-path 160ms cubic-bezier(.4,0,.2,1),opacity 120ms ease,color 140ms ease,border-color 140ms ease`（静止 box 停在卡片底部 18px seat 内、原位裁剪不可见，不再越出 frame）；hover/focus-within/focus-visible：`transform:translate(-50%,0);clip-path:inset(-8px 0 0 0);opacity:1;pointer-events:auto`（自底向上 160ms 揭示，负 inset 保留顶部阴影可见）；`@media(hover:none)` 同样 clip-path 可见；reduced-motion 关过渡；deck 仍 display none；`bottom:0` 底边始终与卡片底边对齐，仍直接覆盖底部 18px、无预留空白。注释记录 1.2.0–1.2.1 translateY 溢出的原因。README Quick switch 段改写、Status 矩阵标题注明 1.2.2 为 CSS-only tab-clipping fix；test B guard 更新（断言无 translate(-50%,100%)/translateY(100%)、base clip-path inset(100%)、hover/touch inset(-8px...)、transition clip-path、注释）。HANDOFF 1.2.2；`node --check` 0；单测 15/15。
- 验证（2026-12-19 01:0x；valentines 为 DSH 0.3.0-rc.4；使用 valentines `pdtest\home` 旧 `dockb` 测试 profile，将 1.2.2 client.js 覆盖其 `node_modules\dsh-panel-dock\client.js`（仅测试草稿 profile；未改配置）：rc.4 只加载 panel-dock 1.2.2 + ustc-quota 3.9.2（dsh-loci 8.0.0 被 rc.4 引擎门跳过），WMI 启 rc.4 host 43261；valentines 本机 headless Edge 报 `(hover:none)`（tab 常显，不适合作静止态验证），改用 **invictus 本机 headless Edge**（hover:hover 生效，经 SSH 隧道 43261→valentines host，CDP 9365）跑 b-run 1656×1050 亮色：打开旧会话「面板分栏验收测试」，把唯一 ustc-quota 设 right，`__dshPanelDock.version='1.2.2'`、gen1、supported true、style a；**A hover** 后 up tab hoveredFrame true：rect 44×18 bottom=233.58（=frame bottom）、bottomAlignDelta 0、transform matrix(1,0,0,1,-22,0)、**clipPath `inset(-8px 0px 0px)`**、opacity1、pointer auto；**点击 up → B**：style b/ls b；host aside `docked` offsetH177/clientH177/**scrollH177**（=clientH，无纵向溢出），vScrollbarW7 只是 `scrollbar-gutter:stable` 预留（此时 hScrollbarH0、offsetH==clientH）；panel-dock section rect bottom258.58、clientH100/**scrollH100**、bottomOverflow −0.58（无溢出）；**B 静止（鼠标移到 tabs）**：`hoveredFrame:false`，down tab rect 44×18 bottom=252.58（=唯一 frame bottom；section 底 258.58 = frame+6 padding）、transform matrix(1,0,0,1,-22,0)、**clipPath `inset(100% 0px 0px)`**、opacity0、pointerEvents none、visibility visible、display flex、bottom 0px；不再有 translateY(18px) 的盒越出 frame；**B hover**（真实 mouseMoved 到 ustc-quota frame）：hoveredFrame true、clipPath `inset(-8px 0px 0px)`、opacity1、pointer auto、bottom 仍 252.58；aside scrollH 仍 177=clientH（无垂直滚动条）；截图 `rc22-local-b-rest.png`（无 tab、无滚动条、面板紧凑）、`rc22-local-b-hover.png`（tab 自底向上揭示，底边对齐，带顶部阴影；USTC 行 hover wash）；**点击 down → A**：style a/ls a；鼠标移开后 up tab 回 hidden（clipPath `inset(100% 0px 0px)`、opacity0、pointer none、rect bottom=frame bottom 233.58）；console 0 error（1 条 b-run 捕获的 message 非插件错误；无 dock error）。**发版与 live（2026-12-19 01:13）**：npm `dsh-panel-dock@1.2.2` published（tarball 55086 B，integrity `sha512-WreIn+6iGCquSacN6WjbQJh55uNv9aTa+PWbfytVcVmML3giXtEZ36He357aQrLedXt/Ck2315J19dMYSTI4mA==`；cache-bust metadata/tarball 115s 就绪）；`install-version-110.cjs 1.2.2` 校验 sha512 安装 invictus（dep `^1.2.2`、lock 1.2.2、bom false）。live 只读 CDP 52315 HMR 后：ver **1.2.2**、gen 2、style b、三卡 `loci-memory / ustc-quota / codex-advisor` 均 inB；当前会话 `hermes-email-watchdog-agent-0006 — DeepSeek Harness`：`aside` offsetW360/clientW**353**/scrollW**353**、offsetH789/clientH**789**/scrollH**789**、hScrollbarH0；environment clientW344/scrollW344；panel-dock section clientW344/scrollW344、clientH416/**scrollH416**、bottomOverflow −0.31；b stack clientH378/scrollH378；codex-advisor frame clientH82/**scrollH82**；唯一 down toggle rect 44×18 y590.31..**608.31**（=frame bottom）、transform `matrix(1,0,0,1,-22,0)`、**clipPath `inset(100% 0px 0px)`**、opacity0、pointerEvents none、visibility visible、display flex、bottom 0px、zIndex6 → 纵向/横向均无滚动溢出（与 dsh-loci agent-0020 `6ca7147` 的横向修复叠加，live 双滚动条消除）。未替用户切换风格/悬停。
**1.2.1（用户 2026-12-17 18:57 三条修正 + 19:0x 补充：去掉预留空白让箭头直接覆盖卡片底部；B 分区标题改「插件」；B 相邻卡片之间用区别于原生 section 线的居中短线、两端渐隐分隔）**

- 用户原话：「为什么要在最下面的卡片底部加那么大一片空白？给我恢复。箭头按钮直接覆盖在卡片底部就行了啊，没必要单独增加空白位置啊；然后B方案中不需要写插件面板，就写“插件”就行；插件栏内，相邻卡片之间用环境卡片原生的细线做分隔，不然感觉粘在一块了」。
- 改动：① 删除 `[data-panel-dock-frame]:has(> [data-panel-dock-style-toggle]){padding-bottom:25px !important;}`（Card frame padding 恢复一律 `10px 9px 8px`（B 一律 `7px 6px`）；最低右卡不再多 25px 空白；箭头静止仍 `translate(-50%,100%); opacity:0`，hover/focus 滑入到 `bottom:0` 直接覆盖卡片底部 18px，不预留空间；CSS 注释更新说明这是用户明确选择）。② locale `sectionTitle` zh `插件面板`→`插件`，en `Plugin panels`→`Plugins`；Host session panel section 标题现为「插件」。③ B CSS 增 `[data-panel-dock-b] [data-panel-dock-cell] + [data-panel-dock-cell]::before{content:"";display:block;width:56%;height:1px;margin:1px auto 3px;background:linear-gradient(90deg,transparent 0%,var(--dsw-alias-border-l2,rgba(15,23,42,.12)) 22%,var(--dsw-alias-border-l2,rgba(15,23,42,.12)) 78%,transparent 100%);pointer-events:none;}`：用户随后补充「栏内分割线不能和原生环境用的栏间分割线一样，得有所区别：改成居中的短线，两头渐变消失的感觉」——故不采用整宽 border-top hairline，而是相邻 cell（仅 second+）的 `::before` 画 56% 宽居中短线，两端渐隐（中间用宿主 `--dsw-alias-border-l2`），画在 cell 上、位于 hover wash 之外；首张卡片前不加线（宿主 section 顶线仍在）。
- 版本/文件：VERSION/package.json 1.2.1；README 更新 section 名称、B 表项细线说明、Quick switch 明说无预留空白、直接覆盖；HANDOFF 1.2.1；test B guard 去掉预留断言、加 doesNotMatch padding-bottom:25px、相邻 cell 细线规则断言、sectionTitle 中英断言；15/15。
- 验证（2026-12-17 19:5x；valentines 仍离线，沿用用户上一轮批准的本地隔离 DSH_HOME/profile + headless Edge 替代；未碰 live profile 直到 npm/invictus 安装）：**环境注意**：本地隔离 profile 必须保留 shipped web 模板的 `pnpm-workspace.yaml`（`nodeLinker: hoisted`）与 `cordis.patch.yml`（`[]`），否则 pnpm 用默认 isolated 链接布局，官方 @deepseek-ai 包不 hoist 到 profile node_modules，页面会报 typert gateway `strict definition was withdrawn` 且 workspace/session 不工作；按模板重建并 install（resolved 597）后 `web.err.log` 干净。首屏预览弹窗需点「继续」，再点侧栏会话「面板停靠 1.2.1 验收」进入；若同时有空白「新会话」会先被选中（删掉空白 session 目录/workspace.json sessionIds 只留合成会话即可）。**实测结果**（local-probe-toggle.js 量测 + 截图）：A 静止：两 frame（含最低 loci-memory）padding 均 `10px 9px 8px`（1.2.0 的 25px 空白已消失；frame 高度回落到 ~64/66 级别，无预留），唯一 up button 在 last frame 内，opacity 0/bottomAlignDelta -18/transform(-22,18)/pointer none；A 真实 hover：bottomAlignDelta 0/center 0/opacity 1/pointer auto，tab 从底部滑入并直接覆盖 Memory 卡片底部 18px（截图 local-121-a-hover.png 及其 zoom，文案被 tab 覆盖是用户明确要求）。真实点击 up → B：style b/ls b；两 frame padding 均 `7px 6px`（无空白）；最低卡 down tab 静止 hidden（-18/op0/-22,18/pointer none）、真实 hover 后 delta 0/op1/pointer auto（直接覆盖 Memory 底部），B hover 行背景 `rgba(38,49,72,0.06)`；B 标题 `插件`；**分隔线**：第二张 cell 的 `::before` 生效——content `""`、display block、width `159.031px`（56% of 284）、height `1px`、margin `1px 62.4844px 3px`（居中）、background `linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(0,0,0,.10) 22%, rgba(0,0,0,.10) 78%, rgba(0,0,0,0) 100%)`；首张 cell 无 ::before（无前导短线）；截图 local-121-b-rest.png / local-121-b-hover.png / zoom 可见短居中渐隐线，与 section 顶部的宿主整宽 hairline 明显不同，Memory 行 hover wash 不盖线。真实点击 down → A：style a/strip 恢复/up hidden、expando marks 保持 connected true。暗色 1920×1080：B cell2 ::before width `175px`、height 1px、margin `1px 68.75px 3px`、background linear-gradient transparent→rgba(255,255,255,.12) 22–78%→transparent；B frame bg rgba(0,0,0,0)/hover rgba(255,255,255,0.08)、padding 7px 6px；down tab hover delta 0/op1/bg rgb(46,49,53)；截图 local-121-dark-a-hover.png / local-121-dark-b-rest.png / local-121-dark-b-hover.png；该轮 plugin console 0/0（另一次亮色重跑 4 条 `messageListener is dead` 来自环境内 VideoTogether 扩展/消息通道，与 dock 无关，无任何 panel-dock 错误）。单测 15/15；`node --check` 0。- **DSH 0.3.0-rc.4 真机自检（2026-12-18 09:14–09:30，agent-0017，valentines rc.4，响应 agent-0004 适配通知）**：agent-0004 将 valentines DSH 升到 **0.3.0-rc.4**（exe `0.3.0-rc.4`，app.asar 244,857,701 B；combo profile `C:\Users\king_\rc3flow`、`DSH_HOME` 同、profile `combo`，21 bundles，panel-dock 1.2.1 / ustc-quota 3.30.0 / codex-advisor 0.11.17 / loci 8.4.2 / multiview 0.1.102）。① **combo host 自检**（经 SSH 隧道连其 Edge CDP 9333，只读）：`window.__DSH_BOOT__.release={version:'0.3.0-rc.4',commit:'63fc956'}`、`__dshPanelDock.version='1.2.1'`、gen 1、style a、`styleSupported()=true`、3 panels `ustc-quota@left:a / loci-memory@left:a / codex-advisor@left:a`、console `[]`；新 web profile 无会话面板（空白会话，无 A/B 可测）。② **A/B/A 真机验证**：在 valentines 用同一 rc.4 exe 起**隔离 scratch profile** `C:\Users\king_\pdtest\rc4home\profiles\pd`（复制 combo 的 package.json/cordis*.yml/pnpm-workspace，node_modules junction 到 combo；合成 v4 会话 `面板停靠 rc.4 验收`；port 43261；WMI 启官方 `dsh.cmd --profile pd --port 43261 --no-open`），经本地 SSH 隧道 43261 + 自起 headless Edge CDP 9371 驱动（b-run 真实 mouseMoved/click，1656×1050 亮色）：boot 0.3.0-rc.4；`__dshPanelDock.version 1.2.1`、gen1、style a；打开会话后 `aside docked` 300×74 @1341,88，strip visible 300×874 @1341,168；A 三右卡 frames 300×66 / 300×64 / 300×85 padding 10px 9px 8px 白卡 radius16；最低 codex 内唯一 up tab：hover 实测（bottomAlignDelta 0、centerDelta 0、opacity 1、transform(-22,0)、pointer auto）→ 真实点击 up（DOM click）→ style b/ls b：B 三 frames inB padding 7px 6px、bg rgba(0,0,0,0)、gap 2px；cell1 无 ::before、cell2/cell3 `::before` 生效 width 159.031px/height 1px/margin 1px 62.4844px 3px/linear-gradient rgba(0,0,0,0)→rgba(0,0,0,.10) 22–78%→transparent；B 第三 frame hover bg rgba(38,49,72,0.06)，down tab hover bottomAlignDelta 0/opacity1/pointer auto；三 cells connected true；再点击 down → style a/ls a、strip 恢复、三 cells connected true、up hidden/回位；console 无 error（仅 1 条冷启动瞬时 `warn: [connection] generation is still not ready after 3000ms`；plugin console 0 errors；无 rc.4 RangeError）。截图 `scratch/panel-dock-030/rc4pd-a-hover.png`、`rc4pd-b-hover.png`（A 右带+up tab；B 标题 插件+扁平行+渐隐线+down tab）；日志 `rc4pd-out-full.txt`。③ 静态对比：npm `@deepseek-ai/dsh-client-ui-session-panel` rc.3 vs rc.4 95 文件中仅 `package.json` 不同；`conversation.session.panel.section` / `data-session-panel*` 契约在；release notes 仅 Bash description 可选，无 panel-dock 相关破坏性变更。④ 结论：**panel-dock 1.2.1 对 DSH 0.3.0-rc.4 适配通过，无需代码改动/新版本**；README Supported hosts 已加 rc.4 Verified 行（commit 见下），未改 invictus 本体。⑤ 清理：停并删我们的隔离 host/Edge/rc4home/rc4-edge/脚本，port 43261/9371=0；未动 agent-0004 的 combo host 43251/Edge 9333；未改 combo profile/配置/凭据；临时 rc4 会话仅在 scratch home。
- **TokenWorks 0.3.3（DSH 0.3.0-rc.3）真机复测（2026-12-17 21:0x–21:2x，agent-0017，响应监测会话请求；E4 `ustc-wjh`）**：真实 TokenWorks 已装 `0.3.3.1106`（`C:\Users\king_\AppData\Local\Programs\tokenworks-desktop\词元工坊.exe`），运行中；renderer `window.__DSH_BOOT__.release = {version:'0.3.0-rc.3',commit:'181d685'}`。**当前活跃 DSH home 是 `%APPDATA%\tokenworks-desktop-harness`、profile `desktop`**（不是 `MONITOR-CHARTER` E4 行里旧的 `%LOCALAPPDATA%\tokenworks-electron\dsh\profiles\desktop-017`——那是 11 月旧 profile，勿被测错；已告知 agent-0004）。profile `desktop` 已装 `dsh-panel-dock@1.2.1`（manifest/lock/node_modules 均 1.2.1）、`dsh-ustc-quota@3.30.0`、`dsh-codex-advisor@0.11.17`、`dsh-loci@8.4.1`、`dsh-multiview@0.1.102`。通过 SSH 隧道（本地 9224→remote CDP 9224，`ssh -N -L`）连上真实 TokenWorks renderer 只读/交互测试；测试前应用停在首页新会话，无用户数据修改/凭据读取。**自检**：`window.__dshPanelDock.version='1.2.1'`、gen 1、`styleSupported()=true`；3 panels `ustc-quota/loci-memory/codex-advisor`；console `[]`；host log 仅 image-gen 缺 baseURL 警告（本轮未重启插件，配置未改）。**全量 dock 流程（在 `测试面板位置验证` 旧会话上，窗口 1280×820）**：打开会话后 host 会话面板默认关闭，A band 按面板特性规则 `visibility:hidden`（卡片 DOM 存在但隐藏）；点 `[data-session-panel-toggle]` 打开 host overlay 面板（aside `data-session-panel="overlay"`，rect 985,128 280×74）后 strip visible、rect 985,208 280×604：A 三卡在 right band（ustc 280×98 / loci 280×64 / codex 280×85，padding 10px 9px 8px、白卡、radius 16、shadow 0.16；最低 codex 内唯一 up button 静止 opacity0/transform(-22,18)/pointer none/bottomDelta -18；窄面板下 `ustc-quota@right:a` root 260px <330 因此紧凑版，符合阈值）。点击 up button（DOM `.click()`；rc.3 Electron 里 CDP `Input.dispatchMouseEvent mouseMoved` 不会让 :hover 命中 frame，真实悬停动态未在 TokenWorks 复现，靠本地隔离 Edge rc.2 验证；按钮仍可按）→ style b/ls b；宿主 overlay 面板变为 280×363，section `panel-dock` rect 993,198 264×287，标题 **插件**；b stack gap 2px；三 frames inB（ustc 264×94 / loci 264×60 / codex 264×81，padding 7px 6px、bg rgba(0,0,0,0)、border 0、shadow none、radius 8）；最低 codex 内唯一 down button 静止 hidden、bottomDelta -18；expando marks 三卡保持 connected true；console `[]`。再点 down button → style a/ls a、strip 恢复 visible、三 frames 回 right band、up hidden、marks connected true、console `[]`（无任何 rc.3 RangeError；codex-advisor 0.11.17 已修）。截图证据 `scratch/panel-dock-030/tw033-05-a-hover.png`（A overlay 面板+三卡，未显示 hover tab）、`tw033-06-b-rest.png`（B 标题 插件+扁平行）、roundtrip JSON `tw033-roundtrip.json`。测试后已恢复 TokenWorks 首页新会话、style a/ls a、面板关闭（期间其他 testers 的并发操作把页面切到 Memory/分屏，已由 roundtrip.js 新会话复位；未动其配置/凭据）。README 增加 Supported hosts 矩阵（rc.2/rc.3/TokenWorks 0.3.3 通过 + overlay caveat；≤0.3.2/0.2.x 未复测）。
**发版与 live**：npm `dsh-panel-dock@1.2.1` published（tarball 53347 B，integrity `sha512-4fiIQ4NrCDqn3gloXVJkC1oBE/VLQVf1mCxKsSl4SEKOLn7qVGoKad0IilpNRoALyMnpe5nCnuCT0gutK47IdQ==`，cache-bust metadata/tarball 就绪 92s）；`install-version-110.cjs 1.2.1` 校验 sha512 后装 invictus（profile dep `^1.2.1`、lock 1.2.1、bom false）。live 只读 CDP 58809 after HMR：ver **1.2.1** gen 2，style **b**（用户当时自己在 B；未替用户切换），panels `loci-memory@right:b / ustc-quota@left:b / codex-advisor@right:b`、strip false/b true、btnCount 1；frames：`ustc-quota` left 264×218 padding 10px 9px 8px 无 btn；`loci-memory` inB 284×135 **padding 7px 6px**（无 25px 空白）无 btn；`codex-advisor` inB 284×81 **padding 7px 6px**、唯一 down tab 在其 frame 内静止 hidden（dir down/aria 放回右侧带/opacity 0/transform matrix(1,0,0,1,-22,18)/pointerEvents none/bottomDelta -18/rect 1733,454 44×18）；section header 文本 `插件`；`loci-memory` cell ::before content none（无前导线），`codex-advisor` cell ::before content `""`、width `159.031px`、height `1px`、margin `1px 62.4844px 3px`、background `linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.1) 22%, rgba(0,0,0,0.1) 78%, rgba(0,0,0,0) 100%)`；stylesheet 已解析到 `[data-panel-dock-b] [data-panel-dock-cell] + [data-panel-dock-cell]::before {...width: 56%...}`；console `[]`。本地隔离实例/Edge profile/大目录已停已清（port 43261=0；local-home/local-home-tpl/pdlocal-edge 均 absent）。

**1.2.0（用户 2026-12-17 13:05 两项审美反馈：箭头按钮改为悬停滑入且底对齐；B 风格融入会话面板原生行语言）**

- **箭头按钮（替换 1.1.1 的常驻 imperative pill）**：改为 React 子节点直接渲染在「最低右侧卡片」的 frame 内（`renderPanel(panel, styleToggle)` → 尾子节点 `styleToggleButton(direction)`，`frameStyle.position='relative'` 只给带按钮的 frame；`toggleFor(panel)` 决定唯一 owner：`styleAvailable() && panel.id===lastRightId && (panelMode ? 'down' : inBand ? 'up' : null)`）。TrayHost placement effect 移除 `ensureStyleToggle/styleToggleOf` 及兄弟容器逻辑，cell 插入锚点恢复 `at || deckBarOf(container) || null`；按钮随卡片 frame 走，A↔B/面板隐藏恢复都不重挂载、无残留。CSS：`[data-panel-dock-frame] > [data-panel-dock-style-toggle]` 44×18、top 圆角 9、`position:absolute;left:50%;bottom:0`，静止 `transform:translate(-50%,100%);opacity:0;pointer-events:none`（藏在卡片底边下方）；`frame:hover > button`、`frame:focus-within > button`、`button:focus-visible` 时 `transform:translate(-50%,0);opacity:1;pointer-events:auto`，160ms cubic-bezier(.4,0,.2,1) 从底部滑入，底部与卡片底边对齐（bottom:0）；离开隐藏。`@media (hover:none)` 常显（触屏无 hover）；reduced-motion 关闭过渡；deck 堆叠时 `display:none`；frame 子节点重置规则加 `:not([data-panel-dock-style-toggle])` 避免被 strip 成透明无边框。测试/aria 文案不变（「收进会话面板」/「放回右侧带」，en 对应）。
- **B 风格重做（融入宿主面板原生设计语言）**：之前 B 只是把带白底/边框/圆角/阴影的卡片原样塞进面板，和宿主「环境」区扁平行（透明背景、左右 6px 内缩、圆角 `--dsw-radius-sm`、hover `--dsw-alias-interactive-bg-hover`、无逐行边框/阴影、分区才有 0.5px hairline）格格不入。1.2.0 将 B 的 dock frame 改为**宿主原生行样式**：`[data-panel-dock-b]` gap 6→2px；`[data-panel-dock-b] [data-panel-dock-frame]` 强制 `background:transparent!important;border:0!important;border-radius:var(--dsw-radius-sm,8px)!important;box-shadow:none!important;padding:7px 6px!important`；hover 背景 `var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.045))`（暗色 fallback rgba(255,255,255,.06)）；移除旧 `[data-pd-dark]{background:#2e3135}`；卡片自身内容/主题 token 仍照常渲染，只换 dock 所有的外壳 chrome；宿主仍负责唯一的分区 hairline。stampTheme 未改（B frame 仍视为左/侧栏色调供卡片内部 token 使用；背景由 CSS 透明覆盖）。
- 版本/文件：`client.js` VERSION / `package.json` 1.2.0；README 更新 What it is not / B 表项 / Quick switch 段；HANDOFF 1.2.0；`test/dock.test.js` B guard 更新（styleToggleButton/renderPanel(panel,styleToggle)/toggleFor、无 ensureStyleToggle/styleToggleOf、隐藏/滑入 CSS、B 透明行/hover 规则、HANDOFF 1.2.0）；15/15。
- 验证（2026-12-17 18:2x；**valentines 当时离线** SSH/ping 超时，由 agent-0004 确认；为不阻塞审美迭代，先在与 live profile 完全隔离的本地 DSH_HOME 上验证——未碰 invictus 真实 `desktop` profile，也未安装/发布 1.2.0 到 live；后续若用户要求在 valentines 复测再做）：本地隔离环境 `.scratch/panel-dock-030/local-home/profiles/docklocal`（DSH 0.3.0-rc.2，`@deepseek-ai/dsh-base`+`dsh-web-app` 0.3.0-rc.2 装进隔离 node_modules，dsh-panel-dock 1.2.0 tarball，dsh-loci 8.4.2 + dsh-ustc-quota 3.28.1 link；端口 43261；headless Edge CDP 9361，user-data-dir 在 scratch）＋合成会话（`local-seed.cjs`：turn/start+user/message(surfaceOp append)+session/title(messageSeqs [])；重启首轮 sidebar 缓存未刷新，第二次载入会话生效）。结果（local-probe-toggle.js 量测）：**A 静止**：仅最低右卡 `loci-memory` frame 内有 `button[data-panel-dock-style-toggle="up"]`（aria/title 收进会话面板），`bottomAlignDelta=-18`（底边在卡片底边下方 18px）、opacity 0、`transform:matrix(1,0,0,1,-22,18)`、pointer-events none；该 frame padding `10px 9px 25px`（预留 18px tab 带，其他卡无按钮、padding 10/9/8）。**A hover 真实鼠标**（CDP Input.dispatchMouseEvent mouseMoved 到最低卡）：`bottomAlignDelta=0`、centerDelta=0、opacity 1、transform (-22,0)、pointer-events auto，截图 `local-a-hover.png`（tab 位于卡片底部预留带，不再压住 Memory 文案；1.1.1 曾压住，故加 :has 规则 padding-bottom:25px）。**真实鼠标点击 tab** → style b、ls `b`，cells 移入 b-stack，expando 标记保持；B 内同一最低卡 frame 内按钮 dir=down、aria/title 放回右侧带，静止 hidden（delta -18/op 0），hover 后 delta 0/op 1；截图 `local-b-rest.png` / `local-b-hover.png` / `local-c-b-hover.png`。**B 原生行样式量测**：frames bg `rgba(0,0,0,0)`、border 0、radius 8px、shadow none、padding `7px 6px`（最低卡 `7px 6px 25px`）；`[data-panel-dock-b]` gap `2px`；宿主 envRow rect x1349 w284 radius 8px padding `0px 6px`、bg transparent，与卡片行左右内缩/圆角一致；B hover 行背景 `rgba(38,49,72,0.06)`（宿主 --dsw-alias-interactive-bg-hover）；截图显示 B 与「环境」区同语言（无独立白卡边框/阴影/盒子，平面行 + hover 淡灰 wash）。**再次真实点击 down tab** → style a、strip 恢复、up 按钮 hidden，cells 回 strip，expando 标记保持。**面板隐藏/恢复（B）**：隐藏时 frames=[]、btn=null、cells connected=false 但 mark 保持且 parent b-stack、无 strip/left；恢复时同一 cell connected=true、frames 回来、btn dir=down inFrame last frame。**deck on**：button display none；deck off：display flex。**暗色 1920×1080**：B frames bg transparent、hover bg `rgba(255,255,255,0.08)`、tab bg `rgb(46,49,53)`/color `rgba(232,234,237,0.6)`、down tab hover delta 0 可见；截图 `local-dark-a-hover.png`、`local-dark-b-rest.png`、`local-dark-b-hover.png`。console 0/0；单测 15/15。**待做**：等 valentines 恢复（或用户同意以本地隔离验收替代）后发布 1.2.0 npm + 安装 invictus，再在 invictus 只读确认 A 默认不变/按钮隐藏、hover 才滑入；不要忘记在 A 卡片底部预留带下 hover 才出按钮的交互已由本地实测。

**1.1.1（右侧卡片组底部箭头按钮：一键 A↔B）**

用户 2026-12-17 04:19 提议：最下面的卡片底部放一个向上箭头按钮，点一下把卡片收进会话面板（「环境」所在的面板/B），按钮翻转为向下箭头，再点一下又出来（A）。

- 实现：**dock 自有的 imperative `<button data-panel-dock-style-toggle="up|down">`**（SVG chevron，title/aria 走 locale `btnToPanel`/`btnToBand`）。TrayHost placement effect 在每次布局后调用 `ensureStyleToggle(container, dir)`：A 的 `[data-panel-dock-strip]` 里末尾 `dir='up'`（点击 `toggleStyle()` → B）；B 的 `[data-panel-dock-b]` 里末尾 `dir='down'`（点击 → A）。按钮与 cell 同一 flex column，借助 gap 6 + `margin-top:-11px` 半挂/贴在最低右侧卡片底边（40×18 圆角 pill，主题 token 色，亮/暗适配，`:hover/:focus-visible` 反馈）。cell 插入锚点改为 `at || styleToggleOf(container) || deckBarOf(container) || null`，保证 cell 永远排在按钮前面；`cellAt` 忽略非 cell 子节点。按钮只在 `styleAvailable()` 为 true 且右侧卡片实际渲染时存在；旧宿主没有按钮。左侧卡片组没有按钮（风格只作用于右侧组）。band 处于 deck 堆叠时 CSS 隐藏按钮（`[data-panel-dock-strip][data-panel-dock-deck] > [data-panel-dock-style-toggle]{display:none}`），展开堆叠或用设置页切换；B 无 deck。设置页和 API 仍保留为备用/可发现入口。
- 版本/文件：`client.js` VERSION/`package.json` 1.1.1；README 更新 What it is not + Dock styles 增「Quick switch on the card stack」；HANDOFF 1.1.1；test B guard 增按钮断言；15/15。
- 验证：valentines 隔离 `dockb`（0.3.0-rc.2）重启后（1.1.1 client 覆盖到 profile 目录）测：A 右侧两卡时 `[data-panel-dock-style-toggle="up"]` 在 strip 内、位于最后一张 card 底部下方且半贴边；真实点击 → style b、section 内两卡+`data-panel-dock-style-toggle="down"`、expando 标记保持（不重挂载）、无 strip/left；再点 down → style a、strip 恢复、up 按钮回来、expando 仍保持；deck 开启时按钮 display none，关闭恢复；设置页仍可切换；暗色 1920×1080 亦验证/截图。真实 invictus 安装 1.1.1 后只读探针确认 ver 1.1.1、A 态不变且 up 按钮存在（不替用户切换当前视图）。详见 LOG E52。

**1.1.0（B 方案：卡片进入宿主会话面板分栏；A/B 风格可切换、共用一份注册表）**

用户 2026-12-16 17:25：「可以尝试全力推进B方案了，并探索B方案和A方案共存的可能性，即允许用户切换任意风格。但在万无一失之前，不得安装在 invictus 上，先用 valentines 做你需要的测试。」

- **B 形态**：右侧（`side: 'right'`）卡片不再画 `[data-panel-dock-strip]` 右带，而是作为一个 section 渲染进宿主 DSH 0.3.0+ 的会话面板（`conversation.session.panel.section` list slot，id `panel-dock`，order 50，label「插件面板 / Plugin panels」）。组件的 chrome（标题、折叠箭头、拖动排序、滚动）全归宿主；dock 只在该 section 的 body 里输出 `[data-panel-dock-b]` 卡片栈（flex column，6px gap，宽 100%）。section 为空时组件返回 null → 宿主 CSS 自动隐藏 section（A 或没有右侧卡片时都是 0×0/display:none）。
- **A/B 共存**：新增全局风格偏好（`localStorage["dsh.panel-dock.style.v1"]` = `'a'|'b'`，与 `dsh.panel-dock.v1` 的 sides 分开存）。`'a'` = 1.0.x 的右带（含下沉/锚定/动画/portal/deck 全部保留）；`'b'` = 会话面板分栏。**左侧卡片、每张卡的 left/right 偏好与风格正交**：风格只管右侧卡片的落点；左侧卡片两种风格下都在侧边栏左栈。`getSide()` 仍回报偏好；B 生效时 `panel(id).effective` 对 right 卡仍报 `'right'`（不因右带窄屏 fallback 被误报为 left）。
- **切换 UI**：注册 `settings.section`（id `panel-dock`，order 45，label「面板停靠 / Panel dock」）→ DSH **账号菜单 → 设置 → 面板停靠**，两个 radio 选项（右侧带·A / 会话面板分栏·B）+ 当前生效。B 需要宿主声明 `conversation.session.panel.section` slot 且为 0.3+ 面板版本：由 `ctx.slots.inject` 的回调置 `tray.sectionReady = true` 作为支持凭据；不支持时 B 选项 disabled、`style()` 报 `'a'`、已存 `'b'` 偏好保留但不生效（不破坏旧宿主 A 行为）。初始化时 `sessionPanelFeature()` 的版本探测作第二凭证。
- **API 增量**（非破坏）：`dock.style()`、`dock.styleSupported()`、`dock.setStyle('a'|'b')`、`dock.toggleStyle()`；`panels()` / `panel(id)` 记录多一个 `style` 字段；`subscribe` 在风格变化时也触发（setStyle → emit → useRegistry 重渲染）。
- **不重挂载**：沿用 1.0.x 的 tray/portal 原语——每张卡渲染进 `[data-panel-dock-cell]` 容器，TrayHost 只在左栈 / 右带 / `[data-panel-dock-b]` 三种容器间 `insertBefore` 移动这些容器。实测 A→B（含从右带 portal 内移出）、点卡片左上角 logo 在 B 下把 left 卡直接移入 section：cell DOM 节点身份（expando 标记）保持，卡片不重挂载。会话面板隐藏 → DockSection 卸载，cell 随旧栈 DOM 脱离文档但 React 仍挂载；面板重新显示 → 新 `[data-panel-dock-b]` 挂载，TrayHost 把原 cell 搬回，expando 标记/几何恢复。section 折叠只隐藏 body，cell 仍 connected。
- **部署细节**：`DockSection` 每次 commit 的 effect 重设 `tray.bSlot = ref.current` 并 poke TrayHost（bSlot 为 null 时 TrayHost 不动右侧 cell，不会漏进左栈/右带）；`tray` 增 `sectionReady`、`bSlot`；`sweepStaleDockDom` 无需新选择器（section 是 React 树内节点，卸载即消失；cell 仍由原 sweep 覆盖）。`stampTheme` 把 `[data-panel-dock-b]` 内 frame 视同左栈色调（浅色白 / 深色 #2e3135）；B CSS 仅 5 条规则（栈布局、空隐藏、cell 宽度、frame 过渡、暗色底）。
- **Deck 隔离**：B 的容器绝不交给 `syncDeck`（否则会往宿主 section 里注入 deck bar + 滚轮/指针 handler）。把原 `syncDeck` 的样式复位抽成 `resetDeckCell(el)`；进入 B 时对右侧 cell 调用它清除任何从 A 带过来的 deck 内联样式与 `data-panel-dock-rear`。离开 B 回 A 时由正常 `syncDeck(band/leftStack, ids, active)` 重建。
- **文档/测试**：README 新增「Dock styles」节 + API 表 + 更新「What it is not」；fallback 契约更新（提示行右端 × 关闭：记住卡片插件版本号，同版本不再提示，新版本/更新后可再提示一次；文案追加「或点击卡片内左上角 logo 安装」；logo 在 dock 缺席时打开同一安装弹窗）；Install 段写明更新走 DSH 原生 Plugins 页（registry spec 才可 update，`updateBundle`；dsh-panel-dock 无需自建 UI）；`test/dock.test.js` 增 1.1.0 B guard（slot/标签/API/CSS keys/无 syncDeck(bEl) 等），14→15 tests 全绿。
- **验证（仅 valentines 隔离环境，未装 invictus；真实 profile 未动）**：valentines DSH 0.3.0-rc.2 `--profile dockb --port 43241` + `DSH_HOME=C:\Users\king_\pdtest\home` + 合成会话（拷自空白会话，自加 `turn/start`+`user/message`+`session/title`；注意 v4：`user/message` 需顶层 `surfaceOp:'append'`，user title 的 `messageSeqs` 必须为空） + headless Edge/CDP（工装 `.scratch/panel-dock-030/`：`b-run.mjs` 顺序步骤、`v-go.ps1`、`b-probe.js`、`b-ui-flow.js`、`b-roundtrip.js`、`b-panel-toggle.js`）。**最终 client sha256 `1633E30D…6C6BF0`（133275 B）** 下已测：①真实 UI：账号菜单→设置→面板停靠→点选项 B（`style:'b'`, `supported:true`, option checked）→关闭设置→点 USTC 与 Memory 卡片品牌 logo→两张都直接移入 `[data-panel-dock-b]`（`bChildren` 仅两张 cell，无 deck bar），section 284×180 @1349,158，cells 284×68/67，无 strip/左栈，cell expando 标记保持（不重挂载）。②同页 `Page.reload` 后偏好 `b`、两侧偏好 `right` 与 B 布局保持。③面板 toggle 隐藏/恢复：隐藏时 `aside/section/bStack` 均无、无 strip/left，cell 仍为同一 DOM 节点（prop mark 保持，仅 connected=false）；恢复后同一节点 connected、位置恢复。④section 折叠/展开 cell 一直 connected。⑤`b-roundtrip.js`：B→A 恢复下沉右带（strip 300×874 sunk @1341,168，deck off）→点 deck 条开堆叠（stripDeck true、后卡 rear=true/absolute/translate）→切 B：cell `position:''`、`rear:false`、`transform:''`、无 deck bar、按列 284×68/67 @1349,191/265（deck 样式已清且未把 deck 输入接进 section）→切回 A：deck 状态自动恢复（stripDeck true、后卡仍 rear）→关 deck 静态恢复→切 B 正常；全程 cell expando 标记保持。⑥暗色 1920×1080（B）：aside 329 @1577,88 bg rgb(35,35,36)，section 313 @1585,158，两卡 313×68/67，frame bg rgb(46,49,53)；亮色 1656×1050（B）frame bg rgb(255,255,255)。⑦console 无 panel-dock 相关错误/warn（仅 1 条未匹配的通用条目，非 dock）。截图：`.scratch/panel-dock-030/b-18-b-light.png`、`b-20-b-dark-1920.png`、`b-10-dock-settings.png`（均在 valentines `C:\Users\king_\pdtest\` 同步一份）。
- **仍未做/边界**：宿主旧版 0.2.2 的运行时回归（新 slot inject 已 try/catch 包裹以防未声明 slot 抛出，但未在 0.2.2 实机跑）；第三张 codex-advisor 未加入 dockb 实机（B 只测了 USTC 3.9.2 + loci 8.0.0 两张卡）；headless Edge 跨进程 localStorage 落盘未验证（同进程 reload 已验证；已知 headless Edge 关闭时 localStorage 似乎不跨进程保留，真实 DSH 桌面版此前 sides 跨重启正常）；HMR/禁用再启用未单独测；npm 未发布、invictus 保持 1.0.62。

**1.0.62（配套发现：README 写实 + bundle locale meta + fallback/发现契约）**

用户 2026-12-15 提出：panel-dock 与其他插件互相独立，用户在没装 dock 时至少要能方便地看到入口，agent 读到其他插件时也应被提示建议安装 dock。agent 选项定为“只改 panel-dock + 给三个配套 owner 写 proposal”，卡片内入口形态定为“轻提示行 + 点击弹说明/安装”（由各配套插件在自己的 fallback 里实现）。

本版（纯文档/元数据）：
- `locale/en.json`、`locale/zh.json`：`meta.title` / `meta.description`（DSH Plugin Manager 读 bundle 导出的 locale JSON 的 meta；英文 title "Panel dock"、中文 "面板停靠"；描述列出配套卡片 dsh-ustc-quota / dsh-loci / dsh-codex-advisor，并说明自身不画界面、无 UI）；`package.json` 增 `exports["./locale/*.json"]`、`files` 加 `locale/*.json`、`description` 同样点名配套卡片、`keywords` 加三个配套插件名。
- `README.md`：新增 **Pairs with**（三张卡及 id、没有 dock 时各自仍在左栏）、**Agent note**（agent 看到配套插件缺 dock 时主动建议安装 `dsh-panel-dock`，不得静默安装）、**Fallback and discovery contract (for card plugins)**（4 条：唯一谓词 `!dock || dock.has(id) !== true`；每帧/事件重读不复存 + ready/gone/subscribe + 250ms→2s 重定义；fallback 卡片内轻提示行 + 弹窗说明/一键安装/手动路径/README 链接，仅在 dock 缺席时显示；locale meta + package description + README 三处点名）；更新右侧边栏行为描述为 portal 语义；Install 改为 npm 已发布；Status 写实为已发布 + 三张配套卡。
- 测试：`dock.test.js` 新增 discovery guard（locale meta 存在且点名三个配套插件、exports/files 正确、README 含 Pairs with / Agent note / Fallback and discovery contract）。**14/14**。
- 三个配套插件（ustc-quota / dsh-loci / codex-advisor）的代码与文档**不在本版改动**：审计与逐仓提案见协作中心 `reports/2026-12-15-panel-dock-companion-discovery-proposal.md`（2026-12-15）。

**1.0.61（右带 portal 到 app frame 的 `[data-rightbar-col]` 前，z-index auto：右侧边栏滑入时像环境卡一样被盖住）**

1.0.60 的 `clip-path` 方案（按 `[data-rightbar-col]` rect 逐帧裁）不够：侧边栏表面是**合成器层**（`[data-sidebar-right-panel]` 内 `[data-dockkit-host]` 的 `transform: translateX(561px→0)` 过渡），而中间列是主线程 `grid-template-columns` 过渡；主线程一卡帧合成器仍继续动（实测 `Page.startScreencast` 帧里环境卡停在旧布局位置被侧边栏盖住，而我们的 strip 仍画在侧边栏上面）。rAF 里读 rect 得到的 clip 永远和主线程布局同相（cut 恒为 −14），对合成器领先的帧无能为力——1.0.60 实测帧仍探出（cast60-open）。clip-path 代码在 1.0.61 已移除。

1.0.61 改为**换层**：`bandPortalNode()` 创建一个零尺寸、绝对定位的 `[data-panel-dock-portal]` 容器，`insertBefore` 到 `[data-rightbar-col]` 前面（app frame 内，和宿主会话面板同一绘制层）；TrayHost 用 `createPortal(bandEl, portalHost)` 把 strip 渲染进去，并且 `zIndex: portalHost ? 'auto' : 10000`。这样右带与宿主「环境」卡同层，右侧边栏合成器层自动盖住两者——逐帧一致、无 JS 时序。TrayHost 的 `sync` 每次调 `bandPortalNode()`（宿主重渲染/换视图把 frame 换掉时把同一个 box 重新插回 rbCol 前）；卸载清理移除 box；`sweepStaleDockDom` 清掉上一代实例遗留的 `[data-panel-dock-portal]`。无 `createPortal` 的旧宿主回退到原来的 shell.overlay 槽渲染（z 10000）。实测（原型 + 1.0.61）：`cast-portal-sim` frame-018 中 env 卡与 USTC/Memory/Codex 都在同一边界线（CSS x≈2002）被裁，侧边栏内容完整在卡片上方。

**1.0.60（已被 1.0.61 取代：右带在右侧边栏滑入/滑出时被同一边缘裁切）**

打开/收起宿主右侧边栏（开始/文件/终端）时，`.mP3x-q_frame` 的 `grid-template-columns` 过渡把中间列收窄（main-thread），同时 `[data-sidebar-right-panel] [data-dockkit-host]`（dockkit tabCell）做 `transform: translateX(561px→0)` 合成器过渡（同 0.3s cubic-bezier(.4,0,.2,1)），二者保持 host.x == rightbar-col.x。宿主自己的会话面板（环境卡）在中间列里，被滑入的侧边栏盖住（在侧边栏左缘处被裁）；我们的右带在 `shell.overlay`（z-index 20，晚于 rightbarCol 的层），z-index 10000，所以**浮在侧边栏上面**——所以打开侧边栏的动画里，环境卡被裁而 USTC/Memory/Codex 三张卡探出到侧边栏上方（用户截图）。

1.0.60：`clampBandToRightBar(el)` 用 `[data-rightbar-col]` 的 rect.left 作为边界（实测它等于侧边栏表面绘制出来的左缘；逐帧 screencast 像素验证），若 `strip.right > col.left` 则设 `el.style.clipPath = 'inset(0 <cut>px 0 0)'`，否则清空。两个 Host 的 `sync` 里调用；TrayHost 另外用 `watchRightbarMotion(wakeClip)` 监听 document 捕获的 `transitionrun/transitionstart`（目标在 rightbar-col 内或包含 sidebar-right-panel，即 frame 的 grid 过渡），起动 1000ms 的 rAF ticker 每帧重算 clip，覆盖只有 transform 还在动的尾段。clip-path 只影响绘制/命中，不改变卡片测量宽度（不触发 1.0.58 那类宽度重排）。

**1.0.59（隐藏交给 CSS :has()，frozen 样式不再带内联 visibility）**

1.0.58 的 frozen `bandStyle` 里带了 `visibility:'hidden'`。切会话时宿主先挂上新 aside（DOM），而 dock 的 `anchors` React 状态要等 MutationObserver→rAF→setState 才追上，期间那一次渲染仍按 `bandHidden` 走 frozen 样式 → 面板已经出现、右带却还有一帧内联 `visibility:hidden`（实测 session 切换后一帧 `aside=docked` 但 strip `vis:hidden`）。1.0.59 从 frozen 样式里移除 `visibility`，隐藏完全交给 CSS `html[data-pd-panel-feature]:not(:has([data-session-panel])) [data-panel-dock-strip]`（与面板插入/移除同一次样式计算翻转，同帧）；legacy（非 anchor）路径仍由 `data-panel-dock-hidden` 控制。1.0.58 的「隐藏时冻结几何」不变（`shownGeo` 仅提供 top/width/left/right，不再含 visibility）。

**1.0.58（隐藏时保留面板几何：轨迹→对话 不再「卡片变一下」）**

从 轨迹（或其他无会话面板的视图）切回 对话时，USTC 卡片先高（rows 30px，卡高 201）后矮（rows 22px，卡高 150）。根因不在 dock 布局而在 USTC 卡片自身：它用 `ResizeObserver` 监听根宽度，`width < 340` 切到窄版式（`wideLayout = placement==='right' && !narrow`）。1.0.54 起隐藏规则是 `display:none`，strip 宽 0 → 卡片根宽 0 → narrow=true；切回对话时 strip 恢复 360（卡宽 342）→ ResizeObserver 下一次回调才 setNarrow(false) → 重渲染，于是有一帧（实测 437→615ms 间）看到窄版式（高 201）再跳回宽版式（高 150）。

1.0.58 两处改动：
- `html[data-pd-panel-feature]:not(:has([data-session-panel])) [data-panel-dock-strip]` 从 `display:none` 改为 `visibility:hidden;pointer-events:none`：隐藏时条带仍保留布局盒（宽度不塌到 0），卡片内的 ResizeObserver 不再被 0 宽触发。
- 两个 Host 加 `shownGeo` ref：`bandHidden` 时沿用最后一次可见的几何（top/width/left/right/滚动 padding 等）并 `visibility:hidden`；只有可见时才更新。这样在 轨迹/设置/开始 等页面（plan 宽度可能只剩 280）也不会把卡片挤成窄版式，回来时宽度直接还是 360/卡宽 342。旧浏览器（非 anchor 模式）同样受益。

**1.0.57（面板与右带共用同一条主线程动画时间线）**

1.0.56 把面板 motion 改走 `margin-right`（布局属性，主线程逐帧），但右带自己的镜像动画 `pdPanelEnter/pdPanelExit` 仍是纯 opacity（合成器可单独推进）。主线程忙（点击后 React 重渲染会话）时，合成器上的右带 opacity 动画可能先跑到 1，而面板（主线程动画）还停在 opacity 0 → 有几帧「只有卡片、没有环境面板」（录屏可见）。1.0.57 将同一个动画同时用于面板与右带：`pdPanelAnchorIn/Out`（opacity + margin-right，后者对 `position:fixed; left/width 由 anchor 决定` 的右带不产生位移），选择器 `html[data-pd-panel-feature] [data-session-panel][data-session-panel-motion="enter|exit"], html[data-pd-panel-feature]:has([data-session-panel][data-session-panel-motion="enter|exit"]) [data-panel-dock-strip]`；两者在同一主线程帧上淡入/淡出并逐帧随布局移动。旧的纯 opacity 镜像规则保留给不支持 anchor 的旧浏览器。

**1.0.56（面板入场/退场动画改走布局属性，锚定不再卡在首帧 +8px）**

1.0.52–1.0.55 之后「显示会话面板」仍会先错位一瞬：宿主面板的开合动画只动 `transform` + `opacity`（合成器跑），Chromium 的 anchor 几何是在布局阶段解析的，合成器动画不触发重排，于是锚定带子停留在面板动画第一帧的位置（面板右移 8px 时的 x），整个 160ms 入场期间卡片都在面板右侧 8 CSS px 处，动画结束（React 移除 motion 属性触发样式变化）才跳回对齐。rAF 探测此前显示 dx=0 是因为每次 `getBoundingClientRect()` 强制了布局（观察者效应）；改用 CDP 高分屏录屏逐帧量像素才测到 8px 偏差。

修复：`@supports (position-anchor: --x)` 内覆写宿主面板的 motion 动画（`[data-session-panel][data-session-panel-motion]`），用布局属性 `margin-right`（等价于 `translateX(±var(--panel-edge))`，因为 `.panel` 是 `position:absolute; right: var(--panel-edge)`）加 `opacity`，保持 160ms / cubic-bezier(.4,0,.2,1) / exit forwards。由于每帧走主线程布局，anchor 随之每帧更新。宿主 `onAnimationEnd` 只看 `target===currentTarget`，不校验动画名，所以动画结束仍能正常清除 motion 状态；行内元素动画的 end 事件冒泡被它忽略。strip 的镜像 opacity 动画（pdPanelEnter/pdPanelExit）保持不变。

**1.0.55（入场首帧的卡片底色不再从旧的浅灰淡变到面板白）**

1.0.54 后位置首帧就对了，但 `--pd-card-bg` 仍要等 React effect 里的 `stampTheme()` 才从隐藏时的默认浅灰切到面板白，且 frame 有 140ms 的 background-color transition，入场时能看到卡片底色灰→白淡变。1.0.55：`watchAnchorNodes` 在检测到会话面板节点出现/消失时（MutationObserver 微任务，下一次绘制之前）同步调一次 `stampTheme()`，所以面板入场的首个绘制帧 `--pd-card-bg` 已是面板色；下沉 frame 的规则里加 `transition:none !important`（停用 hover 玻璃那一套 140ms 过渡，下沉态本来就不走 hover 玻璃），底色不再从旧色过渡。

**1.0.54（显示会话面板的入场首帧不再闪一下未下沉的旧位置）**

1.0.52 的锚定几何与下沉表面样式都挂在 `data-panel-dock-sunk`，而那是 React 根据 JS 测量的 anchors 算出来的。点击「显示会话面板」时，宿主的会话面板 enter 动画开始后的头一两帧里，dock 的 `anchors.aside` 还是旧的 null（RO/MO→rAF→setState→重渲染要晚一两帧），`sunk=false`：strip 用未下沉的独立几何（top=base，宽 280，x=2274）被渲染出来，正好压在正在淡入的环境面板上；下一帧 JS 追上后才跳回面板下方。1.0.54 把判据搬到 CSS：`html[data-pd-panel-feature]:has([data-session-panel]) [data-panel-dock-strip]` 与 `[data-panel-dock-sunk]` 并列作为锚定几何与 frame 表面（`--pd-card-bg` / 圆角 / 无边框 / 阴影）的选择器条件；`stampTheme()` 里 band frame 的 sunk 判定也加 `ANCHOR_OK && hostPanelOn()`。`:has()` 在插入面板的同一次样式计算就翻转，所以面板入场的第一帧 strip 就已经在面板下方同宽同位置，再叠加 `pdPanelEnter` 的 opacity 淡入。没有 panel 的旧宿主/浏览器不受影响（`:has` 不在 @supports 外的旧路径上）。

**1.0.53（修复 1.0.52 特性标记未落到 html 的问题）**

`sessionPanelFeature()` 早退分支（`window.__dshPanelDockPanelFeature === true`）原先直接 return，不清 `data-pd-panel-feature`；从 1.0.51 热升级时该 window 标记已为 true，导致 `html[data-pd-panel-feature]` 为 null，`not(:has([data-session-panel]))` 隐藏规则不生效（关掉会话面板后 strip 不消失）。现在早退分支也调用 `mark()` 写 html 属性；并在 `apply()` 的 `panel feature` effect 里初始化调用。

**1.0.52（原生级跟随：CSS anchor positioning + 镜像面板开合动画）**

1.0.51 虽改用 ResizeObserver 驱动，但位置/宽度仍靠 JS 测量→React setState→下一帧写入 fixed 样式：打开右侧边栏（框架宽度动画 ~300ms）时，环境卡片随布局每帧移动，右带却慢 1–2 帧以上；面板关闭时环境卡片滑出，右带要等 DOM 移除后才开始自己 160ms 淡出，看起来迟钝/直接消失。

1.0.52 改为让浏览器自己完成跟随：

- **锚定**：`[data-session-panel] { anchor-name: --pd-session-panel }`；下沉的 strip 用 `position-anchor: --pd-session-panel` + `left: calc(anchor(right) - max(anchor-size(width), var(--pd-required-width, 0px)) - var(--pd-scroll-gutter,0px))`、`top: calc(anchor(bottom) + 6px - gutter)`、`width: max(anchor-size(width), required) + gutter*2`（均为 `!important` 覆盖 JS 内联值作为后备）。Chromium 152（`CSS.supports('position-anchor')` & `:has()`）走此路径；不支持的旧宿主仍走 1.0.51 的 JS 测量路径。实测 anchor 会跟随 anchor 元素的 `transform` 与宽度/尺寸变化，所以侧栏开合、面板宽度 clamp 变化、面板 enter/exit 平移全部同帧跟随。
- **显示/隐藏**：`sessionPanelFeature()` 为真时在 `<html>` 打 `data-pd-panel-feature`；CSS `html[data-pd-panel-feature]:not(:has([data-session-panel])) [data-panel-dock-strip]{display:none!important}` 让 strip 在会话面板真正移除的同一帧消失（切换视图/设置/会话、面板关闭动画结束后），不再自己多淡出 160ms。锚定浏览器下不再写 `data-panel-dock-hidden`（仅旧路径保留）。
- **开合动画镜像**：宿主 `SessionPanel` 只在用户切换面板显隐时播放 160ms cubic-bezier(.4,0,.2,1) 的 enter/exit（`data-session-panel-motion="enter|exit"`，transform `translateX(8px)` + opacity）。strip 的位移已由 anchor 跟随，故只需 `html:has([data-session-panel][data-session-panel-motion="enter|exit"]) [data-panel-dock-strip]` 上镜像同曲线/同时长的 opacity 动画（`pdPanelEnter`/`pdPanelExit`，exit forwards），并尊重 reduced-motion。视图切换/会话切换无宿主动画 → strip 也立即显示/隐藏，与原生一致。
- strip 样式新增 `--pd-scroll-gutter`（滚动外壳）与 `--pd-required-width`（卡片最小要求）两个 CSS 变量供锚定公式使用；旧路径仍用内联 top/left/width 作为后备。

**1.0.51（锚点改为事件驱动 + dock 就绪事件）**

- **立即跟高**：`watchAnchorNodes(schedule)`（两处 host 的锚点 effect 都接入）——对 `[data-session-panel]` 挂 `ResizeObserver`（环境卡片展开/收起、内容加载等高度变化立刻触发），再对 `document.body` 挂 `MutationObserver(childList, subtree)` 捕捉会话面板的替换/出现/消失（切换会话、切视图、开关面板），节点变化时重挂 RO 并立刻 `schedule()`。原有的 700/800ms 定时轮询降级为兜底（窗口被遮挡等异常情况）。因此切换会话时下沉位置在下一帧就对齐，不再等一个轮询周期。
- **dock 就绪事件**：`apply()` 设置 `window.__dshPanelDock` 后派发 `dsh-panel-dock-ready`，清理时若删掉的是自己的 global 再派发 `dsh-panel-dock-gone`。dsh-loci 的 `MemoryCard` 之前只捕获一次 global，若卡片恰好在面板重载间隙挂载就会永久停在左侧 fallback（与 dock 内卡片重影）；现在它每次 sync 重读 global 并监听这两个事件（另加 2s/250ms 兜底轮询）。
- 测试 13/13；漂移守卫加 `watchAnchorNodes`、`dsh-panel-dock-ready`。

**1.0.50（同步隐藏延迟从 2.5s 降到 0.8s）**

1.0.49 的 `bandHidden` 依赖定时 tick；关闭/重开会话面板后最长等 2.5s 才同步。把 TrayHost 的安全轮询从 2500ms 降到 800ms（与 RightHost 轮询一致），面板关闭/重开后条带在 ≤0.8s 内跟着隐藏/恢复。

**1.0.49（下沉后与宿主会话面板完全看齐：外观 + 显示/隐藏 + 无闪烁）**

1.0.48 只是同宽同底色，边框/圆角/阴影仍是 dock 自己的，且显示/隐藏不跟面板走，还有底色周期性闪烁。1.0.49：

- **外观看齐**：下沉的 frame 采用宿主会话面板的 `border-radius: var(--dsw-radius-lg)`（实测 16px）、`border: 0`、`box-shadow: var(--dsw-elevation-panel)`，背景仍是采样面板的 `--pd-card-bg`（浅色 `rgb(255,255,255)`）。不沉时外观不变。
- **显示/隐藏看齐**：`bandHiddenFor(anchors)`（`anchors.panelFeature && !anchors.aside`）。`sessionPanelFeature()` 从 `window.__DSH_BOOT__.release.version`（≥0.3）或首次见到 `[data-session-panel]` 锁存宿主是否具备会话面板特性（0.2.2 宿主上行为不变）。当会话面板不在 DOM（切到轨迹/看板/Codex 等视图，或面板被手动关闭）时，右带加 `data-panel-dock-hidden`：`opacity:0; transform:translateX(8px); visibility:hidden`，配合 `transition: opacity/transform 160ms cubic-bezier(.4,0,.2,1)` 与面板开关动画一致；面板回来即恢复。宽度对齐也只在 `sunk` 时启用。
- **闪烁根因**：`themeTimer` 原先写在模块作用域，HMR 换掉模块后旧实例的定时器仍在跑，与新实例每 2 秒互相覆盖 `--pd-card-bg`（实测：白 ↔ `rgb(249,250,251)`，约 2s 一个周期）。修复：模块加载时在 `window.__dshPanelDockGen` 上取新代号（`GENERATION`），`stampTheme` 开头 `isCurrent()` 守卫让旧实例的定时器变成空操作；定时器移入 `apply()` 的 `ctx.effect`，卸载时 `clearInterval`；`sunkPanelBackground()` 缓存最近一次有效采样，避免瞬时取不到颜色时回退成旧底色。实测连续采样底色恒为 `rgb(255,255,255)`。
- 测试 13/13；漂移守卫新增 `data-panel-dock-hidden`、`__dshPanelDockGen`、`dsw-elevation-panel`。

**1.0.48（下沉后与宿主会话面板统一宽度与底色）**

1.0.47 下沉后右带仍是自己的 280px 宽、浅灰底，与上方 360px 白底的「环境」面板是两列两色。1.0.48：

- **宽度**：`alignUnderPanel(aside, required, vw)`（`dock-core.js` 纯函数，单测覆盖；client.js 内同名实现）——下沉时取面板的 `left/right` 与宽度（`clamp(required, 面板宽)` 且 ≤ 480），用 `style.left` 定位，不再按 `right:6` 贴窗口边；不沉时不改变。
- **底色**：`stampTheme()` 对处于 `[data-panel-dock-strip][data-panel-dock-sunk]` 的 frame 采样宿主面板的 `backgroundColor`（浅色 `rgb(255,255,255)`、深色跟宿主），写到该 frame 的 `--pd-card-bg`；CSS 规则 `[data-panel-dock-strip][data-panel-dock-sunk] [data-panel-dock-frame]{background:var(--pd-card-bg)!important}` 用它；同时 `FRAME_STYLE.background` 改为 `var(--pd-card-bg, var(--dsw-specific-sidebar-fill, …))`，其它模式观感不变。下沉的条带也关掉 hovering 的 glass 效果（它不再压正文）。
- 每次 `sunk`/`top` 变化时立即 `stampTheme()`（不必等 2s 定时器）；`data-panel-dock-sunk` 属性在两条渲染路径（TrayHost / RightHost）都写。

**1.0.47（避让 0.3.0 宿主的会话面板「环境」）**

0.3.0 起宿主在会话右侧同一块空白带里停靠了一块自己的会话面板（`@deepseek-ai/dsh-client-ui-session-panel`，`conversation.chat.aside` 槽位，`aside[data-session-panel="docked|overlay"]`；含「环境」以及 forge 变更请求、子智能体、后台任务等分栏）。它的宽 300–360px（浮层 280px），顶在标题栏下 12px，**高随内容变化**，正好压在右带原位置（实测 2560 视口：面板 x=2185 w=360，右带 x=2274 w=280）。

**做法（A：自动下沉）**：`measureAnchors()` 多量一个锚点 `[data-session-panel]`（宽/高 > 0 才算），`sameAnchors()` 参与比较；`planTop()` 若发现右带水平区间与面板相交，就把 `top = max(原 top, 面板 bottom + GAP)`。纯函数 `bandTop()` 在 `dock-core.js`，由单测覆盖。复用现有 tick（2500ms 安全网 + ResizeObserver 观察对话列；面板高度变化最迟一个 tick 跟随）。只在有面板的视图（Chat）生效，其它视图/面板关闭时行为与之前完全一致。

未采用「打不过就加入」：`conversation.chat.aside` 是 **single** 槽位，占它只能顶替宿主面板（「环境」/子智能体/后台任务整块消失）；其内部的 `conversation.session.panel.section` 是 list 可加一个分栏，但那是把 dock 卡片变成会话面板里的一个 block，独立右带/堆叠/换边/frame 都失效（见用户后续决定）。

**1.0.46（适配 DSH 0.3.0-rc.1：放宽 engines，复验四项宿主契约）**

DSH 官方 nightly 馈送（`https://download.deepseek.com/dsh-desk/feeds/win-x64/nightly.yml`）2026-12-12 发布 **0.3.0-rc.1**（安装包 sha512 `uHDwdrAl…`，311,474,648 B）。0.3.x 的加载器会做 `engines.dsh` 校验，旧范围 `<0.3.0-0` 会被直接拒绝（实测报错 `installation rejected: … incompatible with dsh 0.3.0-rc.1`，并自动回滚 package.json/lockfile/node_modules）。因此本版只做**范围放宽 + 真机复验**：

- `engines.dsh`：`>=0.2.2-rc.1 <0.3.0-0` → **`>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`**（0.2.2 与 0.3.0 双段，不提前承诺 0.4）。
- 源码逻辑未改（0.3.0-rc.1 上四项契约全部照旧）：槽位 `sidebar.footer.action` / `shell.overlay` 仍在（`data-slot` 节点存在，左栈容器在 footer 槽内）；宿主仍**不暴露**主题 token，`data-pd-theme` + 背景亮度判定仍然有效；`planBand` 依赖的锚点 `[class*="widthHandle"][data-side="right"]` 与 `[data-conversation-tabs]` 仍在且几何未变；`define({frame,minWidth,side,order})` 语义被 dsh-loci 8.0.0 与 dsh-ustc-quota 3.9.2 正确使用。

实测（2026-12-14，`valentines`（100.72.133.88，`king_`），0.3.0-rc.1 + 隔离 profile `docktest`，CDP + 真机截图）：

| 场景 | 结果 |
|---|---|
| 左栈 2 卡非堆叠 | `ustc-quota` y=611 h=215、`loci-memory` y=833 h=67，`static`，6px 间距无重叠；容器 h=289 = 最低卡底边 |
| 左栈 2 卡堆叠 | 容器 h=239；前卡 z=200、后卡 z=199 露 14px；关掉后逐项还原为上面那组数值 |
| 右带单卡 | `strip` x=1390 w=260（= 该卡 `minWidth`），top=81 = 会话 tabs 底 + 6；卡片在 `shell.overlay` 内 |
| 深色 | `data-pd-theme=dark`、`:root --pd-card-bg=#26282b`、`--pd-header-gap=6px`、body `rgb(21,21,23)` |
| 槽位 | `[data-slot="sidebar.footer.action"]` 与 `[data-slot="shell.overlay"]` 均存在，左栈容器在 footer 槽内 |

未覆盖：0.3.0 上的**浅色**分支（`valentines` 宿主为深色；浅色上次在 0.2.2 验收，判定链未改动）。`dsh-codex-advisor` 未纳入 0.3.0 测试 profile（其 GitHub tarball 依赖在该机装不上，属跨项目阻塞）。

**1.0.43（关闭 R1/R2/R3：npm 通道、版本一致性守卫、深色判定加固）**

- **R2**：`test/dock.test.js` 新增断言 —— `client.js` 的 `VERSION` 必须等于 `package.json` 的 `version`（曾出现 1.0.27 vs 1.0.39 只在一边改）。
- **R3**：`hostIsDark()` 改为三级信号（依次）：
  ① 显式标记 `data-ds-dark-theme` / `data-theme="dark"`（宿主将来若加就直接用）；
  ② 实际绘制背景亮度（先 body，body 透明则 html）；
  ③ 都没有才看 `prefers-color-scheme`。
  验证：invictus（浅色）走 ②→浅色分支；valentines（深色）走 ②→深色分支，深卡浅字可读。
- **R1**：profile 依赖从 `file:vendor/dsh-panel-dock-1.0.42.tgz` 改为 **`^1.0.43`（npm）**，`pnpm install` 后 lockfile 为 `specifier: ^1.0.43 / version: 1.0.43`，integrity 与 registry 一致（`sha512-1q8tKK3iVTgtx…`）。
  已知环境问题（与插件无关）：`pnpm install` 末尾写 `node_modules/.modules.yaml` 报 `EPERM`（ACL 显示 `king_:(F)`，疑为 DSH 占用），退出码 `-4048`；但包与 lockfile 均已正确落盘，卡片正常渲染。

**1.0.42（收尾：移除调试钩子，测试修绿）**

- 删掉 `window.__pdForceColumn`（临时强制非堆叠截图用）与 `window.__pdDeckAlign`（对齐实验开关）及其分支；
  右栏级联固定为「左移 DECK_STEP_X/层、上移 DECK_STEP_Y/层、rotate(-DECK_REAR_TILT°/层)」。
- 测试漂移守卫两处过时断言修正：
  1. `const VERSION = '0\.7\.\d+'` → 只校验 semver（原断言让每次发版都变红）；
  2. `const DECK_PEEK = 24` → `const DECK_LEFT_PEEK = 24`（现为别名）。
- **11/11 通过**，`node --check` 通过，装到 desktop profile（`dep=file:.../dsh-panel-dock-1.0.42.tgz`，无 BOM）。

**1.0.40–1.0.41（堆叠顺序被重置 + 左栈底部多余空白）**

**1.0.40 顺序重置**：前台卡只存在模块内存 `deck.front = {band,left}`，没有持久化。
- 页面重载 / 客户端热更新 → 新模块 → 归零；
- 前台卡某一刻不在 `ids` 里（卡片卸载重挂、dispose 原生条目）→ `indexOf < 0` → 回落 `ids[0]`。
修法：`localStorage["dsh.panel-dock.front"]` 每侧记一个 id，切换时立即写入、初始化时读回；只有真不在 dock 里才回落，且回落结果也写回。

**1.0.41 左栈底部空白**：容器高度算成 `最高卡 + (n-1)*台阶`，但**前卡本身已经偏移了 (n-1)*台阶**，于是多算一段。
三张卡、左栈台阶 24 → 多出 **48px** 死白，正好压在账户行上方（用户报告「底部多余空白」）。
修法：容器高度 = **各卡「顶部偏移 + 自身高度」的最大值**（= 最低那张的底边）：
- `syncDeck`：`bottom = max((n-1-position)*step + h)`；
- `refreshDeckHeight`：直接用实测 `cell.getBoundingClientRect().bottom - containerTop`。
实测修复后前卡圆角完整、底部与账户行之间只剩宿主自身的自然间距（约 15px）。

**1.0.32–1.0.35（主题契约：深浅色职责边界，与卡片作者协商定稿）**

用户要求「和现有的三个卡片的会话协商，从长远/扩展性/规范化定清职责边界」。实际协商结果：

| 归属 | panel-dock | 卡片 |
|---|---|---|
| 外框 | 背景/1px 描边/圆角 12/阴影/主题判定 | 不得自绘外框 |
| 内部 | 提供变量，不干预布局 | 排布、内部块、进度条、徽标 |
| 配色 | 语义色由 dock 拥有 | 用 `--pd-card-*` 或 `currentColor` 派生，不写死颜色 |

- 契约文档：`docs/theme-contract.md`（含协商记录）。
- dock 在 **frame 与 `:root`** 同时发布：`data-pd-theme`、`--pd-card-bg/fg/muted/border/surface-2`、
  `ok/success`、`warn`、`danger/error`、`idle`、`accent`、`track`、`shadow`；每 2s 重新盖章（覆盖宿主切主题后未重渲染的卡片）。
- **flatten 只清表面**（border/border-radius/background/box-shadow），**不动 padding/margin**——之前把卡片根节点的 padding 也清零，USTC 的 6px 8px 被吃掉（他们指出后修）。
- 协商采纳：USTC 要 accent（主按钮）与语义色；Loci 要 `--pd-card-shadow`/`--pd-card-track` 且变量要在 `:root`（浮层/portal 不在 frame 内）。
- 结果：DSH-Loci `b49d120`、dsh-ustc-provider-manager（0.6.49 起）、dsh-codex-advisor `0.11.10` 均已改绑；USTC 池卡另改走 `dock.define`。
- 安装疏漏：曾只更新 profile 的 client.js 未同步 package.json → 版本号显示 1.0.27，已修（两文件一起拷）。

**1.0.24–1.0.31（深色调色板 + 对齐实验，最终：flow 布局、零倾角）**

- 深色：宿主**不暴露主题**（`--dsw-*` 全空、无 `data-theme`、`color-scheme:light`），原写死 `#ffffff` 在深色下不可读。改为 `hostIsDark()` 读 `body` 背景亮度，给 frame 打 `data-pd-dark`，深色用 `#26282b` / 左边栏 `#2e3135` / 右带 `#232528`、描边 `rgba(255,255,255,.10)`、阴影 `rgba(0,0,0,.55)`。
- 对齐实验结论（几何事实）：前卡 170px、后卡 124/86px。**角点真重合时后卡整个蜷在前卡轮廓内**（5° 只抬高 ~42px），所以「左上/左下角点对齐」看不到任何东西；把底边先对齐也一样。真正可行的是沿边错开（`left-edge`）或保留 flow 偏移。
- **最终决定（用户）**：保留 flow 布局（左移 18、上移 14），**倾角归零**（`DECK_REAR_TILT = 0`，全部正立）。
- 运行时开关 `window.__pdDeckAlign` 已在 1.0.42 删除（对齐实验结论：角点对齐在高度差大时会把矮卡整张遮住，保留 flow）。
- **编码事故（两次）**：`Get-Content | Set-Content` 在 PS 5.1 下把 UTF-8 源码写成乱码（`鏆傛棤闈㈡澘`），一次引号被打断导致 `node --check` 失败、插件加载不出来（截图里卡片全消失）。恢复：`git checkout -- client.js`。**源码只用 edit/write 或 git**。

**1.0.20–1.0.21（向上滚时卡片"沉到底层再瞬移"——3D 上下文导致）**

用户现象：「鼠标向上滚时，前卡在整个动画期间都显示为第三位（被原本底部的卡盖住），落定后才瞬移为第二位」。

根因：容器设了 `perspective:1100px` + `transform-style:preserve-3d`，而离场关键帧带 `translateZ(-150px)`。**preserve-3d 下浏览器按 3D 深度排序子元素，而不是按 z-index**，所以动画中的卡被画到整叠下面；动画一结束 Z 回 0，z-index 恢复，就"瞬移"到第二位。

修法：
1. **彻底去掉 3D 上下文**（`perspective: none` / `transform-style: flat`）——后卡已经是平面倾斜，不需要透视；
2. 离场关键帧去掉 Z 与 `rotateY`，外扩幅度 42%→22%、缩放 .86→.94（1.0.20）。

实测（1.0.21）：`perspective:none, transformStyle:flat`；动画中 `leavingZ=199`、层级 `codex@200 / ustc@199 / loci@198`，与落定后完全一致 → 不再沉底。

**1.0.18–1.0.19（后卡在左后方、前卡正立 —— 微信实测）**

用户要求：后卡应在**左后方**、前卡**永远正立**；并要求「不行就逆向」。

**逆向结论**：微信 4.2 是**纯原生 Qt**（`D:\Programs\Weixin\4.2.0.53`：`Weixin.dll` 204MB + `RadiumWMPF.bin` 429MB，asar/pak/js 全为 0），没有可读的 JS/CSS；`D:\Programs\WeChat`（注册表 3.9.8.15）是**空目录**。静态逆向 = 反汇编 200MB+ DLL，成本 1–3 天且不确定。

**改用「录帧反推」**（可复用方法）：
1. 用 PID 找窗口（按标题找会漏：微信窗口 title 是 `Weixin`，class `Qt51514QWindowIcon`）；
2. `ffmpeg -f gdigrab -framerate 20 -offset_x/-offset_y/-video_size ... -t 60` 录 60 秒；
3. `select=gt(scene,0.002)` 找动作时段（实测 43.6–50.4s）；
4. 裁卡片区 `crop` + `fps=10,tile=8x4` 拼序列图；再 `scale` 放大看细节。

**量到的参数**：后卡在**左侧**露出（约 -18px/层）、**每层倾斜约 2°**（斜边笔直、无透视）、**前卡顶边水平、无旋转**。
→ 1.0.19：`DECK_STEP_X = 18`（左）、`DECK_REAR_TILT = 2`、去掉 `rotateY/translateZ`（微信无透视变形）；前卡 `matrix(1,0,0,1,0,28)` 保持正立。

**1.0.17（翻动方向 ↔ 倾角方向一致）**

用户澄清：「全部往左滑时，往左边倾出去堆叠；全部往右滑时（默认）往右边倾出」，并确认实现范围是 **B：只有正在翻的那张按方向倾，后卡保持默认右倾**。

- 旧实现是**纯镜像**：向左飞时 `rotate(+6°)`（向**右**倾）——倾角方向与运动方向相反，这就是「左右角度不对」。
- 改为 **倾角跟随运动方向**：`rotateY(leavingDir * -16°)`、`rotate(leavingDir * -6°)`，其中 `leavingDir=+1` 表示**向左**飞。
- 实测关键帧（1.0.17）：
  - 向下/向左：`translate3d(-202px,24px,-150px) rotateY(-16deg) rotate(-6deg) scale(.86)`
  - 向上/向右：`translate3d(+202px,24px,-150px) rotateY(16deg) rotate(6deg) scale(.86)`
  - 两者的**落位**都是默认右倾 `translate3d(12px,0,-26px) rotateY(-2.4deg) rotate(.5deg)`，符合「后卡保持默认」。

**1.0.16（滚轮方向 ↔ 动画方向镜像）**

用户确认的方案是 **B（对称）**：向上滚动时**仍由前卡动**，只是飞出方向取反。

- `rotateDeck` 把 `dir = step >= 0 ? 1 : -1` 记进 `deck.leaving`；`syncDeck` 的离场关键帧用 `leavingDir` 乘到**位移/旋转**上。
- 实测关键帧（右栏）：
  - 向下：`translate3d(-202px, 38px, -150px) rotateY(16deg) rotate(6deg) scale(.86)` → **向左**飞出并缩小；
  - 向上：`translate3d(+202px, 38px, -150px) rotateY(-16deg) rotate(-6deg) scale(.86)` → **向右**，其余完全镜像。
  - 左栏：向下 `translateY(+34%h)`、向上 `translateY(-34%h)`。
- 探针坑：我写的「自动暂停 animate」补丁带「已打过就跳过」判断，而上一轮脚本已把 `Element.prototype.animate` 还原 → 补丁没挂上，误报「动画没跑」。验证 WAAPI 时改为**无条件重装 wrapper**（`window.__pdOrigAnimate = window.__pdOrigAnimate || ...` 后直接赋值）。

**1.0.15（不裁后排 —— 物理模型）**

用户原话（把我上一版规则否掉）：「这是谁定的规则？这是我定的吗？你在物理世界把一张短的卡片放在长的卡片上面，长的卡片会只露出一个条吗？」

- 结论：**后排一律不裁**（`el.style.clipPath = ''`）。短卡压长卡时，长卡在被遮住的部分之外**照常完整存在**；遮挡由 z 序完成。
- 容器高度仍取「该堆叠最高者 + 台阶」（用户 1.0.12 定的规则），正是为了让最长那张的底边落在可见区域内。
- 实测（三张 187/124/84，右栏）：容器恒 **215**（=187+2×14），轮转 4 次所有 cell `clip: none`；短卡（84）在前时，长卡（187）的下半部分**照常可见**（截图 u1-noclip.png）。
- 教训（第二次同类）：**不要替用户发明规则**。用户给物理模型时，照模型实现；把「视觉上好看」当成约束是错的。

**1.0.13–1.0.14（后排只露自己那一条 + 裁切尺寸基准）——已被 1.0.15 推翻**

用户指正：「你没发现卡片被切到后面时被截断了吗？」——指的是**被推到后面的卡被裁掉一大块内容**（前卡矮时，旧规则 `visible = frontBottom - top` 会露出 80+px 的残段，从内容中间切断，看起来就是卡片被切）。

- 后排裁切改为 `visible = min(step + 2, frontBottom - top - 2)`：**只露自己那一条**。
- 因此台阶从 `5px` 提到 **14px**：台阶必须 ≳ 圆角（12px），否则那一条只能穿过圆角切（就是 1.0.5 之前的「脏角」）。左栏仍 24px。
- **1.0.14 的关键 bug**：`clip-path` 百分比按**未缩放**盒子解析，而我用 `getBoundingClientRect()`（含 perspective scale）算 → 后排算出 `clip 204px > ownH 170`，整张卡被裁没。改用 `el.offsetHeight`。
- 实测（1.0.14，三张 124 前 / 220 / 86）：容器 152 = 最大 124 + 2×14；后排 `clip inset … 37/68px`、各露 16px；截图中前卡四角完整、后排是两条带圆角的窄带。

**1.0.12（堆叠高度取该堆叠最高的一张）**

用户要求：「高的卡片在底部时应当显示完整内容，而不是被截断；堆叠卡片的高度取堆叠队列中的最高者（左栏和右栏各自单独算）」。

- `syncDeck` / `refreshDeckHeight` 都改为 `tallest = max(所有 cell 高度)`，容器 = `tallest + (n-1)*step`（左 `step=24`、右 `step=5`，各自独立）。
- 副作用（预期）：矮卡在前时，容器底部会留空白（高度恒定换来不跳动、不裁切）。
- 实测（右栏三张 170/124/86）：容器恒定 **180px**，轮转 124→84→170→124 时 `clippedPx` 恒为 0；最高那张在前时 `frontBottom == containerBottom = 301`。左栏 220/141/84 → 容器 **268px**、`clippedPx 0`。

**1.0.11（卡片底色按侧反转 —— 操作者的原始设计）**

用户原话：「左侧栏的底色是 #F9FAFB，右侧栏的底色是 #FFFFFF，所以左侧栏卡片底色用 #FFFFFF，右侧栏卡片底色用 #F9FAFB，我原本的设计是依赖这个来区分前背景的，不是你所谓的描边。」

- 实现：`[data-panel-dock-left] [data-panel-dock-frame]{background:#fff !important}`、`[data-panel-dock-strip] [data-panel-dock-frame]{background:var(--dsw-specific-sidebar-fill) !important}`（frame 底色是内联样式，必须 `!important`）。
- **撤掉 1.0.10 加上的 1px 描边环**：那是错误机制。`FRAME_STYLE.boxShadow` 回到纯 elevation `0 3px 12px rgba(0,0,0,.16)`，堆叠态前卡 `0 8px 20px`、后卡 `0 2px 8px`。
- 实测：左卡 `rgb(255,255,255)`、右卡 `rgb(249,250,251)`。
- **教训**：视觉问题先问「设计意图用什么机制区分前后景」，不要自己发明（我加的环=错解，浪费了一轮）。

**1.0.8–1.0.10（堆叠态不悬停变透明 / 左侧下滑动画）**
- 右侧堆叠时悬停**不做**透明处理：hover 规则限定 `[data-panel-dock-strip]:not([data-panel-dock-deck])`。
- 左侧轮转改为微信式**竖向**：前卡**下滑 + 缩小**（中点 `translateY(frontTop + 34%h) scale(.9)`），再落回队尾，380ms 三段关键帧；实测离场卡高度 141→137、top 1193→1225→队尾。
- WAAPI 守卫要判 `playState === 'running'` 而不是「动画对象是否存在」——被取消的动画永不清空槽位，导致之后每次轮转都静默跳过动画（实测 `getAnimations()` 里没有 380ms 项）。

**1.0.5–1.0.7（脏角 + 遮罩对齐）**

- **脏角**（用户截图 42×47 的角落糊成一团）：`clip-path` 原先按「固定细条高度」裁（右栏 `DECK_STEP_Y+6=11px`，比卡片圆角 12px 还小），等于**从圆角中间切开**，环线与圆角弧被切断 → 看起来脏。修法：**裁到前卡底边为止**（`inset(0 0 (own - (frontBottom - top)) 0)`），短于该值的后卡完全不裁，顶角与 1px 环保持完整。
- **底边漏 1–2px 后排内容**：整数盒与 perspective 缩放对不齐；裁切减 2px 余量（1.0.7）。
- **遮罩对齐前台卡片**：原先条按**容器**定位（从最深后卡顶边开始），现在按**前卡矩形**（`top/left/width`）；且因前卡在过渡中位置会变（实测条 y=121、前卡落定 131），在 `refreshDeckHeight` 里（rAF / 260ms / ResizeObserver）再对齐一次（1.0.6）。
- 实测：右 `front{1989,131,480}` 与 `bar{1989,131,480}` 完全一致；左 `front{8,1114,264}` = `bar{8,1114,264}`；后卡 `clip: none`（除唯一更高的那张 `inset(0 0 43px)`）。

**1.0.0–1.0.4（左右分离 + 五个真 bug，全部 CDP 实测）**

用户的四步验证法（以后照做）：读 `DevToolsActivePort` → CDP 连 `dsh-app://app/` → `Input.dispatchMouseEvent` 悬停/`mouseWheel` → `Page.captureScreenshot` 裁剪。**动画中途帧**要先把 `document.getAnimations()` 里 `transitionProperty==='transform'` 的项 `pause()` 并 `currentTime=90` 定格，截图再 `play()`——直接截图有 ~150ms 延迟，抓不到 190ms 的过渡。

1. **堆叠条永不出现**（1.0.1）：`data-panel-dock-hidden` 只在「某侧 <2 张」时**设置**，卡片变多后没人清除 → `display:none` 永久生效（实测 rect 0×0）。修：usable 分支里 `bar.removeAttribute('data-panel-dock-hidden')`。
2. **堆叠时箭头仍朝下**（1.0.2）：`@keyframes pdDeckChevron` 每帧写死 `rotate(45deg)`，把 `[deck-on]` 的 `-135deg` 覆盖掉。修：方向改成自定义属性 `--pd-chev`，keyframes 用 `rotate(var(--pd-chev,45deg))`；实测 deck-off `matrix(0.707…)`(向下) / deck-on `matrix(-0.707…)`(向上)。
3. **悬停透明不生效**（1.0.0）：frame 的 `background/border/box-shadow` 是 **内联样式**（`renderPanel` 写入），普通 CSS 规则赢不了。修：hover 规则加 `!important`；实测 `color(srgb .976 .980 .984 / .34)`、`box-shadow:none`、文字不变淡。
4. **左栏细条变成 5px 台阶**（1.0.3）：我把 `DECK_PEEK` 别名成级联的 `DECK_STEP_Y`，左右共用同一个值。修：左栏独立 `DECK_LEFT_PEEK = 24`，clip 与总高按侧取值。
5. **左栏容器高度自反馈塌陷**（1.0.4）：封顶公式用 `innerHeight - box.top`，而左栏**底部对齐**——高度变小 → top 下移 → 可用空间更小（实测 268px 内容塌成 201px 且 `overflow:auto`）。修：只有右侧带子（固定 top）允许封顶。

实测数据：左栏 `translateY 48/24/0`、`clip inset … 24px`、容器 268 = 220+48、`clippedPx 0`；右栏 `perspective 1100px`、后卡 `translateZ(-52px)` 比前卡窄 21px；换卡 90ms 定格 `matrix3d(0.7616,…,0.2297,…)` + `opacity .653`（3D 缩回）；换前台后 `containerH 180 / frontH 170 / clipPx 0`；后排按钮 `pointer-events:none`、前卡 `auto`。

**0.9.1/0.9.2 四条反馈**：
1. **轮转像上下滑**：级联原本 Y 12 / X 4，位移以竖向为主；改成 **X 12 / Y 5**，离场卡改为**水平**滑出（`translate3d(-46%,1%,0) rotate(-4.5deg)`）。结论：级联的「主轴」必须横向，否则连离场动效都会被读成上下。
2. **底卡与侧栏融为一体**：卡片底色 `#f9fafb` 与侧栏白几乎同值，只靠阴影分不开；给所有堆叠卡加 **1px 环** `0 0 0 1px rgba(15,23,42,.10)`（0.9.1 是 .07，实测仍偏淡 → 0.9.2 提到 .10）。
3. **堆叠时箭头方向语义错**：开了堆叠应表示「向上展开」，原来 `rotate(-45deg)` 实际指向右侧；改为 **`rotate(-135deg)`**（朝上）。
4. **悬停半透明范围过大**：原来整张 cell `opacity:.45`，文字一起变淡；改为**只让卡片 surface 变透明**——`[data-panel-dock-cell]:hover > [data-panel-dock-frame]` 设 `background: color-mix(--fill 38%, transparent)` + 去边框去阴影，**内容保持 100% 不透明**，读作玻璃而不是禁用态。

**0.9.0（微信式叠卡 + 两个 bug）**：

调研来源：微信设计团队《制作流畅界面》（wxad.design，讲 WWDC18 的 fluid interfaces：实时连续反馈、弹簧、可打断）+ 微信专利 CN119311351A（「卡片集」堆叠态↔展开态、拖拽删除）。**不需要逆向微信本体**（用户开的 REA 可关）。用户明确：截图里的 "Expand 5" 不学。

- 视觉改为级联：每深一层 **上移 12px、右移 4px、旋转 0.7°、缩小 1.4%**，`transform-origin: 50% 0%`；前卡阴影 `0 8px 20px .16`，后卡 `0 2px 8px .10`（写在 frame 上，退出堆叠时清空）。参考微信堆叠态，但保留我们自己的 24→18px 可点细条。
- 换卡动效：被换下的前卡先 **向左下倾倒**（`translate(-13%,9%) rotate(-4deg) scale(.945)` + 透明度 .55，170ms），随后落到队尾；其余卡用 `cubic-bezier(.2,.9,.25,1)` 240ms 前移。
- **bug 1 修复**：堆叠时只有前卡可交互；后排卡片通过 `[data-panel-dock-rear]` + CSS 关掉全部 `button/a/input/select/textarea/[role=button]/[tabindex]` 的 `pointer-events`（不是 `inert`，因为 `inert` 会让点击穿透到正文、我们的提升处理器就收不到了）。命中测试：前卡按钮 → `tog0`；后排两个按钮 → `frame`（即卡片本体，点击=提升该卡），细条 → `frame`。
- **bug 2 修复**：换前台后加 `requestAnimationFrame` + 260ms 各一次 `refreshDeckHeight`，因为新前卡的高度是在去 `clip-path`、缩放回 1 之前/当帧测的，容器偏矮会把高卡裁一截，等 ResizeObserver 才发现（用户看到「过一会儿才反应过来」）。

**0.8.6（中间更好触发）**：条本体仍是 30px，加一条**只在中间**（左右各留 25%）向下 16px 的**透明**命中区 `[data-panel-dock-deck-bar]::after`；两端命中范围不变。命中测试（3× 镜像页 elementFromPoint）：深度 10px 时整条都命中；深度 34px / 44px 时**只有中间命中**、左右命中卡片。视觉零变化（无背景）。

**安装踩坑（重要）**：`pnpm install` 整棵树失败，因为 `dsh-codex-advisor` 依赖 `https://github.com/.../v0.11.9.tar.gz`（网络不可达时 ECONNRESET，跟本包无关）。绕行：备份 `node_modules/dsh-panel-dock` → `tar -xzf vendor/<ver>.tgz` 覆盖 → 校验 `package.json.version` 与 `client.js` 的 `VERSION`。备份目录 `node_modules/.bak-dsh-panel-dock-0.8.4`。

## 14. 0.8.x（2026-11-25）：底面归 dock 所有（用户定的不变量）

**用户原话**：「我要 USTC 与 Memory 全部向 Codex 看齐，并且……以后各卡片的底色、阴影都统一，不再由各卡片自行其是。」

| 卡片 | 改前 shadow | 改后 |
|---|---|---|
| USTC | `rgba(15,23,42,.06) 0 3px 12px` | `rgba(0,0,0,.16) 0 3px 12px` |
| Memory（dock frame） | `rgba(0,0,0,.04) 0 1px 2px` | 同左 |
| Codex | `rgba(0,0,0,.16) 0 3px 12px` | 不变（基准） |
