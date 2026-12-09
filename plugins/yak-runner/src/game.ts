/**
 * Yak Runner: the offline-page endless runner with Yako in the lead role,
 * drawn into one canvas. Every sprite is rasterized once per module from
 * shapes onto a hard pixel grid (palette, ellipses, polygons, an outline
 * pass), so there are no image assets.
 *
 * `createYakRunner(canvas, opts)` owns the loop and returns a controller. The
 * game reads keys only while `canvas` has focus, so Space never reaches
 * hold-to-talk and the arrows never scroll the transcript. Modes:
 *  - idle: Yako alone on a short ground, blinking; a click or Space starts.
 *  - play: the run. The scenery grows out from Yako on the first frames.
 *  - paused: frozen mid-run (the reply arrived, or the canvas lost focus);
 *    `resume`, a click or Space goes on.
 *  - over: the hit pose, GAME OVER and the restart arrow; a click restarts.
 */

const PAL: Record<string, string> = {
  o: "#3a2a1e",
  b: "#6b4a2e",
  d: "#55391f",
  c: "#f3e6c6",
  t: "#c99a5b",
  n: "#a67a3d",
  w: "#ffffff",
  k: "#1d1510",
  p: "#d97b7b",
  g0: "#8fb66d",
  g1: "#6b9a52",
  g2: "#4a7640",
  tr: "#7a4e2b",
  pt: "#b5633a",
  pr: "#d6895a",
  ps: "#8a4526",
  bk: "#4a3f38",
  bb: "#e9dcc3",
  bo: "#e0a23a",
  r1: "#b8ada1",
  r2: "#8f857a",
  cl: "#ffffff",
  ce: "#d2c9bd",
  mt: "#e4ddd2",
  me: "#c9bfb2",
  sn: "#ffffff",
  mn: "#f4e3a1",
};

const PAL_RGB: Record<string, readonly [number, number, number]> =
  Object.fromEntries(
    Object.entries(PAL).map(([k, hex]) => [
      k,
      [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
      ] as const,
    ]),
  );

type Pt = readonly [number, number];
interface Sprite {
  readonly cv: HTMLCanvasElement;
  readonly w: number;
  readonly h: number;
  readonly box: { x: number; y: number; w: number; h: number };
}

class Px {
  readonly w: number;
  readonly h: number;
  readonly d: (string | null)[];
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.d = Array.from({ length: w * h }, (): string | null => null);
  }
  idx(x: number, y: number): number {
    return y * this.w + x;
  }
  get(x: number, y: number): string | null {
    return x < 0 || y < 0 || x >= this.w || y >= this.h
      ? null
      : this.d[this.idx(x, y)]!;
  }
  set(x: number, y: number, c: string | null): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h)
      this.d[this.idx(x, y)] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: string): void {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) this.set(i, j, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: string): void {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
  }
  poly(pts: readonly Pt[], c: string): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const sy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i]!;
        const [x1, y1] = pts[(i + 1) % pts.length]!;
        if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy))
          xs.push(x0 + ((sy - y0) * (x1 - x0)) / (y1 - y0));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let x = Math.ceil(xs[k]! - 0.5); x + 0.5 <= xs[k + 1]!; x++)
          this.set(x, y, c);
    }
  }
  seg(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    th: number,
    c: string,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = ((-dy / len) * th) / 2;
    const ny = ((dx / len) * th) / 2;
    this.poly(
      [
        [x0 + nx, y0 + ny],
        [x1 + nx, y1 + ny],
        [x1 - nx, y1 - ny],
        [x0 - nx, y0 - ny],
      ],
      c,
    );
  }
  /** Every filled pixel with an empty 4-neighbour becomes the outline colour. */
  outline(c: string): void {
    const out: number[] = [];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.d[this.idx(x, y)] == null) continue;
        if (
          this.get(x - 1, y) == null ||
          this.get(x + 1, y) == null ||
          this.get(x, y - 1) == null ||
          this.get(x, y + 1) == null
        )
          out.push(this.idx(x, y));
      }
    for (const i of out) this.d[i] = c;
  }
  stamp(src: Px): void {
    for (let i = 0; i < src.d.length; i++)
      if (src.d[i] != null) this.d[i] = src.d[i]!;
  }
  /** Draw a part on its own layer, outline it (null = no outline), stamp it down. */
  part(fn: (layer: Px) => void, outline: string | null = "o"): void {
    const layer = new Px(this.w, this.h);
    fn(layer);
    if (outline !== null) layer.outline(outline);
    this.stamp(layer);
  }
  bbox(): Sprite["box"] {
    let x0 = this.w;
    let y0 = this.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.d[this.idx(x, y)] == null) continue;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  toSprite(): Sprite {
    const cv = document.createElement("canvas");
    cv.width = this.w;
    cv.height = this.h;
    const ctx = cv.getContext("2d")!;
    const img = ctx.createImageData(this.w, this.h);
    for (let i = 0; i < this.d.length; i++) {
      const c = this.d[i];
      if (c == null) continue;
      const rgb = PAL_RGB[c];
      if (rgb !== undefined) {
        img.data[i * 4] = rgb[0];
        img.data[i * 4 + 1] = rgb[1];
        img.data[i * 4 + 2] = rgb[2];
      } else {
        img.data[i * 4] = parseInt(c.slice(1, 3), 16);
        img.data[i * 4 + 1] = parseInt(c.slice(3, 5), 16);
        img.data[i * 4 + 2] = parseInt(c.slice(5, 7), 16);
      }
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return { cv, w: this.w, h: this.h, box: this.bbox() };
  }
}

interface YakoPose {
  readonly legs?: "stand" | "A" | "B" | "splay";
  readonly duck?: boolean;
  readonly eyes?: "open" | "closed" | "wide";
  readonly mouth?: "closed" | "open";
  readonly lift?: number;
}

