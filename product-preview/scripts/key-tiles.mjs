// Key-press tiles for a product preview: the keys a clip presses, drawn as keycaps the way
// screencast tools show keystrokes (KeyCastr, Screen Studio), for compositing at the bottom
// centre of the frame. One PNG per combo, transparent background, rendered at 2x and sized to
// `height` px for the encoder. Modifier keys show their glyph above their name (⇧ shift); other
// keys show their name. Flat, with no border or shadow: a rim or a soft halo turns into a gray
// outline once the GIF palette quantizes it.
//
//   node key-tiles.mjs <out.png> <height px> <key> [<key> ...]
//   node key-tiles.mjs keys/shift-option-space.png 52 shift option space
import { chromium } from "playwright";
import sharp from "sharp";

const [out, heightArg, ...keys] = process.argv.slice(2);
if (!out || !heightArg || keys.length === 0)
  throw Error("usage: node key-tiles.mjs <out.png> <height px> <key> [<key> ...]");
const height = Number(heightArg);

const MODIFIERS = {
  shift: "⇧",
  option: "⌥",
  alt: "⌥",
  control: "⌃",
  ctrl: "⌃",
  command: "⌘",
  cmd: "⌘",
  fn: "fn",
};
const NAMES = { alt: "option", ctrl: "control", cmd: "command", esc: "esc", enter: "return" };

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const tile = (key) => {
  const k = key.toLowerCase();
  if (k in MODIFIERS)
    return `<div class="key mod"><span class="glyph">${MODIFIERS[k]}</span><span class="name">${esc(NAMES[k] ?? k)}</span></div>`;
  const label = k.length === 1 ? k.toUpperCase() : (NAMES[k] ?? k);
  return `<div class="key"><span class="label">${esc(label)}</span></div>`;
};

// Sizes are in the 1x frame; the page renders at 2x.
const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:transparent}
.keys{display:inline-flex;gap:8px;padding:6px}
.key{height:${height}px;min-width:${height}px;padding:0 14px;box-sizing:border-box;border-radius:12px;
  background:rgba(32,44,39,.96);color:#EFF3E9;display:flex;flex-direction:column;align-items:center;
  justify-content:center;font-family:-apple-system,"SF Pro Text","Helvetica Neue",Helvetica,sans-serif}
.glyph{font-size:${Math.round(height * 0.4)}px;line-height:1}
.name{font-size:${Math.round(height * 0.21)}px;line-height:1;margin-top:4px;opacity:.78;letter-spacing:.02em}
.label{font-size:${Math.round(height * 0.3)}px;font-weight:600;letter-spacing:.01em}
</style><div class="keys" id="keys">${keys.map(tile).join("")}</div>`;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1200, height: 300 },
  deviceScaleFactor: 2,
});
await page.setContent(html);
const el = page.locator("#keys");
const png = await el.screenshot({ omitBackground: true });
await browser.close();
const box = await sharp(png).metadata();
await sharp(png)
  .resize({ width: Math.round(box.width / 2) })
  .png()
  .toFile(out);
console.log(`${out}: ${keys.join("+")} ${Math.round(box.width / 2)}x${Math.round(box.height / 2)}`);
