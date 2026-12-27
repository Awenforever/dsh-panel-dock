import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GAP, MIN_WIDTH_FLOOR, MAX_COVER_RATIO, MAX_PANEL_WIDTH, DEFAULT_MIN_WIDTH, isVisibleAnchor, railColumn, pagePlan, planBand, sideOf, bandTop, alignUnderPanel } from '../dock-core.js'

const VW = 2560
const anchors = (over) => Object.assign({
  left: 1886, right: 2513, top: 121, handleLeft: 1870, handleRight: 1880,
  railRight: 2540, areaRight: 2560, areaLeft: 0, pageTop: 96, tabsSeen: true, pageRight: null,
}, over)

test('hidden anchors (0x0 splitter) are not anchors', () => {
  assert.equal(isVisibleAnchor({ width: 0, height: 0 }), false)
  assert.equal(isVisibleAnchor({ width: 10, height: 0 }), false)
  assert.equal(isVisibleAnchor({ width: 10, height: 400 }), true)
  assert.equal(isVisibleAnchor(null), false)
})

test('the rail is a column, never a single stray button', () => {
  assert.equal(railColumn([]), null)
  assert.equal(railColumn([{ left: 342, right: 358 }]), null, 'one floating 跳转 button is not the rail')
  const full = Array.from({ length: 45 }, () => ({ left: 2513, right: 2529 }))
  assert.equal(railColumn(full).left, 2513)
  const short = [{ left: 2513, right: 2529 }, { left: 2514, right: 2530 }]
  assert.equal(railColumn(short).left, 2513, 'a short conversation still shares one x')
  // a cluster of four wins over two scattered strays
  const mixed = [{ left: 300, right: 316 }, { left: 340, right: 356 },
    { left: 800, right: 816 }, { left: 800, right: 816 }, { left: 801, right: 817 }, { left: 800, right: 816 }]
  assert.equal(railColumn(mixed).left, 800)
})

test('conversation: the band uses the whitespace left of the rail', () => {
  const plan = planBand(anchors(), 280, { vw: VW, lastWidth: 480 })
  assert.equal(plan.mode, 'inner')
  assert.equal(plan.left, 1886)
  assert.equal(plan.width, 480, 'capped at MAX_PANEL_WIDTH')
})

test('conversation: narrow whitespace falls back to the gutter right of the rail', () => {
  // inner = 2000-1886 = 114 < required; outer = 2554-(2540+6) = 8: neither fits
  const tight = planBand(anchors({ right: 2000, railRight: 2540 }), 280, { vw: VW });
  assert.equal(tight.mode, 'intrude')
  assert.equal(tight.rightEdge, VW - GAP)
  // give the rail room on its right instead
  const outer = planBand(anchors({ right: 2000, railRight: 2100 }), 280, { vw: VW });
  assert.equal(outer.mode, 'outer');
  assert.equal(outer.rightEdge, VW - GAP);
})

test('conversation without a turn rail (轨迹/看板) stays on the right edge', () => {
  const plan = planBand(anchors({ railRight: null }), 280, { vw: VW, lastWidth: 480 })
  assert.equal(plan.mode, 'page')
  assert.equal(plan.top, 121, 'uses the conversation own top, not the window top')
  assert.equal(plan.rightEdge, VW - GAP)
  assert.equal(plan.width, 480)
})

test('no surface at all: main-area page plan below its tabs', () => {
  const bare = { left: null, right: null, top: 0, handleLeft: null, handleRight: null,
    railRight: null, areaRight: null, areaLeft: null, pageTop: 96, tabsSeen: false, pageRight: null }
  const plan = planBand(bare, 280, { vw: VW, lastWidth: 480 })
  assert.equal(plan.mode, 'page')
  assert.equal(plan.top, 96)
  assert.equal(plan.width, 480, 'keeps the familiar width')
})

test('full-width page keeps the familiar width instead of shrinking', () => {
  // Memory: content runs to 2532, so there is no gutter worth using
  const plan = pagePlan({ pageRight: 2532, areaRight: null }, 280, 96, { vw: VW, lastWidth: 480 })
  assert.equal(plan.width, 480)
  assert.equal(plan.rightEdge, VW - GAP)
})