/** Yako: 60 x 48, hooves on the bottom row, facing right. */
function drawYako(pose: YakoPose): Sprite {
  const {
    legs = "stand",
    duck = false,
    eyes = "open",
    mouth = "closed",
    lift = 0,
  } = pose;
  const P = new Px(60, 48);
  const FLOOR = 48;
  const body = duck
    ? { cx: 27, cy: 33, rx: 23, ry: 9 }
    : { cx: 24, cy: 26, rx: 20, ry: 12 };
  const head = duck ? { cx: 45, cy: 29, r: 12 } : { cx: 43, cy: 20, r: 13 };
  const hipY = duck ? 37 : 32;
  const legLen = duck ? 6 : 11;
  const hoofH = 4;
  const hoofTop = FLOOR - hoofH;
  const swing = {
    stand: [0, 0, 0, 0],
    A: [4, -4, -4, 5],
    B: [-4, 4, 4, -5],
    splay: [-5, -3, 4, 6],
  }[legs];
  const hipX = duck ? [12, 18, 34, 42] : [10, 16, 32, 40];
  const leg = (L: Px, i: number, color: string, hoof: string): void => {
    const hx = hipX[i]!;
    const fx = hx + swing[i]!;
    const kneeY = hipY + legLen * 0.55;
    const bend = swing[i]! * 0.4;
    L.seg(hx, hipY - 2, hx + bend, kneeY, 6, color);
    L.seg(hx + bend, kneeY - 1, fx, hoofTop, 5.5, color);
    L.rect(Math.round(fx) - 3, hoofTop, 7, hoofH, hoof);
  };
  const cleft = (i: number): void => {
    P.set(Math.round(hipX[i]! + swing[i]!), FLOOR - 1, "o");
    P.set(Math.round(hipX[i]! + swing[i]!), FLOOR - 2, "o");
  };
  P.part((L) => {
    leg(L, 0, "d", "n");
    leg(L, 2, "d", "n");
  });
  cleft(0);
  cleft(2);
  const tx = body.cx - body.rx + 1;
  const ty = body.cy - 6;
  P.part((L) => {
    L.seg(tx + 3, ty + 4, tx - 1, ty - 5, 4, "b");
    L.ellipse(tx - 1, ty - 6, 3.5, 3.5, "b");
  });
  P.part((L) => L.ellipse(tx - 1.5, ty - 7.5, 2, 2, "c"), null);
  P.part((L) => {
    L.ellipse(body.cx, body.cy, body.rx, body.ry, "b");
    for (let i = 0; i < 6; i++)
      L.ellipse(
        body.cx - body.rx + 6 + i * 6,
        body.cy - body.ry + 1,
        3.5,
        3,
        "b",
      );
    for (let i = 0; i < 7; i++)
      L.ellipse(
        body.cx - body.rx + 5 + i * 5.5,
        body.cy + body.ry - 1 + (i % 2),
        2.6,
        2.4,
        "b",
      );
  });
  P.part(
    (L) => L.ellipse(body.cx + 1, body.cy + body.ry - 3, body.rx - 6, 2.5, "d"),
    null,
  );
  P.part((L) => {
    leg(L, 1, "b", "t");
    leg(L, 3, "b", "t");
  });
  cleft(1);
  cleft(3);
  const chin = head.cy + head.r;
  P.part((L) => {
    L.ellipse(head.cx - 1, chin - 2, 9, 4, "c");
    L.poly(
      [
        [head.cx - 9, chin - 2],
        [head.cx - 7, chin + 5],
        [head.cx - 4, chin],
      ],
      "c",
    );
    L.poly(
      [
        [head.cx - 3, chin - 1],
        [head.cx - 1, chin + 6],
        [head.cx + 2, chin],
      ],
      "c",
    );
    L.poly(
      [
        [head.cx + 3, chin - 1],
        [head.cx + 6, chin + 5],
        [head.cx + 8, chin - 1],
      ],
      "c",
    );
  });
  const horn = (L: Px, hx: number, hy: number, dir: number): void => {
    L.seg(hx, hy, hx + 6 * dir, hy - 4, 5, "t");
    L.seg(hx + 6 * dir, hy - 4, hx + 6 * dir, hy - 9, 4, "t");
    L.seg(hx + 6 * dir, hy - 9, hx + 3 * dir, hy - 11, 3, "t");
  };
  const hornY = head.cy - head.r + 3 - lift;
  P.part((L) => horn(L, head.cx - 5, hornY, -1));
  P.part((L) => L.ellipse(head.cx - head.r + 1, head.cy - 2, 4, 3.5, "b"));
  P.part((L) => {
    L.ellipse(head.cx, head.cy - lift * 0.3, head.r, head.r, "b");
    L.ellipse(head.cx - head.r + 3, head.cy + 5, 4, 4, "b");
  });
  P.part((L) => horn(L, head.cx + 4, hornY, 1));
  P.part((L) => {
    for (let i = 5; i <= 7; i++) L.set(head.cx + 11, hornY - i, "n");
  }, null);
  const fy = head.cy - head.r + 4 - lift;
  P.part((L) => {
    L.ellipse(head.cx + 1, fy, 9, 4.5, "c");
    L.ellipse(head.cx - 5, fy - 1, 3.5, 3, "c");
    L.ellipse(head.cx + 2, fy - 3, 3.5, 3, "c");
    L.ellipse(head.cx + 8, fy - 1, 3.5, 3, "c");
    L.poly(
      [
        [head.cx - 7, fy + 2],
        [head.cx - 5, fy + 8],
        [head.cx - 3, fy + 3],
      ],
      "c",
    );
    L.poly(
      [
        [head.cx + 1, fy + 3],
        [head.cx + 3, fy + 9],
        [head.cx + 5, fy + 3],
      ],
      "c",
    );
    L.poly(
      [
        [head.cx + 7, fy + 2],
        [head.cx + 11, fy + 8],
        [head.cx + 10, fy + 1],
      ],
      "c",
    );
  });
  P.part((L) => L.ellipse(head.cx + 8, head.cy + 7, 6.5, 4.5, "t"));
  P.set(head.cx + 11, head.cy + 6, "o");
  if (mouth === "open")
    P.part((L) => L.ellipse(head.cx + 7, head.cy + 9, 2.5, 2.2, "p"));
  else {
    P.set(head.cx + 6, head.cy + 10, "o");
    P.set(head.cx + 7, head.cy + 10, "o");
    P.set(head.cx + 8, head.cy + 11, "o");
    P.set(head.cx + 9, head.cy + 11, "o");
  }
  const ex = [head.cx - 2, head.cx + 7];
  const ey = head.cy - 1;
  if (eyes === "closed") for (const x of ex) P.rect(x - 2, ey + 1, 5, 2, "o");
  else {
    const r = eyes === "wide" ? { rx: 4.2, ry: 5.2 } : { rx: 3.6, ry: 4.6 };
    P.part((L) => {
      for (const x of ex) L.ellipse(x, ey, r.rx, r.ry, "w");
    });
    for (const x of ex) {
      if (eyes === "wide") P.rect(x + 1, ey, 2, 2, "k");
      else {
        P.rect(x + 1, ey - 1, 2, 3, "k");
        P.set(x + 1, ey - 1, "w");
      }
    }
  }
  return P.toSprite();
}

