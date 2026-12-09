#!/usr/bin/env python3
"""Build the Setup Blueprint pages: python3 build.py <folder>

Reads <folder>/setup-blueprint.json (see references/blueprint-schema.md) and
writes setup-blueprint.html (private) and setup-blueprint-share.html (a
shareable copy with emails, account ids, Slack ids, tokens, URL query strings,
local user paths and detailed test-run items scrubbed) into the same folder.
"""
import html
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
INPUT_PATH = ROOT / "setup-blueprint.json"

try:
    RAW = INPUT_PATH.read_text(encoding="utf-8")
except OSError as exc:
    raise SystemExit(f"steal-this-setup: could not read {INPUT_PATH}: {exc}")

try:
    DATA = json.loads(RAW)
except json.JSONDecodeError as exc:
    raise SystemExit(f"steal-this-setup: invalid JSON in {INPUT_PATH}: {exc}")

if not isinstance(DATA, dict):
    raise SystemExit(
        f"steal-this-setup: {INPUT_PATH} must contain a top-level JSON object, got {type(DATA).__name__}"
    )

STATUS_RAW = str(DATA.get("status") or "planned").strip().lower()
if STATUS_RAW not in ("planned", "live"):
    raise SystemExit(
        f"steal-this-setup: status must be 'planned' or 'live', got {DATA.get('status')!r}"
    )

MAP_STATUS = {
    "ready": ("Ready", "#236c48", "rgba(35,108,72,.11)"),
    "needs_connect": ("Connect", "#2f6ec4", "rgba(47,110,196,.12)"),
    "adapted": ("Adapted", "#b87410", "rgba(184,116,16,.13)"),
    "flagged": ("Safety check", "#c44536", "rgba(196,69,54,.12)"),
}

CHECK_META = {
    "safety": ("Safety guardrail", "#c44536"),
    "hype": ("Reality check", "#b87410"),
    "missing": ("Missing access", "#2f6ec4"),
    "note": ("Adapted for Bonsai", "#5d655f"),
}

ARTIFACT_LABEL = {
    "preference": ("Preference", "#7c4ddb"),
    "config": ("Model config", "#2f6ec4"),
    "skill": ("Skill", "#236c48"),
    "automation": ("Automation", "#b87410"),
    "mcp": ("MCP server", "#0f8c8a"),
    "connection": ("Connection", "#5d655f"),
}

AVAIL_STYLE = {
    "available": ("Available", "#236c48", "rgba(35,108,72,.11)"),
    "substituted": ("Substituted", "#b87410", "rgba(184,116,16,.13)"),
    "unavailable": ("Unavailable", "#c44536", "rgba(196,69,54,.12)"),
}

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
ACCOUNT_URI_RE = re.compile(r"(://)@[^/\s]+(?=/|\b)")
SLACK_ID_RE = re.compile(r"\b[CUTDGW][A-Z0-9]{8,}\b")
TOKEN_RE = re.compile(
    r"(?:xox[a-z]-[A-Za-z0-9-]+|gh[pousr]_[A-Za-z0-9_]+|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]+)"
)
HOME_PATH_RE = re.compile(r"(?:/Users/|/home/|C:\\Users\\)[^/\s\\]+")
URL_QUERY_RE = re.compile(r"(https?://[^\s?#]+)\?[^\s#]+")


def esc(value):
    return html.escape("" if value is None else str(value))


def scrub(text):
    if text is None:
        return ""
    out = str(text)
    out = TOKEN_RE.sub("[redacted-token]", out)
    out = EMAIL_RE.sub("you@example.com", out)
    out = ACCOUNT_URI_RE.sub(r"\1", out)
    out = SLACK_ID_RE.sub("[channel-id]", out)
    out = HOME_PATH_RE.sub("~", out)
    out = URL_QUERY_RE.sub(r"\1", out)
    return out


def safe_url(url, strip_query=False):
    if not url:
        return None
    s = str(url).strip()
    if not s.startswith(("https://", "http://")):
        return None
    if strip_query:
        s = URL_QUERY_RE.sub(r"\1", s)
    return s


def dict_list(value):
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, dict)]


def str_list(value):
    if isinstance(value, str):
        return [value] if value.strip() else []
    if not isinstance(value, list):
        return []
    return [str(item) for item in value if item is not None and str(item).strip()]


def pill(label, color, bg):
    return (
        f'<span class="pill" style="color:{color};background:{bg}">'
        f"{esc(label)}</span>"
    )


