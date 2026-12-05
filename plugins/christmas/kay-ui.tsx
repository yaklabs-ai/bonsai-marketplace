/** Christmas for Bonsai: palette override + falling snow + string lights. UI-only plugin. */
const PALETTE: Record<string, string> = {
  "bg-base": "#0b2418", "bg-surface": "#0f2d1f", "bg-elevated": "#163a29", "bg-overlay": "#123324",
  "bg-subtle": "#14352a", "bg-floating": "#194532", "bg-inset": "#0a1f15",
  "bg-sidebar": "#08190f", "bg-sidebar-item-hover": "#14352a", "bg-sidebar-item-active": "#7a1620",
  "control-secondary-bg": "#1a4a35",
  "text-primary": "#fbf3e4", "text-secondary": "#e2d7bd", "text-muted": "#a9b9a4",
  "text-placeholder": "#7f9a86", "text-disabled": "#5f7a68",
  "accent": "#d32f3f", "accent-hover": "#e8485a", "accent-subtle": "#4a1a22", "accent-text": "#fff8ec",
  "accent-pop": "#d32f3f", "accent-pop-text": "#fff8ec", "accent-secondary-soft": "#4a1a22",
  "ai": "#f4c84a", "ai-subtle": "#3b3517",
  "border": "#2a5a42", "border-strong": "#3d7a5a", "border-focus": "#f4c84a",
  "chrome-divider": "#2a5a42", "chrome-icon": "#e8d9b0", "chrome-icon-subtle": "#8fb09a",
  "chrome-icon-hover": "#ffffff", "chrome-text": "#cfe0cf", "chrome-text-active": "#fff8ec",
  "chrome-tab-bg": "#12352a", "chrome-tab-active-edge": "#3d7a5a", "chrome-pane-corner-edge": "#2a5a42",
  "code-bg": "#0a1f15", "code-border": "#2a5a42", "code-text": "#f4e9c8",
  "msg-user-bg": "#4a1a22", "msg-agent-bg": "#0f2d1f", "msg-tool-bg": "#123324", "msg-tool-border": "#2a5a42",
  "success": "#6fd08c", "success-bg": "#12402a", "warning": "#f4c84a", "warning-bg": "#3b3517",
  "error": "#ff6b6b", "error-bg": "#4a1a22", "error-text": "#ffb3b3", "error-foreground": "#ffffff",
  "info": "#8fd3ff", "info-bg": "#123448", "bg": "#0f2d1f", "surface": "#0f2d1f", "interactive-hover": "#1f4d38", "interactive-active": "#27593f", "accent-primary": "#d32f3f",
  "terminal-canvas": "#08190f", "terminal-ceiling": "#0b2418",
};

const LIGHT_COLORS = ["#ff3b4e", "#ffd54a", "#4ade80", "#4aa8ff", "#ff8a3d"];
const CARD = '[data-testid="composer"] .composer-input-card';
const IGNORED_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);
const BLOCK = "button,a,input,textarea,select,img,svg,canvas,video,[contenteditable],[role=button],[role=menuitem],[role=tab],[role=textbox]";
const BAND = 130;
const TILE_SWAY = 8;
const TILE_W = BAND + TILE_SWAY * 2;
const RIM_PAD = 18;
const SPRITE_SIZE = 36;
const SPRITE_HALF = SPRITE_SIZE / 2;