test('a real gutter shrinks the band into it', () => {
  // content ends at 2100: gutter = 2560-2100-12 = 448 -> min(480, 448)
  const plan = pagePlan({ pageRight: 2100, areaRight: null }, 280, 96, { vw: VW, lastWidth: 480 })
  assert.equal(plan.width, 448)
  // a gutter narrower than the card minimum is not usable: keep the familiar width
  const narrow = pagePlan({ pageRight: 2500, areaRight: null }, 280, 96, { vw: VW, lastWidth: 480 })
  assert.equal(narrow.width, 480)
})

test('first frame on a page uses the required width, later frames remember', () => {
  const first = pagePlan({ pageRight: null }, 280, 56, { vw: VW, lastWidth: 0 })
  assert.equal(first.width, 280)
  const later = pagePlan({ pageRight: null }, 280, 56, { vw: VW, lastWidth: 480 })
  assert.equal(later.width, 480)
})

test('a falling-back band sends right-preferring cards to the left stack', () => {
  assert.equal(sideOf('right', undefined, false), 'right')
  assert.equal(sideOf('right', 'left', false), 'left', 'the user choice wins')
  assert.equal(sideOf('right', undefined, true), 'left', 'no band -> left stack')
  assert.equal(sideOf('left', 'right', false), 'right');
})

test('the band starts under the host session panel when their spans meet', () => {
  const panel = { left: 2185, right: 2545, bottom: 295 }
  // overlapping span: band sinks to panel bottom + GAP
  assert.equal(bandTop(121, { left: 2274, right: 2554 }, panel), 295 + GAP)
  // no horizontal overlap: planned top stands
  assert.equal(bandTop(121, { left: 1970, right: 2100 }, panel), 121)
  // panel scrolled below the planned top: keeps the planned top (only ever sinks)
  assert.equal(bandTop(121, { left: 2274, right: 2554 }, { left: 2185, right: 2545, bottom: 90 }), 121)
  // no panel (other views, or the panel is closed): unchanged
  assert.equal(bandTop(121, { left: 2274, right: 2554 }, null), 121)
})

test('a sunk band adopts the session panel horizontal span', () => {
  const aside = { left: 2185, right: 2545, bottom: 423 }
  assert.deepEqual(alignUnderPanel(aside, 280, 2560), { left: 2185, right: 15, width: 360 })
  // a card that needs more than the panel width keeps its requirement (cap 480)
  assert.deepEqual(alignUnderPanel(aside, 400, 2560), { left: 2145, right: 15, width: 400 })
  assert.equal(alignUnderPanel(null, 280, 2560), null)
})