def render(share=False):
    clean = scrub if share else (lambda s: "" if s is None else str(s))
    is_live = STATUS_RAW == "live"

    title = clean(DATA.get("title") or "Setup Blueprint")
    subtitle = clean(DATA.get("subtitle") or "")
    date = clean(DATA.get("date") or "")

    status_badge = (
        '<span class="status status-live"><i></i>Live in Bonsai</span>'
        if is_live
        else '<span class="status status-plan"><i></i>Blueprint · Ready to install</span>'
    )

    parts = []
    parts.append(
        f'<header class="hero">'
        f'<div class="topline">{status_badge}'
        f'{f"<span class=date>{esc(date)}</span>" if date else ""}</div>'
        f"<h1>{esc(title)}</h1>"
        f'{f"<p class=sub>{esc(subtitle)}</p>" if subtitle else ""}'
        f"</header>"
    )

    # Source post card (public link kept with query params stripped on share)
    src = DATA.get("source") if isinstance(DATA.get("source"), dict) else {}
    if src:
        platform = clean(src.get("platform") or "Web")
        author = clean(src.get("author") or "")
        excerpt = clean(src.get("excerpt") or "")
        metrics = clean(src.get("metrics") or "")
        url = safe_url(src.get("url"), strip_query=share)
        link_html = (
            f'<a class="src-link" href="{esc(url)}" target="_blank" rel="noopener noreferrer">Open source &#x2197;</a>'
            if url
            else ""
        )
        meta_bits = " · ".join(b for b in [author, metrics] if b)
        parts.append(
            '<section class="card source-card">'
            '<div class="source-head">'
            f'<span class="plat">{esc(platform)}</span>'
            f'<span class="src-meta">{esc(meta_bits)}</span>'
            f"{link_html}"
            "</div>"
            f'{f"<blockquote>{esc(excerpt)}</blockquote>" if excerpt else ""}'
            "</section>"
        )

    # Mappings
    mappings = dict_list(DATA.get("mappings"))
    if mappings:
        rows = []
        for m in mappings:
            st = str(m.get("status") or "ready").lower()
            lbl, col, bg = MAP_STATUS.get(st, MAP_STATUS["ready"])
            from_txt = clean(m.get("from") or "")
            to_txt = clean(m.get("to") or "")
            detail = clean(m.get("detail") or "")
            rows.append(
                '<div class="map-row">'
                '<div class="map-main">'
                f'<div class="map-from"><span class="k">From post</span><b>{esc(from_txt)}</b></div>'
                '<span class="arrow" aria-hidden="true">&#x2192;</span>'
                f'<div class="map-to"><span class="k">In your Bonsai</span><b>{esc(to_txt)}</b></div>'
                f'<div class="map-badge">{pill(lbl, col, bg)}</div>'
                "</div>"
                f'{f"<p class=map-detail>{esc(detail)}</p>" if detail else ""}'
                "</div>"
            )
        parts.append(
            '<section class="block">'
            f'<h2>How it maps to your Bonsai<span class="note">{len(mappings)} pieces</span></h2>'
            f'<div class="stack">{"".join(rows)}</div>'
            "</section>"
        )

    # Model routing table (when present)
    routing = dict_list(DATA.get("model_routing"))
    if routing:
        r_rows = []
        for r in routing:
            avail = str(r.get("availability") or "available").lower()
            lbl, col, bg = AVAIL_STYLE.get(avail, AVAIL_STYLE["available"])
            role = clean(r.get("role") or "")
            req = clean(r.get("requested") or "")
            res = clean(r.get("resolved") or "")
            r_rows.append(
                '<div class="route-row">'
                f'<div class="route-role"><b>{esc(role)}</b>'
                f'{f"<span>Asked for: {esc(req)}</span>" if req else ""}</div>'
                f'<div class="route-res"><code>{esc(res)}</code></div>'
                f'<div class="route-st">{pill(lbl, col, bg)}</div>'
                "</div>"
            )
        parts.append(
            '<section class="block">'
            '<h2>Model routing<span class="note">Checked live against models://</span></h2>'
            f'<div class="stack">{"".join(r_rows)}</div>'
            "</section>"
        )

    # Reality & safety checks
    checks = dict_list(DATA.get("reality_checks"))
    if checks:
        c_rows = []
        for c in checks:
            kind = str(c.get("kind") or "note").lower()
            lbl, col = CHECK_META.get(kind, CHECK_META["note"])
            c_rows.append(
                f'<div class="flag" style="--c:{col}">'
                f'<span class="ftype">{esc(lbl)}</span>'
                f"<b>{esc(clean(c.get('title') or ''))}</b>"
                f"<p>{esc(clean(c.get('detail') or ''))}</p>"
                "</div>"
            )
        parts.append(
            '<section class="block">'
            '<h2>Reality &amp; safety check</h2>'
            f'<div class="flags">{"".join(c_rows)}</div>'
            "</section>"
        )

    # Artifacts (planned or live)
    artifacts = dict_list(DATA.get("artifacts"))
    if artifacts:
        a_rows = []
        for a in artifacts:
            kind = str(a.get("kind") or "skill").lower()
            lbl, col = ARTIFACT_LABEL.get(kind, ("Item", "#5d655f"))
            state = str(a.get("state") or ("installed" if is_live else "planned")).lower()
            st_text = {
                "installed": "Live",
                "pending_approval": "Awaiting approval",
                "planned": "Planned",
            }.get(state, state.title())
            st_col = "#236c48" if state == "installed" else "#6d6f68"
            uri = clean(a.get("uri") or "")
            a_rows.append(
                '<div class="art-row">'
                f'<span class="art-tag" style="--c:{col}">{esc(lbl)}</span>'
                '<div class="art-body">'
                f'<div class="art-top"><b>{esc(clean(a.get("label") or ""))}</b>'
                f'<span class="art-state" style="color:{st_col}">{esc(st_text)}</span></div>'
                f'{f"<code class=uri>{esc(uri)}</code>" if uri else ""}'
                f'<p>{esc(clean(a.get("detail") or ""))}</p>'
                "</div>"
                "</div>"
            )
        heading = "Live in your Bonsai" if is_live else "What will be installed"
        parts.append(
            '<section class="block">'
            f'<h2>{heading}<span class="note">{len(artifacts)} items</span></h2>'
            f'<div class="stack">{"".join(a_rows)}</div>'
            "</section>"
        )

    # Test drive (share mode keeps only the scrubbed summary, dropping run specifics)
    td = DATA.get("test_drive") if isinstance(DATA.get("test_drive"), dict) else None
    if td and is_live:
        summary = clean(td.get("summary") or "")
        highlights = [] if share else [clean(h) for h in str_list(td.get("highlights"))]
        priv = "" if share else clean(td.get("private_detail") or "")
        li_html = "".join(f"<li>{esc(h)}</li>" for h in highlights)
        parts.append(
            '<section class="block">'
            '<h2>Test drive</h2>'
            '<div class="card test-card">'
            f'<p class="test-sum">{esc(summary)}</p>'
            f'{f"<ul>{li_html}</ul>" if li_html else ""}'
            f'{f"<p class=test-priv>{esc(priv)}</p>" if priv else ""}'
            "</div>"
            "</section>"
        )

    # Revert
    rev = DATA.get("revert") if isinstance(DATA.get("revert"), dict) else {}
    if rev:
        cmd = clean(rev.get("command") or "")
        steps = [clean(s) for s in str_list(rev.get("steps"))]
        step_html = "".join(f"<li>{esc(s)}</li>" for s in steps)
        parts.append(
            '<section class="block">'
            '<h2>Easy to undo</h2>'
            '<div class="card revert-card">'
            f'{f"<p class=rev-cmd>{esc(cmd)}</p>" if cmd else ""}'
            f'{f"<details><summary>Exact revert steps ({len(steps)})</summary><ul>{step_html}</ul></details>" if step_html else ""}'
            "</div>"
            "</section>"
        )

    footer_note = clean(DATA.get("footer_note") or "")
    parts.append(
        "<footer>"
        f'{f"<p>{esc(footer_note)}</p>" if footer_note else ""}'
        "<p>Built with Steal This Setup in Bonsai. Outward actions stay draft-only unless you approve them.</p>"
        "</footer>"
    )

    css = """
:root{--bg:#f6f5f1;--card:#ffffff;--ink:#1b1d1a;--muted:#676b64;--line:rgba(27,29,26,.09);--soft:rgba(27,29,26,.04);--code:#eef0ec;--accent:#236c48}
@media (prefers-color-scheme:dark){:root{--bg:#131513;--card:#1c1f1c;--ink:#f0efe9;--muted:#9aa097;--line:rgba(240,239,233,.1);--soft:rgba(240,239,233,.05);--code:#252925;--accent:#5bc28c}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--ink);font:14.5px/1.48 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:720px;margin:0 auto;padding:24px 18px 44px}
.hero{padding:2px 2px 18px}
.topline{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}
.status{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:650;padding:4px 10px;border-radius:99px}
.status i{width:7px;height:7px;border-radius:50%;display:inline-block}
.status-live{background:rgba(35,108,72,.13);color:var(--accent)}
.status-live i{background:var(--accent)}
.status-plan{background:rgba(184,116,16,.14);color:#b87410}
.status-plan i{background:#b87410}
.date{font-size:12px;color:var(--muted);font-weight:500}
h1{font-size:clamp(26px,5vw,34px);font-weight:720;letter-spacing:-.028em;line-height:1.12}
.sub{margin-top:8px;color:var(--muted);font-size:14.5px;max-width:60ch}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.source-card{margin-bottom:6px}
.source-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12.5px;margin-bottom:8px}
.plat{font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.06em;padding:2px 7px;border-radius:6px;background:var(--soft);color:var(--ink)}
.src-meta{color:var(--muted);font-weight:500}
.src-link{margin-left:auto;color:var(--accent);text-decoration:none;font-weight:600;font-size:12.5px}
.src-link:hover{text-decoration:underline}
blockquote{font-size:13.8px;line-height:1.5;color:var(--ink);border-left:3px solid var(--line);padding-left:12px;white-space:pre-line}
.block{margin-top:20px}
h2{font-size:12.5px;font-weight:650;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin:0 4px 9px;display:flex;justify-content:space-between;align-items:baseline}
h2 .note{font-weight:500;text-transform:none;letter-spacing:0;font-size:12px}
.stack{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.map-row{padding:12px 15px;border-bottom:1px solid var(--line)}
.map-row:last-child{border-bottom:0}
.map-main{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1.1fr) auto;gap:10px;align-items:center}
.map-from b,.map-to b{display:block;font-size:13.8px;font-weight:600;line-height:1.35}
.k{display:block;font-size:10.5px;font-weight:650;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);margin-bottom:2px}
.arrow{color:var(--muted);font-size:15px}
.map-detail{margin-top:7px;font-size:12.8px;color:var(--muted)}
.pill{display:inline-block;font-size:11.5px;font-weight:650;padding:2px 9px;border-radius:99px;white-space:nowrap}
.route-row{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1.25fr) auto;gap:10px;align-items:center;padding:11px 15px;border-bottom:1px solid var(--line)}
.route-row:last-child{border-bottom:0}
.route-role b{display:block;font-size:13.8px;font-weight:620}
.route-role span{display:block;font-size:12px;color:var(--muted)}
.route-res code,.uri{font:500 12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--code);padding:3px 7px;border-radius:6px;display:inline-block;word-break:break-all}
.flags{display:grid;gap:8px}
.flag{background:var(--card);border:1px solid var(--line);border-radius:13px;padding:12px 15px 12px 17px;position:relative;overflow:hidden}
.flag:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--c)}
.ftype{display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:var(--c);margin-bottom:2px}
.flag b{display:block;font-size:14.2px;font-weight:630}
.flag p{margin-top:2px;font-size:13px;color:var(--muted)}
.art-row{display:flex;align-items:flex-start;gap:12px;padding:12px 15px;border-bottom:1px solid var(--line)}
.art-row:last-child{border-bottom:0}
.art-tag{flex:none;font-size:11px;font-weight:700;color:#fff;background:var(--c);padding:3px 8px;border-radius:7px;margin-top:1px;min-width:82px;text-align:center}
.art-body{flex:1;min-width:0}
.art-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.art-top b{font-size:14px;font-weight:620}
.art-state{font-size:11.5px;font-weight:650;white-space:nowrap}
.art-body .uri{margin-top:5px}
.art-body p{margin-top:5px;font-size:13px;color:var(--muted)}
.test-card{border-color:rgba(35,108,72,.28)}
.test-sum{font-weight:620;font-size:14px;color:var(--accent)}
.test-card ul{margin:9px 0 0 18px;font-size:13.5px}
.test-card li{margin-top:4px}
.test-priv{margin-top:9px;font-size:12px;color:var(--muted)}
.rev-cmd{font-size:13.5px;font-weight:580}
details{margin-top:8px;font-size:13px;color:var(--muted)}
details summary{cursor:pointer;font-weight:600;color:var(--ink)}
details ul{margin:6px 0 0 18px}
details li{margin-top:3px}
footer{margin-top:24px;padding:0 4px;font-size:12px;color:var(--muted)}
footer p{margin-top:5px}
@media (max-width:520px){
  .map-main{grid-template-columns:1fr;gap:6px}
  .arrow{display:none}
  .route-row{grid-template-columns:1fr;gap:6px}
  .art-row{flex-direction:column;gap:7px}
}
""".strip()

    return (
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<title>{esc(title)} · Setup Blueprint</title>"
        f"<style>{css}</style></head><body><main>"
        + "".join(parts)
        + "</main></body></html>\n"
    )


(ROOT / "setup-blueprint.html").write_text(render(share=False), encoding="utf-8")
(ROOT / "setup-blueprint-share.html").write_text(render(share=True), encoding="utf-8")
print(f"Wrote {ROOT / 'setup-blueprint.html'} and {ROOT / 'setup-blueprint-share.html'}")