const CSS = `
:root, :root:root, html, body { ${Object.entries(PALETTE).map(([k, v]) => `--kay-color-${k}: ${v} !important;`).join("\n")} color-scheme: dark; }
.diff-code-insert{background:#12402a !important}.diff-code-delete{background:#4a1a22 !important}
.diff-gutter-delete{background:#5a2029 !important}.diff-code-delete .diff-code-edit{background:#7a2a34 !important}
.diff-code-selected,.diff-gutter-selected{background:#1f4d38 !important}
div[data-streamdown=mermaid]{background:#0f2d1f !important}
.bg-\\[\\#eceef0\\],.bg-\\[\\#eef0ed\\]{background-color:#163a29 !important}
.shell-workspace-tab-strip .tab-attention-dot.bg-accent,.shell-workspace-tab-strip [data-tabstrip-group-attention].bg-accent{background-color:#6fd08c !important;color:#08190f !important}
@keyframes xmas-tile-a{0%{transform:translate3d(0,-50%,0)}25%{transform:translate3d(6px,-37.5%,0)}50%{transform:translate3d(0,-25%,0)}75%{transform:translate3d(-6px,-12.5%,0)}100%{transform:translate3d(0,0,0)}}
@keyframes xmas-tile-b{0%{transform:translate3d(0,-50%,0)}25%{transform:translate3d(-5px,-37.5%,0)}50%{transform:translate3d(0,-25%,0)}75%{transform:translate3d(5px,-12.5%,0)}100%{transform:translate3d(0,0,0)}}
.xmas-band{position:fixed;top:0;width:${BAND}px;height:100vh;z-index:2147482999;pointer-events:none;overflow:hidden;contain:strict}
.xmas-band.l{left:0}.xmas-band.r{right:0}
.xmas-tile{position:absolute;left:-${TILE_SWAY}px;top:0;width:${TILE_W}px;height:200vh;will-change:transform}
.xmas-tile.a{animation:xmas-tile-a 30s linear infinite}
.xmas-tile.b{animation:xmas-tile-b 52s linear -19s infinite}
.xmas-band.reduced .xmas-tile{height:100vh;animation:none;will-change:auto;transform:none}
.xmas-cursor{position:fixed;inset:0;width:100vw;height:100vh;z-index:2147482999;pointer-events:none;display:none}
.xmas-rim{position:fixed;z-index:2147483000;pointer-events:none;display:none}
`;

type Bulb = { x: number; y: number; colorIdx: number; litAt: number; litUntil: number; glow: number };
type Rim = {
  card: Element;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  left: number; top: number; w: number; h: number; r: number; visible: boolean;
  bulbs: Bulb[]; cursor: number;
};

function makeBulbSprites() {
  const cx = SPRITE_HALF;
  return LIGHT_COLORS.map((c) => {
    const dim = document.createElement("canvas");
    dim.width = SPRITE_SIZE; dim.height = SPRITE_SIZE;
    const dctx = dim.getContext("2d")!;
    dctx.save();
    dctx.globalAlpha = 0.22;
    dctx.shadowColor = c; dctx.shadowBlur = 2;
    dctx.fillStyle = c;
    dctx.beginPath(); dctx.arc(cx, cx, 3, 0, 6.2832); dctx.fill();
    dctx.restore();

    const lit = document.createElement("canvas");
    lit.width = SPRITE_SIZE; lit.height = SPRITE_SIZE;
    const lctx = lit.getContext("2d")!;
    lctx.save();
    // Reproduce CSS `box-shadow: 0 0 9px 3px var(--c)` halo + 6px solid bulb core
    lctx.shadowColor = c; lctx.shadowBlur = 9;
    lctx.fillStyle = c;
    lctx.globalAlpha = 0.72;
    lctx.beginPath(); lctx.arc(cx, cx, 5, 0, 6.2832); lctx.fill();
    lctx.globalAlpha = 1;
    lctx.shadowBlur = 4;
    lctx.beginPath(); lctx.arc(cx, cx, 3, 0, 6.2832); lctx.fill();
    lctx.restore();
    return { dim, lit };
  });
}

function layoutRimBulbs(rim: Rim, w: number, h: number, r: number) {
  rim.w = w; rim.h = h; rim.r = r;
  const cw = Math.ceil(w + RIM_PAD * 2);
  const ch = Math.ceil(h + RIM_PAD * 2);
  rim.canvas.width = cw;
  rim.canvas.height = ch;
  rim.canvas.style.width = cw + "px";
  rim.canvas.style.height = ch + "px";

  const pts: [number, number][] = [];
  const run = (len: number, at: (t: number) => [number, number]) => {
    if (len < 24) return;
    const n = Math.max(1, Math.floor(len / 24));
    for (let i = 0; i < n; i++) pts.push(at(r + ((i + 0.5) * len) / n));
  };
  // straight edges only: bulbs follow the border and skip the rounded corners
  run(w - 2 * r, (t) => [t, 0]);
  run(h - 2 * r, (t) => [w, t]);
  run(w - 2 * r, (t) => [w - t, h]);
  run(h - 2 * r, (t) => [0, h - t]);
  rim.bulbs = pts.map(([x, y], i) => ({ x: x + RIM_PAD, y: y + RIM_PAD, colorIdx: i % LIGHT_COLORS.length, litAt: 0, litUntil: 0, glow: 0 }));
}