function drawBonsai(size: 0 | 1 | 2): Sprite {
  const [W, H] = [
    [20, 36],
    [26, 50],
    [32, 58],
  ][size] as [number, number];
  const P = new Px(W, H);
  const potW = [14, 18, 22][size]!;
  const potH = [7, 9, 10][size]!;
  const cx = W / 2;
  P.part((L) => {
    L.poly(
      [
        [cx - potW / 2, H - potH],
        [cx + potW / 2, H - potH],
        [cx + potW / 2 - 2, H],
        [cx - potW / 2 + 2, H],
      ],
      "pt",
    );
    L.rect(Math.round(cx - potW / 2 - 1), H - potH, potW + 2, 3, "pr");
  });
  P.part(
    (L) =>
      L.rect(Math.round(cx + potW / 2 - 4), H - potH + 4, 2, potH - 5, "ps"),
    null,
  );
  const top = H - potH;
  const pts: Pt[] =
    size === 0
      ? [
          [cx, top],
          [cx + 1, top - 7],
          [cx - 2, top - 13],
        ]
      : size === 1
        ? [
            [cx, top],
            [cx + 3, top - 9],
            [cx - 3, top - 18],
            [cx + 1, top - 26],
          ]
        : [
            [cx, top],
            [cx + 4, top - 10],
            [cx - 3, top - 20],
            [cx + 3, top - 30],
            [cx - 1, top - 36],
          ];
  const th = [4, 5, 6][size]!;
  P.part((L) => {
    for (let i = 0; i + 1 < pts.length; i++)
      L.seg(
        pts[i]![0],
        pts[i]![1],
        pts[i + 1]![0],
        pts[i + 1]![1],
        th - i * 0.6,
        "tr",
      );
    if (size > 0) {
      const b = pts[1]!;
      L.seg(b[0], b[1], b[0] - 7, b[1] - 4, 3, "tr");
    }
    if (size > 1) {
      const b = pts[2]!;
      L.seg(b[0], b[1], b[0] + 8, b[1] - 3, 3, "tr");
    }
  });
  const pads: readonly (readonly [number, number, number, number])[] =
    size === 0
      ? [
          [cx - 2, top - 14, 8, 4],
          [cx + 4, top - 8, 5, 3],
        ]
      : size === 1
        ? [
            [cx + 1, top - 27, 10, 4.5],
            [cx - 8, top - 14, 6, 3.5],
            [cx + 7, top - 18, 6, 3.5],
          ]
        : [
            [cx - 1, top - 38, 12, 5],
            [cx - 9, top - 25, 7, 4],
            [cx + 9, top - 24, 7, 4],
            [cx + 7, top - 12, 6, 3.5],
          ];
  P.part((L) => {
    for (const [x, y, rx, ry] of pads) {
      L.ellipse(x, y + 1, rx, ry, "g2");
      L.ellipse(x - 1, y - 1, rx - 1, ry - 1, "g1");
    }
  });
  for (const [x, y, rx] of pads) {
    P.set(Math.round(x - rx / 2), Math.round(y - 1), "g0");
    P.set(Math.round(x - rx / 2 + 1), Math.round(y - 1), "g0");
  }
  return P.toSprite();
}

function drawBird(frame: 0 | 1): Sprite {
  const P = new Px(44, 32);
  const cy = 18;
  P.part((L) =>
    L.poly(
      [
        [26, cy - 2],
        [40, cy - 7],
        [40, cy + 3],
        [26, cy + 3],
      ],
      "bk",
    ),
  );
  if (frame === 1)
    P.part((L) =>
      L.poly(
        [
          [15, cy + 1],
          [22, cy + 13],
          [30, cy + 10],
          [27, cy + 1],
        ],
        "bk",
      ),
    );
  P.part((L) => {
    L.ellipse(20, cy, 11, 5.5, "bk");
    L.ellipse(10, cy - 2, 5, 4.5, "bk");
  });
  P.part((L) => L.ellipse(21, cy + 2, 8, 2.5, "bb"), null);
  if (frame === 0)
    P.part((L) =>
      L.poly(
        [
          [15, cy - 1],
          [21, cy - 14],
          [30, cy - 11],
          [27, cy - 1],
        ],
        "bk",
      ),
    );
  P.part((L) =>
    L.poly(
      [
        [6, cy - 3],
        [0, cy - 1],
        [6, cy + 1],
      ],
      "bo",
    ),
  );
  P.set(9, cy - 3, "w");
  P.set(10, cy - 3, "k");
  return P.toSprite();
}

function drawCloud(kind: 0 | 1): Sprite {
  const P = kind === 0 ? new Px(50, 16) : new Px(34, 14);
  P.part((L) => {
    if (kind === 0) {
      L.ellipse(13, 10, 10, 5, "cl");
      L.ellipse(26, 8, 11, 7, "cl");
      L.ellipse(39, 10, 9, 5, "cl");
    } else {
      L.ellipse(10, 9, 8, 4.5, "cl");
      L.ellipse(21, 7, 9, 6, "cl");
      L.ellipse(28, 10, 5, 3.5, "cl");
    }
  }, "ce");
  return P.toSprite();
}

function drawMoon(): Sprite {
  const P = new Px(22, 22);
  P.part((L) => L.ellipse(11, 11, 10, 10, "mn"), null);
  const bite = new Px(22, 22);
  bite.ellipse(15, 9, 8.5, 8.5, "x");
  for (let i = 0; i < P.d.length; i++) if (bite.d[i] != null) P.d[i] = null;
  P.outline("o");
  return P.toSprite();
}

/** A tileable range: peaks on a periodic baseline, snow on the tall ones. */
function drawMountains(seed: number, tall: boolean): Sprite {
  const W = 360;
  const H = 44;
  const P = new Px(W, H);
  let s = seed;
  const rnd = (): number =>
    (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const peaks: { x: number; h: number; lw: number; rw: number }[] = [];
  let x = 10 + rnd() * 20;
  while (x < W + 60) {
    const h = (tall ? 18 : 9) + rnd() * (tall ? 22 : 12);
    peaks.push({ x, h, lw: 22 + rnd() * 34, rw: 22 + rnd() * 34 });
    x += 44 + rnd() * 70;
  }
  const heightAt = (px: number): number => {
    let h = 0;
    for (const p of peaks)
      for (const off of [-W, 0, W]) {
        const dx = px - (p.x + off);
        const t = dx < 0 ? 1 + dx / p.lw : 1 - dx / p.rw;
        if (t > 0) h = Math.max(h, p.h * t);
      }
    return h;
  };
  const tops: number[] = [];
  for (let px = 0; px < W; px++) tops.push(H - Math.round(heightAt(px + 0.5)));
  P.part((L) => {
    for (let px = 0; px < W; px++)
      L.rect(px, tops[px]!, 1, H - tops[px]!, "mt");
  }, "me");
  const snowLine = H - (tall ? 26 : 15);
  for (let px = 0; px < W; px++) {
    const depth = Math.min(7, Math.round((snowLine - tops[px]!) * 0.7));
    for (let d = 1; d <= depth; d++) P.set(px, tops[px]! + d, "sn");
  }
  return P.toSprite();
}

function drawRock(kind: 0 | 1): Sprite {
  const P = new Px(12, 7);
  P.part((L) => {
    if (kind === 0) {
      L.ellipse(5, 4.5, 4.5, 3, "r1");
      L.ellipse(9, 5, 2.5, 2, "r1");
    } else L.ellipse(6, 4.5, 5.5, 2.8, "r1");
  });
  P.set(3, 5, "r2");
  P.set(4, 5, "r2");
  return P.toSprite();
}
function drawGrass(): Sprite {
  const P = new Px(10, 8);
  P.part((L) => {
    L.seg(2, 8, 1, 2, 2, "g2");
    L.seg(5, 8, 5, 1, 2, "g1");
    L.seg(8, 8, 9, 3, 2, "g2");
  }, null);
  return P.toSprite();
}
function drawBush(): Sprite {
  const P = new Px(16, 9);
  P.part((L) => {
    L.ellipse(5, 5.5, 5, 3.5, "g2");
    L.ellipse(10, 5, 5.5, 4, "g2");
    L.ellipse(9, 4, 3.5, 2.5, "g1");
  });
  return P.toSprite();
}
function drawRestart(): Sprite {
  const P = new Px(36, 32);
  const C = new Px(36, 32);
  C.ellipse(18, 17, 13, 13, "o");
  const I = new Px(36, 32);
  I.ellipse(18, 17, 8, 8, "x");
  for (let i = 0; i < C.d.length; i++) if (I.d[i] != null) C.d[i] = null;
  for (let y = 0; y < 17; y++)
    for (let x = 18; x < 36; x++)
      if (y < 17 - (x - 18) * 0.15) C.set(x, y, null);
  C.poly(
    [
      [18, 1],
      [30, 8],
      [18, 15],
    ],
    "o",
  );
  P.stamp(C);
  return P.toSprite();
}

const FONT: Record<string, readonly string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};
const textWidth = (text: string, scale: number): number =>
  text.length * 6 * scale - scale;
