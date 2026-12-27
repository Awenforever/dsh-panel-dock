window.__ModuleLoader__.load({
  id: 'dsh-panel-dock',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    // Portals are how a card survives being moved between the sidebar and the band.
    // The loader exposes react-dom (dshmarket relies on it); if a host ever does not,
    // the dock falls back to the plain two-host rendering instead of failing.
    const createPortal = (() => {
      try {
        const dom = require('react-dom')
        return dom && typeof dom.createPortal === 'function' ? dom.createPortal : null
      } catch { return null }
    })()

    // dsh-panel-dock is a slot negotiation layer, not a UI of its own: plugins
    // register a card here and the dock decides where it renders. It never adds a
    // navigation entry, a button or a dialog -- the only affordances belong to the
    // cards themselves.
    const VERSION = '1.7.0'
    const NS = 'panel-dock'
    const STORE_KEY = 'dsh.panel-dock.v1'
    // Dock style (A = side band, B = a section inside the host session panel). Stored beside
    // the side preferences but under its own key, so a 1.0.x reader of STORE_KEY never trips.
    const STYLE_KEY = 'dsh.panel-dock.style.v1'
    const GAP = 6
    const STACK_GAP = GAP
    // Cards own their shadow, and a scroll container clips at its padding box. So the
    // band only becomes a scroll container when the cards no longer fit the column,
    // and then it grows by the shadow's reach and pads the same amount back.
    const SHADOW_GUTTER = 16
    // Chromium 125+ (DSH Desktop 0.3.0 runs Chromium 152) can anchor an element to
    // another element's live box. The sunk band uses it so it follows the host session
    // panel through CSS layout animations (right sidebar open/close, width clamp changes,
    // the panel's own enter/exit slide) in the same paint, instead of waiting for a JS
    // measurement plus a React render, which visibly lagged behind the native panel.
    const ANCHOR_OK = (() => {
      try {
        return typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
          && CSS.supports('position-anchor', '--pd-session-panel')
          && CSS.supports('top', 'anchor(--pd-session-panel bottom)')
          && CSS.supports('width', 'max(anchor-size(--pd-session-panel width), 0px)')
          && CSS.supports('selector(:has(*))')
      } catch { return false }
    })()

    // True while the host's session panel is in the DOM. In anchor mode the CSS keys
    // geometry and surface on this (`:has()`), not on React state: on the frame the panel
    // re-enters, the previous render's anchors still say "no panel" (sunk=false) for a
    // frame or two, and the band used to flash at its standalone position over the panel.
    function hostPanelOn() {
      try { return typeof document !== 'undefined' && Boolean(document.querySelector('[data-session-panel]')) } catch { return false }
    }
    // The panel declares the width below which its own content is no longer useful
    // (`minWidth` in define()). The dock never renders it narrower than that, and when
    // the whitespace is short it takes exactly the missing pixels out of the transcript.
    // 280 is the default because it is measured, not guessed: at 280 both shipped cards
    // render every value in full, while at 264 the quota card already cuts its 24h column
    // to "35.2/1..." and at 200 it cuts 19 elements.
    const DEFAULT_MIN_WIDTH = 280
    // Nothing is drawn narrower than this, whatever a panel declares.
    const MIN_WIDTH_FLOOR = 120
    // A card wider than this stops reading as a card; the band may be wider than the
    // card and the surplus stays with the conversation.
    const MAX_PANEL_WIDTH = 480
    // A card may eat into the conversation, but not more than half of it: past that the
    // card belongs in the sidebar stack instead of on top of the text.
    const MAX_COVER_RATIO = 0.5
    // A conversation switch tears the transcript down and rebuilds it, so for a few frames
    // the turn rail has no marks at all. Remembering where it was keeps the band's width
    // stable across that gap instead of letting inner mode collapse to intrude.
    const RAIL_MEMORY_MS = 1500
    let railMemory = null
    // The band must not clip: any scroll container turns its children's box-shadow into
    // a hard-edged rectangle. Cards own their shadow, and it has to fall naturally the
    // way it does in the sidebar.

    const zh = { bandUnavailable: '此页无对话区',
      empty: '暂无面板', toLeft: '移到左侧', toRight: '移到右侧', cardCrashed: '渲染失败（已隔离）',
      sectionTitle: '插件', settingsTitle: '面板停靠',
      settingsLead: '决定右侧卡片住在哪里；左侧卡片和每张卡的左右偏好独立。',
      dockStyleLabel: '停靠方式',
      modeA: '右侧悬浮栏', modeATag: '样式 A',
      modeADesc: '卡片浮在对话右边，始终可见；打开宿主会话面板时自动让到面板下方。',
      modeB: '收进会话面板', modeBTag: '样式 B',
      modeBDesc: '卡片作为「插件」分区并入右侧会话面板，跟随面板一起显示或隐藏。',
      modeBUnsupported: '当前宿主没有可用的会话面板，暂时无法收进会话面板。',
      degradedB: '已保存「收进会话面板」，但当前宿主不支持会话面板，暂按「右侧悬浮栏」显示；你的偏好已保留。',
      quickSwitchHint: '快捷切换：鼠标停在最低的右侧卡片上，底部会出现向上/向下箭头。',
      previewChat: '对话', previewEnv: '环境', previewPlugins: '插件',
      cardsLabel: '卡片位置', cardsCount: '右侧 {right} · 左侧 {left}', cardsEmpty: '还没有已注册的面板卡片。',
      cardOnLeft: '左侧边栏',
      cardInRailA: '右侧悬浮栏',
      cardInPanelB: '会话面板 ·「插件」分区',
      cardsNoteB: '右侧卡片会随宿主会话面板一起显示或隐藏；关闭面板时仍可在这里调整位置。',
      sideLeftChoice: '左侧', sideRightChoice: '右侧',
      restoreDefaults: '恢复默认布局',
      toBand: '切回右侧悬浮栏（A）',
      btnToPanel: '收进会话面板', btnToBand: '放回右侧悬浮栏',
      deckTip: '堆叠 / 并列', panelShow: '显示会话面板', panelHide: '隐藏会话面板',
    }
    const en = { bandUnavailable: 'No conversation on this page',
      empty: 'No panels yet', toLeft: 'Move to the left panel', toRight: 'Move to the right panel',
      cardCrashed: 'failed to render (isolated)',
      sectionTitle: 'Plugins', settingsTitle: 'Panel dock',
      settingsLead: 'Choose where right-side cards live. Left-side cards and each card\u2019s left/right preference stay independent.',
      dockStyleLabel: 'Dock style',
      modeA: 'Floating rail', modeATag: 'Style A',
      modeADesc: 'Cards float to the right of the conversation and stay visible; when the host session panel opens, they move under it automatically.',
      modeB: 'Inside the session panel', modeBTag: 'Style B',
      modeBDesc: 'Cards join the session panel\u2019s Plugins section on the right and show or hide with the panel.',
      modeBUnsupported: 'This host has no usable session panel, so cards cannot move inside it right now.',
      degradedB: '\u201cInside the session panel\u201d is saved, but this host has no session panel. Showing cards on the floating rail for now; your preference is kept.',
      quickSwitchHint: 'Quick switch: hover the lowest right-side card to reveal an up/down arrow at its bottom edge.',
      previewChat: 'Chat', previewEnv: 'Environment', previewPlugins: 'Plugins',
      cardsLabel: 'Card placement', cardsCount: '{right} right · {left} left', cardsEmpty: 'No panel cards are registered yet.',
      cardOnLeft: 'Left sidebar',
      cardInRailA: 'Floating rail',
      cardInPanelB: 'Session panel \u00b7 Plugins section',
      cardsNoteB: 'Right-side cards show or hide with the host session panel; you can still move them here while the panel is closed.',
      sideLeftChoice: 'Left', sideRightChoice: 'Right',
      restoreDefaults: 'Restore default layout',
      toBand: 'Switch back to floating rail (A)',
      btnToPanel: 'Move into the session panel', btnToBand: 'Move back to the floating rail',
      deckTip: 'Stack / side by side', panelShow: 'Show session panel', panelHide: 'Hide session panel',
    }
    let T = (key) => key

    // The registry lives on the window, not in this module's closure: a hot reload of
    // the dock creates a fresh closure while the panels keep their existing
    // registrations -- wiping them would silently empty both docks.
    const registry = (() => {
      const existing = typeof window === 'undefined' ? null : window.__dshPanelDockRegistry
      const map = existing instanceof Map ? existing : new Map()
      if (typeof window !== 'undefined') window.__dshPanelDockRegistry = map
      return map
    })()
    const listeners = (() => {
      const existing = typeof window === 'undefined' ? null : window.__dshPanelDockListeners
      const set = existing instanceof Set ? existing : new Set()
      if (typeof window !== 'undefined') window.__dshPanelDockListeners = set
      return set
    })()

    // A hot reload swaps this module but the previous copy keeps running its timers.
    // Two theme timers then fight over the same frames every couple of seconds -- the
    // band's colour blinks between the old and the new value. Each load takes a new
    // generation; anything scheduled by an older one becomes a no-op.
    const GENERATION = (() => {
      const w = typeof window === 'undefined' ? null : window
      const next = (w && Number(w.__dshPanelDockGen) ? Number(w.__dshPanelDockGen) : 0) + 1
      if (w) { try { w.__dshPanelDockGen = next } catch {} }
      return next
    })()
    const isCurrent = () => typeof window === 'undefined' || window.__dshPanelDockGen === GENERATION

    function emit() { for (const fn of listeners) { try { fn() } catch {} } }    function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }
    // Stacking order: `order` ascending (missing = 100), ties keep registration order.
    // Registration order alone made a card's position depend on which plugin happened to
    // activate first -- nothing a card could reason about or fix from its own side.
    function orderOf(panel) {
      const value = Number(panel.order)
      return Number.isFinite(value) ? value : 100
    }
    function panels() {
      // Array.prototype.sort is stable, so equal orders keep the Map's registration order.
      return [...registry.values()].sort((a, b) => orderOf(a) - orderOf(b))
    }

    function readSides() {
      try {
        const raw = window.localStorage.getItem(STORE_KEY)
        if (!raw) return {}
        const parsed = JSON.parse(raw)
        const source = parsed && typeof parsed.sides === 'object' && parsed.sides ? parsed.sides : {}
        const sides = {}
        for (const id of Object.keys(source)) {
          const side = source[id]
          if (side === 'left' || side === 'right') sides[id] = side
        }
        return sides
      } catch { return {} }
    }

    function writeSides(sides) {
      try { window.localStorage.setItem(STORE_KEY, JSON.stringify({ sides })) } catch {}
    }

    function sideOf(id, fallback) {
      const sides = readSides()
      if (sides[id] === 'left' || sides[id] === 'right') return sides[id]
      return fallback === 'right' ? 'right' : 'left'
    }

    // When the host session panel is closed, a card moved to the right would otherwise
    // vanish without a trace. Point at the host's session-panel toggle (orange dot) until
    // the panel is opened, then clear it. The dot is a CSS pseudo-element keyed on an
    // attribute on <html>, so it never wraps or re-renders the host's own button.
    let panelHintShown = false
    let panelHintPoll = null
    function clearPanelHint() {
      if (panelHintPoll) { try { clearInterval(panelHintPoll) } catch {} panelHintPoll = null }
      if (!panelHintShown) return
      panelHintShown = false
      try { if (typeof document !== 'undefined' && document.documentElement) document.documentElement.removeAttribute('data-pd-panel-hint') } catch {}
    }
    function showPanelHint() {
      if (typeof document === 'undefined' || hostPanelOn()) return
      panelHintShown = true
      try { document.documentElement.setAttribute('data-pd-panel-hint', '') } catch {}
      if (!panelHintPoll) {
        panelHintPoll = setInterval(() => { try { if (hostPanelOn()) clearPanelHint() } catch {} }, 180)
        try { if (panelHintPoll && typeof panelHintPoll.unref === 'function') panelHintPoll.unref() } catch {}
      }
    }
    function setSide(id, side) {
      const next = side === 'right' ? 'right' : 'left'
      const panel = registry.get(id)
      const previous = sideOf(id, panel ? panel.side : 'left')
      const sides = readSides()
      sides[id] = next
      writeSides(sides)
      emit()
      if (next === 'right' && previous !== 'right' && !hostPanelOn()) showPanelHint()
      else if (next === 'left' && panelHintShown && !panels().some((p) => p.id !== id && sideOf(p.id, p.side) === 'right')) clearPanelHint()
      return next
    }

    function toggleSide(id) {
      const panel = registry.get(id)
      const current = sideOf(id, panel ? panel.side : 'left')
      return setSide(id, current === 'right' ? 'left' : 'right')
    }

    // ---- style preference: where RIGHT-side cards live ---------------------------------
    // 'a' = the side band beside the conversation (shipped behaviour); 'b' = one section
    // inside the host's own session panel (the `conversation.session.panel.section` list).
    // Left-side cards and the per-card side preference are orthogonal to the style.
    function readStylePreference() {
      try { return window.localStorage.getItem(STYLE_KEY) === 'b' ? 'b' : 'a' } catch { return 'a' }
    }
    // B is only offered when the host declares the session-panel section slot (proved by
    // ctx.slots.inject calling back -> tray.sectionReady) AND the host is a session-panel
    // build. A stored 'b' on any other host degrades to A without losing the preference.
    function styleAvailable() {
      try {
        return typeof window !== 'undefined' && tray.sectionReady === true && window.__dshPanelDockPanelFeature === true
      } catch { return false }
    }
    function effectiveStyle() {
      return readStylePreference() === 'b' && styleAvailable() ? 'b' : 'a'
    }
    function setStyle(next) {
      const pref = next === 'b' ? 'b' : 'a'
      try { window.localStorage.setItem(STYLE_KEY, pref) } catch {}
      emit()
      return effectiveStyle()
    }
    function toggleStyle() {
      return setStyle(effectiveStyle() === 'b' ? 'a' : 'b')
    }
    // Settings > Restore default layout: drop every saved side override and the saved
    // style preference, so each card returns to its declared side and the dock to A.
    function resetLayoutDefaults() {
      writeSides({})
      try { window.localStorage.removeItem(STYLE_KEY) } catch {}
      emit()
      clearPanelHint()
    }

    function define(definition) {
      if (!definition || typeof definition.id !== 'string' || definition.id === '') {
        throw new Error('panel-dock: define() needs a non-empty id')
      }
      if (typeof definition.component !== 'function') {
        throw new Error('panel-dock: define(' + definition.id + ') needs a component')
      }
      // minWidth is the panel's own statement of "below this my content stops being
      // useful". The dock honours it as the width it will never undercut, taking the
      // difference out of the transcript only when there is no whitespace left.
      const declared = Number(definition.minWidth)
      const minWidth = Number.isFinite(declared) && declared > 0
        ? Math.min(MAX_PANEL_WIDTH, Math.max(MIN_WIDTH_FLOOR, Math.round(declared)))
        : DEFAULT_MIN_WIDTH
      // version is what a shared CardShell shows next to the title; it is the plugin's
      // own version, not the dock's.
      const version = typeof definition.version === 'string' || typeof definition.version === 'number'
        ? String(definition.version)
        : null
      revisions.set(definition.id, revisionOf(definition.id) + 1)
      // frame: the dock owns the visible rectangle (background, border, radius, padding,
      // shadow) for every card. Default ON since 0.8.0 -- three cards each painting their
      // own surface is how three cards end up in three different greys and shadows.
      // A card that genuinely needs its own box opts out with frame: false.
      // frameDeclared separates "said false" from "defaulted false": the registry lives on
      // window and survives client reloads, so records written by 0.7.x carry the old
      // default (false) and would otherwise keep their own surface forever.
      const frameDeclared = definition.frame === true || definition.frame === false
      const frame = frameDeclared ? definition.frame === true : true
      // Keep the exact record so the disposer can tell "mine" from "a newer one's".
      const stored = Object.assign({}, definition, { minWidth, version, frame, frameDeclared })
      registry.set(definition.id, stored)
      emit()
      return () => {
        // HMR race: when a module reloads, the new instance defines first and the old
        // one disposes second. Deleting by id alone would remove the *new* registration
        // and leave the card defined nowhere. Only remove the record we created.
        if (registry.get(definition.id) !== stored) return
        registry.delete(definition.id)
        emit()
      }
    }

    function useRegistry() {
      const [, force] = React.useState(0)
      React.useEffect(() => subscribe(() => force((n) => n + 1)), [])
      return panels()
    }

    // Effective surface ownership. Records written before 0.8.0 have no frameDeclared and
    // a defaulted `frame: false`; they must follow the new default rather than keep it.
    function frameEnabled(panel) {
      if (!panel) return false
      if (panel.frameDeclared === true) return panel.frame === true
      if (panel.frameDeclared === false) return true
      return true
    }

    // Cards that opt in with `frame: true` hand the rectangle to the dock: one token set,
    // one radius, one border, so three cards cannot end up in three different greys. The
    // default stays off -- the dock must not repaint a card that draws itself.
    // The host exposes no theme attribute and no surface tokens (verified: empty --dsw-* set,
    // no data-theme, color-scheme:light in both modes), so the theme is read from what is
    // actually painted. Three signals, strongest first:
    //   1. an explicit marker if the host ever adds one (data-ds-dark-theme / data-theme);
    //   2. the painted background, body then <html> (body may be transparent);
    //   3. prefers-color-scheme, only when nothing is painted.
    // R3 closed: verified on invictus (light) and valentines (dark) after this change.
    const paintLuma = (el) => {
      try {
        const bg = getComputedStyle(el).backgroundColor || ''
        const m = bg.match(/rgba?\(([^)]+)\)/)
        if (!m) return null
        const p = m[1].split(',').map((v) => parseFloat(v))
        const a = p.length > 3 ? p[3] : 1
        if (a <= 0.1) return null
        return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255
      } catch (e) { return null }
    }
    const darkCache = { at: 0, dark: false }
    const hostIsDark = () => {
      const now = Date.now()
      if (now - darkCache.at < 500) return darkCache.dark
      let dark = false
      try {
        const root = document.documentElement
        const marker = (root.getAttribute('data-ds-dark-theme') !== null) ||
          (root.getAttribute('data-theme') === 'dark') ||
          (document.body && document.body.getAttribute
            ? (document.body.getAttribute('data-ds-dark-theme') !== null || document.body.getAttribute('data-theme') === 'dark')
            : false)
        if (marker) {
          dark = true
        } else {
          const luma = paintLuma(document.body) ?? paintLuma(root)
          dark = luma === null
            ? Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
            : luma < 0.45
        }
      } catch (e) {}
      darkCache.at = now
      darkCache.dark = dark
      return dark
    }

    // --- theme contract (dock side) -------------------------------------------------
    // Dock owns the card SURFACE (background, border, radius, shadow) and publishes the
    // theme to the cards; cards own their inner content and read these instead of hardcoding
    // colours. Signals, in priority order: data-pd-theme > prefers-color-scheme > currentColor.
    const THEME_TOKENS = {
      light: {
        border: 'rgba(15,23,42,0.08)', fg: 'rgb(15,17,21)',
        muted: 'rgba(15,17,21,0.55)', surface2: 'rgba(15,17,21,0.04)',
      },
      dark: {
        border: 'rgba(255,255,255,0.10)', fg: 'rgb(232,234,237)',
        muted: 'rgba(232,234,237,0.60)', surface2: 'rgba(255,255,255,0.07)',
      },
    }
    const stampTheme = () => {
      if (!isCurrent()) return
      const dark = hostIsDark()
      const base = THEME_TOKENS[dark ? 'dark' : 'light']
      // Semantic colours live here because the host's --dsw-alias-state-* are tuned for the
      // host surface, not for the dock card fill; cards asked for a stable set.
      // Semantic colours belong to the dock: the host's state palette is tuned for the host
      // surface, not for the card fill. success/error are aliases of ok/danger so cards can
      // use either naming.
      const tokens = dark
        ? { ...base, ok: 'rgb(74,222,128)', warn: 'rgb(251,191,36)', danger: 'rgb(248,113,113)', idle: 'rgba(232,234,237,0.55)', accent: 'rgb(96,165,250)', track: 'rgba(255,255,255,0.14)', shadow: '0 4px 16px rgba(0,0,0,0.55)' }
        : { ...base, ok: 'rgb(34,197,94)', warn: 'rgb(217,119,6)', danger: 'rgb(239,68,68)', idle: 'rgba(15,17,21,0.55)', accent: 'rgb(37,99,235)', track: 'rgba(15,23,42,0.08)', shadow: '0 3px 12px rgba(0,0,0,0.16)' }
      tokens.success = tokens.ok
      tokens.error = tokens.danger
      // Also on :root: internal overlays and portals do not live inside the frame and would
      // otherwise inherit nothing (Loci's map tip / peek are exactly that case).
      const root = document.documentElement
      root.setAttribute('data-pd-theme', dark ? 'dark' : 'light')
      // :root gets a neutral default too: a card rendered outside a frame (or a portal) has no
      // frame to read --pd-card-bg from. Per-frame values still win inside the frame.
      root.style.setProperty('--pd-card-bg', dark ? '#26282b' : 'rgb(249,250,251)')
      // Header metrics: one scale for every card so the logo/title/version row lines up.
      // Values are the ones the three cards already agree on (13/700 title, gap 6) with the
      // mark pinned to 14 and the version to 9 so the outliers have a target.
      root.style.setProperty('--pd-header-gap', '6px')
      root.style.setProperty('--pd-header-mark', '14px')
      root.style.setProperty('--pd-header-title-size', '13px')
      root.style.setProperty('--pd-header-title-weight', '700')
      root.style.setProperty('--pd-header-version-size', '9px')
      root.style.setProperty('--pd-header-actions-gap', '5px')
      root.style.setProperty('--pd-header-bottom', '6px')
      Object.keys(tokens).forEach((k) => {
        const name = k === 'ok' || k === 'warn' || k === 'danger' || k === 'idle' ||
          k === 'success' || k === 'error' || k === 'accent' || k === 'track' || k === 'shadow'
          ? '--pd-card-' + k
          : (k === 'surface2' ? '--pd-card-surface-2' : (k === 'border' || k === 'fg' || k === 'muted' ? '--pd-card-' + k : null))
        if (name) root.style.setProperty(name, tokens[k])
      })
      const frames = document.querySelectorAll('[data-panel-dock-frame]')
      let sunkBg = null
      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i]
        const inLeft = Boolean(frame.closest('[data-panel-dock-left]') || frame.closest('[data-panel-dock-b]'))
        const sunk = Boolean(frame.closest('[data-panel-dock-strip][data-panel-dock-sunk]'))
          || (ANCHOR_OK && Boolean(frame.closest('[data-panel-dock-strip]')) && hostPanelOn())
        if (sunk) {
          if (sunkBg === null) sunkBg = sunkPanelBackground() || ''
        }
        const hostBg = sunk && sunkBg ? sunkBg : null
        const bg = hostBg || (dark
          ? (inLeft ? '#2e3135' : '#232528')
          : (inLeft ? '#ffffff' : (THEME_TOKENS.light.bgRight || 'rgb(249,250,251)')))
        frame.setAttribute('data-pd-theme', dark ? 'dark' : 'light')
        if (dark) frame.setAttribute('data-pd-dark', '')
        else frame.removeAttribute('data-pd-dark')
        const s = frame.style
        s.setProperty('--pd-card-bg', bg)
        s.setProperty('--pd-card-fg', tokens.fg)
        s.setProperty('--pd-card-muted', tokens.muted)
        s.setProperty('--pd-card-border', tokens.border)
        s.setProperty('--pd-card-surface-2', tokens.surface2)
        s.setProperty('--pd-card-ok', tokens.ok)
        s.setProperty('--pd-card-warn', tokens.warn)
        s.setProperty('--pd-card-danger', tokens.danger)
        s.setProperty('--pd-card-idle', tokens.idle)
        s.setProperty('--pd-card-success', tokens.success)
        s.setProperty('--pd-card-error', tokens.error)
        s.setProperty('--pd-card-accent', tokens.accent)
        s.setProperty('--pd-card-track', tokens.track)
        s.setProperty('--pd-card-shadow', tokens.shadow)
      }
    }
    // Theme refresh lives in apply()'s ctx.effect so unloading the plugin (or a hot reload)
    // clears it; the generation guard above also silences any timer from an older copy.

    const FRAME_STYLE = {
      boxSizing: 'border-box',
      width: '100%',
      minWidth: 0,
      padding: '10px 9px 8px',
      borderRadius: 12,
      border: '1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.08))',
      background: 'var(--pd-card-bg, var(--dsw-specific-sidebar-fill, rgba(249,250,251,1)))',
      color: 'var(--dsw-alias-label-primary, inherit)',
      // Surface is the dock's business as of 0.8.0: one background, one border, one
      // radius, one shadow for every card. Values are the ones the cards themselves used
      // to write (Codex Advisor's shadow, measured: 0 3px 12px rgba(0,0,0,.16)); they are
      // the user's pick, so changing them needs the user, not a passing maintainer.
      boxShadow: '0 3px 12px 0 rgba(0,0,0,0.16)',
    }

    // Quick style switch (1.2.0): rendered by React as the last child of the frame that owns
    // the lowest right-side card. Hidden below the card's bottom edge at rest (see BAND_CSS);
    // hovering/focusing the card slides it up so its bottom edge is flush with the card's.
    // A -> up arrow (move into the session panel / B); B -> down arrow (move back to the band / A).
    function styleToggleButton(direction) {
      const down = direction === 'down'
      const label = T(down ? 'btnToBand' : 'btnToPanel')
      return h('button', {
        key: 'style-toggle',
        type: 'button',
        'data-panel-dock-style-toggle': direction,
        'aria-label': label,
        onClick: (event) => {
          event.preventDefault()
          event.stopPropagation()
          if (styleAvailable()) toggleStyle()
        },
      }, h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', {
        d: down ? 'M3.6 6.4 L8 10.8 L12.4 6.4' : 'M3.6 9.6 L8 5.2 L12.4 9.6',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      })))
    }

    // A panel owns its own rectangle: the dock passes sizing through `style` and the
    // component must spread it onto its single root element.
    function renderPanel(panel, styleToggle) {
      const card = h(panel.component, {
        key: panel.id,
        active: true,
        'data-panel-dock-item': panel.id,
        style: {
          width: '100%',
          minWidth: 0,
          boxSizing: 'border-box',
          // Cards carry their own sidebar-footer layout (flex basis, order, margins).
          // Inside a dock those must not leak: the dock owns placement and spacing.
          flex: '0 0 auto',
          order: 0,
          margin: 0,
          pointerEvents: 'auto',
        },
      })
      if (!frameEnabled(panel)) return card
      const frameStyle = Object.assign({}, FRAME_STYLE, { display: 'flex', flexDirection: 'column' })
      // Only the frame that carries the toggle is a containing block for it; ordinary cards
      // keep the previous containing-block behaviour for any absolutely positioned content.
      if (styleToggle) frameStyle.position = 'relative'
      return h('div', {
        'data-panel-dock-frame': panel.id,
        style: frameStyle,
      }, card, styleToggle ? styleToggleButton(styleToggle) : null)
    }

    // Left panels live in the sidebar footer, in registration order.
    function LeftHost() {
      const layout = useRegistry()
      // No room on the right (narrow conversation, or the right sidebar is open): a card
      // reads better here than squeezed over the transcript.
      const items = layout.filter((panel) => placement.fallback || sideOf(panel.id, panel.side) === 'left')
      if (items.length === 0) return null
      return h('div', {
        'data-panel-dock-left': '',
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: STACK_GAP,
          // The host footer is a nowrap flex row; claim it and refuse to shrink,
          // otherwise the stack collapses to a sliver of a few pixels.
          flex: '0 0 100%',
          width: '100%',
          minWidth: 0,
          boxSizing: 'border-box',
        },
      }, items.map((panel) => h(CardBoundary, {
        key: panel.id + ':' + revisionOf(panel.id),
        id: panel.id,
        fallback: () => errorCard(panel),
      }, renderPanel(panel))))
    }

    // Geometry of the right strip: between the transcript drag handle and the turn
    // navigator, starting under the conversation tabs. Both anchors belong to the
    // shipped layout, so they are measured rather than assumed.
    // The host only gained the session panel (0.3.0+). On older hosts there is nothing to
    // follow, so the band must keep its standalone behaviour. Latch the answer on window
    // so a hot reload keeps it even when the boot object is gone.
    function sessionPanelFeature(panelSeen) {
      const w = typeof window === 'undefined' ? null : window
      const mark = () => {
        try {
          if (typeof document === 'undefined' || !document.documentElement) return
          const root = document.documentElement
          root.setAttribute('data-pd-panel-feature', '')
          // DSH 0.4.0-rc.1 changed the host session-panel motion/layout (ResizeObserver-driven
          // reserve, container queries, dockProbe). Overriding the host panel's animation with
          // our layout-property keyframes then makes the host's own ChatViewport observer report
          // "ResizeObserver loop completed with undelivered notifications" on cold session open.
          // From 0.4 on we leave the host's animation alone and mirror it on the band instead
          // (transform+opacity, compositor-only). Earlier hosts keep the layout-animation path.
          const v = w && w.__DSH_BOOT__ && w.__DSH_BOOT__.release && w.__DSH_BOOT__.release.version
          const m = typeof v === 'string' ? v.match(/^(\d+)\.(\d+)/) : null
          const host04 = Boolean(m && (Number(m[1]) > 0 || Number(m[2]) >= 4))
          if (host04) root.setAttribute('data-pd-host04', '')
          else root.removeAttribute('data-pd-host04')
        } catch {}
      }
      if (w && w.__dshPanelDockPanelFeature === true) { mark(); return true }
      let feat = Boolean(panelSeen)
      if (!feat && w) {
        try {
          const v = w.__DSH_BOOT__ && w.__DSH_BOOT__.release && w.__DSH_BOOT__.release.version
          if (typeof v === 'string') {
            const m = v.match(/^(\d+)\.(\d+)/)
            if (m) feat = Number(m[1]) > 0 || Number(m[2]) >= 3
          }
        } catch {}
      }
      if (feat && w) { try { w.__dshPanelDockPanelFeature = true } catch {} }
      if (feat) mark()
      return feat
    }

    function measureAnchors() {
      if (typeof document === 'undefined') return null
      const box = (el) => el.getBoundingClientRect()
      let left = null
      let right = null
      let top = 8
      let handleRight = null
      let handleLeft = null
      let railRight = null
      let areaRight = null
      let areaLeft = null
      let railInfo = null
      let tabsSeen = false
      let pageRight = null
      let pageTop = 0
      let aside = null
      try {
        // Views such as 轨迹/看板 keep the splitter in the DOM at 0x0 while it is not
        // shown. Measuring it yields `left:0/right:0`, which used to drag the band to the
        // top-left corner. Only a splitter with real area is an anchor.
        const handles = [...document.querySelectorAll('[class*="widthHandle"]')]
          .filter((el) => el.getAttribute('data-side') === 'right')
          .filter((el) => { const r = box(el); return r.width > 0 && r.height > 0 })
        const handle = handles[0]
        if (handle) {
          handleRight = Math.round(box(handle).right)
          // The splitter is the only way to widen the conversation back: a squeezed
          // card must stop at its left edge instead of swallowing it.
          handleLeft = Math.round(box(handle).left)
          left = handleRight + GAP
        }
        // The turn rail sits to the right of the band; other turn-navigation buttons live
        // on its left edge. Keep the smallest x that is still right of the handle -- a wide
        // conversation can leave only a few pixels, so the tolerance has to stay small.
        const railMarks = [...document.querySelectorAll('button[aria-label]')]
          .filter((el) => /turnNavigation|轮次|跳转/i.test(el.getAttribute('aria-label') || ''))
          .filter((el) => { const r = box(el); return r.width > 0 && r.height > 0 })
          .map((el) => ({ left: Math.round(box(el).left), right: Math.round(box(el).right) }))
          // Everything to the right of the handle belongs to the rail side; a squeezed
          // band can leave the rail a single pixel right of the handle.
          .filter((mark) => handleRight === null || mark.left > handleRight)
        const rail = railColumn(railMarks)
        railInfo = rail !== null ? { right: rail.left - GAP, railRight: rail.right } : null
        const pageTabs = document.querySelector('[role="tablist"]')
        if (pageTabs) {
          const pr = box(pageTabs)
          if (pr.width > 0) pageTop = Math.round(pr.bottom) + GAP
          // An arbitrary main-area page decides its own content width. Climb from its tab
          // strip to the first ancestor that no longer spans the window: that edge is the
          // page's content boundary, and the gutter right of it is where the band belongs.
          let node = pageTabs.parentElement
          while (node && node !== document.body) {
            const r = box(node)
            if (r.width > 0 && r.height > 40 && r.right < window.innerWidth - 2) {
              pageRight = Math.round(r.right)
              break
            }
            node = node.parentElement
          }
        }
        const tabs = document.querySelector('[data-conversation-tabs]')
        tabsSeen = Boolean(tabs)
        if (tabs) {
          top = Math.round(box(tabs.parentElement || tabs).bottom) + GAP
          // The right sidebar (开始 / 终端 / 浏览器) owns the window's right side. The column
          // that holds the tabs is the conversation area: climb to the outermost ancestor
          // that still ends where the column ends (the tab strip itself is padded, so it
          // is skipped), and take that edge as the hard limit.
          let node = tabs.parentElement
          let columnRight = null
          while (node && node !== document.body) {
            const rect = box(node)
            if (rect.width === 0 || rect.height < 40) { node = node.parentElement; continue }
            if (columnRight === null) columnRight = rect.right
            else if (Math.abs(rect.right - columnRight) > 3) break
            node = node.parentElement
          }
          if (columnRight !== null && columnRight < window.innerWidth - 2) {
            areaRight = Math.round(columnRight)
            areaLeft = Math.round(box(tabs).left)
            let up = tabs.parentElement
            while (up && up !== document.body) {
              const r = box(up)
              if (r.width > 0 && r.height >= 40 && Math.abs(r.right - columnRight) <= 3) areaLeft = Math.round(r.left)
              up = up.parentElement
            }
          }
        }
        if (railInfo !== null) {
          right = railInfo.right
          railRight = railInfo.railRight
          railMemory = { right, railRight, handleRight, areaRight, at: Date.now() }
        } else if (
          railMemory !== null
          && Date.now() - railMemory.at < RAIL_MEMORY_MS
          && railMemory.handleRight === handleRight
          && railMemory.areaRight === areaRight
        ) {
          // Same window geometry, rail momentarily missing: keep the last known rail.
          right = railMemory.right
          railRight = railMemory.railRight
        }
      } catch {}
      // DSH 0.3.0+ docks a content-sized session panel (「环境」) in the same right gutter
      // at top: 12px. Measure its live box so the band can start under it instead of on
      // top of it; the panel grows and shrinks with its sections, so this is re-measured
      // on the same tick as every other anchor.
      try {
        const asideEl = document.querySelector('[data-session-panel]')
        if (asideEl) {
          const r = box(asideEl)
          if (r.width > 0 && r.height > 0) {
            aside = { left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom) }
          }
        }
      } catch {}
      const panelFeature = sessionPanelFeature(Boolean(aside))
      return { left, right, top, handleLeft, handleRight, railRight, areaRight, areaLeft, pageTop, tabsSeen, pageRight, aside, panelFeature }
    }

    function sameAnchors(a, b) {
      if (!a || !b) return a === b
      return a.left === b.left && a.right === b.right && a.top === b.top
        && a.handleLeft === b.handleLeft && a.handleRight === b.handleRight
        && a.railRight === b.railRight && a.areaRight === b.areaRight && a.areaLeft === b.areaLeft
        && a.panelFeature === b.panelFeature
        && ((!a.aside && !b.aside)
          || (Boolean(a.aside) && Boolean(b.aside)
            && a.aside.left === b.aside.left && a.aside.right === b.aside.right && a.aside.bottom === b.aside.bottom))
    }

    // On a host that has the session panel, the band follows it: when the panel is gone
    // (another view, panel switched off, overlay dismissed) the band hides too. Older
    // hosts have no panel and keep showing the band.
    function bandHiddenFor(anchors) {
      return Boolean(anchors && anchors.panelFeature && !anchors.aside)
    }

    // The band must paint BELOW the host's right sidebar (开始 / 文件 / 终端). The
    // sidebar surface is a composited layer that slides in over the conversation column
    // while the frame's grid columns transition; the host's own session panel (环境卡)
    // is covered by it. Our strip lives in shell.overlay — a stacking layer (z-index 20)
    // later than rightbar-col — so it painted ABOVE the sidebar: during the slide the
    // dock cards stuck out over the sidebar while the env card was cut. Portaling the
    // strip into the app frame, right before [data-rightbar-col], and dropping its
    // z-index to auto puts it at the same paint level as the session panel: the
    // sidebar layer then covers both by the same rule on every composited frame, with
    // no JS timing to synchronise (a rAF-sampled clip-path was tried first and could
    // not follow the compositor transform when the main thread lagged). Hosts without a
    // rightbar (older builds) keep the old overlay-slot rendering.
    function bandPortalNode() {
      if (typeof document === 'undefined') return null
      const rb = document.querySelector('[data-rightbar-col]')
      if (!rb || !rb.parentElement) return null
      let box = tray.portal
      if (!box) {
        box = document.createElement('div')
        box.setAttribute('data-panel-dock-portal', '')
        // Out of flow and zero-size: must not take part in the frame's grid layout.
        box.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;'
        tray.portal = box
      }
      if (box.parentElement !== rb.parentElement || box.nextElementSibling !== rb) rb.parentElement.insertBefore(box, rb)
      return box
    }

    // Immediate anchor tracking instead of waiting for the next poll. The host's session
    // panel grows and shrinks as its sections expand/collapse and is remounted per
    // session, so watch the node itself: ResizeObserver reports every geometry change,
    // MutationObserver reports a replaced/removed panel. Both just call the same
    // rAF-coalesced sync the timer already calls, so the band's top moves in the same
    // frame as the panel instead of up to a poll interval later.
    function watchAnchorNodes(schedule) {
      if (typeof document === 'undefined') return () => {}
      let asideEl = null
      let resizeObserver = null
      let mutationObserver = null
      const attach = () => {
        const next = document.querySelector('[data-session-panel]')
        if (next === asideEl) return
        if (asideEl && resizeObserver) {
          try { resizeObserver.unobserve(asideEl) } catch {}
        }
        asideEl = next
        if (asideEl && resizeObserver) {
          try { resizeObserver.observe(asideEl) } catch {}
        }
        // The panel just entered or left the DOM: restamp the card surface now (this
        // callback runs before the next paint) so the band appears with the panel's own
        // background instead of the standalone colour it had while hidden, then fading.
        try { if (typeof stampTheme === 'function') stampTheme() } catch {}
        schedule()
      }
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => schedule())
        attach()
      } else {
        attach()
      }
      if (typeof MutationObserver !== 'undefined' && document.body) {
        mutationObserver = new MutationObserver(() => {
          const next = document.querySelector('[data-session-panel]')
          if (next !== asideEl) attach()
        })
        try {
          mutationObserver.observe(document.body, { childList: true, subtree: true })
        } catch {}
      }
      return () => {
        if (resizeObserver) { try { resizeObserver.disconnect() } catch {} }
        if (mutationObserver) { try { mutationObserver.disconnect() } catch {} }
      }
    }

    // When the band's horizontal span meets the host's session panel, start the band under
    // it (panel bottom + GAP) instead of covering it; otherwise keep the planned top.
    // dock-core.js has the same rule as a pure function (bandTop), guarded by the tests.
    function bandTop(baseTop, band, panel) {
      if (!panel || !band) return baseTop
      if (!(band.left < panel.right && band.right > panel.left)) return baseTop
      const under = panel.bottom + GAP
      return under > baseTop ? under : baseTop
    }

    // The planned top for the band, after giving way to the host's session panel.
    function planTop(plan, anchors) {
      const base = plan.mode === 'page' ? plan.pageTop : (anchors ? anchors.top : 8)
      if (typeof window === 'undefined') return base
      const rightEdge = plan.mode === 'inner'
        ? plan.left + plan.width
        : window.innerWidth - Math.max(GAP, window.innerWidth - plan.rightEdge)
      return bandTop(base, { left: rightEdge - plan.width, right: rightEdge }, anchors && anchors.aside)
    }

    // Once the band sinks under the host session panel it also adopts the panel's
    // horizontal span: the two become one visual column. Never narrower than the widest
    // card's required width, never wider than the band's own cap.
    function alignUnderPanel(aside, required, vw) {
      if (!aside) return null
      const panelWidth = Math.max(0, aside.right - aside.left)
      const width = Math.min(MAX_PANEL_WIDTH, Math.max(required || 0, panelWidth))
      return { left: aside.right - width, right: Math.max(0, vw - aside.right), width }
    }

    // The background the band should paint when sunk under the host panel: sampled from
    // the panel itself so it follows both themes (light #fff / dark host surface).
    let sunkBgCache = ''
    function sunkPanelBackground() {
      try {
        const asideEl = document.querySelector('[data-session-panel]')
        if (asideEl) {
          const c = getComputedStyle(asideEl).backgroundColor
          if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') { sunkBgCache = c; return c }
        }
      } catch {}
      return sunkBgCache || null
    }

    // What the cards want, gap included.
    function stackedHeight(el) {
      const kids = [...el.children]
      let total = 0
      for (const kid of kids) total += kid.getBoundingClientRect().height
      return total + STACK_GAP * Math.max(0, kids.length - 1)
    }

    // The turn rail is a *column*: dozens of marks share one x. Message-level actions
    // ("跳转到该消息", ...) match the same words but stand alone, and one of them sitting
    // left of the rail used to drag the whole band left with it -- cards then rendered
    // at the 200px floor while their real whitespace stayed empty. Pick the column.
    function railColumn(marks) {
      if (!marks.length) return null
      const groups = []
      for (const mark of marks) {
        const group = groups.find((g) => Math.abs(g.left - mark.left) <= 2)
        if (group) {
          group.count += 1
          group.right = Math.max(group.right, mark.right)
        } else {
          groups.push({ left: mark.left, right: mark.right, count: 1 })
        }
      }
      const columns = groups.filter((g) => g.count >= 4).sort((a, b) => (b.count - a.count) || (a.left - b.left))
      if (columns.length) return columns[0]
      // A short conversation has few marks, but they still share one x. A *single* mark is
      // usually an unrelated "跳转" button floating in the view (轨迹/看板 do that): treating
      // it as the rail put the band at x≈6. Require at least two marks in one column.
      const short = groups.filter((g) => g.count >= 2).sort((a, b) => (b.count - a.count) || (a.left - b.left))
      return short.length ? short[0] : null
    }

    // Where right-side cards can live: the gutter left of the turn rail, the gutter right
    // of it, or -- when neither can hold a readable card -- back in the sidebar stack.
    // A card squeezed over the transcript is not an option: it hides text to buy a width
    // that is still too small to read.
    const placement = { fallback: false }
    function setFallback(next) {
      if (placement.fallback === next) return
      placement.fallback = next
      emit()
    }

    // `required` is the widest minimum any right-side card declared: the band is one
    // column, so it has to satisfy the most demanding card in it.
    // Kept so a main-area page shows the card at the same width it had beside the
    // conversation: dropping to `required` there made the card visibly jump narrower.
    let lastPlannedWidth = 0
    // Switching conversations unmounts the turn rail for a moment ("载入历史…"). Treating
    // that as "no conversation surface" flung the band to the window edge and pulled it
    // back once loading finished -- the shrink-then-expand the user sees. Keep the last
    // anchored plan through that gap instead of re-deciding on a half-built page.
    const STICKY_PLAN_MS = 2500
    let lastAnchoredPlan = null
    let lastAnchoredAt = 0

    // A main-area page (Memory, settings, a plugin panel, 轨迹/看板) has no conversation
    // column to measure, so the band is laid out against the page's own content boundary:
    // sit in the gutter right of the content when it is wide enough, otherwise take only
    // the minimum width so as little content as possible is covered.
    function pagePlan(anchors, required, top) {
      const vw = typeof window === 'undefined' ? 0 : window.innerWidth
      const limit = Math.min(vw, anchors && anchors.areaRight ? anchors.areaRight : vw) - GAP
      const desired = Math.min(MAX_PANEL_WIDTH, Math.max(required, lastPlannedWidth || required))
      const contentRight = anchors && anchors.pageRight ? anchors.pageRight : null
      // Default to the width the band had beside the conversation, so switching between a
      // page and a conversation does not visibly resize the card.
      let width = desired
      if (contentRight !== null) {
        const gutter = vw - contentRight - GAP * 2
        // Only a real gutter may shrink it; a full-width page has nowhere to put the band,
        // so keep the familiar width and let the hover dim signal what it covers.
        if (gutter >= required) width = Math.min(desired, gutter)
      }
      return { mode: 'page', pageTop: top, rightEdge: limit, width, limit }
    }

    function planBand(anchors, required) {
      const vw = typeof window === 'undefined' ? 0 : window.innerWidth
      const areaEdge = Math.min(vw, anchors && anchors.areaRight ? anchors.areaRight : vw)
      const limit = areaEdge - GAP
      // The band only makes sense beside a conversation. Other main-area surfaces (a plugin
      // panel, settings) have no conversation column, no splitter and no turn rail -- with no
      // surface to dock against, the band used to pin itself to the window top-right corner and
      // cover that page. Fall back to the sidebar stack instead.
      const hasSurface = Boolean(anchors) && (
        anchors.tabsSeen === true
        || (anchors.handleRight !== null && anchors.handleRight !== undefined)
        || (anchors.areaRight !== null && anchors.areaRight !== undefined)
        || (anchors.railRight !== null && anchors.railRight !== undefined)
      )
      if (!hasSurface) {
        const t = (anchors && anchors.pageTop) || 56
        return pagePlan(anchors, required, t)
      }
      const hasRail = Boolean(anchors) && anchors.railRight !== null && anchors.railRight !== undefined
      // 轨迹 / 看板 / Codex are conversation views without a turn rail: they keep the band
      // flush to the right edge. But a *conversation* also loses its rail for a moment
      // while history loads, and that is not a view change -- reuse the anchored plan for
      // a short window so the band does not jump to the edge and back.
      if (!hasRail && anchors !== null && anchors.tabsSeen === true) {
        const now = Date.now()
        if (lastAnchoredPlan && now - lastAnchoredAt < STICKY_PLAN_MS) return lastAnchoredPlan
        return pagePlan(anchors, required, anchors.top || 8)
      }
      // A conversation without turns has no rail yet. That is not "no space": the column
      // simply runs to its own right edge, and that edge is the boundary the band must
      // respect. Treating the missing rail as a wall collapsed the band into the sidebar
      // for the first frames of every new conversation, then brought it back when the
      // rail appeared -- the "shrink in and come back" the user saw.
      const innerRight = anchors && anchors.right !== null ? anchors.right : limit
      const inner = anchors && anchors.left !== null ? innerRight - anchors.left : null
      // The whitespace is used where it exists.
      const remember = (plan) => {
        lastAnchoredPlan = plan
        lastAnchoredAt = Date.now()
        if (plan.width) lastPlannedWidth = plan.width
        return plan
      }
      if (inner !== null && inner >= required) {
        return remember({ mode: 'inner', left: anchors.left, width: Math.min(inner, MAX_PANEL_WIDTH), limit })
      }
      const outer = hasRail ? limit - (anchors.railRight + GAP) : null
      if (outer !== null && outer >= required) {
        return remember({ mode: 'outer', rightEdge: limit, width: Math.min(outer, MAX_PANEL_WIDTH), limit })
      }
      // No whitespace wide enough: take the minimum a card needs out of the transcript,
      // and only that much. The card sits flush with the conversation column so it takes
      // the least possible text out of view; covering the turn rail is accepted.
      const rightEdge = limit
      const column = anchors && anchors.areaRight && anchors.areaLeft
        ? Math.max(1, anchors.areaRight - anchors.areaLeft)
        : Math.max(1, areaEdge)
      // The card may cover at most half of the conversation column.
      if (required > column * MAX_COVER_RATIO) return { mode: 'fallback', width: 0, limit }
      return remember({ mode: 'intrude', rightEdge, width: required, limit })
    }

    function RightHost() {
      const all = useRegistry()
      const [anchors, setAnchors] = React.useState(() => measureAnchors())
      const [scrolls, setScrolls] = React.useState(false)
      const stack = React.useRef(null)
      const measureStack = React.useRef(() => {})
      const shownGeo = React.useRef(null)

      React.useEffect(() => {
        let raf = 0
        const sync = () => {
          raf = 0
          const next = measureAnchors()
          // measureAnchors() builds a fresh object on every tick; keep the previous one
          // while nothing moved, otherwise every card re-renders four times a second.
          setAnchors((prev) => (sameAnchors(prev, next) ? prev : next))
          // The tick also re-checks the stack: a minimised or occluded window holds
          // ResizeObserver notifications back far longer than the user can see.
          measureStack.current()
        }
        const schedule = () => { if (!raf) raf = requestAnimationFrame(sync) }
        window.addEventListener('resize', schedule)
        const timer = setInterval(schedule, 700)
        const unwatch = watchAnchorNodes(schedule)
        return () => {
          unwatch()
          window.removeEventListener('resize', schedule)
          clearInterval(timer)
          if (raf) cancelAnimationFrame(raf)
        }
      }, [])

      const items = all.filter((panel) => sideOf(panel.id, panel.side) === 'right')
      // Default 280 applies only to a panel that declared nothing; a panel that says it
      // can live with 160 gets 160, so it never takes more text than it needs.
      const required = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_WIDTH_FLOOR,
        items.reduce((widest, panel) => Math.max(widest, panel.minWidth || DEFAULT_MIN_WIDTH), 0)))
      const plan = planBand(anchors, required)
      const baseTop = plan.mode === 'page' ? plan.pageTop : (anchors ? anchors.top : 8)
      const top = planTop(plan, anchors)
      const sunk = top > baseTop
      const aligned = sunk ? alignUnderPanel(anchors && anchors.aside, required, window.innerWidth) : null
      const bandHidden = bandHiddenFor(anchors)

      // Publish the decision so the sidebar stack can take the cards over.
      React.useEffect(() => { setFallback(plan.mode === 'fallback') })
      React.useEffect(() => { try { stampTheme() } catch (e) {} }, [sunk, top, bandHidden])

      // A stack that fits stays a plain, non-clipping column, because a card may draw
      // outside its own box (its shadow). Scroll only when the cards exceed the column.
      // Cards reach their real height asynchronously (data arrives after mount), and
      // that never re-renders the dock -- so watch the cards themselves.
      React.useEffect(() => {
        const el = stack.current
        const measure = () => {
          if (!el) { setScrolls(false); return }
          const column = Math.max(0, window.innerHeight - 8 - top)
          const next = stackedHeight(el) > column + 0.5
          setScrolls((prev) => (prev === next ? prev : next))
        }
        measureStack.current = measure
        measure()
        if (!el || typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(measure)
        for (const kid of el.children) observer.observe(kid)
        return () => { observer.disconnect(); measureStack.current = () => {} }
      }, [items.length, top])

      // An empty column must cost nothing: no panels, no strip, no reserved width.
      // The same goes for a column the band cannot hold: the cards moved to the sidebar.
      if (items.length === 0 || plan.mode === 'fallback') return null

      const width = aligned ? aligned.width : plan.width

      const style = {
        position: 'fixed',
        top,
        bottom: 8,
        display: 'flex',
        flexDirection: 'column',
        gap: STACK_GAP,
        minWidth: 0,
        boxSizing: 'border-box',
        overflow: 'visible',
        // The band is a transparent overlay over the transcript's right margin: it
        // must not swallow clicks meant for the conversation behind it.
        pointerEvents: 'none',
        zIndex: 10000,
        '--pd-scroll-gutter': (scrolls ? SHADOW_GUTTER : 0) + 'px',
        '--pd-required-width': required + 'px',
      }
      style.width = width
      if (aligned) {
        // Sunk under the host session panel: take the panel's own horizontal span.
        style.left = aligned.left
      } else if (plan.mode === 'inner') {
        // The gutter between the transcript handle and the turn rail.
        style.left = plan.left
      } else {
        // Right of the rail (or, before any conversation is measured, the area's edge).
        style.right = Math.max(GAP, window.innerWidth - plan.rightEdge)
      }

      if (scrolls) {
        // Grow the box by the shadow's reach, pad the same amount back, and only then
        // scroll. Every card keeps the exact rectangle it had; the scrollport's clip
        // line lands in the gutter instead of across a card's shadow.
        const gutter = SHADOW_GUTTER
        style.top = top - gutter
        style.height = Math.max(0, window.innerHeight - 8 - top) + gutter * 2
        style.bottom = 'auto'
        style.width = width + gutter * 2
        if (style.left !== undefined) style.left -= gutter
        if (style.right !== undefined) style.right -= gutter
        style.padding = gutter
        style.overflowY = 'auto'
        style.overflowX = 'hidden'
        // No scrollbar: it would sit in the gutter as a foreign affordance, and a
        // classic scrollbar would also narrow every card by its own width.
        style.scrollbarWidth = 'none'
      }

      // Out of sight (no session panel on this view): keep the geometry the band had
      // while it was last visible. Recomputing it for 轨迹 / settings / 开始 uses that
      // page's plan (often the 280px minimum), the cards inside measure their own width
      // and switch layout, then switch back on return — the visible "cards change shape"
      // after 轨迹 -> 对话. Hiding itself is left to the CSS :has() rule (same style
      // recalc that inserts/removes the panel, so it flips in the same frame); an inline
      // visibility:hidden from the frozen style would outlive the moment the panel
      // returns by one React render (measured: one hidden frame on a session switch).
      let bandStyle = style
      if (bandHidden) {
        if (shownGeo.current) bandStyle = shownGeo.current
      } else {
        shownGeo.current = Object.assign({}, style)
      }

      return h('div', {
        'data-panel-dock-strip': '',
        'data-panel-dock-sunk': sunk ? '' : undefined,
        'data-panel-dock-hidden': bandHidden && !ANCHOR_OK ? '' : undefined,
        'data-panel-dock-scrolls': scrolls ? '' : undefined,
        ref: stack,
        style: bandStyle,
      }, items.map((panel) => h(CardBoundary, {
        key: panel.id + ':' + revisionOf(panel.id),
        id: panel.id,
        fallback: () => errorCard(panel),
      }, renderPanel(panel))))
    }


    // ---- tray (portal transport) ----
    // Moving a card between the sidebar and the band must not remount it: a data card
    // would refetch and flash. So each card lives in a portal whose *container* is moved
    // in the DOM (appendChild / insertBefore) instead of being recreated. React keeps the
    // subtree mounted across a DOM move -- measured on a live card: content and data stay,
    // loading never flips back on.
    const tray = { cells: new Map(), leftSlot: null, leftStack: null, poke: null, portal: null, sectionReady: false, bSlot: null }

    // A client hot-reload replaces this module but NOT its DOM: the previous instance's stack,
    // band and cells stay in the page, invisible to the new tray. What the user sees then is
    // two copies of a card -- the orphan (frozen at whatever inline styles it had, e.g. the
    // deck's absolute layout) plus the fresh one -- and the orphaned instance no longer answers
    // `has(id)`, so cards that gate their native fallback on that also come back. Sweep the
    // previous generation once, before this instance builds anything.
    function sweepStaleDockDom() {
      try {
        const mine = new Set()
        for (const el of tray.cells.values()) mine.add(el)
        if (tray.leftStack) mine.add(tray.leftStack)
        const sel = '[data-panel-dock-left],[data-panel-dock-strip],[data-panel-dock-cell],[data-panel-dock-deck-bar]'
        const stale = document.querySelectorAll(sel)
        let removed = 0
        for (const node of stale) {
          if (mine.has(node)) continue
          if (node.parentNode) node.parentNode.removeChild(node)
          removed += 1
        }
        // Portaled bands from the previous instance live in frames, not in the overlay
        // slot; their empty transport box would stay in the app frame forever.
        for (const box of document.querySelectorAll('[data-panel-dock-portal]')) {
          if (tray.portal === box) continue
          if (box.parentNode) box.parentNode.removeChild(box)
          removed += 1
        }
        if (removed) {
          try { console.warn('[panel-dock] removed ' + removed + ' node(s) left by a previous client instance') } catch {}
        }
      } catch (e) {}
    }
    sweepStaleDockDom()

    function cellOf(id) {
      let el = tray.cells.get(id)
      if (!el) {
        el = document.createElement('div')
        el.setAttribute('data-panel-dock-cell', id)
        // The card is the visible rectangle; the cell is only a transport box.
        el.style.cssText = 'display:flex;flex-direction:column;flex:0 0 auto;min-width:0;pointer-events:none'
        tray.cells.set(id, el)
      }
      return el
    }

    function dropDeadCells(alive) {
      for (const [id, el] of [...tray.cells]) {
        if (alive.has(id)) continue
        if (el.parentNode) el.parentNode.removeChild(el)
        tray.cells.delete(id)
      }
    }

    // ---- deck: same-side cards as a stack (one full card + 24px peek strips) ----
    // Column behaviour up to 0.6.13 is a plain list. A deck trades height for order:
    // every rear card shows only its top strip and the wheel shuffles the front one.
    // WeChat's stacked card set (公众号/收藏 的「堆叠态」): each card behind sits a little
    // higher and to the right, very slightly rotated and scaled, so the stack reads as
    // physical cards rather than tabs. Values are deliberately small -- at 3 cards the
    // whole fan is only a couple of degrees wide.
    // Mostly horizontal: the stack fans to the right, so a card going to the back reads as
    // sliding sideways (WeChat's stack does), not as sliding up or down.
    // The step must clear the card radius, otherwise a rear card can only be clipped by
    // slicing through its rounded corner (5px step vs 12px radius = the "dirty corner").
    // 14px is the smallest step that keeps a whole corner and still reads as a stack.
    // Measured from WeChat 4.2 (60 s window recording, 10 fps): behind the upright front card
    // the pile peeks on the LEFT, each card tilted about 2 degrees, so the visible sliver is a
    // thin diagonal strip rather than a straight band. The band is 14px tall to clear the radius.
    const DECK_STEP_Y = 14
    const DECK_STEP_X = 18
    // The operator's call: keep the flow offsets, no tilt at all. Every card stays upright.
    const DECK_REAR_TILT = 0
    const DECK_ROT = 0.7
    const DECK_SCALE_STEP = 0.014
    // The sidebar keeps the flat tab stack; its step is a readable strip, not a fan.
    const DECK_LEFT_PEEK = 24
    const DECK_PEEK = DECK_LEFT_PEEK
    const DECK_KEY = 'dsh.panel-dock.deck'
    // Which card sits in front is the user's choice, so it outlives the module: a page
    // reload, a client hot-reload or a card that unmounts for a moment all used to drop it
    // back to "lowest order wins", which read as the stack resetting itself at random.
    const DECK_FRONT_KEY = 'dsh.panel-dock.front'
    const loadFront = () => {
      try {
        const raw = localStorage.getItem(DECK_FRONT_KEY)
        const parsed = raw ? JSON.parse(raw) : null
        return parsed && typeof parsed === 'object' ? parsed : {}
      } catch { return {} }
    }
    const savedFront = loadFront()
    const deck = {
      on: null,
      front: { band: savedFront.band || null, left: savedFront.left || null },
      order: { band: null, left: null },
      resync: null, wheelAt: 0, leaving: { band: null, left: null },
      leavingAnim: { band: null, left: null },
    }
    function rememberFront(key, id) {
      if (deck.front[key] === id) return
      deck.front[key] = id
      try {
        localStorage.setItem(DECK_FRONT_KEY, JSON.stringify({ band: deck.front.band, left: deck.front.left }))
      } catch {}
    }

    function deckOn() {
      if (deck.on === null) {
        try { deck.on = localStorage.getItem(DECK_KEY) === '1' } catch { deck.on = false }
      }
      return deck.on
    }

    function setDeckMode(next) {
      if (deckOn() === next) return
      deck.on = next
      try { localStorage.setItem(DECK_KEY, next ? '1' : '0') } catch {}
      if (deck.resync) deck.resync()
      if (tray.poke) tray.poke()
    }

    function deckKeyOf(container) {
      return container && container.hasAttribute('data-panel-dock-strip') ? 'band' : 'left'
    }

    function cellAt(container, index) {
      const cells = []
      for (const kid of container.children) {
        if (kid.hasAttribute && kid.hasAttribute('data-panel-dock-cell')) cells.push(kid)
      }
      return cells[index] || null
    }

    function deckBarOf(container) {
      for (const kid of container.children) {
        if (kid.hasAttribute && kid.hasAttribute('data-panel-dock-deck-bar')) return kid
      }
      // Deck-on: the bar lives inside the front card's cell so it shares that cell's
      // stacking context (bar z400 below the card's own side-toggle controls z410).
      const bar = container.__pdDeckBar
      if (bar && bar.parentNode && container.contains(bar)) return bar
      return null
    }

    // Direct-child anchor for cell reordering: a nested deck bar is not a valid insertBefore ref.
    function deckBarAnchor(container) {
      const bar = container.__pdDeckBar
      return bar && bar.parentNode === container ? bar : null
    }

    // The affordance is the card edge itself: a narrow strip that drops into a gradient
    // band with three travelling chevrons when the pointer arrives. It is absolutely
    // positioned so it never takes part in the column's flow.
    function ensureDeckBar(container) {
      let bar = deckBarOf(container)
      if (!bar) {
        // A deck-on bar lives inside the front card's cell, and that cell can be moved to
        // another stack before this container re-syncs. The bar still belongs to this
        // container: reclaim it from the moved cell instead of minting a second bar.
        const owned = container.__pdDeckBar
        if (owned && owned.hasAttribute && owned.hasAttribute('data-panel-dock-deck-bar')) {
          container.appendChild(owned)
          bar = owned
        }
      }
      if (bar) return bar
      // The strip is positioned against this column: without a positioning context it
      // resolved against the viewport and sat at y=-6, off screen (measured).
      if (typeof getComputedStyle === 'function') {
        const position = getComputedStyle(container).position
        if (position === 'static') container.style.position = 'relative'
      }
      bar = document.createElement('div')
      bar.setAttribute('data-panel-dock-deck-bar', '')
      bar.setAttribute('role', 'button')
      bar.setAttribute('tabindex', '-1')
      bar.setAttribute('aria-label', T('deckTip'))
      bar.appendChild(document.createElement('i'))
      bar.appendChild(document.createElement('i'))
      bar.appendChild(document.createElement('i'))
      bar.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        setDeckMode(!deckOn())
      })
      container.__pdDeckBar = bar
      container.appendChild(bar)
      return bar
    }

    function rotateDeck(container, step) {
      const key = deckKeyOf(container)
      const order = deck.order[key]
      if (!order || order.length < 2) return
      const at = order.indexOf(deck.front[key])
      const from = at < 0 ? 0 : at
      const next = (from + step + order.length) % order.length
      // The card being replaced first leans out to the left and dims (the "turning over"
      // beat), then drops to the back of the stack; everything else moves up one slot.
      deck.leaving[key] = { id: order[from], until: Date.now() + 170, dir: step >= 0 ? 1 : -1 }
      rememberFront(key, order[next])
      if (deck.resync) deck.resync()
      window.setTimeout(() => {
        if (deck.leaving[key] && Date.now() >= deck.leaving[key].until) {
          deck.leaving[key] = null
          if (deck.resync) deck.resync()
        }
      }, 180)
    }

    function wireDeckInput(container) {
      if (!container || container.__pdDeckWired) return
      container.__pdDeckWired = true
      container.addEventListener('wheel', (event) => {
        if (!deckOn()) return
        const key = deckKeyOf(container)
        const order = deck.order[key]
        if (!order || order.length < 2) return
        event.preventDefault()
        event.stopPropagation()
        const now = Date.now()
        if (now - deck.wheelAt < 130) return
        deck.wheelAt = now
        rotateDeck(container, event.deltaY > 0 ? 1 : -1)
      }, { passive: false })
      // A click on a rear card's strip promotes that card instead of reaching the card.
      container.addEventListener('pointerdown', (event) => {
        if (!deckOn()) return
        const key = deckKeyOf(container)
        const order = deck.order[key]
        if (!order || order.length < 2) return
        // Anything interactive keeps its own behaviour: only the front card is live (the
        // rest are inert), so a side-toggle press must never be swallowed here.
        const hit = event.target && event.target.closest
          ? event.target.closest('button,a,input,select,textarea,[role="button"],[data-panel-dock-toggle]')
          : null
        if (hit) return
        const box = container.getBoundingClientRect()
        const y = event.clientY - box.top
        const slot = Math.floor(y / DECK_STEP_Y)
        if (slot < 0 || slot >= order.length - 1) return
        const target = order[order.length - 1 - slot]
        event.preventDefault()
        event.stopPropagation()
        rememberFront(key, target)
        if (deck.resync) deck.resync()
      }, true)
    }

    // The strip must sit on the front card's own rectangle. It is positioned during the
    // layout pass, but by then the front card may still be animating into place (measured:
    // bar at y=121 while the front card had settled at 131), so this re-runs after the
    // transitions land.
    function alignDeckBar(container) {
      if (!container || !container.hasAttribute('data-panel-dock-deck')) return
      const key = deckKeyOf(container)
      const order = deck.order[key]
      const bar = deckBarOf(container)
      if (!order || !order.length || !bar) return
      const front = tray.cells.get(order[0])
      if (!front) return
      // Deck-on: the bar is a child of the front cell itself (same stacking context), so
      // its containing block is already the front card's rectangle.
      // Whatever cell currently owns the nested bar is the containing block: keep the bar
      // pinned to that cell's rectangle (the sync pass reparents it to the current front).
      if (bar.parentNode !== container) {
        bar.style.top = '0'
        bar.style.left = '0'
        bar.style.right = '0'
        bar.style.width = ''
        return
      }
      const containerBox = container.getBoundingClientRect()
      const frontBox = front.getBoundingClientRect()
      if (!frontBox.width) return
      bar.style.top = Math.round(frontBox.top - containerBox.top) + 'px'
      bar.style.left = Math.round(frontBox.left - containerBox.left) + 'px'
      bar.style.right = 'auto'
      bar.style.width = Math.round(frontBox.width) + 'px'
    }

    // Cards reach their real height asynchronously (data arrives after mount) and never
    // re-render the dock, so the deck height has to follow the front card's size.
    function refreshDeckHeight(container) {
      if (!container || !container.hasAttribute('data-panel-dock-deck')) return
      const key = deckKeyOf(container)
      const order = deck.order[key]
      if (!order || !order.length) return
      const front = tray.cells.get(order[0])
      if (!front) return
      alignDeckBar(container)
      const frontHeight = Math.round(front.getBoundingClientRect().height)
      if (!frontHeight) return
      // Same rule as syncDeck: the box ends at the lowest card bottom, using each cell's real
      // offset inside the container (a card's own height alone over-counts by its step).
      const step = container.hasAttribute('data-panel-dock-strip') ? DECK_STEP_Y : DECK_PEEK
      let bottom = frontHeight
      let tallest = frontHeight
      const containerTop = container.getBoundingClientRect().top
      for (const id of order) {
        const cell = tray.cells.get(id)
        if (!cell) continue
        const box = cell.getBoundingClientRect()
        if (!box.height) continue
        tallest = Math.max(tallest, Math.round(box.height))
        bottom = Math.max(bottom, Math.round(box.bottom - containerTop))
      }
      deck.stackHeights = deck.stackHeights || {}
      deck.stackHeights[key] = tallest
      const total = bottom
      const box = container.getBoundingClientRect()
      const room = box.top > 0 ? Math.max(0, Math.round(window.innerHeight - box.top - 8)) : 0
      // Only the band may cap: it has a fixed top. The sidebar stack is bottom-anchored,
      // so capping by (innerHeight - top) feeds back on itself -- smaller height pushes
      // the top down, which shrinks the room again (measured: 268px content collapsed to
      // an overflowing 201px box).
      const capped = container.hasAttribute('data-panel-dock-strip') && room > 0 && total > room
      const next = (capped ? room : total) + 'px'
      if (container.style.height !== next) container.style.height = next
      const overflow = capped ? 'auto' : ''
      if (container.style.overflowY !== overflow) container.style.overflowY = overflow
    }

    function watchDeckCells(container) {
      if (!container || typeof ResizeObserver === 'undefined') return
      if (!container.__pdDeckObserver) {
        container.__pdDeckObserver = new ResizeObserver(() => refreshDeckHeight(container))
      }
      const observer = container.__pdDeckObserver
      const seen = container.__pdDeckSeen || new Set()
      for (const kid of container.children) {
        if (!kid.hasAttribute || !kid.hasAttribute('data-panel-dock-cell')) continue
        if (seen.has(kid)) continue
        seen.add(kid)
        observer.observe(kid)
      }
      container.__pdDeckSeen = seen
    }

    // Undo every inline style the deck pass wrote to one card cell. Leaving the deck (or moving
    // a card into the panel section) must clear all of them: a partial reset left cards
    // absolutely positioned at the same origin (the old "all overlapping after undeck" report).
    function resetDeckCell(el) {
      if (!el) return
      el.style.position = ''
      el.style.left = ''
      el.style.right = ''
      el.style.top = ''
      el.style.bottom = ''
      el.style.width = ''
      el.style.height = ''
      el.style.minWidth = ''
      el.style.maxWidth = ''
      el.style.flex = '0 0 auto'
      el.style.transform = ''
      el.style.zIndex = ''
      el.style.clipPath = ''
      el.style.opacity = '1'
      el.style.transition = ''
      el.style.transformOrigin = ''
      el.style.pointerEvents = 'auto'
      el.removeAttribute('data-panel-dock-rear')
      const frame = el.firstElementChild
      if (frame && frame.hasAttribute && frame.hasAttribute('data-panel-dock-frame')) {
        frame.style.boxShadow = FRAME_STYLE.boxShadow
      }
    }

    function syncDeck(container, ids, active) {
      if (!container) return
      wireDeckInput(container)
      const key = deckKeyOf(container)
      const usable = active && deckOn() && ids.length >= 2
      const bar = ensureDeckBar(container)
      if (!usable) {
        if (bar.parentNode !== container) container.appendChild(bar)
        deck.order[key] = null
        container.removeAttribute('data-panel-dock-deck')
        container.style.perspective = ''
        container.style.transformStyle = ''
        container.style.height = ''
        bar.removeAttribute('data-panel-dock-deck-on')
        if (bar) {
          if (ids.length >= 2) bar.removeAttribute('data-panel-dock-hidden')
          else bar.setAttribute('data-panel-dock-hidden', '')
          bar.style.top = '0'
          bar.style.left = '0'
          bar.style.right = '0'
          bar.style.width = ''
        }
        container.style.overflowY = ''
        // The left stack is a full-width flex item of the host's footer action row; only
        // the strip/other containers drop their flex override on leaving the deck.
        if (container.hasAttribute('data-panel-dock-left')) container.style.setProperty('flex', '0 0 100%', 'important')
        else container.style.flex = ''
        container.style.minHeight = ''
        // Leaving the deck must undo EVERY inline style the deck pass writes (see resetDeckCell).
        for (const id of ids) resetDeckCell(tray.cells.get(id))
        return
      }
      const wechat = container.hasAttribute('data-panel-dock-strip')
      container.setAttribute('data-panel-dock-deck', '')
      // Keep the pile FLAT: with `preserve-3d` the browser sorts the cards by their Z
      // depth instead of by z-index, and a card that swings through a Z offset during the
      // flip gets painted under the whole pile (then snaps back when the animation ends).
      container.style.perspective = ''
      container.style.transformStyle = ''
      bar.setAttribute('data-panel-dock-deck-on', '')
      // The "hidden" flag is set when a side has fewer than two cards; nothing used to
      // clear it when cards arrived later, so the strip stayed display:none forever
      // (measured: 2 cards in the band, bar rect 0x0, hidden=true).
      bar.removeAttribute('data-panel-dock-hidden')
      let front = deck.front[key]
      // Only fall back when the remembered card is *gone from the dock*, and remember the
      // fallback so the order stops flickering between two choices while ids settle.
      if (!front || ids.indexOf(front) < 0) {
        front = ids[0]
        rememberFront(key, front)
      } else {
        deck.front[key] = front
      }
      const start = ids.indexOf(front)
      const order = ids.slice(start).concat(ids.slice(0, start))
      deck.order[key] = order
      let frontHeight = 0
      const heights = new Map()
      const leaving = deck.leaving[key]
      const leavingLive = Boolean(leaving && leaving.id && Date.now() < leaving.until)
      // Wheel down sends the front card out towards "backwards" of the stack (left / down);
      // wheel up mirrors it (right / up). Same beat, opposite direction.
      const leavingDir = leaving && leaving.dir < 0 ? -1 : 1
      const n = order.length
      order.forEach((id, position) => {
        const el = tray.cells.get(id)
        if (!el) return
        el.style.position = 'absolute'
        el.style.left = '0'
        el.style.right = '0'
        el.style.top = '0'
        el.style.transformOrigin = '50% 0%'
        el.style.zIndex = String(200 - position)
        const isLeaving = leavingLive && leaving.id === id && position !== 0
        if (isLeaving && wechat) {
          // Slide out to the LEFT while shrinking, then settle at the back of the stack.
          // A CSS transition cannot turn a corner mid-flight (it interpolates straight to
          // the target), which is why the card used to shrink in place; a keyframe
          // animation with a midpoint gives the "toss it back under the pile" arc.
          const slotTransform =
            'translate3d(' + (-position * DECK_STEP_X) + 'px,' +
            ((n - 1 - position) * DECK_STEP_Y) + 'px,0)' +
            ' rotate(' + (-position * DECK_REAR_TILT) + 'deg)'
          el.style.transition = 'none'
          el.style.transform = slotTransform
          el.style.opacity = '1'
          // Guard on playState, not on "an animation object exists": a cancelled or
          // finished animation never clears the slot when its element is re-created, and
          // every later rotation was silently skipped (measured: no 380ms animation in
          // document.getAnimations() after the first click).
          const running = deck.leavingAnim[key]
          const busy = running && running.playState === 'running'
          if (el.animate && !busy) {
            const width = el.offsetWidth || 300
            const frontTop = (n - 1) * DECK_STEP_Y
            const anim = el.animate([
              { transform: 'translate3d(0px,' + frontTop + 'px,0)', opacity: 1, offset: 0 },
              {
                // The card leans TOWARDS the way it is travelling: moving left tilts the top
                // edge left (negative CSS rotation), moving right tilts it right. The old
                // mirror kept the tilt on the opposite side of the motion, which is what
                // "the angle is wrong when it flips left/right" was about.
                transform: 'translate3d(' + Math.round(leavingDir * -width * 0.42) + 'px,' +
                  (frontTop + 10) + 'px,-150px) rotateY(' + (leavingDir * -16) + 'deg) rotate(' +
                  (leavingDir * -6) + 'deg) scale(.86)',
                opacity: 0.85,
                offset: 0.5,
              },
              { transform: slotTransform, opacity: 1, offset: 1 },
            ], { duration: 380, easing: 'cubic-bezier(.3,.7,.25,1)' })
            deck.leavingAnim[key] = anim
            anim.onfinish = () => {
              deck.leavingAnim[key] = null
              try { anim.cancel() } catch (e) {}
              el.style.transition = 'transform 260ms cubic-bezier(.2,.9,.25,1),opacity 160ms ease'
            }
          }
        } else if (isLeaving) {
          // Sidebar mirrors WeChat vertically: the front card slides DOWN while shrinking,
          // then settles at the back (the top strip). Same keyframe trick as the band --
          // a transition would interpolate straight to the target and read as "shrinking
          // in place", which is what the user complained about.
          const slotTransform = 'translateY(' + ((n - 1 - position) * DECK_PEEK) + 'px)'
          el.style.transition = 'none'
          el.style.transform = slotTransform
          el.style.opacity = '1'
          const running = deck.leavingAnim[key]
          const busy = running && running.playState === 'running'
          if (el.animate && !busy) {
            const height = el.offsetHeight || 160
            const frontTop = (n - 1) * DECK_PEEK
            const anim = el.animate([
              { transform: 'translateY(' + frontTop + 'px)', opacity: 1, offset: 0 },
              {
                transform: 'translateY(' +
                  (frontTop + leavingDir * Math.round(height * 0.34)) + 'px) scale(.9)',
                opacity: 0.9,
                offset: 0.5,
              },
              { transform: slotTransform, opacity: 1, offset: 1 },
            ], { duration: 360, easing: 'cubic-bezier(.3,.7,.25,1)' })
            deck.leavingAnim[key] = anim
            anim.onfinish = () => {
              deck.leavingAnim[key] = null
              try { anim.cancel() } catch (e) {}
              el.style.transition = 'transform 220ms cubic-bezier(.2,.8,.2,1),opacity 160ms ease'
            }
          }
        } else if (wechat) {
          // Right band: a physical stack -- cards behind sit right, very slightly up and
          // pushed back on Z so the perspective does the shrinking, with a small Y-fan.
          // Cards that have been pushed back sit at the BACK-LEFT, not back-right, and the
          // front card stays perfectly upright (position 0 => no rotation, no scale).
          // The cascade: back-left by DECK_STEP_X a level, up by DECK_STEP_Y a level. Aligned
          // corner modes were tried and dropped -- with a front card twice as tall as a rear
          // one, a pinned corner hides the short cards completely.
          const x = -position * DECK_STEP_X
          const y = (n - 1 - position) * DECK_STEP_Y
          el.style.transformOrigin = '50% 0%'
          el.style.transition = 'transform 260ms cubic-bezier(.2,.9,.25,1),opacity 160ms ease'
          el.style.transform =
            'translate3d(' + x + 'px,' + y + 'px,0)' +
            ' rotate(' + (-position * DECK_REAR_TILT) + 'deg)'
          el.style.opacity = '1'
        } else {
          // Sidebar: narrow and never overlapping the transcript, so it keeps the flat
          // strip stack (one full card + 24px tabs) instead of a fan.
          el.style.transition = 'transform 220ms cubic-bezier(.2,.8,.2,1),opacity 160ms ease'
          el.style.transform = 'translateY(' + ((n - 1 - position) * DECK_PEEK) + 'px)'
          el.style.opacity = '1'
        }
        // Nothing is clipped: in a real pile a short card on top does not shorten the long
        // one underneath, it just covers part of it. The cards are fully drawn and the
        // z-order does the covering; the container is sized to the tallest card so the
        // long one's bottom still lands inside the visible area.
        el.style.clipPath = ''
        heights.set(id, el.offsetHeight)
        // Only the front card is live. The rear cards keep hit-testing (a press on a
        // strip promotes that card) but every control inside them is disabled by CSS,
        // so the side-toggle of a card behind cannot switch sides any more.
        if (position === 0) el.removeAttribute('data-panel-dock-rear')
        else el.setAttribute('data-panel-dock-rear', '')
        const frame = el.firstElementChild
        if (frame && frame.hasAttribute && frame.hasAttribute('data-panel-dock-frame')) {
          const dark = hostIsDark()
          if (dark) frame.setAttribute('data-pd-dark', '')
          else frame.removeAttribute('data-pd-dark')
          frame.style.boxShadow = dark
            ? (position === 0 ? '0 8px 20px 0 rgba(0,0,0,0.62)' : '0 2px 8px 0 rgba(0,0,0,0.46)')
            : (position === 0 ? '0 8px 20px 0 rgba(0,0,0,0.16)' : '0 2px 8px 0 rgba(0,0,0,0.12)')
        }
        if (position === 0) frontHeight = el.offsetHeight
      })
      const step = wechat ? DECK_STEP_Y : DECK_PEEK

      // The affordance belongs to the card the user is looking at, not to the column:
      // align it with the front card's own rectangle (it used to start at the deepest
      // rear card's top edge, so it floated above the stack).
      const frontCell = tray.cells.get(order[0])
      if (bar && frontCell) {
        // R15 fix: in deck mode every cell is its own stacking context (absolute + transform +
        // z-index). As the container's child the bar (z-index 400) painted above the front
        // cell, trapping the card's z-index 410 controls inside it so they lost hit-testing
        // under the expanded bar. Moving the bar into the front cell puts bar (400) and
        // controls (410) in one stacking context: the bar still sits above the card body,
        // while the controls remain clickable above the bar.
        if (bar.parentNode !== frontCell) frontCell.appendChild(bar)
        bar.style.top = '0'
        bar.style.left = '0'
        bar.style.right = '0'
        bar.style.width = ''
        bar.style.borderRadius = '12px 12px 0 0'
      }
      // The stack is as tall as its TALLEST card, not as tall as the front one: otherwise
      // a tall card promoted to the front was clipped by a container sized for a short
      // predecessor, and the column jumped on every rotation. Left and right stacks keep
      // their own maximum.
      // The container ends where the LOWEST card bottom ends, computed from each card's own
      // offset: "tallest + (n-1)*step" double-counted, because the front card already sits
      // (n-1)*step further down. In the sidebar that surplus showed up as dead space between
      // the stack and the account row.
      let bottom = 0
      order.forEach((id, position) => {
        const h = heights.get(id) || 0
        if (h > 0) bottom = Math.max(bottom, (n - 1 - position) * step + h)
      })
      // The front card is translated by 0 (position 0), so it contributes its own height only.
      bottom = Math.max(bottom, frontHeight)
      const tallest = frontHeight
      deck.stackHeights = deck.stackHeights || {}
      deck.stackHeights[key] = tallest
      const total = bottom
      deck.frontHeights = deck.frontHeights || {}
      deck.frontHeights[key] = frontHeight
      const box = container.getBoundingClientRect()
      const room = box.top > 0 ? Math.max(0, Math.round(window.innerHeight - box.top - 8)) : 0
      // A deck taller than the column still has to be reachable; cap and scroll rather
      // than push the rear strips off the top of the screen.
      const capped = wechat && room > 0 && total > room
      container.style.height = total > 0 ? (capped ? room : total) + 'px' : ''
      container.style.overflowY = capped ? 'auto' : ''
      watchDeckCells(container)
      // The sidebar stack is a flex child sized to 100%; with an explicit height it still
      // keeps its full-line flex claim (1.6.0: inline-!important so no co-tenant can shrink it).
      if (container.hasAttribute('data-panel-dock-left')) container.style.setProperty('flex', '0 0 100%', 'important')
      else container.style.flex = ''
      // The new front card is measured before its un-clipped paint settles; without these
      // two follow-ups a tall card stayed visually cut until an unrelated resize.
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => refreshDeckHeight(container))
      window.setTimeout(() => refreshDeckHeight(container), 260)
    }

    function leftStackNode() {
      if (!tray.leftStack) {
        const el = document.createElement('div')
        el.setAttribute('data-panel-dock-left', '')
        el.style.cssText = [
          'display:flex', 'flex-direction:column', 'gap:' + STACK_GAP + 'px',
          'flex:0 0 100%', 'width:100%', 'min-width:0', 'box-sizing:border-box',
        ].join(';')
        // 1.6.0: claim the full footer line at inline-!important strength, so neither the
        // host nor any co-tenant's stylesheet can shrink the stack back into their row.
        for (const [key, value] of [['flex', '0 0 100%'], ['width', '100%'], ['max-width', '100%'], ['min-width', '0']]) el.style.setProperty(key, value, 'important')
        tray.leftStack = el
      }
      return tray.leftStack
    }

    // The sidebar column does not scroll on its own: the host lays it out with
    // overflow:visible and simply clips at the window edge, so a stack taller than the
    // space below it hides its last cards with no way to reach them (verified at
    // 1280x560: last card bottom 567 in a 560px viewport, no scrollable ancestor).
    // Cap the stack at the room that actually exists and let it scroll instead.
    function syncLeftStackScroll() {
      const el = tray.leftStack
      if (!el || !el.parentNode) return false
      const rect = el.getBoundingClientRect()
      if (rect.top <= 0 && rect.height === 0) return false
      const room = Math.max(0, Math.round(window.innerHeight - rect.top - 8))
      const over = el.scrollHeight > room + 0.5
      // Only write when the value actually changes: this function runs on ResizeObserver
      // deliveries for the stack itself, and unconditional style/attribute writes made every
      // delivery look like a fresh layout change (on DSH 0.4.0-rc.1 this surfaced as an
      // uncaught "ResizeObserver loop completed with undelivered notifications").
      const nextMaxHeight = over ? room + 'px' : ''
      if (el.style.maxHeight !== nextMaxHeight) el.style.maxHeight = nextMaxHeight
      const nextOverflow = over ? 'auto' : ''
      if (el.style.overflowY !== nextOverflow) el.style.overflowY = nextOverflow
      const nextScrollbar = over ? 'thin' : ''
      if (el.style.scrollbarWidth !== nextScrollbar) el.style.scrollbarWidth = nextScrollbar
      if (over) {
        if (!el.hasAttribute('data-panel-dock-left-scrolls')) el.setAttribute('data-panel-dock-left-scrolls', '')
      } else if (el.hasAttribute('data-panel-dock-left-scrolls')) {
        el.removeAttribute('data-panel-dock-left-scrolls')
      }
      return over
    }

    // ---- shared footer lane (1.6.0) ----------------------------------------------------
    // The host renders `sidebar.footer.action` as one horizontal flex row (no wrap, no
    // gap). Other plugins — installed or not, cooperating or not — put their own entries
    // into that same slot (a "Mobile access" button, chips, icons…). The dock's left cards
    // are full-width blocks, so sharing that row squeezed them to whatever was left over
    // (measured: 142.7px beside a 101.3px button, cards clipped/overflowing).
    //
    // The dock owns its stack's placement, so it settles the lane unilaterally instead of
    // asking co-tenants to yield: as soon as the left stack is mounted, mark the first
    // laid-out row ancestor of our slot as a wrapping row. Every occupant then takes the
    // line it needs; the stack itself claims a full line (flex-basis 100% + the stylesheet
    // guard in BAND_CSS, so even a co-tenant's `> * { flex: … !important }` cannot squeeze
    // it). This is structural: no plugin ids/classes are read, any number of arbitrary
    // sibling entries is handled, and the host row is restored the moment the dock leaves.
    let footerHost = null
    let footerHostSaved = null
    function releaseFooterHost() {
      if (!footerHost) return
      const el = footerHost
      try {
        el.removeAttribute('data-panel-dock-footer-host')
        if (footerHostSaved) {
          for (const key of Object.keys(footerHostSaved)) {
            const prev = footerHostSaved[key]
            if (prev.value) el.style.setProperty(key, prev.value, prev.priority)
            else el.style.removeProperty(key)
          }
        }
      } catch {}
      footerHost = null
      footerHostSaved = null
    }
    function syncFooterHost(active) {
      if (typeof document === 'undefined') return
      let row = null
      if (active && tray.leftStack && tray.leftStack.parentNode) {
        // Slot outlets are `display: contents` shells with no box; climb to the first
        // ancestor that actually lays out, and adopt it only if it is a flex row.
        let node = tray.leftStack
        for (let i = 0; i < 16 && node && node !== document.body; i++) {
          const parent = node.parentElement
          if (!parent) break
          const cs = getComputedStyle(parent)
          if (cs.display === 'contents') { node = parent; continue }
          if ((cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.indexOf('row') === 0) row = parent
          break
        }
      }
      if (row === footerHost) return
      releaseFooterHost()
      if (!row) return
      footerHost = row
      footerHostSaved = {}
      for (const [key, value] of [['flex-wrap', 'wrap'], ['row-gap', '4px']]) {
        footerHostSaved[key] = { value: row.style.getPropertyValue(key), priority: row.style.getPropertyPriority(key) }
        row.style.setProperty(key, value, 'important')
      }
      row.setAttribute('data-panel-dock-footer-host', '')
    }

    // The sidebar half is only a placeholder: the tray moves the cell containers in.
    function LeftSlot() {
      const ref = React.useRef(null)
      React.useEffect(() => {
        tray.leftSlot = ref.current
        if (tray.poke) tray.poke()
        return () => {
          if (tray.leftSlot === ref.current) tray.leftSlot = null
          releaseFooterHost()
        }
      }, [])
      return h('div', { 'data-panel-dock-left-slot': '', ref, style: { display: 'contents' } })
    }

    function TrayHost() {
      const all = useRegistry()
      const [anchors, setAnchors] = React.useState(() => measureAnchors())
      const [scrolls, setScrolls] = React.useState(false)
      const [, bump] = React.useState(0)
      const band = React.useRef(null)
      const measureStack = React.useRef(null)
      const lastPlacement = React.useRef({ left: [], right: [], inBand: false })
      const shownGeo = React.useRef(null)

      React.useEffect(() => {
        tray.poke = () => bump((n) => n + 1)
        return () => { tray.poke = null }
      }, [])

      const right = all.filter((panel) => sideOf(panel.id, panel.side) === 'right')
      const needsBand = right.length > 0
      // Style is read on every render (setStyle emits -> useRegistry re-renders).
      const panelMode = effectiveStyle() === 'b'

      React.useEffect(() => {
        // Nothing lives on the right: the anchors are irrelevant, and measuring them is a
        // full-document scan plus ~20 layout reads. Polling that while every card sits in
        // the sidebar made the dock the busiest thing on the page for no benefit.
        if (!needsBand) {
          setAnchors(null)
          return undefined
        }
        let raf = 0
        const sync = () => {
          raf = 0
          const next = measureAnchors()
          setAnchors((prev) => (sameAnchors(prev, next) ? prev : next))
          if (measureStack.current) measureStack.current()
          // Keep the portal container in the frame, right before rightbar-col: a host
          // re-render or view change that moves/replaces the frame would otherwise
          // orphan the portaled strip.
          bandPortalNode()
        }
        const schedule = () => { if (!raf) raf = requestAnimationFrame(sync) }
        schedule()
        window.addEventListener('resize', schedule)
        // The band's anchors move when the window resizes, when the right sidebar opens or
        // closes, or when the conversation column is dragged -- all of them resize the
        // column, so observing it replaces the old 700ms poll. The timer stays as a slow
        // safety net for anything that moves without changing the column's size.
        let observer = null
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(schedule)
        const tabs = document.querySelector('[data-conversation-tabs]')
          const column = tabs && (tabs.parentElement || tabs)
          if (column) observer.observe(column)
        }
        const timer = setInterval(schedule, 800)
        const unwatch = watchAnchorNodes(schedule)
        return () => {
          unwatch()
          window.removeEventListener('resize', schedule)
          if (observer) observer.disconnect()
          clearInterval(timer)
          if (raf) cancelAnimationFrame(raf)
        }
      }, [needsBand])

      const required = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_WIDTH_FLOOR,
        right.reduce((widest, panel) => Math.max(widest, panel.minWidth || DEFAULT_MIN_WIDTH), 0)))
      const plan = planBand(anchors, required)
      const baseTop = plan.mode === 'page' ? plan.pageTop : (anchors ? anchors.top : 8)
      const top = planTop(plan, anchors)
      const sunk = top > baseTop
      const aligned = sunk ? alignUnderPanel(anchors && anchors.aside, required, window.innerWidth) : null
      const bandHidden = bandHiddenFor(anchors)
      // In B the band is not rendered at all: right-side cards are placed into the panel
      // section's stack (tray.bSlot) by the placement effect below.
      const inBand = !panelMode && plan.mode !== 'fallback' && right.length > 0
      React.useEffect(() => { setFallback(!panelMode && plan.mode === 'fallback') }, [plan.mode, panelMode])
      React.useEffect(() => { try { stampTheme() } catch (e) {} }, [sunk, top, bandHidden])

      // The wheel/click path must not wait for a React render: it re-applies the deck
      // straight from the last placement it knows about.
      React.useEffect(() => {
        deck.resync = () => {
          const last = lastPlacement.current
          if (tray.leftStack) syncDeck(tray.leftStack, last.left, true)
          if (band.current) syncDeck(band.current, last.right, last.inBand)
        }
        return () => { deck.resync = null }
      }, [])

      // Placement: every frame after render, put each cell into the stack that owns it.
      React.useEffect(() => {
        const alive = new Set(all.map((panel) => panel.id))
        dropDeadCells(alive)
        const wantLeft = []
        const wantRight = []
        for (const panel of all) {
          const side = sideOf(panel.id, panel.side)
          // In B a right-side card stays "right" even while the host panel is closed (its
          // cell simply keeps living in the detached old stack); it never leaks into the
          // sidebar stack because the panel happened to be hidden.
          if (side === 'right' && (panelMode || inBand)) wantRight.push(panel.id)
          else wantLeft.push(panel.id)
        }
        if (wantLeft.length && tray.leftSlot) {
          const stack = leftStackNode()
          if (stack.parentNode !== tray.leftSlot) tray.leftSlot.appendChild(stack)
          wantLeft.forEach((id, index) => {
            const el = cellOf(id)
            const at = cellAt(stack, index)
            if (at !== el) stack.insertBefore(el, at || deckBarAnchor(stack) || null)
          })
        } else if (tray.leftStack && tray.leftStack.parentNode) {
          tray.leftStack.parentNode.removeChild(tray.leftStack)
        }
        // Claim / release the shared footer lane to match: active only while our left
        // stack is actually mounted in the host footer, never when every card is on the right.
        syncFooterHost(Boolean(wantLeft.length && tray.leftStack && tray.leftStack.parentNode))
        const bandEl = band.current
        if (bandEl) {
          wantRight.forEach((id, index) => {
            const el = cellOf(id)
            const at = cellAt(bandEl, index)
            if (at !== el) bandEl.insertBefore(el, at || deckBarAnchor(bandEl) || null)
          })
        }
        // B: right-side cards live in the stack that the panel section rendered. While the
        // panel is closed tray.bSlot is null and the cells stay where they are (detached
        // with the old stack) -- mounted, so card state and data survive the panel toggle.
        const bEl = panelMode ? tray.bSlot : null
        if (bEl) {
          wantRight.forEach((id, index) => {
            const el = cellOf(id)
            const at = cellAt(bEl, index)
            if (at !== el) bEl.insertBefore(el, at || deckBarAnchor(bEl) || null)
          })
        }
        // Deck last: it needs the cells already in their containers to measure the front
        // card and to compute the strips. The panel section keeps the plain list (the deck's
        // edge-swipe belongs to the band), so it is never handed to syncDeck: that would
        // inject a deck bar and wheel handlers into the host's section. Instead reset any
        // deck inline styles a cell carried over from the band/left stack before it moved.
        lastPlacement.current = { left: wantLeft, right: wantRight, inBand }
        if (tray.leftStack) syncDeck(tray.leftStack, wantLeft, true)
        if (bandEl) syncDeck(bandEl, wantRight, inBand)
        if (panelMode) for (const id of wantRight) resetDeckCell(tray.cells.get(id))
        if (wantLeft.length && !deckOn()) syncLeftStackScroll()
      })

      // The stack scrolls only when the cards outgrow the column (see SHADOW_GUTTER).
      React.useEffect(() => {
        const el = band.current
        const measure = () => {
          if (!el) { setScrolls(false); return }
          const column = Math.max(0, window.innerHeight - 8 - top)
          const next = stackedHeight(el) > column + 0.5
          setScrolls((prev) => (prev === next ? prev : next))
        }
        measureStack.current = measure
        measure()
        // The left stack is not covered by the band's own observer above.
        if (!deckOn()) syncLeftStackScroll()
        if (typeof ResizeObserver === 'undefined') return () => { measureStack.current = null }
        let raf = 0
        const observer = new ResizeObserver(() => {
          measure()
          // The stack is an observed target, so its inline maxHeight/overflow must not be
          // written inside its own RO delivery: defer to the next animation frame. This is
          // also what keeps DSH 0.4.0-rc.1 free of "ResizeObserver loop completed with
          // undelivered notifications" when the session panel opens and the left stack mounts.
          if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncLeftStackScroll() })
        })
        if (el) for (const kid of el.children) observer.observe(kid)
        if (tray.leftStack) observer.observe(tray.leftStack)
        return () => { observer.disconnect(); if (raf) cancelAnimationFrame(raf); measureStack.current = null }
      }, [inBand, right.length, top])

      // Cards in detached containers look perfectly healthy from the registry side, so
      // say it out loud once if nothing ever mounted a host for them.
      React.useEffect(() => {
        if (all.length === 0) return undefined
        const timer = setTimeout(() => {
          if (!tray.leftSlot && !band.current) {
            try {
              console.error('[panel-dock] ' + all.length + ' card(s) registered but no host slot is mounted (sidebar footer / overlay).')
            } catch {}
          }
        }, 1500)
        return () => clearTimeout(timer)
      }, [all.length])

      React.useEffect(() => () => {
        for (const el of tray.cells.values()) if (el.parentNode) el.parentNode.removeChild(el)
        tray.cells.clear()
        if (tray.leftStack && tray.leftStack.parentNode) tray.leftStack.parentNode.removeChild(tray.leftStack)
        tray.leftStack = null
        releaseFooterHost()
        if (tray.portal && tray.portal.parentNode) tray.portal.parentNode.removeChild(tray.portal)
        tray.portal = null
      }, [])

      const nodes = []
      if (inBand) {
        // Portaled into the app frame right before rightbar-col (see bandPortalNode);
        // there z-index auto lets the sidebar's layer cover the band like it covers
        // the session panel. Overlay-slot fallback keeps the old 10000.
        const portalHost = createPortal ? bandPortalNode() : null
        const style = {
          position: 'fixed',
          top,
          bottom: 8,
          display: 'flex',
          flexDirection: 'column',
          gap: STACK_GAP,
          minWidth: 0,
          boxSizing: 'border-box',
          overflow: 'visible',
          pointerEvents: 'none',
          zIndex: portalHost ? 'auto' : 10000,
          '--pd-scroll-gutter': (scrolls ? SHADOW_GUTTER : 0) + 'px',
          '--pd-required-width': required + 'px',
        }
        style.width = aligned ? aligned.width : plan.width
        if (aligned) style.left = aligned.left
        else if (plan.mode === 'inner') style.left = plan.left
        else style.right = Math.max(GAP, window.innerWidth - plan.rightEdge)
        if (scrolls) {
          const gutter = SHADOW_GUTTER
          style.top = top - gutter
          style.height = Math.max(0, window.innerHeight - 8 - top) + gutter * 2
          style.bottom = 'auto'
          style.width = (aligned ? aligned.width : plan.width) + gutter * 2
          if (style.left !== undefined) style.left -= gutter
          if (style.right !== undefined) style.right -= gutter
          style.padding = gutter
          style.overflowY = 'auto'
          style.overflowX = 'hidden'
          style.scrollbarWidth = 'none'
        }
        // Same freeze as RightHost: while the band is out of sight (no session panel on
        // this view) keep the last visible box so cards that measure their own width do
        // not flip layout and back when the view returns. The CSS :has() rule hides it.
        let bandStyle = style
        if (bandHidden) {
          if (shownGeo.current) bandStyle = shownGeo.current
        } else {
          shownGeo.current = Object.assign({}, style)
        }
        const bandEl = h('div', {
          key: 'band',
          'data-panel-dock-strip': '',
          'data-panel-dock-sunk': sunk ? '' : undefined,
          'data-panel-dock-hidden': bandHidden && !ANCHOR_OK ? '' : undefined,
          'data-panel-dock-scrolls': scrolls ? '' : undefined,
          ref: band,
          style: bandStyle,
        })
        nodes.push(portalHost ? createPortal(bandEl, portalHost, 'band') : bandEl)
      }
      const lastRightId = right.length ? right[right.length - 1].id : null
      const toggleFor = (panel) => {
        if (!styleAvailable() || panel.id !== lastRightId) return null
        if (panelMode) return 'down'
        return inBand ? 'up' : null
      }
      for (const panel of all) {
        nodes.push(createPortal(h(CardBoundary, {
          key: panel.id + ':' + revisionOf(panel.id),
          id: panel.id,
          fallback: () => errorCard(panel),
        }, renderPanel(panel, toggleFor(panel))), cellOf(panel.id), panel.id))
      }
      return h(React.Fragment, null, nodes)
    }


    // CardShell: the one shared top bar for a 侧栏卡片 (a card the dock hosts). It is NOT
    // a layout container -- the card still renders its own frame and body; the shell is
    // only the row above them: [logo = side toggle] [title] [version] ... [actions].
    const SHELL_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      minWidth: 0,
      marginBottom: 6,
      color: 'var(--dsw-alias-label-primary)',
    }
    const SHELL_TOGGLE_STYLE = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 18,
      height: 18,
      padding: 0,
      border: 0,
      borderRadius: 4,
      background: 'transparent',
      color: 'inherit',
      cursor: 'pointer',
      flex: '0 0 auto',
    }
    const SHELL_TITLE_STYLE = {
      fontSize: 13,
      fontWeight: 600,
      lineHeight: 1.2,
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      minWidth: 0,
    }
    const SHELL_VERSION_STYLE = {
      fontSize: 10,
      fontWeight: 400,
      lineHeight: 1.2,
      color: 'var(--dsw-alias-label-secondary)',
      flex: '0 0 auto',
    }
    const SHELL_ACTIONS_STYLE = { display: 'inline-flex', alignItems: 'center', gap: 4, flex: '0 0 auto' }

    // Monochrome logo that doubles as the side toggle: a panel glyph with an arrow
    // pointing at the side the card would move to.
    function shellLogo(docked) {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('rect', { x: 1.6, y: 2.6, width: 12.8, height: 10.8, rx: 2.4, stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', { d: docked ? 'M10.4 2.8 V13.2' : 'M5.6 2.8 V13.2', stroke: 'currentColor', strokeWidth: 1.3 }),
        h('path', {
          d: docked ? 'M7.1 6.4 L5.3 8 L7.1 9.6' : 'M8.9 6.4 L10.7 8 L8.9 9.6',
          stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        }),
      )
    }

    // Header only, by design: the card renders its own frame and body *under* this row.
    // Children are deliberately not rendered -- but silently dropping them would be the
    // worst kind of bug, so passing them is reported once per card instead of ignored.
    const shellWarned = new Set()

    function CardShell(props) {
      const id = props.id
      if (props.children !== undefined && props.children !== null && !shellWarned.has(id)) {
        shellWarned.add(id)
        try {
          console.warn('[panel-dock] CardShell renders the header row only; put your body next to it, not inside it (card: ' + id + ').')
        } catch {}
      }
      const [, force] = React.useState(0)
      React.useEffect(() => subscribe(() => force((n) => n + 1)), [])
      const panel = registry.get(id)
      const preferred = sideOf(id, panel ? panel.side : 'left')
      const side = effectiveSide(id)
      const docked = side === 'right'
      const blocked = preferred !== side
      const title = props.title || (panel && panel.title) || id
      const version = props.version || (panel && panel.version) || null
      const label = blocked ? T('bandUnavailable') : (docked ? T('toLeft') : T('toRight'))
      return h('div', {
        'data-panel-dock-shell': id,
        style: Object.assign({}, SHELL_STYLE, props.style),
      },
        h('button', {
          type: 'button',
          'data-panel-dock-shell-toggle': '',
          'aria-label': label,
          title: label,
          disabled: blocked,
          onClick: () => { try { if (!blocked) toggleSide(id) } catch {} },
          style: blocked ? Object.assign({}, SHELL_TOGGLE_STYLE, { opacity: 0.4, cursor: 'default' }) : SHELL_TOGGLE_STYLE,
        }, shellLogo(docked)),
        h('span', { style: SHELL_TITLE_STYLE, title }, title),
        version ? h('span', { style: SHELL_VERSION_STYLE }, 'v' + version) : null,
        h('span', { style: { flex: '1 1 auto', minWidth: 0 } }),
        props.actions ? h('span', { style: SHELL_ACTIONS_STYLE }, props.actions) : null,
      )
    }


    // ---- crash isolation ----
    // The host treats a slot entry that throws as broken and drops the *whole entry*:
    // one bad card used to take every card down with it, and nothing recovered until a
    // reload. Each card therefore gets its own boundary, and each slot entry is sealed
    // so a dock bug cannot be mistaken for a broken host slot.
    class CardBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }
      static getDerivedStateFromError() {
        return { failed: true }
      }
      componentDidCatch(error) {
        try { console.error('[panel-dock] card crashed and was isolated: ' + this.props.id, error) } catch {}
      }
      render() {
        if (!this.state.failed) return this.props.children
        return this.props.fallback ? this.props.fallback() : null
      }
    }

    function errorCard(panel) {
      return h('div', {
        'data-panel-dock-item': panel.id,
        'data-panel-dock-error': '',
        style: {
          width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '8px 9px',
          border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 12,
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: 11, lineHeight: 1.35, pointerEvents: 'auto',
        },
      }, (panel.title || panel.id) + ' · ' + T('cardCrashed'))
    }

    // Re-registering an id means a new component: remount the boundary instead of leaving
    // it stuck in the failed state forever.
    const revisions = new Map()
    function revisionOf(id) {
      return revisions.get(id) || 0
    }

    // ---- B: the dock's one section inside the host session panel ----------------------
    // The host owns the chrome (title, fold arrow, drag grip, scrolling) and mounts this
    // component only while the panel is visible. It renders an empty stack; TrayHost's
    // placement effect moves the right-side cards' cell containers into it -- the very same
    // containers the band and the left stack use, so switching A <-> B moves DOM nodes
    // without remounting a card (state, fetch timers and scroll positions stay).
    function DockSection() {
      useRegistry()
      const ref = React.useRef(null)
      React.useEffect(() => {
        const node = ref.current
        if (!node) return undefined
        tray.bSlot = node
        if (tray.poke) tray.poke()
        return () => {
          if (tray.bSlot === node) tray.bSlot = null
          if (tray.poke) tray.poke()
        }
      })
      if (effectiveStyle() !== 'b') return null
      if (!panels().some((panel) => sideOf(panel.id, panel.side) === 'right')) return null
      return h('div', { 'data-panel-dock-b': '', ref })
    }

    // Settings page (settings.section list): the durable, global home of the dock layout.
    // 1.3.0 turns it from a bare A/B pair into three things a user can actually act on:
    //   - dock style, as two plain-language option cards with tiny wireframe previews;
    //   - a degraded-state notice only when a saved B cannot run on this host;
    //   - a Card placement list covering every registered card, with one universal
    //     left/right control per card (works even while B's host panel is closed).
    // Every string goes through T() -> ctx.locale (zh/en), so the page follows the host
    // language with no language picker and no language preference of its own.
    function DockSettings() {
      const listed = useRegistry()
      const pref = readStylePreference()
      const current = effectiveStyle()
      const avail = styleAvailable()
      const degraded = pref === 'b' && !avail
      const primary = 'var(--dsw-alias-label-primary, rgba(15,23,42,.9))'
      const secondary = 'var(--dsw-alias-label-secondary, rgba(15,23,42,.6))'
      const tertiary = 'var(--dsw-alias-label-tertiary, rgba(15,23,42,.45))'
      const line = 'var(--dsw-alias-border-l1, rgba(15,23,42,.12))'
      const surface = 'var(--dsw-alias-bg-layer-1, rgba(255,255,255,.72))'
      const wash = 'var(--dsw-alias-bg-layer-2, rgba(15,23,42,.06))'
      const brand = 'var(--dsw-alias-brand-primary, #2563eb)'

      const previewFrame = {
        display: 'flex', gap: 6, height: 94, width: '100%', padding: 8, boxSizing: 'border-box',
        borderRadius: 8, background: 'color-mix(in srgb, ' + primary + ' 5%, transparent)',
        color: 'var(--dsw-alias-label-primary, rgba(15,23,42,.85))', overflow: 'hidden', pointerEvents: 'none',
      }
      const previewChat = h('div', {
        style: { flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, padding: '7px 8px', borderRadius: 6, background: surface, border: '1px solid ' + line },
      },
        h('div', { style: { fontSize: 10, lineHeight: '12px', fontWeight: 600, color: tertiary } }, T('previewChat')),
        h('div', { style: { width: '72%', height: 3, borderRadius: 2, background: 'currentColor', opacity: .14 } }),
        h('div', { style: { width: '48%', height: 3, borderRadius: 2, background: 'currentColor', opacity: .10 } }),
      )
      const preview = (kind) => {
        if (kind === 'a') {
          return h('div', { 'data-panel-dock-preview': 'a', 'aria-hidden': true, style: previewFrame }, previewChat,
            h('div', { style: { flex: '0 0 34%', minWidth: 56, display: 'flex', flexDirection: 'column', gap: 4, padding: '2px 0' } },
              [0, 1, 2].map((i) => h('div', { key: i, style: { flex: '1 1 0', borderRadius: 5, background: surface, border: '1px solid ' + line, boxShadow: '0 1px 2px rgba(0,0,0,.06)' } }))
            )
          )
        }
        return h('div', { 'data-panel-dock-preview': 'b', 'aria-hidden': true, style: previewFrame }, previewChat,
          h('div', { style: { flex: '0 0 40%', minWidth: 74, display: 'flex', flexDirection: 'column', gap: 3, padding: '6px 7px', borderRadius: 6, background: surface, border: '1px solid ' + line } },
            h('div', { style: { fontSize: 10, lineHeight: '12px', fontWeight: 600, color: tertiary } }, T('previewEnv')),
            h('div', { style: { width: '78%', height: 4, borderRadius: 2, background: 'currentColor', opacity: .10 } }),
            h('div', { style: { height: 1, background: line, margin: '2px 0' } }),
            h('div', { style: { fontSize: 10, lineHeight: '12px', fontWeight: 600, color: tertiary } }, T('previewPlugins')),
            [.12, .10, .07].map((opacity, i) => h('div', { key: i, style: { width: '100%', height: 7, borderRadius: 3, background: 'currentColor', opacity } }))
          )
        )
      }
      const option = (value, title, tag, desc, disabled) => {
        const active = current === value && !disabled
        return h('button', {
          key: value,
          type: 'button',
          role: 'radio',
          'aria-checked': active,
          'data-panel-dock-style-option': value,
          disabled,
          onClick: () => { if (!disabled) setStyle(value) },
          style: {
            display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 9, width: '100%', minWidth: 0,
            textAlign: 'left', padding: 12, borderRadius: 12, font: 'inherit',
            cursor: disabled ? 'not-allowed' : 'pointer', color: primary,
            border: '1px solid ' + (active ? brand : line),
            background: active ? 'color-mix(in srgb, ' + brand + ' 6%, transparent)' : 'transparent',
            boxShadow: active ? 'inset 0 0 0 1px ' + brand : 'none',
            opacity: disabled ? 0.55 : 1,
            transition: 'border-color 120ms ease, background-color 120ms ease',
          },
        },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
          h('span', {
            'aria-hidden': true,
            style: {
              flex: '0 0 auto', width: 14, height: 14, borderRadius: '50%', boxSizing: 'border-box',
              border: '1.5px solid ' + (active ? brand : tertiary),
              background: active ? brand : 'transparent',
              boxShadow: active ? 'inset 0 0 0 2.5px var(--dsw-alias-bg-layer-1, #fff)' : 'none',
            },
          }),
          h('span', { style: { flex: '1 1 auto', minWidth: 0, fontSize: 13, fontWeight: 600, lineHeight: '18px' } }, title),
          h('span', { style: { flex: '0 0 auto', fontSize: 10.5, lineHeight: '16px', padding: '1px 7px', borderRadius: 999, border: '1px solid ' + line, color: secondary, whiteSpace: 'nowrap' } }, tag)
        ),
        preview(value),
        h('span', { style: { fontSize: 12, lineHeight: 1.5, color: secondary } }, desc))
      }

      const rightCount = listed.filter((p) => sideOf(p.id, p.side) === 'right').length
      const leftCount = listed.length - rightCount
      const hasCustomLayout = pref !== 'a' || listed.some((p) => sideOf(p.id, p.side) !== (p.side === 'right' ? 'right' : 'left'))
      const cardTitle = (p) => p.title || p.id
      const statusOf = (p) => {
        if (sideOf(p.id, p.side) !== 'right') return T('cardOnLeft')
        return current === 'b' ? T('cardInPanelB') : T('cardInRailA')
      }
      const sideChoice = (p, value) => {
        const active = sideOf(p.id, p.side) === value
        const label = value === 'left' ? T('sideLeftChoice') : T('sideRightChoice')
        const action = value === 'left' ? T('toLeft') : T('toRight')
        return h('button', {
          key: value,
          type: 'button',
          'data-panel-dock-card-side': value,
          'aria-pressed': active,
          'aria-label': action + ' — ' + cardTitle(p),
          title: action,
          onClick: () => { if (!active) setSide(p.id, value) },
          style: {
            appearance: 'none', border: '1px solid ' + (active ? 'var(--dsw-alias-border-l2, rgba(15,23,42,.18))' : 'transparent'),
            borderRadius: 6, padding: '3px 8px', font: 'inherit', fontSize: 11.5, lineHeight: '16px',
            fontWeight: active ? 600 : 400, color: active ? primary : secondary,
            background: active ? wash : 'transparent', cursor: active ? 'default' : 'pointer',
            whiteSpace: 'nowrap', transition: 'background-color 120ms ease, color 120ms ease',
          },
        }, label)
      }
      const cardRows = listed.length === 0
        ? h('div', { 'data-panel-dock-cards-empty': '', style: { fontSize: 12, lineHeight: 1.5, color: secondary, padding: '10px 4px' } }, T('cardsEmpty'))
        : h('div', { 'data-panel-dock-card-list': '', style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
            listed.map((p, i) => h('div', {
              key: p.id, 'data-panel-dock-card-row': p.id,
              style: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, padding: '10px 4px', borderTop: i === 0 ? 'none' : '1px solid ' + line },
            },
              h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 auto', minWidth: 0 } },
                h('div', { style: { fontSize: 13, fontWeight: 500, lineHeight: '18px', color: primary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, cardTitle(p)),
                h('div', { style: { fontSize: 11.5, lineHeight: '16px', color: secondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, statusOf(p))
              ),
              h('div', {
                role: 'group', 'aria-label': cardTitle(p),
                style: { flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', gap: 2, padding: 2, borderRadius: 8, border: '1px solid ' + line, background: 'transparent' },
              }, sideChoice(p, 'left'), sideChoice(p, 'right'))
            ))
          )
      const degradedBanner = degraded
        ? h('div', {
            role: 'status', 'data-panel-dock-degraded': '',
            style: {
              display: 'flex', alignItems: 'flex-start', gap: 8, padding: '9px 11px', marginTop: 10, borderRadius: 10,
              border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b45309) 35%, ' + line + ')',
              background: 'color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b45309) 8%, transparent)',
              fontSize: 12, lineHeight: 1.55, color: primary,
            },
          },
          h('span', { 'aria-hidden': true, style: { flex: '0 0 auto', width: 16, height: 16, marginTop: 1, borderRadius: '50%', border: '1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary, #b45309) 55%, transparent)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 10.5, fontWeight: 700, lineHeight: 1 } }, '!'),
          h('span', { style: { minWidth: 0 } }, T('degradedB')))
        : null
      return h('div', {
        'data-panel-dock-settings': '',
        style: { display: 'flex', flexDirection: 'column', gap: 16, padding: '4px 0 12px', width: '100%', maxWidth: 720, boxSizing: 'border-box', color: primary },
      },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          h('div', { role: 'heading', 'aria-level': 2, style: { fontSize: 18, fontWeight: 600, lineHeight: '26px', letterSpacing: '-0.01em', color: primary } }, T('settingsTitle')),
          h('div', { style: { fontSize: 12.5, lineHeight: 1.6, color: secondary } }, T('settingsLead'))
        ),
        h('section', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
          h('div', { role: 'heading', 'aria-level': 3, style: { fontSize: 13, fontWeight: 600, lineHeight: '20px', color: primary, marginBottom: 8 } }, T('dockStyleLabel')),
          h('div', { role: 'radiogroup', 'aria-label': T('dockStyleLabel'), style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, alignItems: 'stretch' } },
            option('a', T('modeA'), T('modeATag'), T('modeADesc'), false),
            option('b', T('modeB'), T('modeBTag'), avail ? T('modeBDesc') : T('modeBUnsupported'), !avail)
          ),
          degradedBanner,
          h('div', { style: { fontSize: 11.5, lineHeight: 1.5, color: tertiary, marginTop: 8 } }, T('quickSwitchHint'))
        ),
        h('div', { style: { height: 1, background: line, margin: '0 0' } }),
        h('section', { style: { display: 'flex', flexDirection: 'column', minWidth: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 4 } },
            h('div', { role: 'heading', 'aria-level': 3, style: { fontSize: 13, fontWeight: 600, lineHeight: '20px', color: primary } }, T('cardsLabel')),
            h('div', { 'data-panel-dock-cards-count': '', style: { fontSize: 11.5, lineHeight: '16px', color: tertiary, fontVariantNumeric: 'tabular-nums' } },
              T('cardsCount').replace('{right}', String(rightCount)).replace('{left}', String(leftCount)))
          ),
          cardRows,
          current === 'b' && rightCount > 0
            ? h('div', { style: { fontSize: 11.5, lineHeight: 1.5, color: secondary, padding: '2px 4px 0' } }, T('cardsNoteB'))
            : null
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginTop: 2 } },
          hasCustomLayout
            ? h('button', {
                type: 'button', 'data-panel-dock-restore-defaults': '', onClick: () => resetLayoutDefaults(),
                style: { appearance: 'none', border: 0, padding: 0, background: 'transparent', font: 'inherit', fontSize: 11.5, lineHeight: '16px', color: secondary, textDecoration: 'underline', textUnderlineOffset: '2px', cursor: 'pointer' },
              }, T('restoreDefaults'))
            : h('span', null),
          h('span', { style: { fontSize: 11, lineHeight: '16px', color: tertiary, fontVariantNumeric: 'tabular-nums' } }, 'dsh-panel-dock v' + VERSION)
        )
      )
    }

    // A sealed slot entry renders nothing instead of throwing into the host.
    function seal(Component, name, Alt) {
      return function SealedSlot() {
        return h(CardBoundary, { id: name, fallback: Alt ? () => h(Alt) : null }, h(Component))
      }
    }

    function effectiveSide(id) {
      const panel = registry.get(id)
      const preferred = sideOf(id, panel ? panel.side : 'left')
      if (preferred !== 'right') return preferred
      // The panel section is a real right-hand home: the band's "no room" fallback must not
      // pretend these cards landed on the left while B is in effect.
      if (effectiveStyle() === 'b') return 'right'
      return placement.fallback ? 'left' : preferred
    }

    // The band floats over the transcript, so a card that swallows the pointer is
    // worse than one that merely looks solid. Hovering dims it to show what it covers;
    // it stays hit-testable (click-through is self-contradictory in CSS: an element
    // that ignores the pointer can never observe hover, so it would flicker).
    // ---- dock hover cards (1.5.0) ------------------------------------------------------
    // Native title tooltips (and the host's own small bubble) are anchored on the pointer:
    // they cover the control being inspected and the pointer sits on top of their text.
    // The dock's own controls get one rounded card placed beside the card or rail instead,
    // clear of both the hovered control and the cursor. The host session-panel toggle is
    // included: its bubble is hidden only while our card for that button is showing.
    const HOST_TIP_HIDE_ATTR = 'data-pd-hide-host-tip'
    function installDockTips() {
      if (typeof document === 'undefined' || typeof window === 'undefined') return undefined
      const tip = document.createElement('div')
      tip.setAttribute('data-pd-dock-tip', '')
      tip.setAttribute('role', 'tooltip')
      tip.setAttribute('aria-hidden', 'true')
      Object.assign(tip.style, {
        position: 'fixed', left: '0px', top: '0px', zIndex: '2147483000',
        display: 'none', boxSizing: 'border-box', maxWidth: '340px',
        padding: '9px 13px', borderRadius: '12px',
        background: 'linear-gradient(180deg, #252b34 0%, #1d222a 100%)',
        color: '#eef2f7', border: '1px solid rgba(255,255,255,0.13)',
        boxShadow: '0 12px 30px rgba(0,0,0,0.50), 0 2px 8px rgba(0,0,0,0.35)',
        font: '500 12px/1.45 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif',
        letterSpacing: '0.005em', whiteSpace: 'nowrap', pointerEvents: 'none', userSelect: 'none',
        colorScheme: 'dark',
      })
      document.body.appendChild(tip)
      let active = null, timer = 0, shown = false
      const place = () => {
        if (!active || !tip.isConnected) return
        const r = active.getBoundingClientRect()
        const w = tip.offsetWidth, h = tip.offsetHeight
        const vw = window.innerWidth || 1280, vh = window.innerHeight || 720
        const margin = 8, gap = 10
        let box = r
        if (active.hasAttribute('data-panel-dock-style-toggle')) {
          const frame = active.closest('[data-panel-dock-frame]')
          if (frame) box = frame.getBoundingClientRect()
        }
        const toLeft = box.left + box.width / 2 > vw / 2
        let left = toLeft ? box.left - gap - w : box.right + gap
        let top = r.top + r.height / 2 - h / 2
        if (left < margin || left + w > vw - margin) {
          // No room beside the card: fall back above/below the control, never over it.
          left = Math.min(Math.max(r.left + r.width / 2 - w / 2, margin), Math.max(margin, vw - w - margin))
          const below = r.bottom + gap
          top = below + h <= vh - margin ? below : r.top - gap - h
        }
        top = Math.min(Math.max(top, margin), Math.max(margin, vh - h - margin))
        tip.style.left = Math.round(left) + 'px'
        tip.style.top = Math.round(top) + 'px'
      }
      const hide = () => {
        if (timer) { clearTimeout(timer); timer = 0 }
        if (!shown && !active) return
        active = null; shown = false
        tip.style.display = 'none'
        try { document.documentElement.removeAttribute(HOST_TIP_HIDE_ATTR) } catch {}
      }
      const labelFor = (el) => {
        if (el.hasAttribute('data-panel-dock-deck-bar')) return T('deckTip')
        if (el.hasAttribute('data-panel-dock-style-toggle')) {
          return T(el.getAttribute('data-panel-dock-style-toggle') === 'down' ? 'btnToBand' : 'btnToPanel')
        }
        if (el.hasAttribute('data-session-panel-toggle')) {
          return T(el.getAttribute('aria-expanded') === 'true' ? 'panelHide' : 'panelShow')
        }
        return ''
      }
      const targetOf = (node) => (node && node.closest ? node.closest('[data-panel-dock-deck-bar],[data-panel-dock-style-toggle],[data-session-panel-toggle]') : null)
      const onOver = (event) => {
        const el = targetOf(event.target)
        if (!el || el === active) return
        if (shown) hide()
        if (timer) { clearTimeout(timer); timer = 0 }
        active = el
        timer = setTimeout(() => {
          timer = 0
          if (!active || !active.isConnected) return
          const text = labelFor(active)
          if (!text) { active = null; return }
          tip.textContent = text
          if (active.hasAttribute('data-session-panel-toggle')) {
            try { document.documentElement.setAttribute(HOST_TIP_HIDE_ATTR, '') } catch {}
          }
          tip.style.display = 'block'
          place()
          shown = true
        }, 130)
      }
      const onOut = (event) => {
        if (!active) return
        const to = event.relatedTarget
        if (to && active.contains(to)) return
        hide()
      }
      const onKey = (event) => { if (event.key === 'Escape') hide() }
      // Clicking/pressing the control dismisses its card at once: a stale '显示会话面板' must
      // not stay up after the panel has opened, nor a '收进会话面板' after the style flipped.
      const onDown = (event) => { if (active && (active === event.target || active.contains(event.target))) hide() }
      document.addEventListener('pointerdown', onDown, true)
      document.addEventListener('pointerover', onOver, true)
      document.addEventListener('pointerout', onOut, true)
      document.addEventListener('focusin', onOver, true)
      document.addEventListener('focusout', onOut, true)
      window.addEventListener('scroll', hide, true)
      window.addEventListener('resize', hide)
      document.addEventListener('keydown', onKey, true)
      return () => {
        hide()
        document.removeEventListener('pointerdown', onDown, true)
        document.removeEventListener('pointerover', onOver, true)
        document.removeEventListener('pointerout', onOut, true)
        document.removeEventListener('focusin', onOver, true)
        document.removeEventListener('focusout', onOut, true)
        window.removeEventListener('scroll', hide, true)
        window.removeEventListener('resize', hide)
        document.removeEventListener('keydown', onKey, true)
        try { tip.remove() } catch {}
      }
    }

    const BAND_CSS = [
      // Hover used to fade the whole card to 45%, text included. Only the surface goes
      // translucent now: the content stays at full opacity, so the card reads as glass
      // over the transcript instead of as a disabled control.
      '[data-panel-dock-strip] [data-panel-dock-cell] > [data-panel-dock-frame]{',
      'transition:background-color 140ms ease,box-shadow 140ms ease,border-color 140ms ease;}',
      // !important is required: the frame's background/border/shadow are written inline by
      // renderPanel, and an inline declaration beats a plain CSS rule (measured: the card
      // stayed opaque with the rule present).
      // Stacked mode is for cycling cards: a card that fades while you reach for the
      // wheel only adds noise, so the glass hover is limited to the plain column.
      '[data-panel-dock-strip]:not([data-panel-dock-deck]):not([data-panel-dock-sunk]) [data-panel-dock-cell]:hover > [data-panel-dock-frame]{',
      'background:color-mix(in srgb,var(--dsw-specific-sidebar-fill,#f9fafb) 34%,transparent) !important;',
      'border-color:transparent !important;box-shadow:none !important;}',
      // 1.6.0 shared footer lane: while the dock has adopted the host footer row, its
      // stack is always a full-width line of its own, whatever co-tenant plugins do or
      // declare (their inline styles, generic `> * { flex… }` rules, etc.).
      '[data-panel-dock-footer-host] [data-panel-dock-left]{flex:0 0 100% !important;width:100% !important;max-width:100% !important;min-width:0 !important;}',
      // ---- deck ----
      '[data-panel-dock-deck]{position:relative;transition:height 200ms cubic-bezier(.2,.8,.2,1)}',
      '[data-panel-dock-deck] > [data-panel-dock-cell]{position:absolute;left:0;right:0;top:0;',
      'transition:transform 200ms cubic-bezier(.2,.8,.2,1),opacity 160ms ease}',
      // Rear cards are only strips: keep them clickable but not visually loud.

      '[data-panel-dock-deck-bar][data-panel-dock-hidden]{display:none}',
      // 1.4.0: keep card side-toggle buttons above the deck pull-bar. Otherwise a pointer
      // arriving from above opens the bar over the top-left logo and swallows the click.
      '[data-panel-dock-frame] :is([data-ustc-position-toggle],[data-loci-position-toggle],[data-codex-advisor-position-toggle]){position:relative;z-index:410}',

      // Rear cards are visible but not operable: their controls (side toggle, refresh,
      // links) must not fire while the card sits behind. Clicks fall through to the card
      // body, which promotes that card to the front.
      // The card tone is the INVERSE of its column: the sidebar is #f9fafb so its cards are
      // white, the main page is #ffffff so band cards are #f9fafb. That is the contrast
      // mechanism the operator designed; a ring was the wrong answer.
      // The card tone is derived from the host token, not hardcoded: `#ffffff` in dark mode
      // is a glaring white card under light text (the unreadable state on the dark build).
      // Light theme: sidebar #f9fafb -> card almost white; band #fff -> card #f9fafb.
      // Dark theme: both lift a little off the surrounding surface instead of going white.
      '[data-panel-dock-left] [data-panel-dock-frame]{background:#ffffff !important}',
      '[data-panel-dock-strip] [data-panel-dock-frame]{',
      'background:color-mix(in srgb,var(--dsw-specific-sidebar-fill,#f9fafb) 94%,#ffffff) !important}',
      // Dark palette: `#ffffff` under the light text of a dark host is the unreadable state.
      // These are keyed on the attribute the renderer sets from hostIsDark().
      '[data-panel-dock-frame][data-pd-dark]{',
      'background:#26282b !important;border-color:rgba(255,255,255,.10) !important;',
      'box-shadow:0 3px 12px 0 rgba(0,0,0,.55) !important;color-scheme:dark}',
      '[data-panel-dock-left] [data-panel-dock-frame][data-pd-dark]{background:#2e3135 !important}',
      '[data-panel-dock-strip] [data-panel-dock-frame][data-pd-dark]{background:#232528 !important}',
      // Sunk under the host session panel: paint the panel's own surface colour (sampled
      // into --pd-card-bg by stampTheme) and copy its radius / borderless edge / shadow
      // so the two read as one column; also the hide/reveal animation follows the panel.
      '[data-panel-dock-strip]{',
      'transition:opacity 160ms cubic-bezier(.4,0,.2,1),transform 160ms cubic-bezier(.4,0,.2,1);}',
      '[data-panel-dock-strip][data-panel-dock-hidden]{',
      'opacity:0;transform:translateX(8px);pointer-events:none;visibility:hidden;}',
      // ---- native session-panel parity (Chromium anchor positioning) ----
      // The host's session panel is a real layout box that the host moves, resizes and
      // slides. Anchoring the band to that box makes the browser move it in the same
      // paint as the panel — no JS measurement, no React render, no frame of lag.
      '@supports (position-anchor: --x) {',
      '[data-session-panel]{anchor-name:--pd-session-panel}',
      'html[data-pd-panel-feature]:not(:has([data-session-panel])) [data-panel-dock-strip]{',
      // visibility, not display: the band keeps its last laid-out box while out of sight.
      // display:none collapsed the cards to 0px width; cards that measure themselves
      // (dsh-ustc-quota switches to its narrow layout below 340px) flipped layout while
      // hidden and flipped back a frame or two after returning, which read as the cards
      // "changing shape" when switching 轨迹 -> 对话. React freezes the geometry too.
      'visibility:hidden !important;pointer-events:none !important;}',
      // Keyed on the panel's presence, not on the renderer's sunk flag: the first frame
      // after the panel enters still renders with the old anchors (no panel), and a
      // sunk-gated rule let the band flash at its standalone box over the panel for
      // those frames. :has() flips in the same style recalc that inserts the panel.
      '[data-panel-dock-strip][data-panel-dock-sunk],html[data-pd-panel-feature]:has([data-session-panel]) [data-panel-dock-strip]{',
      'position-anchor:--pd-session-panel;',
      'left:calc(anchor(--pd-session-panel right) - max(anchor-size(--pd-session-panel width), var(--pd-required-width, 0px)) - var(--pd-scroll-gutter, 0px)) !important;',
      'right:auto !important;',
      'top:calc(anchor(--pd-session-panel bottom) + 6px - var(--pd-scroll-gutter, 0px)) !important;',
      'width:calc(max(anchor-size(--pd-session-panel width), var(--pd-required-width, 0px)) + var(--pd-scroll-gutter, 0px) * 2) !important;',
      '}',
      // Chromium resolves anchor geometry during layout. A transform/opacity animation
      // runs on the compositor and never re-runs layout, so the anchored band stayed at
      // the panel's first-frame position (+8px) for the whole 160ms enter and then snapped
      // — measured on the painted frames: the cards sat 8 CSS px right of the panel
      // during the slide. Re-express the host's own enter/exit motion with a layout
      // property (margin-right; .panel is absolute with right: var(--panel-edge)) so
      // layout — and with it the anchor — updates on every frame. The band runs the same
      // animation so panel and cards share one main-thread timeline (a composited-only
      // opacity animation on the band could finish while the panel's layout animation
      // was still waiting for a frame — cards visible, panel not). margin-right on the
      // band is inert: its left and width come from the anchor rule.
      '@keyframes pdPanelAnchorIn{from{opacity:0;margin-right:calc(-1 * var(--panel-edge,8px))}to{opacity:1;margin-right:0}}',
      '@keyframes pdPanelAnchorOut{from{opacity:1;margin-right:0}to{opacity:0;margin-right:calc(-1 * var(--panel-edge,8px))}}',
      // DSH 0.4.0-rc.1: the host's ResizeObserver-driven session-panel layout made an animated
      // band together with this layout animation surface an uncaught "ResizeObserver loop
      // completed with undelivered notifications" on a cold session open. Keep the proven
      // layout-property animation on the host panel (so anchor geometry still updates every
      // frame), but on 0.4+ the band itself runs no animation during the host's enter/exit
      // (see the html[data-pd-host04] rule below). Older hosts keep the original synced motion.
      'html[data-pd-panel-feature] [data-session-panel][data-session-panel-motion="enter"],',
      'html[data-pd-panel-feature]:has([data-session-panel][data-session-panel-motion="enter"]) [data-panel-dock-strip]{animation:pdPanelAnchorIn 160ms cubic-bezier(.4,0,.2,1) !important}',
      'html[data-pd-panel-feature] [data-session-panel][data-session-panel-motion="exit"],',
      'html[data-pd-panel-feature]:has([data-session-panel][data-session-panel-motion="exit"]) [data-panel-dock-strip]{animation:pdPanelAnchorOut 160ms cubic-bezier(.4,0,.2,1) forwards !important}',
      '}',
      // Mirror the panel's own enter/exit opacity animation (160ms, same curve). The
      // slide part is the panel's transform, which the anchor already follows. Other
      // changes — session switch, view switch — have no host animation and stay instant.
      '@keyframes pdPanelEnter{from{opacity:0}to{opacity:1}}',
      '@keyframes pdPanelExit{from{opacity:1}to{opacity:0}}',
      'html:has([data-session-panel][data-session-panel-motion="enter"]) [data-panel-dock-strip]{animation:pdPanelEnter 160ms cubic-bezier(.4,0,.2,1);}',
      'html:has([data-session-panel][data-session-panel-motion="exit"]) [data-panel-dock-strip]{animation:pdPanelExit 160ms cubic-bezier(.4,0,.2,1) forwards;}',
      // On 0.4+ the band runs no CSS animation while the host panel enters/exits. Measured on
      // 0.4.0-rc.1: two simultaneous animations (host panel + band, whether layout-property or
      // compositor-only) make the host's own ChatViewport ResizeObserver report "ResizeObserver
      // loop completed with undelivered notifications" on a cold session open; with the band's
      // animation suppressed the host panel still animates/follows its anchors and the console
      // stays clean. Declared last so it beats the !important rules above on data-pd-host04.
      'html[data-pd-host04]:has([data-session-panel][data-session-panel-motion]) [data-panel-dock-strip]{animation:none !important}',
      '@media (prefers-reduced-motion: reduce){html:has([data-session-panel][data-session-panel-motion]) [data-panel-dock-strip]{animation:none}}',
      '[data-panel-dock-strip][data-panel-dock-sunk] [data-panel-dock-frame],',
      'html[data-pd-panel-feature]:has([data-session-panel]) [data-panel-dock-strip] [data-panel-dock-frame]{',
      'background:var(--pd-card-bg) !important;',
      'transition:none !important;',
      'border-radius:var(--dsw-radius-lg,16px) !important;',
      'border:0 !important;',
      'box-shadow:var(--dsw-elevation-panel,0 0 0 0.5px rgba(0,0,0,.16),0 3px 8px 0 rgba(0,0,0,.03),0 0 16px 0 rgba(0,0,0,.02)) !important;}',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] button,',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] a,',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] input,',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] select,',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] textarea,',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] summary,',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] [role="button"],',
      '[data-panel-dock-deck] > [data-panel-dock-cell][data-panel-dock-rear] [tabindex]{',
      'pointer-events:none;}',
      // The strip is easy to miss at 10px when the pointer approaches from the middle of
      // the card, so a transparent tab hangs below the centre (ends untouched, nothing
      // painted): the middle catches the pointer 16px lower, the sides behave as before.
      '[data-panel-dock-deck-bar]::after{content:"";position:absolute;left:25%;right:25%;',
      'top:100%;height:16px;border-radius:0 0 10px 10px;}',
      // frame:true means the dock owns the rectangle, so the card body must not paint a
      // second one. Cards get this for free -- a card that keeps its own border shows a
      // box inside a box (seen live: loci drew 12px radius + white fill inside the frame).
      // !important is deliberate and scoped: the card's own `.card-root` rule has equal
      // specificity and lands later in the cascade, so without it the frame keeps a box
      // inside a box (verified: padding/border/radius survived the plain rule).
      // Surface AND outer inset: the frame already supplies 10px 9px 8px, so a card that also
      // pads its own root shifts its header by a different amount per card (measured: USTC 17px,
      // Codex 18px, Memory 9px from the card edge) -- that is the "headers don't line up" report.
      // Inner blocks keep their own padding; only the root's is dropped.
      '[data-panel-dock-frame] > *:not([data-panel-dock-style-toggle]){padding:0 !important;margin:0 !important;border:0 !important;',
      'border-radius:0 !important;background:transparent !important;box-shadow:none !important;}',
      // ---- affordance: the card edge drops into a gradient band ----
      // The affordance is a glass overlay, not a row: it takes no layout space, sits on
      // the column's own top edge (not above it) and stays invisible until the pointer
      // arrives -- a permanently visible bar read as "the column got taller".
      // pointer-events:auto is essential: the band is pointer-events:none, and a child
      // inherits that, so the strip was unclickable (reported as "click does nothing").
      // Exactly the card's width: the strip used to stick out 4px on each side, which read
      // as a floating bar rather than a drawer pulled out of the card. Top corners follow
      // the card radius (12) so the square edge does not poke out of the rounded corner.
      '[data-panel-dock-deck-bar]{--pd-chev:45deg;position:absolute;left:0;right:0;top:0;height:10px;',
      'z-index:400;box-sizing:border-box;pointer-events:auto;cursor:pointer;',
      'display:flex;align-items:center;justify-content:center;gap:3px;',
      // Top corners follow the card (12px); the bottom edge is square on purpose --
      // it reads as a drawer face pulled out of the card, not a floating pill.
      'border-radius:12px 12px 0 0;border-bottom:1px solid transparent;',
      'background:linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,0));',
      'opacity:0;transition:height 170ms ease,opacity 140ms ease,background 170ms ease,',
      'border-color 170ms ease;-webkit-backdrop-filter:blur(0px);backdrop-filter:blur(0px);}',
      '[data-panel-dock-deck-bar]:hover,[data-panel-dock-deck-bar]:focus-visible{',
      'height:30px;opacity:1;',
      // Real frosted glass needs a *translucent* veil: at 96% the fill hid everything
      // behind it, so backdrop-filter had nothing to blur and the strip read as opaque.
      // Keep the veil low-opacity, blur hard, and let a white top highlight carry the
      // glass edge; the darker tone is now only the bottom hairline.
      'background:',
      'linear-gradient(180deg,rgba(255,255,255,.26),rgba(255,255,255,.06)),',
      'linear-gradient(180deg,',
      'color-mix(in srgb,var(--dsw-specific-sidebar-fill,#f9fafb) 52%,transparent),',
      'color-mix(in srgb,var(--dsw-specific-sidebar-fill,#f9fafb) 28%,transparent));',
      'border-bottom-color:rgba(15,23,42,.09);',
      'box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(15,23,42,.04);',
      '-webkit-backdrop-filter:blur(14px) saturate(1.25);backdrop-filter:blur(14px) saturate(1.25);}',
      '[data-panel-dock-deck-bar] > i{display:block;width:7px;height:7px;margin-top:-6px;',
      'border-right:1.8px solid var(--dsw-alias-label-secondary,rgba(15,23,42,.62));',
      'border-bottom:1.8px solid var(--dsw-alias-label-secondary,rgba(15,23,42,.62));',
      'transform:rotate(45deg);opacity:0;',
      'transition:opacity 140ms ease;animation:pdDeckChevron 1.2s ease-in-out infinite}',
      '[data-panel-dock-deck-bar]:hover > i,[data-panel-dock-deck-bar]:focus-visible > i{opacity:.92}',
      // Deck already on: the same press unfolds the stack, so the chevrons point UP.
      // Only the variable changes -- the running keyframes read it every frame.
      '[data-panel-dock-deck-bar][data-panel-dock-deck-on]{--pd-chev:-135deg}',
      '[data-panel-dock-deck-bar][data-panel-dock-deck-on] > i{margin-top:5px}',
      '@media (prefers-reduced-motion: reduce){[data-panel-dock-deck-bar] > i{animation:none}}',
      '[data-panel-dock-deck-bar] > i:nth-child(2){animation-delay:.14s}',
      '[data-panel-dock-deck-bar] > i:nth-child(3){animation-delay:.28s}',
      // The direction lives in a custom property: the keyframes below run every frame and
      // used to hard-code rotate(45deg), which silently overrode the deck-on -135deg --
      // the strip pointed down even while the cards were stacked.
      '@keyframes pdDeckChevron{0%{opacity:.15;transform:translateY(-2px) rotate(var(--pd-chev,45deg))}',
      '50%{opacity:.95;transform:translateY(2px) rotate(var(--pd-chev,45deg))}',
      '100%{opacity:.15;transform:translateY(-2px) rotate(var(--pd-chev,45deg))}}',
      '@media (prefers-reduced-motion: reduce){',
      '[data-panel-dock-strip] [data-panel-dock-cell]{transition:none}',
      '[data-panel-dock-deck]{transition:none}',
      '[data-panel-dock-deck] > [data-panel-dock-cell]{transition:none}}',
      // ---- B: right-side cards as native session-panel entries (1.2.0 redesign) ----
      // The host session panel is a flat list: rows are transparent, inset 6px, hover with
      // --dsw-alias-interactive-bg-hover, radius --dsw-radius-sm, and carry no per-row
      // border/shadow/box. B adopts that language instead of placing boxed cards inside the
      // panel: the dock frame becomes a row (same 6px inset, same hover wash, same radius,
      // same text tokens already stamped by stampTheme); the card's own content still
      // renders inside. The host still draws the only hairline (above the section).
      '[data-panel-dock-b]{display:flex;flex-direction:column;gap:2px;min-width:0;width:100%;box-sizing:border-box;}',
      '[data-panel-dock-b]:empty{display:none;}',
      '[data-panel-dock-b] [data-panel-dock-cell]{flex:0 0 auto;min-width:0;width:100%;}',
      // Adjacent cards are separated by a quieter intra-section divider distinct from the host's
      // full-width inter-section hairline: a short centered line whose two ends fade out. Drawn on
      // the cell (not the frame) so the row hover wash never covers it.
      '[data-panel-dock-b] [data-panel-dock-cell] + [data-panel-dock-cell]::before{content:"";display:block;width:56%;height:1px;margin:1px auto 3px;background:linear-gradient(90deg,transparent 0%,var(--dsw-alias-border-l2,rgba(15,23,42,.12)) 22%,var(--dsw-alias-border-l2,rgba(15,23,42,.12)) 78%,transparent 100%);pointer-events:none;}',
      '[data-panel-dock-b] [data-panel-dock-frame]{background:transparent !important;border:0 !important;border-radius:var(--dsw-radius-sm,8px) !important;box-shadow:none !important;padding:7px 6px !important;transition:background-color 120ms ease !important;}',
      '[data-panel-dock-b] [data-panel-dock-frame]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(15,23,42,.045)) !important;}',
      '[data-panel-dock-b] [data-panel-dock-frame][data-pd-dark]{background:transparent !important;border-color:transparent !important;box-shadow:none !important;}',
      '[data-panel-dock-b] [data-panel-dock-frame][data-pd-dark]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06)) !important;}',
      // ---- style quick-switch tab (1.2.0; scroll-overflow fix 1.2.2) ----
      // A React child of the frame that owns the lowest right-side card. Its box always stays
      // inside the card's bottom 18px seat (bottom:0, transform only centres it horizontally).
      // At rest it is clipped away (clip-path inset(100% 0 0 0), opacity 0, pointer-events none).
      // 1.2.0-1.2.1 translated the hidden tab below the card bottom (translateY(100%)); that
      // protruding box stayed in the scrollable overflow area and, when the dock section was the
      // last section in the host's scrollable session panel, produced a spurious vertical
      // scrollbar. Clipping in place removes the overflow the vertical scrollbar came from.
      // Hovering the card — or focusing the button via keyboard — reveals it bottom-up over
      // 160ms (clip-path animates to inset(-8px 0 0 0), keeping the small top shadow visible).
      // It deliberately overlays the card's bottom 18px directly (no extra blank band is
      // reserved; frame padding is the same as every other card). The deck hides it while
      // stacked (no lowest-card row); touch hosts keep it visible because there is no hover.
      '[data-panel-dock-frame] > [data-panel-dock-style-toggle]{position:absolute;left:50%;bottom:0;z-index:6;display:inline-flex;align-items:center;justify-content:center;width:44px;height:18px;padding:0;margin:0;box-sizing:border-box;border:1px solid var(--pd-card-border,var(--dsw-alias-border-l1,rgba(15,23,42,.12)));border-bottom:0;border-radius:9px 9px 0 0;background:var(--pd-card-bg,#fff);color:var(--pd-card-muted,var(--dsw-alias-label-secondary,#6b7280));box-shadow:0 -1px 5px rgba(15,23,42,.10);cursor:pointer;transform:translate(-50%,0);clip-path:inset(100% 0 0 0);opacity:0;pointer-events:none;outline:none;transition:clip-path 160ms cubic-bezier(.4,0,.2,1),opacity 120ms ease,color 140ms ease,border-color 140ms ease;}',
      '[data-panel-dock-frame]:hover > [data-panel-dock-style-toggle],[data-panel-dock-frame]:focus-within > [data-panel-dock-style-toggle],[data-panel-dock-frame] > [data-panel-dock-style-toggle]:focus-visible{transform:translate(-50%,0);clip-path:inset(-8px 0 0 0);opacity:1;pointer-events:auto;}',
      '[data-panel-dock-frame] > [data-panel-dock-style-toggle]:hover{color:var(--pd-card-fg,var(--dsw-alias-label-primary,#111827));border-color:var(--pd-card-accent,var(--dsw-alias-brand-primary,#2563eb));}',
      '[data-panel-dock-frame] > [data-panel-dock-style-toggle]:focus-visible{outline:2px solid var(--pd-card-accent,var(--dsw-alias-brand-primary,#2563eb));outline-offset:-2px;border-color:var(--pd-card-accent,var(--dsw-alias-brand-primary,#2563eb));color:var(--pd-card-fg,var(--dsw-alias-label-primary,#111827));}',
      '[data-panel-dock-frame] > [data-panel-dock-style-toggle] svg{display:block;width:14px;height:14px;pointer-events:none;}',
      '[data-panel-dock-strip][data-panel-dock-deck] [data-panel-dock-style-toggle]{display:none}',
      '@media (hover: none){[data-panel-dock-frame] > [data-panel-dock-style-toggle]{transform:translate(-50%,0);clip-path:inset(-8px 0 0 0);opacity:1;pointer-events:auto;}}',
      '@media (prefers-reduced-motion: reduce){[data-panel-dock-frame] > [data-panel-dock-style-toggle]{transition:none;}}',
      // ---- session-panel toggle hint ----
      // The host button keeps its own DOM; we only anchor a small orange dot on it.
      'html[data-pd-panel-hint] [data-session-panel-toggle]{position:relative;}',
      'html[data-pd-panel-hint] [data-session-panel-toggle]::after{content:"";position:absolute;top:2px;right:2px;width:9px;height:9px;border-radius:50%;box-sizing:border-box;background:#ff9500;border:1.5px solid #14171c;pointer-events:none;z-index:2;animation:pd-panel-hint-ping 1.25s ease-out 3;}',
      '@keyframes pd-panel-hint-ping{0%{box-shadow:0 0 0 0 rgba(255,149,0,.70)}70%{box-shadow:0 0 0 7px rgba(255,149,0,0)}100%{box-shadow:0 0 0 0 rgba(255,149,0,0)}}',
      '@media (prefers-reduced-motion: reduce){html[data-pd-panel-hint] [data-session-panel-toggle]::after{animation:none;box-shadow:0 0 0 2px rgba(255,149,0,.35);}}',
      // 1.5.0: while the dock's rounded hover card for the host session-panel toggle is shown, hide the host bubble.
      'html[data-pd-hide-host-tip] [role="tooltip"]:not([data-pd-dock-tip]){display:none !important;}',
    ].join('')
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-panel-dock: locale')
      ctx.effect(() => {
        try { sessionPanelFeature(typeof document !== 'undefined' && Boolean(document.querySelector('[data-session-panel]'))) } catch {}
      }, 'dsh-panel-dock: panel feature')
      ctx.effect(() => {
        try { stampTheme() } catch (e) {}
        const timer = setInterval(() => { try { stampTheme() } catch (e) {} }, 2000)
        return () => clearInterval(timer)
      }, 'dsh-panel-dock: theme timer')
      // Dock-level affordance: every card in the band dims on hover without opting in.
      ctx.effect(() => {
        if (typeof document === 'undefined') return undefined
        const style = document.createElement('style')
        style.setAttribute('data-dsh-panel-dock', 'band-hover')
        style.textContent = BAND_CSS
        document.head.appendChild(style)
        return () => { try { style.remove() } catch {} }
      }, 'dsh-panel-dock: band css')
      ctx.effect(() => installDockTips(), 'dsh-panel-dock: dock hover cards')
      T = ctx.locale.bind(NS)
      // The tray keeps cards mounted when they change hosts; without portals the dock
      // falls back to rendering each host directly (0.3.x behaviour, cards remount).
      const leftHost = createPortal ? seal(LeftSlot, 'panel-dock-left', LeftHost) : seal(LeftHost, 'panel-dock-left')
      const rightHost = createPortal ? seal(TrayHost, 'panel-dock-right', RightHost) : seal(RightHost, 'panel-dock-right')
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action', id: 'panel-dock-left', order: 900, locale: NS,
      }, leftHost))
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay', id: 'panel-dock-right', order: 40, locale: NS,
      }, rightHost))
      // B: our one section in the host's session panel (DSH 0.3+). `inject` only calls back
      // where the slot exists; that callback is also the proof styleAvailable() asks for.
      // order 50: after the built-in Environment (0), before change requests / subagents (>=100).
      // Both slots are optional host surfaces (0.2.x has neither): a failed lookup/registration
      // must never abort the dock plugin itself, which still owns the A hosts on those builds.
      try {
        ctx.slots.inject('conversation.session.panel.section', () => {
          const disposeSection = ctx.slots.register({
            name: 'conversation.session.panel.section', id: 'panel-dock', order: 50, label: () => T('sectionTitle'), locale: NS,
          }, DockSection)
          // Only a successful registration proves the host exposes the section slot; this
          // callback is also what styleAvailable() asks for.
          tray.sectionReady = true
          return disposeSection
        })
      } catch (e) { tray.sectionReady = false }
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'panel-dock', order: 45, label: () => T('settingsTitle'), locale: NS,
        }, DockSettings))
      } catch (e) {}
      const api = {
          version: VERSION,
          define,
          placementOf: effectiveSide,
          // Consumers use this to decide whether their native fallback must draw: with the
          // dock present but their registration missing, neither side used to render.
          has: (id) => registry.has(id),
          panel: (id) => {
            const p = registry.get(id)
            return p ? { id: p.id, title: p.title, order: p.order, side: sideOf(p.id, p.side), effective: effectiveSide(p.id), style: effectiveStyle(), minWidth: p.minWidth, version: p.version, frame: frameEnabled(p) } : null
          },
          panels: () => panels().map((p) => ({ id: p.id, title: p.title, order: p.order, side: sideOf(p.id, p.side), effective: effectiveSide(p.id), style: effectiveStyle(), minWidth: p.minWidth, version: p.version, frame: frameEnabled(p) })),
          CardShell,
          getSide: (id) => sideOf(id, registry.has(id) ? registry.get(id).side : 'left'),
          setSide,
          toggleSide,
          // Style API (1.1.0): A = side band, B = session-panel section. style() reports the
          // style actually in effect; setStyle persists the preference and returns the result.
          style: () => effectiveStyle(),
          styleSupported: () => styleAvailable(),
          setStyle,
          toggleStyle,
          subscribe,
        }
      ctx.effect(() => {
        try { window.__dshPanelDock = api } catch {}
        // Tell cards that gate their native fallback on the dock that the global just
        // appeared (or disappeared). Without this a card that mounted during a reload gap
        // has to poll to find it again.
        try {
          window.dispatchEvent(typeof CustomEvent === 'function' ? new CustomEvent('dsh-panel-dock-ready') : new Event('dsh-panel-dock-ready'))
        } catch {}
        // Disabling the plugin must hand the panels back to their own fallbacks, so the
        // global has to disappear with us -- leaving it behind silently keeps every card
        // believing the dock is alive.
        return () => {
          let had = false
          try { had = window.__dshPanelDock === api } catch {}
          try { if (had) delete window.__dshPanelDock } catch {}
          if (had) { try { window.dispatchEvent(new Event('dsh-panel-dock-gone')) } catch {} }
        }
      }, 'dsh-panel-dock: global')
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