test('bundle metadata names the companion cards and the fallback contract (discovery guard)', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  // DSH Plugin Manager shows meta.title / meta.description from the exported locale JSON; the
  // package description is the fallback when no locale meta exists. Both must name the cards
  // the dock is for, so a user or an agent reading the plugin learns who pairs with it.
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json');
  assert.ok(manifest.files.includes('locale/*.json'), 'locale files must ship in the package');
  for (const name of ['dsh-ustc-quota', 'dsh-loci', 'dsh-codex-advisor']) {
    assert.ok(manifest.description.includes(name), 'package description must name ' + name);
  }
  for (const file of ['en', 'zh']) {
    const meta = JSON.parse(readFileSync(new URL('../locale/' + file + '.json', import.meta.url), 'utf8')).meta;
    assert.ok(meta.title && meta.title.length > 0, file + ' meta.title missing');
    assert.ok(meta.description && meta.description.length > 20, file + ' meta.description missing');
    for (const name of ['dsh-ustc-quota', 'dsh-loci', 'dsh-codex-advisor']) {
      assert.ok(meta.description.includes(name), file + ' meta.description must name ' + name);
    }
  }
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /## Pairs with/);
  assert.match(readme, /Agent note/);
  assert.match(readme, /Fallback and discovery contract/);
  assert.match(readme, /click the card's top-left logo to install/);
  assert.match(readme, /close \(`×`\) button/);
  assert.match(readme, /Closing the hint remembers the card plugin's own version string/);
  assert.match(readme, /Updates \(native DSH path\)/);
  assert.match(readme, /dsh-panel-dock/);
});

test('constants in client.js match this model (drift guard)', () => {
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const num = (name) => {
    const m = src.match(new RegExp('const ' + name + ' = (\\d+(?:\\.\\d+)?)'));
    assert.ok(m, name + ' missing from client.js');
    return Number(m[1]);
  };
  assert.equal(num('GAP'), GAP);
  assert.equal(num('MIN_WIDTH_FLOOR'), MIN_WIDTH_FLOOR);
  assert.equal(num('MAX_COVER_RATIO'), MAX_COVER_RATIO);
  assert.equal(num('MAX_PANEL_WIDTH'), MAX_PANEL_WIDTH);
  assert.equal(num('DEFAULT_MIN_WIDTH'), DEFAULT_MIN_WIDTH);
  // The drift guard only needs the version to be a real semver string; pinning it to 0.7
  // made every release red for no reason.
  const version = (src.match(/const VERSION = '([^']+)'/) || [])[1] || '';
  assert.match(version, /^\d+\.\d+\.\d+$/);
  // R2: the manifest and the runtime must never disagree -- a release that bumps only one
  // of them ships a version the UI cannot report (1.0.27 vs 1.0.39 happened once).
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(version, manifest.version, 'client.js VERSION and package.json version must match');
  // The deck and the frame are part of the current contract; both must still be wired.
  // The sidebar stack's step is DECK_LEFT_PEEK (aliased to DECK_PEEK); 24 is the value the
  // "24px tabs" layout was accepted with.
  assert.match(src, /const DECK_LEFT_PEEK = 24/);
  assert.match(src, /'data-panel-dock-frame'/);
  assert.match(src, /data-session-panel/);
  assert.match(src, /data-panel-dock-sunk/);
  assert.match(src, /data-panel-dock-hidden/);
  assert.match(src, /__dshPanelDockGen/);
  assert.match(src, /watchAnchorNodes/);
  assert.match(src, /dsh-panel-dock-ready/);
  assert.match(src, /position-anchor:--pd-session-panel/);
  assert.match(src, /anchor\(--pd-session-panel bottom\)/);
  assert.match(src, /panel-feature\]:has\(\[data-session-panel\]\) \[data-panel-dock-strip\]/);
  assert.match(src, /hostPanelOn/);
  assert.match(src, /pdPanelAnchorIn/);
  assert.match(src, /pdPanelAnchorOut/);
  assert.match(src, /shownGeo/);
  assert.match(src, /visibility:hidden !important;pointer-events:none !important;/);
  assert.match(src, /margin-right:calc\(-1 \* var\(--panel-edge,8px\)\)/);
  assert.match(src, /data-session-panel-motion/);
  assert.match(src, /dsw-elevation-panel/);
  assert.match(src, /bandPortalNode/);
  assert.match(src, /data-panel-dock-portal/);
  assert.match(src, /data-rightbar-col/);
  assert.match(src, /zIndex: portalHost \? 'auto' : 10000/);
  assert.match(src, /const STICKY_PLAN_MS = 2500/);
});