/** The sound toggle, drawn like the score digits: a speaker with waves, or crossed out. */
const SPEAKER_ON: readonly string[] = [
  "000100100",
  "001100010",
  "111101001",
  "111101001",
  "111101001",
  "001100010",
  "000100100",
];
const SPEAKER_OFF: readonly string[] = [
  "000100000",
  "001100000",
  "111101010",
  "111100100",
  "111101010",
  "001100000",
  "000100000",
];

interface Sprites {
  readonly stand: Sprite;
  readonly blink: Sprite;
  readonly runA: Sprite;
  readonly runB: Sprite;
  readonly jump: Sprite;
  readonly duckA: Sprite;
  readonly duckB: Sprite;
  readonly hit: Sprite;
  readonly bird: readonly [Sprite, Sprite];
  readonly cloud: readonly [Sprite, Sprite];
  readonly moon: Sprite;
  readonly mountains: readonly [Sprite, Sprite];
  readonly rock: readonly [Sprite, Sprite];
  readonly grass: Sprite;
  readonly bush: Sprite;
  readonly restart: Sprite;
  readonly obstacles: readonly ObstacleKind[];
}
interface ObstacleKind {
  readonly sprite?: Sprite;
  readonly bird?: true;
  readonly minSpeed: number;
  readonly weight: number;
}

interface IdleSprites {
  readonly stand: Sprite;
  readonly blink: Sprite;
  readonly rock: readonly [Sprite, Sprite];
  readonly grass: Sprite;
  readonly bush: Sprite;
}

let idleSpriteCache: IdleSprites | undefined;
function yakRunnerIdleSprites(): IdleSprites {
  if (idleSpriteCache !== undefined) return idleSpriteCache;
  idleSpriteCache = {
    stand: drawYako({}),
    blink: drawYako({ eyes: "closed" }),
    rock: [drawRock(0), drawRock(1)],
    grass: drawGrass(),
    bush: drawBush(),
  };
  return idleSpriteCache;
}

let spriteCache: Sprites | undefined;
/** Rasterized once per renderer; play sprites defer until a run starts. */
export function yakRunnerSprites(): Sprites {
  if (spriteCache !== undefined) return spriteCache;
  const idle = yakRunnerIdleSprites();
  const bonsai = [drawBonsai(0), drawBonsai(1), drawBonsai(2)] as const;
  const group = (parts: readonly Sprite[], gap: number): Sprite => {
    const w = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1);
    const h = Math.max(...parts.map((p) => p.h));
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d")!;
    let x = 0;
    for (const p of parts) {
      ctx.drawImage(p.cv, x, h - p.h);
      x += p.w + gap;
    }
    return { cv, w, h, box: { x: 2, y: 2, w: w - 4, h: h - 2 } };
  };
  spriteCache = {
    stand: idle.stand,
    blink: idle.blink,
    runA: drawYako({ legs: "A" }),
    runB: drawYako({ legs: "B" }),
    jump: drawYako({ mouth: "open" }),
    duckA: drawYako({ legs: "A", duck: true }),
    duckB: drawYako({ legs: "B", duck: true }),
    hit: drawYako({ legs: "splay", eyes: "wide", mouth: "open", lift: 2 }),
    bird: [drawBird(0), drawBird(1)],
    cloud: [drawCloud(0), drawCloud(1)],
    moon: drawMoon(),
    mountains: [drawMountains(7, true), drawMountains(31, false)],
    rock: idle.rock,
    grass: idle.grass,
    bush: idle.bush,
    restart: drawRestart(),
    obstacles: [
      { sprite: group([bonsai[0]], 0), minSpeed: 0, weight: 3 },
      { sprite: group([bonsai[0], bonsai[0]], 2), minSpeed: 0, weight: 2 },
      {
        sprite: group([bonsai[0], bonsai[0], bonsai[0]], 2),
        minSpeed: 7,
        weight: 1,
      },
      { sprite: group([bonsai[1]], 0), minSpeed: 0, weight: 3 },
      { sprite: group([bonsai[1], bonsai[0]], 3), minSpeed: 7, weight: 2 },
      { sprite: group([bonsai[2]], 0), minSpeed: 6.5, weight: 2 },
      { sprite: group([bonsai[2], bonsai[1]], 3), minSpeed: 9, weight: 1 },
      { bird: true, minSpeed: 8.5, weight: 2 },
    ],
  };
  return spriteCache;
}

export type YakRunnerMode = "idle" | "play" | "paused" | "over";

export interface YakRunnerOptions {
  /** The ground line and score colour, read each frame (follows the theme). */
  readonly ink: () => string;
  /** localStorage key for the best score. */
  readonly hiKey?: string;
  /** Called when a run starts from idle or over. */
  readonly onStart?: () => void;
  /** Called when a folded game opens again (`resume` after `fold`). */
  readonly onUnfold?: () => void;
  /** Called when a run ends with the score and the best score. */
  readonly onGameOver?: (score: number, hi: number) => void;
}

export interface YakRunner {
  readonly mode: YakRunnerMode;
  readonly score: number;
  readonly hi: number;
  start(): void;
  /** Freeze a run in place (the reply arrived). */
  pause(): void;
  /**
   * Freeze like `pause`, and draw only Yako on his ground until `resume`: the
   * folded row shows him and the score, not a slice of the scene.
   */
  fold(): void;
  /** Go on after `pause` or `fold`. */
  resume(): void;
  /** Draw again with the current ink (the theme changed). */
  redraw(): void;
  destroy(): void;
}