function startRims() {
  const sprites = makeBulbSprites();
  const rims = new Map<Element, Rim>();
  let animRaf = 0;
  let animTimer = 0;
  let syncRaf = 0;
  let lastKeyTarget: EventTarget | null = null;
  let lastKeyRim: Rim | undefined;

  const drawRim = (rim: Rim, now: number): boolean => {
    const ctx = rim.ctx;
    ctx.clearRect(0, 0, rim.canvas.width, rim.canvas.height);
    let active = false;
    for (let i = 0; i < rim.bulbs.length; i++) {
      const b = rim.bulbs[i];
      if (now < b.litUntil) {
        b.glow = Math.min(1, (now - b.litAt) / 40);
        active = true;
      } else if (b.glow > 0.005) {
        const u = Math.min(1, (now - b.litUntil) / 600);
        b.glow = (1 - u) * (1 - u);
        if (b.glow > 0.005) active = true; else b.glow = 0;
      } else {
        b.glow = 0;
      }
      const sp = sprites[b.colorIdx];
      const dx = b.x - SPRITE_HALF;
      const dy = b.y - SPRITE_HALF;
      if (b.glow < 0.99) {
        ctx.globalAlpha = 1;
        ctx.drawImage(sp.dim, dx, dy);
      }
      if (b.glow > 0.005) {
        ctx.globalAlpha = b.glow;
        ctx.drawImage(sp.lit, dx, dy);
      }
    }
    ctx.globalAlpha = 1;
    return active;
  };

  const animTick = (now: number) => {
    animRaf = 0;
    if (document.hidden) return;
    let anyActive = false;
    for (const rim of rims.values()) {
      if (rim.visible && drawRim(rim, now)) anyActive = true;
    }
    // Pace to ~60fps via timer->rAF so 120Hz displays do not wake BeginMainFrame at 120Hz
    if (anyActive && !animTimer) {
      animTimer = window.setTimeout(() => {
        animTimer = 0;
        if (!document.hidden && !animRaf) animRaf = requestAnimationFrame(animTick);
      }, 15);
    }
  };

  const ensureAnim = () => {
    if (!animRaf && !animTimer && !document.hidden) animRaf = requestAnimationFrame(animTick);
  };

  const ro = new ResizeObserver(() => scheduleSync());

  const attachCard = (card: Element) => {
    if (rims.has(card)) return;
    const canvas = document.createElement("canvas");
    canvas.className = "xmas-rim";
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    document.body.appendChild(canvas);
    const rim: Rim = { card, canvas, ctx, left: NaN, top: NaN, w: 0, h: 0, r: -1, visible: false, bulbs: [], cursor: 0 };
    rims.set(card, rim);
    ro.observe(card);
    if (card.parentElement) ro.observe(card.parentElement);
    lastKeyTarget = null;
  };

  const detachCard = (card: Element) => {
    const rim = rims.get(card);
    if (!rim) return;
    ro.unobserve(card);
    if (card.parentElement) ro.unobserve(card.parentElement);
    rim.canvas.remove();
    rims.delete(card);
    lastKeyTarget = null;
  };

  const syncPositions = () => {
    syncRaf = 0;
    for (const card of Array.from(rims.keys())) {
      if (!card.isConnected) detachCard(card);
    }
    if (rims.size === 0) return;

    // READ phase: batch all geometry & style reads before any DOM writes
    const measurements: { rim: Rim; rect: DOMRect; visible: boolean; radius: number; needsRelayout: boolean }[] = [];
    for (const rim of rims.values()) {
      const rect = rim.card.getBoundingClientRect();
      const visible = rect.width > 60 && rect.height > 30;
      let radius = rim.r;
      const sizeChanged = visible && (rim.r < 0 || Math.abs(rim.w - rect.width) > 2 || Math.abs(rim.h - rect.height) > 2);
      if (sizeChanged) {
        radius = Math.min(parseFloat(getComputedStyle(rim.card).borderTopLeftRadius) || 0, rect.height / 2, rect.width / 2);
      }
      const needsRelayout = visible && (sizeChanged || Math.abs(rim.r - radius) > 0.5);
      measurements.push({ rim, rect, visible, radius, needsRelayout });
    }

    // WRITE phase: only touch styles whose values changed
    const now = performance.now();
    for (const { rim, rect, visible, radius, needsRelayout } of measurements) {
      if (rim.visible !== visible) {
        rim.visible = visible;
        rim.canvas.style.display = visible ? "block" : "none";
      }
      if (!visible) continue;
      const left = rect.left - RIM_PAD;
      const top = rect.top - RIM_PAD;
      if (rim.left !== left) { rim.left = left; rim.canvas.style.left = left + "px"; }
      if (rim.top !== top) { rim.top = top; rim.canvas.style.top = top + "px"; }
      if (needsRelayout) {
        layoutRimBulbs(rim, rect.width, rect.height, radius);
        drawRim(rim, now);
      }
    }
  };

  const scheduleSync = () => {
    if (!syncRaf) syncRaf = requestAnimationFrame(syncPositions);
  };

  const discoverIn = (root: ParentNode) => {
    let added = false;
    if (root instanceof Element && root.matches(CARD)) {
      if (!rims.has(root)) { attachCard(root); added = true; }
    } else if (!(root instanceof Element) || root.childElementCount > 0) {
      const found = root.querySelectorAll(CARD);
      for (let i = 0; i < found.length; i++) {
        if (!rims.has(found[i])) { attachCard(found[i]); added = true; }
      }
    }
    if (added) scheduleSync();
  };

  // Subtree-scoped MutationObserver: skips text/leaf spans (streaming tokens) in O(1)
  const mo = new MutationObserver((mutations) => {
    let pruned = false;
    for (const card of Array.from(rims.keys())) {
      if (!card.isConnected) { detachCard(card); pruned = true; }
    }
    for (let i = 0; i < mutations.length; i++) {
      const added = mutations[i].addedNodes;
      for (let j = 0; j < added.length; j++) {
        const node = added[j];
        if (node.nodeType !== 1) continue;
        const el = node as Element;
        if (el.classList.contains("xmas-rim") || el.classList.contains("xmas-band") || el.classList.contains("xmas-cursor")) continue;
        if (el.childElementCount > 0 || el.matches(CARD)) discoverIn(el);
      }
    }
    if (pruned) scheduleSync();
  });
  mo.observe(document.body, { childList: true, subtree: true });

  const onFocusIn = (e: FocusEvent) => {
    const t = e.target as Element | null;
    if (!t || !t.closest) return;
    const card = t.closest(CARD);
    if (!card) return;
    if (!rims.has(card)) attachCard(card);
    scheduleSync();
  };

  const onKey = (e: KeyboardEvent) => {
    if (rims.size === 0 || IGNORED_KEYS.has(e.key)) return;
    let rim: Rim | undefined;
    if (e.target === lastKeyTarget) {
      rim = lastKeyRim;
    } else {
      const card = (e.target as Element | null)?.closest?.(CARD);
      rim = card ? rims.get(card) : undefined;
      lastKeyTarget = e.target;
      lastKeyRim = rim;
    }
    if (!rim || rim.bulbs.length === 0) return;
    const n = rim.bulbs.length;
    const now = performance.now();
    const until = now + 140;
    rim.cursor = (rim.cursor + 3) % n;
    const idxs = [rim.cursor, (rim.cursor + 1) % n, Math.floor(Math.random() * n)];
    for (let k = 0; k < 3; k++) {
      const b = rim.bulbs[idxs[k]];
      if (b.glow < 0.05) b.litAt = now;
      b.litUntil = until;
    }
    ensureAnim();
  };

  const onVis = () => {
    if (!document.hidden && rims.size > 0) {
      const now = performance.now();
      for (const rim of rims.values()) if (rim.visible) drawRim(rim, now);
    }
  };

  document.addEventListener("keydown", onKey, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("transitionend", scheduleSync, true);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("resize", scheduleSync, { passive: true });
  ro.observe(document.documentElement);

  discoverIn(document);
  syncPositions();

  return () => {
    if (animRaf) cancelAnimationFrame(animRaf);
    if (animTimer) clearTimeout(animTimer);
    if (syncRaf) cancelAnimationFrame(syncRaf);
    mo.disconnect();
    ro.disconnect();
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("transitionend", scheduleSync, true);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("resize", scheduleSync);
    rims.forEach((r) => r.canvas.remove());
    rims.clear();
  };
}

function startSnow() {
  const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // Ambient edge snow: 4 pre-rendered parallax tile canvases (2 speed layers x 2 edge bands)
  // Animated purely on the compositor thread — zero rAF, zero per-frame redraws
  const leftBand = document.createElement("div");
  leftBand.className = reduce ? "xmas-band l reduced" : "xmas-band l";
  const rightBand = document.createElement("div");
  rightBand.className = reduce ? "xmas-band r reduced" : "xmas-band r";

  type TileFlake = { x: number; yr: number; r: number };
  type Tile = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; flakes: TileFlake[] };
  const tiles: Tile[] = [];

  const makeTile = (band: HTMLDivElement, cls: string, count: number, minR: number, maxR: number) => {
    const c = document.createElement("canvas");
    c.className = "xmas-tile " + cls;
    const ctx = c.getContext("2d")!;
    const flakes: TileFlake[] = Array.from({ length: count }, () => ({
      x: TILE_SWAY + Math.random() * BAND,
      yr: Math.random(),
      r: minR + Math.random() * (maxR - minR),
    }));
    band.appendChild(c);
    tiles.push({ canvas: c, ctx, flakes });
  };

  // Exact 75 flakes split across 2 parallax depths per side (38 left, 37 right)
  makeTile(leftBand, "a", 19, 2.6, 4.4);
  makeTile(leftBand, "b", 19, 1.8, 3.0);
  makeTile(rightBand, "a", 19, 2.6, 4.4);
  makeTile(rightBand, "b", 18, 1.8, 3.0);

  const renderTiles = () => {
    const h = Math.max(window.innerHeight || 900, 300);
    for (let t = 0; t < tiles.length; t++) {
      const { canvas: c, ctx, flakes } = tiles[t];
      c.width = TILE_W;
      c.height = reduce ? h : h * 2;
      ctx.clearRect(0, 0, TILE_W, c.height);
      ctx.fillStyle = "rgba(255,255,255,0.42)";
      ctx.beginPath();
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        const y = f.yr * h;
        ctx.moveTo(f.x + f.r, y);
        ctx.arc(f.x, y, f.r, 0, 6.2832);
        if (!reduce) {
          ctx.moveTo(f.x + f.r, y + h);
          ctx.arc(f.x, y + h, f.r, 0, 6.2832);
        }
      }
      ctx.fill();
    }
  };
  renderTiles();
  document.body.appendChild(leftBand);
  document.body.appendChild(rightBand);

  if (reduce) {
    let rzT = 0;
    const onRz = () => { if (rzT) clearTimeout(rzT); rzT = window.setTimeout(renderTiles, 150); };
    window.addEventListener("resize", onRz, { passive: true });
    return () => { if (rzT) clearTimeout(rzT); window.removeEventListener("resize", onRz); leftBand.remove(); rightBand.remove(); };
  }

  // On-demand cursor snow canvas: hidden and zero rAF when no puffs exist
  const canvas = document.createElement("canvas");
  canvas.className = "xmas-cursor";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => { leftBand.remove(); rightBand.remove(); canvas.remove(); };

  let w = 0, h = 0, raf = 0, paceTimer = 0, visible = false, lastTick = 0, resizeTimer = 0;
  let dirtyX0 = 0, dirtyY0 = 0, dirtyX1 = 0, dirtyY1 = 0, hasDirty = false;
  const resizeCursor = () => {
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w; canvas.height = h; // dpr=1 for soft cursor snow puffs
    hasDirty = false;
  };
  resizeCursor();

  const onResize = () => {
    resizeCursor();
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(renderTiles, 150);
  };

  type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number };
  const puffs: Puff[] = [];
  let lastEmit = 0;
  let lastTarget: Element | null = null;
  let lastTargetBlank = false;
  let lastTargetAt = 0;

  const isBlank = (t: Element | null, now: number) => {
    if (!t) return false;
    if (t === lastTarget && now - lastTargetAt < 500) return lastTargetBlank;
    lastTarget = t;
    lastTargetAt = now;
    if (t.closest(BLOCK)) return (lastTargetBlank = false);
    for (let n = t.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 && /\S/.test(n.nodeValue || "")) return (lastTargetBlank = false);
    }
    return (lastTargetBlank = true);
  };

  const stopLoop = () => {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (paceTimer) { clearTimeout(paceTimer); paceTimer = 0; }
    if (hasDirty) { ctx.clearRect(dirtyX0, dirtyY0, dirtyX1 - dirtyX0, dirtyY1 - dirtyY0); hasDirty = false; }
    if (visible) { canvas.style.display = "none"; visible = false; }
  };

  const tick = (now: number) => {
    raf = 0;
    if (document.hidden || puffs.length === 0) { stopLoop(); return; }
    const elapsed = lastTick ? now - lastTick : 16.67;
    const dt = Math.min(elapsed / 16.67, 2.5);
    lastTick = now;

    if (hasDirty) {
      ctx.clearRect(dirtyX0, dirtyY0, dirtyX1 - dirtyX0, dirtyY1 - dirtyY0);
      hasDirty = false;
    }

    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    ctx.fillStyle = "#ffffff";
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.x += (p.vx + Math.sin(p.y * 0.05) * 0.2) * dt;
      p.y += p.vy * dt;
      p.vy += 0.01 * dt;
      p.life -= 0.007 * dt;
      if (p.life <= 0 || p.y > h) {
        puffs[i] = puffs[puffs.length - 1];
        puffs.pop();
        continue;
      }
      ctx.globalAlpha = 0.6 * p.life;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, 6.2832);
      ctx.fill();
      const pad = p.r + 2;
      if (p.x - pad < x0) x0 = p.x - pad;
      if (p.y - pad < y0) y0 = p.y - pad;
      if (p.x + pad > x1) x1 = p.x + pad;
      if (p.y + pad > y1) y1 = p.y + pad;
      hasDirty = true;
    }
    ctx.globalAlpha = 1;

    if (hasDirty) {
      dirtyX0 = Math.max(0, Math.floor(x0));
      dirtyY0 = Math.max(0, Math.floor(y0));
      dirtyX1 = Math.min(w, Math.ceil(x1));
      dirtyY1 = Math.min(h, Math.ceil(y1));
    }

    if (puffs.length > 0) {
      paceTimer = window.setTimeout(() => {
        paceTimer = 0;
        if (!document.hidden && puffs.length > 0 && !raf) raf = requestAnimationFrame(tick);
      }, 15);
    } else {
      stopLoop();
    }
  };

  const onMove = (e: MouseEvent) => {
    const now = performance.now();
    if (now - lastEmit < 32 || puffs.length >= 400 || document.hidden) return;
    if (!isBlank(e.target as Element | null, now)) return;
    lastEmit = now;
    puffs.push({
      x: e.clientX + (Math.random() - 0.5) * 28,
      y: e.clientY + (Math.random() - 0.5) * 10,
      vx: (Math.random() - 0.5) * 0.7,
      vy: 0.5 + Math.random() * 1.0,
      r: 1.6 + Math.random() * 2.2,
      life: 1,
    });
    if (!visible) { canvas.style.display = "block"; visible = true; }
    if (!raf && !paceTimer) { lastTick = 0; raf = requestAnimationFrame(tick); }
  };

  const onVis = () => {
    if (document.hidden) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (paceTimer) { clearTimeout(paceTimer); paceTimer = 0; }
    } else if (puffs.length > 0 && !raf && !paceTimer) {
      lastTick = 0; raf = requestAnimationFrame(tick);
    }
  };

  document.addEventListener("mousemove", onMove, { passive: true });
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("resize", onResize, { passive: true });
  return () => {
    stopLoop();
    if (resizeTimer) clearTimeout(resizeTimer);
    window.removeEventListener("resize", onResize);
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("visibilitychange", onVis);
    leftBand.remove();
    rightBand.remove();
    canvas.remove();
  };
}

export default function activate(_api: unknown) {
  const root = document.documentElement;
  const prevScheme = root.getAttribute("data-color-scheme");
  const forceDark = () => { if (root.getAttribute("data-color-scheme") !== "dark") root.setAttribute("data-color-scheme", "dark"); };
  forceDark();
  const mo = new MutationObserver(forceDark);
  mo.observe(root, { attributes: true, attributeFilter: ["data-color-scheme"] });
  const style = document.createElement("style");
  style.id = "xmas-style"; style.textContent = CSS;
  document.head.appendChild(style);
  const stopSnow = startSnow();
  const stopRims = startRims();
  return { dispose() { mo.disconnect(); if (prevScheme === null) root.removeAttribute("data-color-scheme"); else root.setAttribute("data-color-scheme", prevScheme); stopSnow(); stopRims(); style.remove(); } };
}