test('style B: dock cards as a host session-panel section, with an A/B switch (1.1.0 guard)', () => {
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  // The one section B registers into the host's session panel list slot.
  assert.match(src, /conversation\.session\.panel\.section/);
  assert.match(src, /id: 'panel-dock', order: 50, label: \(\) => T\('sectionTitle'\)/);
  assert.match(src, /'data-panel-dock-b'/);
  assert.match(src, /tray\.bSlot/);
  // Style preference lives under its own key, never inside the sides payload older readers parse.
  assert.match(src, /const STYLE_KEY = 'dsh\.panel-dock\.style\.v1'/);
  assert.match(src, /localStorage\.setItem\(STYLE_KEY, pref\)/);
  // API: style(), styleSupported(), setStyle(), toggleStyle() and effective in panel().
  assert.match(src, /style: \(\) => effectiveStyle\(\)/);
  assert.match(src, /styleSupported: \(\) => styleAvailable\(\)/);
  assert.match(src, /setStyle,\n?\s*toggleStyle,/);
  assert.match(src, /effectiveStyle\(\) === 'b'\) return 'right'/);
  // The settings page is the switch's UI; inject is what proves B is supported on this host.
  assert.match(src, /name: 'settings\.section', id: 'panel-dock', order: 45/);
  assert.match(src, /data-panel-dock-style-option/);
  assert.match(src, /tray\.sectionReady = true/);
  // B must never fake the band: the band is not rendered in panel mode, the section is.
  assert.match(src, /const inBand = !panelMode && plan\.mode !== 'fallback' && right\.length > 0/);
  assert.match(src, /if \(panelMode\) for \(const id of wantRight\) resetDeckCell\(tray\.cells\.get\(id\)\)/);
  assert.match(src, /function resetDeckCell\(el\)/);
  assert.doesNotMatch(src, /syncDeck\(bEl/);
  // 1.2.0: the quick style-switch tab is a React child of the lowest right-side card's frame,
  // hidden below its bottom edge and slid up (bottom flush) on hover/focus.
  assert.match(src, /data-panel-dock-style-toggle/);
  assert.match(src, /function styleToggleButton\(direction\)/);
  assert.match(src, /function renderPanel\(panel, styleToggle\)/);
  assert.match(src, /styleToggle \? styleToggleButton\(styleToggle\) : null/);
  assert.match(src, /const toggleFor = \(panel\) => \{/);
  assert.match(src, /if \(panelMode\) return 'down'/);
  assert.match(src, /return inBand \? 'up' : null/);
  assert.match(src, /renderPanel\(panel, toggleFor\(panel\)\)/);
  assert.match(src, /btnToPanel: '收进会话面板', btnToBand: '放回右侧悬浮栏'/);
  assert.match(src, /btnToPanel: 'Move into the session panel', btnToBand: 'Move back to the floating rail'/);
  // 1.3.0 settings page: plain-language style cards with wireframe previews, degraded-state
  // banner only when saved B cannot run, a universal Card placement list with per-card
  // left/right controls, restore-default link, and host-locale zh/en copy with no language picker.
  assert.match(src, /function DockSettings\(\) \{\r?\n\s+const listed = useRegistry\(\)/);
  assert.match(src, /const degraded = pref === 'b' && !avail/);
  assert.match(src, /settingsLead: '决定右侧卡片住在哪里；左侧卡片和每张卡的左右偏好独立。'/);
  assert.match(src, /settingsLead: 'Choose where right-side cards live\. Left-side cards and each card/);
  assert.match(src, /dockStyleLabel: '停靠方式'/);
  assert.match(src, /modeA: '右侧悬浮栏', modeATag: '样式 A'/);
  assert.match(src, /modeB: '收进会话面板', modeBTag: '样式 B'/);
  assert.match(src, /degradedB: '已保存「收进会话面板」，但当前宿主不支持会话面板，暂按「右侧悬浮栏」显示；你的偏好已保留。'/);
  assert.match(src, /modeA: 'Floating rail', modeATag: 'Style A'/);
  assert.match(src, /modeB: 'Inside the session panel', modeBTag: 'Style B'/);
  assert.match(src, /cardsLabel: '卡片位置', cardsCount: '右侧 \{right\} · 左侧 \{left\}'/);
  assert.match(src, /cardsLabel: 'Card placement', cardsCount: '\{right\} right · \{left\} left'/);
  assert.match(src, /cardOnLeft: '左侧边栏'/);
  assert.match(src, /cardInRailA: '右侧悬浮栏'/);
  assert.match(src, /cardInPanelB: '会话面板 ·「插件」分区'/);
  assert.match(src, /cardsNoteB: '右侧卡片会随宿主会话面板一起显示或隐藏；关闭面板时仍可在这里调整位置。'/);
  assert.match(src, /restoreDefaults: '恢复默认布局'/);
  assert.match(src, /previewChat: '对话', previewEnv: '环境', previewPlugins: '插件'/);
  assert.match(src, /previewChat: 'Chat', previewEnv: 'Environment', previewPlugins: 'Plugins'/);
  assert.match(src, /quickSwitchHint: '快捷切换：鼠标停在最低的右侧卡片上，底部会出现向上\/向下箭头。'/);
  assert.match(src, /'data-panel-dock-settings': ''/);
  assert.match(src, /role: 'radiogroup', 'aria-label': T\('dockStyleLabel'\)/);
  assert.match(src, /gridTemplateColumns: 'repeat\(auto-fit,minmax\(220px,1fr\)\)'/);
  assert.match(src, /'data-panel-dock-preview': 'a'/);
  assert.match(src, /'data-panel-dock-preview': 'b'/);
  assert.match(src, /role: 'status', 'data-panel-dock-degraded': ''/);
  assert.match(src, /T\('degradedB'\)/);
  assert.match(src, /degradedBanner/);
  assert.match(src, /listed\.map\(\(p, i\) => h\('div', \{/);
  assert.match(src, /'data-panel-dock-card-row': p\.id/);
  assert.match(src, /'data-panel-dock-card-side': value/);
  assert.match(src, /onClick: \(\) => \{ if \(!active\) setSide\(p\.id, value\) \}/);
  assert.match(src, /T\('cardsCount'\)\.replace\('\{right\}', String\(rightCount\)\)\.replace\('\{left\}', String\(leftCount\)\)/);
  assert.match(src, /current === 'b' && rightCount > 0/);
  assert.match(src, /T\('cardsNoteB'\)/);
  assert.match(src, /'data-panel-dock-restore-defaults': '', onClick: \(\) => resetLayoutDefaults\(\)/);
  assert.match(src, /function resetLayoutDefaults\(\) \{\r?\n\s+writeSides\(\{\}\)\r?\n\s+try \{ window\.localStorage\.removeItem\(STYLE_KEY\) \} catch \{\}\r?\n\s+emit\(\)/);
  assert.match(src, /maxWidth: 720/);
  assert.doesNotMatch(src, /data-panel-dock-style-current/);
  assert.doesNotMatch(src, /T\('currentMode'\)/);
  assert.doesNotMatch(src, /settingsIntro/);
  // No language picker / language persistence of our own: only the host-bound zh/en dictionaries.
  assert.match(src, /ctx\.locale\.register\(NS, \{ zh, en \}\)/);
  assert.doesNotMatch(src, /localStorage\.(getItem|setItem)\([^)]*(lang|locale)/i);
  assert.doesNotMatch(src, /ensureStyleToggle|styleToggleOf/);
  assert.match(src, /\[data-panel-dock-frame\] > \[data-panel-dock-style-toggle\]\{position:absolute;left:50%;bottom:0;/);
  // 1.2.2: the resting tab stays inside the card's bottom seat and is clipped in place
  // (clip-path), never translated below the frame (that protruding box caused a spurious
  // vertical scrollbar in the host's scrollable session panel when the dock was last).
  assert.doesNotMatch(src, /cursor:pointer;transform:translate\(-50%,100%\)/);
  assert.doesNotMatch(src, /\{transform:translate\(-50%,0\);opacity:1;pointer-events:auto;\}/);
  assert.match(src, /transform:translate\(-50%,0\);clip-path:inset\(100% 0 0 0\);opacity:0;pointer-events:none;/);
  assert.match(src, /transition:clip-path 160ms cubic-bezier\(\.4,0,\.2,1\),opacity 120ms ease/);
  assert.match(src, /\[data-panel-dock-frame\]:hover > \[data-panel-dock-style-toggle\],\[data-panel-dock-frame\]:focus-within > \[data-panel-dock-style-toggle\]/);
  assert.match(src, /\{transform:translate\(-50%,0\);clip-path:inset\(-8px 0 0 0\);opacity:1;pointer-events:auto;\}/);
  assert.match(src, /@media \(hover: none\)\{\[data-panel-dock-frame\] > \[data-panel-dock-style-toggle\]\{transform:translate\(-50%,0\);clip-path:inset\(-8px 0 0 0\);opacity:1;pointer-events:auto;\}\}/);
  assert.match(src, /1\.2\.0-1\.2\.1 translated the hidden tab below the card bottom/);
  assert.match(src, /\[data-panel-dock-strip\]\[data-panel-dock-deck\] \[data-panel-dock-style-toggle\]\{display:none\}/);
  // 1.2.1: no reserved blank band; the tab overlays the card bottom directly; B title is 插件/Plugins;
  // adjacent B rows use a quieter centered short gradient-faded line (not the host's full-width
  // inter-section hairline).
  assert.doesNotMatch(src, /padding-bottom:25px/);
  assert.doesNotMatch(src, /:has\(> \[data-panel-dock-style-toggle\]\)\{padding-bottom/);
  assert.match(src, /sectionTitle: '插件', settingsTitle: '面板停靠'/);
  assert.match(src, /sectionTitle: 'Plugins', settingsTitle: 'Panel dock'/);
  assert.match(src, /\[data-panel-dock-b\] \[data-panel-dock-cell\] \+ \[data-panel-dock-cell\]::before\{content:"";display:block;width:56%;height:1px;margin:1px auto 3px;background:linear-gradient\(90deg,transparent 0%,var\(--dsw-alias-border-l2,rgba\(15,23,42,\.12\)\) 22%,var\(--dsw-alias-border-l2,rgba\(15,23,42,\.12\)\) 78%,transparent 100%\);pointer-events:none;\}/);
  assert.doesNotMatch(src, /\[data-panel-dock-cell\] \+ \[data-panel-dock-cell\]\{border-top:0\.5px/);
  assert.match(src, /deliberately overlays/);
  assert.match(src, /\[data-panel-dock-frame\] > \*:not\(\[data-panel-dock-style-toggle\]\)\{padding:0 !important;/);
  // 1.2.0 B redesign: frames become flat host-native panel rows (transparent, 6px inset,
  // radius-sm, hover wash) instead of boxed cards.
  assert.match(src, /\[data-panel-dock-b\] \[data-panel-dock-frame\]\{background:transparent !important;border:0 !important;border-radius:var\(--dsw-radius-sm,8px\) !important;box-shadow:none !important;padding:7px 6px !important;/);
  assert.match(src, /\[data-panel-dock-b\] \[data-panel-dock-frame\]:hover\{background:var\(--dsw-alias-interactive-bg-hover,/);
  assert.doesNotMatch(src, /\[data-panel-dock-b\] \[data-panel-dock-frame\]\[data-pd-dark\]\{background:#2e3135/);
  // README documents both styles for card authors and users.
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /## Dock styles/);
  const handoff = readFileSync(new URL('../HANDOFF.md', import.meta.url), 'utf8');
  assert.match(handoff, /1\.2\.0/);
});

test('1.4.0: moving a card right while the session panel is closed flags the session-panel toggle until it opens', () => {
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.match(src, /const VERSION = '1\.7\.0'/);
  assert.match(src, /function showPanelHint\(\)[\s\S]*?setAttribute\('data-pd-panel-hint', ''\)/);
  assert.match(src, /function clearPanelHint\(\)[\s\S]*?removeAttribute\('data-pd-panel-hint'\)/);
  assert.match(src, /if \(next === 'right' && previous !== 'right' && !hostPanelOn\(\)\) showPanelHint\(\)/);
  assert.match(src, /html\[data-pd-panel-hint\] \[data-session-panel-toggle\]::after\{content:"";position:absolute;top:2px;right:2px;width:9px;height:9px;border-radius:50%;/);
  assert.match(src, /background:#ff9500/);
  assert.match(src, /panelHintPoll = setInterval\(\(\) => \{ try \{ if \(hostPanelOn\(\)\) clearPanelHint\(\) \} catch \{\} \}, 180\)/);
  assert.match(src, /resetLayoutDefaults\(\)[\s\S]*?clearPanelHint\(\)/);
  assert.match(src, /\[data-panel-dock-frame\] :is\(\[data-ustc-position-toggle\],\[data-loci-position-toggle\],\[data-codex-advisor-position-toggle\]\)\{position:relative;z-index:410\}/);
});

test('1.5.0: dock controls and the host session-panel toggle use rounded, cursor-clear hover cards', () => {
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.match(src, /function installDockTips\(\)/);
  assert.match(src, /borderRadius: '?12px'?/);
  assert.match(src, /data-pd-dock-tip/);
  assert.match(src, /html\[data-pd-hide-host-tip\] \[role="tooltip"\]:not\(\[data-pd-dock-tip\]\)\{display:none !important;\}/);
  assert.match(src, /let left = toLeft \? box\.left - gap - w : box\.right \+ gap/);
  assert.doesNotMatch(src, /bar\.setAttribute\('title', '堆叠 \/ 并列'\)/, 'deck bar no longer relies on a native title tooltip');
  assert.match(src, /deckTip: '堆叠 \/ 并列', panelShow: '显示会话面板', panelHide: '隐藏会话面板'/);
  assert.match(src, /ctx\.effect\(\(\) => installDockTips\(\), 'dsh-panel-dock: dock hover cards'\)/);
});

test('1.5.1 (R15): deck bar shares the front card stacking context so card controls stay above it', () => {
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  // The bar lookup accepts the nested location (container.__pdDeckBar) once re-parented.
  assert.match(src, /function deckBarOf\(container\)[\s\S]*?const bar = container\.__pdDeckBar[\s\S]*?container\.contains\(bar\)/);
  // Cell reordering only uses a direct-child anchor; a nested bar must never reach insertBefore.
  assert.match(src, /function deckBarAnchor\(container\) \{[\s\S]*?bar\.parentNode === container \? bar : null/);
  assert.doesNotMatch(src, /insertBefore\(el, at \|\| deckBarOf\(/);
  assert.match(src, /insertBefore\(el, at \|\| deckBarAnchor\(stack\) \|\| null\)/);
  assert.match(src, /insertBefore\(el, at \|\| deckBarAnchor\(bandEl\) \|\| null\)/);
  assert.match(src, /insertBefore\(el, at \|\| deckBarAnchor\(bEl\) \|\| null\)/);
  // Deck-on: bar moves into the front cell (same stacking context as z-index 410 controls).
  assert.match(src, /if \(bar\.parentNode !== frontCell\) frontCell\.appendChild\(bar\)/);
  // Alignment measures against the front cell rectangle while nested.
  assert.match(src, /if \(bar\.parentNode !== container\) \{[\s\S]*?bar\.style\.width = ''[\s\S]*?return[\s\S]*?\}/);
  // A bar that travelled inside a cell to another stack is reclaimed by its owning container.
  assert.match(src, /const owned = container\.__pdDeckBar[\s\S]*?container\.appendChild\(owned\)/);
  // Leaving deck returns the bar to the container so it overlays the stack as before.
  assert.match(src, /if \(!usable\) \{[\s\S]*?if \(bar\.parentNode !== container\) container\.appendChild\(bar\)/);
  // The controls' rule stays at z-index 410 above the bar's 400 in the shared context.
  assert.match(src, /\[data-panel-dock-deck-bar\]\{--pd-chev:45deg;position:absolute;left:0;right:0;top:0;height:10px;',[\s\S]*?'z-index:400;/);
  assert.match(src, /\[data-panel-dock-frame\] :is\(\[data-ustc-position-toggle\],\[data-loci-position-toggle\],\[data-codex-advisor-position-toggle\]\)\{position:relative;z-index:410\}/);
});

test('1.6.0: the dock claims its own full-width footer lane regardless of third-party footer actions', () => {
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.match(src, /function releaseFooterHost\(\) \{[\s\S]*?el\.removeAttribute\('data-panel-dock-footer-host'\)/);
  assert.match(src, /function syncFooterHost\(active\) \{/);
  // Structural adoption: climb display:contents slot shells to the first laid-out ancestor
  // and only adopt a flex row; never match a plugin id, class or attribute.
  assert.match(src, /cs\.display === 'contents'\) \{ node = parent; continue \}/);
  assert.match(src, /\(cs\.display === 'flex' \|\| cs\.display === 'inline-flex'\) && cs\.flexDirection\.indexOf\('row'\) === 0\) row = parent/);
  assert.match(src, /\[\['flex-wrap', 'wrap'\], \['row-gap', '4px'\]\]/);
  assert.match(src, /row\.style\.setProperty\(key, value, 'important'\)/);
  assert.match(src, /row\.setAttribute\('data-panel-dock-footer-host', ''\)/);
  // Restores the host's previous inline declarations when the dock leaves the row.
  assert.match(src, /if \(prev\.value\) el\.style\.setProperty\(key, prev\.value, prev\.priority\)\s*\n\s*else el\.style\.removeProperty\(key\)/);
  // Claim only while the left stack is mounted; release when it is removed.
  assert.match(src, /syncFooterHost\(Boolean\(wantLeft\.length && tray\.leftStack && tray\.leftStack\.parentNode\)\)/);
  assert.match(src, /if \(tray\.leftSlot === ref\.current\) tray\.leftSlot = null\s*\n\s*releaseFooterHost\(\)/);
  assert.match(src, /tray\.leftStack = null\s*\n\s*releaseFooterHost\(\)/);
  // Stylesheet guard: under the adopted row the stack always owns a full line, even if a
  // co-tenant writes inline flex rules or generic `> * { flex… !important }` declarations.
  assert.match(src, /\[data-panel-dock-footer-host\] \[data-panel-dock-left\]\{flex:0 0 100% !important;width:100% !important;max-width:100% !important;min-width:0 !important;\}/);
  // syncDeck must restore (not clear) the stack's full-width flex when leaving deck mode.
  assert.match(src, /if \(container\.hasAttribute\('data-panel-dock-left'\)\) container\.style\.setProperty\('flex', '0 0 100%', 'important'\)\s*\n\s*else container\.style\.flex = ''/);
  // Inline-!important claim on the stack itself: beats any co-tenant stylesheet !important.
  assert.match(src, /for \(const \[key, value\] of \[\['flex', '0 0 100%'\], \['width', '100%'\], \['max-width', '100%'\], \['min-width', '0'\]\]\) el\.style\.setProperty\(key, value, 'important'\)/);
  // No special-casing of any particular third-party plugin.
  assert.doesNotMatch(src, /wtg9ga_|dsh-mobile|dsh-mobile-control/);
});

test('1.7.0: manifest accepts DSH 0.4.x (including 0.4.0-rc.1) while keeping 0.3.x support, without using surfaces removed in 0.4', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  assert.equal(pkg.version, '1.7.0');
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-rc.1 <0.5.0-0');
  assert.match(src, /const VERSION = '1\.7\.0'/);
  // The plugin's only Cordis surface is slots + locale plus ctx.effect; the Host half is empty.
  // 0.4's Cordis migrations (ctx.on boolean shorthand, associated '.' keys, std:timer, agent
  // creation, PTC, workflow/Ralph) do not touch any of it.
  assert.match(src, /return \{ inject: \['slots', 'locale'\], apply \}/);
  assert.doesNotMatch(src, /ctx\.on\(|ctx\.once\(|ctx\.timer\b|ctx\.std\.timer|ctx\.agentLoop\.create\(/);
  assert.doesNotMatch(src, /\binject\s*:\s*\[[^\]]*['"](?:timer|remote\.|connection\.authentication|uiSession\.)/);
  const host = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(host, /export function apply\(\) \{\}/);
  assert.doesNotMatch(host, /inject\s*:/);
  // 0.4.0-rc.1 cold session open surfaced "ResizeObserver loop completed with undelivered
  // notifications": syncLeftStackScroll wrote its observed stack unconditionally and ran
  // inside the stack's own RO delivery. It now writes only real changes and is deferred to rAF.
  assert.match(src, /if \(el\.style\.maxHeight !== nextMaxHeight\) el\.style\.maxHeight = nextMaxHeight/);
  assert.match(src, /if \(el\.style\.overflowY !== nextOverflow\) el\.style\.overflowY = nextOverflow/);
  assert.match(src, /if \(el\.style\.scrollbarWidth !== nextScrollbar\) el\.style\.scrollbarWidth = nextScrollbar/);
  assert.match(src, /if \(!raf\) raf = requestAnimationFrame\(\(\) => \{ raf = 0; syncLeftStackScroll\(\) \}\)/);
  assert.match(src, /return \(\) => \{ observer\.disconnect\(\); if \(raf\) cancelAnimationFrame\(raf\); measureStack\.current = null \}/);
  // 0.4.0-rc.1 RO loop: host panel keeps the layout-property animation; on 0.4+ the band runs no
  // animation during enter/exit; older hosts keep the original synced band animation.
  assert.match(src, /const host04 = Boolean\(m && \(Number\(m\[1\]\) > 0 \|\| Number\(m\[2\]\) >= 4\)\)/);
  assert.match(src, /if \(host04\) root\.setAttribute\('data-pd-host04', ''\)\s*\n\s*else root\.removeAttribute\('data-pd-host04'\)/);
  assert.match(src, /'html\[data-pd-panel-feature\] \[data-session-panel\]\[data-session-panel-motion="enter"\],',\s*\n\s*'html\[data-pd-panel-feature\]:has\(\[data-session-panel\]\[data-session-panel-motion="enter"\]\) \[data-panel-dock-strip\]\{animation:pdPanelAnchorIn 160ms cubic-bezier\(\.4,0,\.2,1\) !important\}'/);
  assert.match(src, /'html\[data-pd-panel-feature\] \[data-session-panel\]\[data-session-panel-motion="exit"\],',\s*\n\s*'html\[data-pd-panel-feature\]:has\(\[data-session-panel\]\[data-session-panel-motion="exit"\]\) \[data-panel-dock-strip\]\{animation:pdPanelAnchorOut 160ms cubic-bezier\(\.4,0,\.2,1\) forwards !important\}'/);
  assert.match(src, /'html:has\(\[data-session-panel\]\[data-session-panel-motion="enter"\]\) \[data-panel-dock-strip\]\{animation:pdPanelEnter 160ms cubic-bezier\(\.4,0,\.2,1\);\}'/);
  assert.match(src, /'html\[data-pd-host04\]:has\(\[data-session-panel\]\[data-session-panel-motion\]\) \[data-panel-dock-strip\]\{animation:none !important\}'/);
  // The 0.4+ suppression is the last rule so it beats the !important band animation rules.
  const cssRuleOrder = src.indexOf("'html:has([data-session-panel][data-session-panel-motion=\"enter\"]) [data-panel-dock-strip]{animation:pdPanelEnter");
  const suppressOrder = src.indexOf("'html[data-pd-host04]:has([data-session-panel][data-session-panel-motion]) [data-panel-dock-strip]{animation:none !important}'");
  assert.ok(cssRuleOrder > 0 && suppressOrder > cssRuleOrder);
  assert.doesNotMatch(src, /@keyframes pdPanelMirror/);
});