/** Logical height; the canvas width is whatever its box gives, one logical px per CSS px. */
export const YAK_RUNNER_HEIGHT = 150;
/** The row the hooves rest on; the idle crop shows rows FLOOR-48 .. FLOOR+2. */
export const YAK_RUNNER_FLOOR = 132;
/** Where Yako stands, from the left edge. */
export const YAK_RUNNER_YAKO_X = 12;

const GRAVITY = 0.6;
const JUMP_V = -10.6;
const DROP_V = 8;
const START_SPEED = 6;
const MAX_SPEED = 13;
const ACCEL = 0.001;
const NIGHT_EVERY = 700;
const NIGHT_LASTS_MS = 14_000;

interface Obstacle {
  readonly def: ObstacleKind;
  x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly sprite?: Sprite;
  readonly bird?: boolean;
  frame: 0 | 1;
  frameT: number;
  bob: number;
  readonly extra: number;
  gap: number;
}

export function createYakRunner(
  canvas: HTMLCanvasElement,
  opts: YakRunnerOptions,
): YakRunner {
  const idleS = yakRunnerIdleSprites();
  let playS: Sprites | undefined;
  const ensurePlaySprites = (): Sprites => {
    if (playS === undefined) {
      playS = yakRunnerSprites();
      if (clouds.length === 0) {
        clouds.push(
          { x: 180, y: 30, s: playS.cloud[0] },
          { x: 440, y: 52, s: playS.cloud[1] },
        );
      }
    }
    return playS;
  };
  const ctx = canvas.getContext("2d")!;
  const H = YAK_RUNNER_HEIGHT;
  const FLOOR = YAK_RUNNER_FLOOR;
  const YAKO_X = YAK_RUNNER_YAKO_X;
  const hiKey = opts.hiKey ?? "yak-runner-hi";
  const muteKey = "yak-runner-muted";
  // Storage refused (disabled, full) or no audio device: the best score and the
  // mute then last this window, and the game stays silent.
  const reportWarn = (_name: string, _cause: unknown): void => undefined;
  const readStored = (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      reportWarn("renderer.yak-runner-storage-unreadable", error);
      return null;
    }
  };
  const writeStored = (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      reportWarn("renderer.yak-runner-storage-unwritable", error);
    }
  };
  const readHi = (): number => {
    const stored = Number(readStored(hiKey) ?? 0);
    return Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0;
  };

  let scale = 2;
  let W = 600;
  let mode: YakRunnerMode = "idle";
  let alive = true;
  let speed = START_SPEED;
  let distance = 0;
  let hi = readHi();
  let yako = {
    y: 0,
    vy: 0,
    ducking: false,
    frame: 0 as 0 | 1,
    frameT: 0,
    blinkT: 1500,
    blinking: 0,
  };
  let obstacles: Obstacle[] = [];
  let groundOffset = 0;
  let mountainOffset = 0;
  let night = 0;
  let nightTarget = 0;
  let nextNightAt = NIGHT_EVERY;
  let reveal = 0;
  let flashUntil = 0;
  let flashLast = 0;
  let overAt = 0;
  let lastT = 0;
  let downHeld = false;
  let raf = 0;
  let blinkTimer: ReturnType<typeof setTimeout> | undefined;
  let nightTimer: ReturnType<typeof setTimeout> | undefined;
  // The frame loop runs only while a run is playing. Idle blinks are driven
  // by a single timer (~0.6 redraws/s, 0 Hz rAF between blinks); paused, over
  // and folded draw once and stop the loop.
  let dirty = true;
  let sized = false;
  // The folded row's quiet view: Yako and his ground, nothing else.
  let folded = false;
  let muted = readStored(muteKey) === "1";
  // Where the sound toggle was last drawn, with room around it for a finger;
  // null while it is not on screen (waiting, folded).
  let muteBox: { x: number; y: number; w: number; h: number } | null = null;
  function toggleMute(): void {
    muted = !muted;
    writeStored(muteKey, muted ? "1" : "0");
    wake();
  }

  // Sound: three short synthesized beeps (a jump, every 100 points, a crash),
  // made only while someone plays. M mutes, and the choice is remembered.
  let audio: AudioContext | null = null;
  function beep(
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    slide = 0,
    delay = 0,
  ): void {
    if (muted) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume();
      const t0 = audio.currentTime + delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slide !== 0)
        osc.frequency.linearRampToValueAtTime(freq + slide, t0 + dur);
      gain.gain.setValueAtTime(vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0);
      osc.stop(t0 + dur);
    } catch (error) {
      muted = true;
      reportWarn("renderer.yak-runner-sound-unavailable", error);
    }
  }
  const sfx = {
    jump: (): void => beep(420, 0.12, "square", 0.04, 260),
    score: (): void => {
      beep(880, 0.08, "square", 0.05);
      beep(1180, 0.1, "square", 0.05, 0, 0.09);
    },
    hit: (): void => beep(160, 0.3, "sawtooth", 0.06, -110),
  };

  const ground: {
    x: number;
    kind: "dot" | "dash" | "rock" | "grass" | "bush";
    y: number;
    w: number;
    s?: Sprite;
  }[] = [];
  for (let x = 0; x < 2400; x += 6 + Math.random() * 14) {
    const r = Math.random();
    if (r < 0.62)
      ground.push({
        x,
        kind: "dot",
        y: 3 + Math.floor(Math.random() * 9),
        w: 1 + (Math.random() < 0.4 ? 1 : 0),
      });
    else if (r < 0.74)
      ground.push({
        x,
        kind: "dash",
        y: 2 + Math.floor(Math.random() * 8),
        w: 4,
      });
    else if (r < 0.86)
      ground.push({
        x,
        kind: "rock",
        y: 0,
        w: 0,
        s: idleS.rock[Math.random() < 0.5 ? 0 : 1],
      });
    else if (r < 0.95)
      ground.push({ x, kind: "grass", y: 0, w: 0, s: idleS.grass });
    else ground.push({ x, kind: "bush", y: 0, w: 0, s: idleS.bush });
  }
  const stars = Array.from({ length: 26 }, () => ({
    x: Math.random(),
    y: 6 + Math.random() * 70,
    s: Math.random() < 0.3 ? 2 : 1,
    tw: Math.random() * 6.28,
  }));
  const clouds: { x: number; y: number; s: Sprite }[] = [];

  function applySize(cssW: number, scheduleWake = true): void {
    const dpr = window.devicePixelRatio || 1;
    const nextW = Math.ceil(cssW || 600);
    const nextPxW = Math.round(nextW * dpr);
    const nextPxH = Math.round(H * dpr);
    sized = true;
    if (
      scale === dpr &&
      W === nextW &&
      canvas.width === nextPxW &&
      canvas.height === nextPxH
    ) {
      return;
    }
    scale = dpr;
    W = nextW;
    canvas.width = nextPxW;
    canvas.height = nextPxH;
    ctx.imageSmoothingEnabled = false;
    if (scheduleWake) wake();
    else dirty = true;
  }
  const ro = new ResizeObserver((entries) => {
    const entry = entries.at(-1);
    applySize(entry?.contentRect.width ?? 0);
  });
  ro.observe(canvas);

  function clearBlink(): void {
    if (blinkTimer !== undefined) {
      clearTimeout(blinkTimer);
      blinkTimer = undefined;
    }
  }
  function scheduleBlink(initial = false): void {
    clearBlink();
    if (!alive || mode !== "idle" || folded) return;
    const delay =
      yako.blinking > 0
        ? 140
        : initial
          ? yako.blinkT
          : 1800 + Math.random() * 2600;
    blinkTimer = setTimeout(() => {
      blinkTimer = undefined;
      if (!alive || mode !== "idle" || folded) return;
      yako.blinking = yako.blinking > 0 ? 0 : 140;
      wake();
      scheduleBlink();
    }, delay);
  }

  const score = (): number => Math.floor(distance * 0.025);
  function start(): void {
    ensurePlaySprites();
    clearBlink();
    mode = "play";
    folded = false;
    speed = START_SPEED;
    distance = 0;
    yako = {
      y: 0,
      vy: 0,
      ducking: false,
      frame: 0,
      frameT: 0,
      blinkT: 0,
      blinking: 0,
    };
    obstacles = [];
    night = 0;
    nightTarget = 0;
    nextNightAt = NIGHT_EVERY;
    flashUntil = 0;
    flashLast = 0;
    wake();
    opts.onStart?.();
  }
  function jump(): void {
    if (mode === "idle") start();
    else if (mode === "over") {
      if (performance.now() - overAt > 350) start();
      return;
    } else if (mode === "paused") {
      resume();
      return;
    }
    if (yako.y === 0 && !yako.ducking) {
      yako.vy = JUMP_V;
      sfx.jump();
    }
  }
  function setDuck(on: boolean): void {
    downHeld = on;
    // Letting go always stands Yako up, whatever the mode, so a Down key held when
    // the game paused cannot leave him crouched and unable to jump.
    if (!on) {
      if (yako.ducking) {
        yako.ducking = false;
        wake();
      }
      return;
    }
    if (mode !== "play") return;
    if (yako.y < 0) yako.vy = Math.max(yako.vy, DROP_V);
    yako.ducking = yako.y === 0;
  }
  function pause(): void {
    if (mode === "play") {
      mode = "paused";
      if (audio?.state === "running") void audio.suspend();
      wake();
    }
  }
  function fold(): void {
    pause();
    clearBlink();
    if (audio?.state === "running") void audio.suspend();
    folded = true;
    // The Down key's release no longer reaches a blurred canvas.
    yako.ducking = false;
    // The reply is here: the keyboard goes back to the person, so Space and
    // the arrows stop reaching a game drawn as a one-line score.
    canvas.blur();
    wake();
  }
  function resume(): void {
    const wasFolded = folded;
    folded = false;
    if (mode === "paused") mode = "play";
    else if (mode === "idle") scheduleBlink();
    wake();
    if (wasFolded) opts.onUnfold?.();
  }
  function gameOver(): void {
    mode = "over";
    overAt = performance.now();
    dirty = true;
    sfx.hit();
    const sc = score();
    if (sc > hi) {
      hi = sc;
      writeStored(hiKey, String(hi));
    }
    opts.onGameOver?.(sc, hi);
  }

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      e.preventDefault();
      e.stopPropagation();
      jump();
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      e.preventDefault();
      e.stopPropagation();
      setDuck(true);
    } else if (e.code === "KeyM") {
      e.preventDefault();
      e.stopPropagation();
      toggleMute();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === "ArrowDown" || e.code === "KeyS") setDuck(false);
  };
  const onPointerDown = (e: PointerEvent): void => {
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    const box = muteBox;
    if (box !== null) {
      // The canvas box on screen, in the game's own px (one per CSS px).
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) * W) / (r.width || W);
      const y = ((e.clientY - r.top) * H) / (r.height || H);
      if (x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h) {
        toggleMute();
        return;
      }
    }
    jump();
  };
  // Clicking the message box or a menu takes the keyboard away: the run
  // freezes instead of running Yako into the next bonsai unsteered.
  const onBlur = (): void => {
    setDuck(false);
    pause();
  };
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("keyup", onKeyUp);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("blur", onBlur);

  function spawnObstacle(): void {
    const S = ensurePlaySprites();
    const pool = S.obstacles.filter((o) => speed >= o.minSpeed);
    const last = obstacles[obstacles.length - 1];
    const total = pool.reduce((a, o) => a + o.weight, 0);
    let r = Math.random() * total;
    let pick = pool[0]!;
    for (const o of pool) {
      r -= o.weight;
      if (r <= 0) {
        pick = o;
        break;
      }
    }
    if (
      last !== undefined &&
      last.def === pick &&
      pick.bird === true &&
      Math.random() < 0.6
    )
      pick = pool[0]!;
    let ob: Obstacle;
    if (pick.bird === true) {
      const lanes = [FLOOR - 30, FLOOR - 58, FLOOR - 84];
      ob = {
        def: pick,
        x: W + 10,
        y: lanes[Math.floor(Math.random() * 3)]!,
        w: 44,
        h: 32,
        bird: true,
        frame: 0,
        frameT: 0,
        bob: Math.random() * 6.28,
        extra: 0.8 + Math.random() * 1.2,
        gap: 0,
      };
    } else {
      const sp = pick.sprite!;
      ob = {
        def: pick,
        x: W + 10,
        y: FLOOR - sp.h,
        w: sp.w,
        h: sp.h,
        sprite: sp,
        frame: 0,
        frameT: 0,
        bob: 0,
        extra: 0,
        gap: 0,
      };
    }
    ob.gap = (110 + speed * 28 + ob.w * 0.6) * (1 + Math.random() * 0.6);
    obstacles.push(ob);
  }
  function yakoSprite(): Sprite {
    if (mode === "idle") return yako.blinking > 0 ? idleS.blink : idleS.stand;
    const S = ensurePlaySprites();
    if (mode === "over") return S.hit;
    if (yako.y < 0) return S.jump;
    if (yako.ducking) return yako.frame ? S.duckB : S.duckA;
    return yako.frame ? S.runB : S.runA;
  }
  interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
  }
  function yakoBoxes(): Box[] {
    const sp = yakoSprite();
    const top = FLOOR - sp.h + yako.y;
    const b = sp.box;
    if (yako.ducking)
      return [
        { x: YAKO_X + b.x + 5, y: top + b.y + 6, w: b.w - 10, h: b.h - 9 },
      ];
    return [
      { x: YAKO_X + 30, y: top + 6, w: 24, h: 26 },
      { x: YAKO_X + 6, y: top + 16, w: 32, h: 26 },
    ];
  }
  const hits = (a: Box, b: Box): boolean =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  function update(dt: number): void {
    const f = dt / (1000 / 60);
    const now = performance.now();
    if (mode === "idle") {
      if (reveal > 0.001) {
        reveal += -reveal * Math.min(1, 0.06 * f);
        if (reveal <= 0.001) reveal = 0;
        dirty = true;
      }
      return;
    }
    reveal += (1 - reveal) * Math.min(1, 0.06 * f);
    if (mode !== "play") return;
    const S = ensurePlaySprites();
    dirty = true;
    speed = Math.min(MAX_SPEED, speed + ACCEL * f);
    distance += speed * f;
    const sc = score();
    if (sc > 0 && sc % 100 === 0 && flashUntil < now && flashLast !== sc) {
      flashUntil = now + 1000;
      flashLast = sc;
      sfx.score();
    }
    if (sc >= nextNightAt) {
      nightTarget = 1;
      nextNightAt += NIGHT_EVERY;
      clearTimeout(nightTimer);
      nightTimer = setTimeout(() => {
        nightTarget = 0;
      }, NIGHT_LASTS_MS);
    }
    night += (nightTarget - night) * Math.min(1, 0.025 * f);
    if (yako.y < 0 || yako.vy < 0) {
      yako.y += yako.vy * f;
      yako.vy += GRAVITY * f;
      if (yako.y >= 0) {
        yako.y = 0;
        yako.vy = 0;
        yako.ducking = downHeld;
      }
    }
    yako.frameT += dt;
    const stride = Math.max(70, 150 - speed * 6);
    if (yako.frameT > stride) {
      yako.frameT = 0;
      yako.frame = yako.frame === 0 ? 1 : 0;
    }
    groundOffset = (groundOffset + speed * f) % 2400;
    mountainOffset += speed * 0.08 * f;
    for (const c of clouds) {
      c.x -= speed * 0.22 * f;
      if (c.x + c.s.w < -10) {
        c.x = W + 20 + Math.random() * 200;
        c.y = 16 + Math.random() * 56;
        c.s = S.cloud[Math.random() < 0.5 ? 0 : 1];
      }
    }
    if (clouds.length < 3 && Math.random() < 0.004)
      clouds.push({
        x: W + 40 + Math.random() * 200,
        y: 16 + Math.random() * 56,
        s: S.cloud[Math.random() < 0.5 ? 0 : 1],
      });
    for (const ob of obstacles) {
      ob.x -= (speed + ob.extra) * f;
      if (ob.bird === true) {
        ob.frameT += dt;
        if (ob.frameT > 160) {
          ob.frameT = 0;
          ob.frame = ob.frame === 0 ? 1 : 0;
        }
        ob.bob += 0.08 * f;
      }
    }
    obstacles = obstacles.filter((ob) => ob.x + ob.w > -10);
    const last = obstacles[obstacles.length - 1];
    if (reveal > 0.9 && (last === undefined || last.x + last.w + last.gap < W))
      spawnObstacle();
    const boxes = yakoBoxes();
    for (const ob of obstacles) {
      const bb: Box =
        ob.bird === true
          ? {
              x: ob.x + 4,
              y: ob.y + Math.round(Math.sin(ob.bob) * 2) + 8,
              w: ob.w - 8,
              h: ob.h - 14,
            }
          : {
              x: ob.x + ob.sprite!.box.x,
              y: ob.y + ob.sprite!.box.y,
              w: ob.sprite!.box.w,
              h: ob.sprite!.box.h,
            };
      if (boxes.some((b) => hits(b, bb))) {
        gameOver();
        break;
      }
    }
  }

  let cachedInkRaw = "";
  let cachedInkHex = "#2a1d14";
  let cachedInkR = 0x2a;
  let cachedInkG = 0x1d;
  let cachedInkB = 0x14;
  let cachedInkDim = 1;
  const resolveInk = (): void => {
    const raw = opts.ink();
    if (raw === cachedInkRaw) return;
    cachedInkRaw = raw;
    cachedInkHex = /^#[0-9a-f]{6}$/i.test(raw) ? raw : "#2a1d14";
    cachedInkR = parseInt(cachedInkHex.slice(1, 3), 16);
    cachedInkG = parseInt(cachedInkHex.slice(3, 5), 16);
    cachedInkB = parseInt(cachedInkHex.slice(5, 7), 16);
    // A light ink means a dark surface: the far scenery sits back, as at night.
    cachedInkDim = cachedInkR + cachedInkG + cachedInkB > 384 ? 0.45 : 1;
  };
  const lerpInk = (tr: number, tg: number, tb: number, t: number): string => {
    if (t <= 0.001) return cachedInkHex;
    return `rgb(${Math.round(cachedInkR + (tr - cachedInkR) * t)},${Math.round(cachedInkG + (tg - cachedInkG) * t)},${Math.round(cachedInkB + (tb - cachedInkB) * t)})`;
  };
  const roundRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  function drawText(
    text: string,
    x: number,
    y: number,
    sz: number,
    color: string,
  ): void {
    ctx.fillStyle = color;
    let cx = x;
    for (const ch of text) {
      drawGlyph(FONT[ch] ?? FONT[" "]!, cx, y, sz);
      cx += 6 * sz;
    }
  }
  // One glyph of "1" cells, each row's runs drawn as single rects.
  function drawGlyph(
    rows: readonly string[],
    x: number,
    y: number,
    sz: number,
  ): void {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]!;
      let c = 0;
      while (c < row.length) {
        if (row[c] !== "1") {
          c++;
          continue;
        }
        const startC = c;
        while (c < row.length && row[c] === "1") c++;
        ctx.fillRect(x + startC * sz, y + r * sz, (c - startC) * sz, sz);
      }
    }
  }
  function draw(): void {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    muteBox = null;
    resolveInk();
    const ink = cachedInkHex;
    const dim = cachedInkDim;
    if (folded) {
      // Only the ground row shows: Yako is drawn standing on it even when the
      // fold caught him mid-jump, and his jump goes on where it was when the
      // game opens again, so he still clears what he was jumping over.
      ctx.fillStyle = ink;
      ctx.fillRect(0, FLOOR, YAKO_X + 60, 1);
      const sp =
        mode === "idle" || mode === "over" ? yakoSprite() : ensurePlaySprites().runA;
      ctx.drawImage(sp.cv, YAKO_X, FLOOR - sp.h);
      return;
    }
    if (mode === "idle" && reveal < 0.02) {
      ctx.fillStyle = ink;
      ctx.fillRect(0, FLOOR, YAKO_X + 60, 1);
      ctx.globalAlpha = 0.49;
      for (const g of ground) {
        let x = g.x - groundOffset;
        if (x < -40) x += 2400;
        x = Math.round(x);
        if (x > YAKO_X + 60) continue;
        if (g.kind === "dot") ctx.fillRect(x, FLOOR + g.y, g.w, 1);
        else if (g.kind === "dash") ctx.fillRect(x, FLOOR + g.y, 4, 1);
        else if (g.kind === "rock")
          ctx.drawImage(g.s!.cv, x, FLOOR - g.s!.h + 2);
        else ctx.drawImage(g.s!.cv, x, FLOOR - g.s!.h + 1);
      }
      ctx.globalAlpha = 1;
      const sp = yakoSprite();
      ctx.drawImage(sp.cv, YAKO_X, Math.round(FLOOR - sp.h + yako.y));
      return;
    }
    const S = ensurePlaySprites();
    if (night > 0.01) {
      ctx.fillStyle = `rgba(22, 22, 36, ${night * 0.96})`;
      roundRect(0, 0, W, H, 16);
      ctx.fill();
      ctx.globalAlpha = night;
      for (const st of stars) {
        const tw = 0.6 + 0.4 * Math.sin(performance.now() / 500 + st.tw);
        ctx.fillStyle = `rgba(244, 227, 161, ${tw})`;
        ctx.fillRect(Math.round(st.x * W), Math.round(st.y), st.s, st.s);
      }
      ctx.drawImage(S.moon.cv, Math.round(W * 0.58), 40);
      ctx.globalAlpha = 1;
    }
    const clipped = reveal < 0.999;
    const edge = clipped ? YAKO_X + 60 + (W - YAKO_X - 60) * reveal : W;
    if (clipped) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, edge, H);
      ctx.clip();
    }
    for (let layer = 0; layer < 2; layer++) {
      const m = S.mountains[layer]!;
      const off = (mountainOffset * (layer === 1 ? 1.6 : 1)) % m.w;
      ctx.globalAlpha =
        (layer === 1 ? 1 : 0.6) * (1 - night * 0.55) * dim * reveal;
      for (let x = -off; x < W; x += m.w)
        ctx.drawImage(
          m.cv,
          Math.round(x),
          FLOOR - m.h + 1 + (layer === 1 ? 4 : 0),
        );
    }
    ctx.globalAlpha = (1 - night * 0.6) * dim * reveal;
    for (const c of clouds)
      ctx.drawImage(c.s.cv, Math.round(c.x), Math.round(c.y));
    ctx.globalAlpha = 1;
    ctx.fillStyle = lerpInk(0xe9, 0xe1, 0xd2, night);
    ctx.fillRect(0, FLOOR, edge, 1);
    ctx.globalAlpha = 0.7 * reveal;
    for (const g of ground) {
      let x = g.x - groundOffset;
      if (x < -40) x += 2400;
      if (x > W + 40) continue;
      x = Math.round(x);
      if (g.kind === "dot") ctx.fillRect(x, FLOOR + g.y, g.w, 1);
      else if (g.kind === "dash") ctx.fillRect(x, FLOOR + g.y, 4, 1);
      else if (g.kind === "rock") ctx.drawImage(g.s!.cv, x, FLOOR - g.s!.h + 2);
      else ctx.drawImage(g.s!.cv, x, FLOOR - g.s!.h + 1);
    }
    ctx.globalAlpha = 1;
    if (clipped) ctx.restore();
    for (const ob of obstacles) {
      if (ob.bird === true)
        ctx.drawImage(
          S.bird[ob.frame].cv,
          Math.round(ob.x),
          Math.round(ob.y + Math.sin(ob.bob) * 2),
        );
      else ctx.drawImage(ob.sprite!.cv, Math.round(ob.x), ob.y);
    }
    const sp = yakoSprite();
    ctx.drawImage(sp.cv, YAKO_X, Math.round(FLOOR - sp.h + yako.y));
    if (night > 0.01) {
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = `rgba(20, 22, 48, ${night * 0.3})`;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";
    }
    if (mode !== "idle") {
      const sc = score();
      const textColor = lerpInk(0xf3, 0xec, 0xdf, night);
      const now = performance.now();
      const flashing = flashUntil > now;
      const show = !flashing || Math.floor((flashUntil - now) / 250) % 2 === 0;
      const digits = String(
        flashing ? Math.floor(sc / 100) * 100 : sc,
      ).padStart(5, "0");
      const tx = W - 10 - textWidth(digits, 2);
      ctx.globalAlpha = reveal;
      if (show) drawText(digits, tx, 10, 2, textColor);
      let left = tx;
      if (hi > 0) {
        const hiText = `HI ${String(hi).padStart(5, "0")}`;
        left = tx - textWidth(hiText, 2) - 20;
        ctx.globalAlpha = 0.5 * reveal;
        drawText(hiText, left, 10, 2, textColor);
      }
      const speaker = muted ? SPEAKER_OFF : SPEAKER_ON;
      const sx = left - 20 - speaker[0]!.length * 2;
      ctx.globalAlpha = 0.5 * reveal;
      ctx.fillStyle = textColor;
      drawGlyph(speaker, sx, 10, 2);
      muteBox = { x: sx - 8, y: 2, w: speaker[0]!.length * 2 + 16, h: 30 };
      ctx.globalAlpha = 1;
      if (mode === "over") {
        const msg = "G A M E  O V E R";
        drawText(
          msg,
          Math.round((W - textWidth(msg, 2)) / 2),
          44,
          2,
          textColor,
        );
        ctx.drawImage(
          restartIn(S.restart, textColor),
          Math.round((W - S.restart.w) / 2),
          66,
        );
      }
    }
  }
  // The restart arrow in the theme's ink, so it reads on a dark chat too;
  // recoloured only when the ink changes.
  let restartInk = "";
  let restartCv: HTMLCanvasElement | null = null;
  function restartIn(sprite: Sprite, ink: string): HTMLCanvasElement {
    if (restartCv !== null && restartInk === ink) return restartCv;
    const cv = restartCv ?? document.createElement("canvas");
    cv.width = sprite.cv.width;
    cv.height = sprite.cv.height;
    const c = cv.getContext("2d")!;
    c.drawImage(sprite.cv, 0, 0);
    c.globalCompositeOperation = "source-in";
    c.fillStyle = ink;
    c.fillRect(0, 0, cv.width, cv.height);
    restartCv = cv;
    restartInk = ink;
    return cv;
  }
  function frame(t: number): void {
    raf = 0;
    if (!alive) return;
    if (!sized) applySize(canvas.clientWidth || 600, false);
    const dt = Math.min(50, lastT === 0 ? 16 : t - lastT);
    lastT = t;
    update(dt);
    if (dirty) {
      dirty = false;
      draw();
    }
    const moving = mode === "play" || (mode === "idle" && reveal > 0.001);
    if (moving && raf === 0) raf = requestAnimationFrame(frame);
  }
  // Mark the frame stale and make sure a frame comes to draw it.
  function wake(): void {
    dirty = true;
    if (!alive || raf !== 0) return;
    lastT = 0;
    raf = requestAnimationFrame(frame);
  }
  wake();
  scheduleBlink(true);

  return {
    get mode() {
      return mode;
    },
    get score() {
      return score();
    },
    get hi() {
      return hi;
    },
    start,
    pause,
    fold,
    resume,
    redraw: wake,
    destroy() {
      alive = false;
      cancelAnimationFrame(raf);
      clearBlink();
      void audio?.close();
      ro.disconnect();
      clearTimeout(nightTimer);
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("blur", onBlur);
    },
  };
}
