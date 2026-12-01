#!/usr/bin/env python3
"""Build a Year in Review site: python3 build.py <folder> reads <folder>/content.json, writes year-in-review.html and year-in-review-share.html there."""
import json, html, sys, pathlib

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
C = json.loads((ROOT / "content.json").read_text(encoding="utf-8"))

def esc(s):
    return html.escape(str(s))

TONES = {"moss-t", "gold-t", "sky-t", "coral-t"}

def tone(c):
    """A colour class from content.json, kept only if it is one the stylesheet defines."""
    return c if c in TONES else ""

def num(v):
    """A count from content.json, refused unless it is a number, so it can never carry markup."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise SystemExit(f"content.json: expected a number, got {v!r}")
    return v

def name(full, share):
    """Person name: full in private mode, initial in share mode."""
    if not share:
        return esc(full)
    parts = full.split()
    return esc(parts[0][0] + ".")

def render(share):
    out = []
    a = out.append
    a(f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(C['title'])}</title>
<style>
:root{{--ink:#0c0d0b;--paper:#f4f0e8;--forest:#123b2c;--moss:#9fd3a0;--gold:#f2c14e;--coral:#ff7a59;--sky:#8ec5ff;--plum:#2a1838}}
*{{box-sizing:border-box;margin:0;padding:0}}
html{{scroll-snap-type:y mandatory;scroll-behavior:smooth}}
body{{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter",system-ui,sans-serif;background:var(--ink);color:var(--paper);-webkit-font-smoothing:antialiased}}
section{{min-height:100vh;scroll-snap-align:start;padding:9vh 8vw;display:flex;flex-direction:column;justify-content:center;position:relative;overflow:hidden}}
.k{{font-size:13px;letter-spacing:.18em;text-transform:uppercase;opacity:.6;margin-bottom:28px;font-weight:600}}
h1{{font-size:clamp(56px,11vw,168px);line-height:.9;font-weight:800;letter-spacing:-.04em}}
h2{{font-size:clamp(36px,5.6vw,84px);line-height:1;font-weight:780;letter-spacing:-.03em;max-width:15ch}}
.lede{{font-size:clamp(18px,1.7vw,24px);line-height:1.45;max-width:46ch;opacity:.82;margin-top:26px}}
.big{{font-size:clamp(80px,16vw,240px);font-weight:850;letter-spacing:-.05em;line-height:.85}}
.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:44px 40px;margin-top:56px;max-width:1200px}}
.stat .n{{font-size:clamp(48px,6vw,88px);font-weight:820;letter-spacing:-.04em;line-height:1}}
.stat .l{{font-size:16px;opacity:.7;margin-top:10px;line-height:1.35;max-width:24ch}}
.reveal{{opacity:0;transform:translateY(28px);transition:opacity .9s ease,transform .9s cubic-bezier(.2,.7,.2,1)}}
.in .reveal{{opacity:1;transform:none}}
.in .reveal:nth-child(2){{transition-delay:.08s}}.in .reveal:nth-child(3){{transition-delay:.16s}}.in .reveal:nth-child(4){{transition-delay:.24s}}.in .reveal:nth-child(5){{transition-delay:.32s}}.in .reveal:nth-child(6){{transition-delay:.4s}}
.bars{{display:flex;align-items:flex-end;gap:1.6vw;height:38vh;margin-top:48px;max-width:1100px}}
.bar{{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}}
.bar i{{display:block;width:100%;border-radius:8px 8px 3px 3px;background:var(--moss);height:0;transition:height 1.2s cubic-bezier(.2,.7,.2,1)}}
.bar b{{font-size:14px;margin-bottom:8px;opacity:.85}}
.bar span{{font-size:12px;opacity:.55;margin-top:10px;letter-spacing:.08em;text-transform:uppercase}}
.eras{{display:flex;gap:18px;margin-top:48px;flex-wrap:wrap}}
.era{{border-radius:22px;padding:26px 28px;min-width:220px;background:rgba(255,255,255,.07)}}
.era .n{{font-size:64px;font-weight:840;letter-spacing:-.04em}}
.era .l{{opacity:.7;font-size:15px;margin-top:6px}}
.months{{margin-top:44px;display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:18px;max-width:1300px}}
.m{{background:rgba(255,255,255,.06);border-radius:22px;padding:24px 26px}}
.m h3{{font-size:13px;letter-spacing:.16em;text-transform:uppercase;opacity:.55;margin-bottom:12px}}
.m p{{font-size:19px;line-height:1.38;font-weight:560}}
.m small{{display:block;opacity:.6;font-size:14px;margin-top:8px;line-height:1.4;font-weight:400}}
.people{{margin-top:40px;max-width:1000px}}
.p{{display:grid;grid-template-columns:56px 1fr auto;align-items:center;gap:20px;padding:16px 0;border-top:1px solid rgba(255,255,255,.1)}}
.p .r{{font-size:28px;font-weight:800;opacity:.35}}
.p .nm{{font-size:24px;font-weight:700}}
.p .sub{{font-size:14px;opacity:.6;margin-top:3px}}
.p .v{{font-size:26px;font-weight:780;text-align:right}}
.p .v small{{display:block;font-size:12px;opacity:.55;font-weight:500;letter-spacing:.06em;text-transform:uppercase}}
.hours{{display:flex;align-items:flex-end;gap:6px;height:22vh;margin-top:40px;max-width:900px}}
.hours div{{flex:1;background:var(--gold);border-radius:4px 4px 1px 1px;opacity:.9}}
.hrs-l{{display:flex;justify-content:space-between;max-width:900px;font-size:12px;opacity:.55;margin-top:8px}}
.chips{{display:flex;flex-wrap:wrap;gap:10px;margin-top:40px;max-width:1100px}}
.chip{{border:1px solid rgba(255,255,255,.25);border-radius:999px;padding:10px 18px;font-size:17px}}
.quote{{font-size:clamp(28px,3.6vw,52px);font-weight:720;letter-spacing:-.02em;line-height:1.12;max-width:20ch}}
.foot{{position:absolute;bottom:4vh;left:8vw;right:8vw;display:flex;justify-content:space-between;font-size:13px;opacity:.5}}
.dots{{position:fixed;right:22px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:10px;z-index:9}}
.dots a{{width:8px;height:8px;border-radius:50%;background:currentColor;opacity:.3;display:block}}
.dots a.on{{opacity:1}}
.paper{{background:var(--paper);color:var(--ink)}}
.paper .m,.paper .era{{background:rgba(0,0,0,.05)}}
.paper .p{{border-color:rgba(0,0,0,.1)}}
.forest{{background:var(--forest)}}
.plum{{background:var(--plum)}}
.coral{{background:var(--coral);color:var(--ink)}}
.coral .m{{background:rgba(0,0,0,.07)}}
.gold-t{{color:var(--gold)}}.moss-t{{color:var(--moss)}}.coral-t{{color:var(--coral)}}.sky-t{{color:var(--sky)}}
@media (prefers-reduced-motion:reduce){{.reveal{{opacity:1;transform:none;transition:none}}.bar i{{transition:none}}html{{scroll-behavior:auto}}}}
</style></head><body>""")

    secs = []

    # 0 cover
    secs.append(f"""<section class="forest" id="s0"><div class="k reveal">{esc(C['kicker'])}</div>
<h1 class="reveal">{esc(C['cover_title'])}</h1>
<p class="lede reveal">{esc(C['cover_lede'])}</p>
<div class="foot"><span>{esc(C['footer_left'])}</span><span>Scroll down</span></div></section>""")

    # 1 numbers
    stats = "".join(f'<div class="stat reveal"><div class="n {tone(s.get("c",""))}">{esc(s["n"])}</div><div class="l">{esc(s["l"])}</div></div>' for s in C["numbers"])
    secs.append(f"""<section id="s1"><div class="k reveal">The year in numbers</div><h2 class="reveal">{esc(C['numbers_title'])}</h2><div class="grid">{stats}</div></section>""")

    # 2 the turn
    eras = "".join(f'<div class="era reveal"><div class="n {tone(e.get("c",""))}">{esc(e["n"])}</div><div class="l">{esc(e["l"])}</div></div>' for e in C["eras"])
    secs.append(f"""<section class="paper" id="s2"><div class="k reveal">The turn</div><h2 class="reveal">{esc(C['turn_title'])}</h2><p class="lede reveal">{esc(C['turn_lede'])}</p><div class="eras">{eras}</div></section>""")

    # 3 monthly bars
    mx = max(num(m["v"]) for m in C["monthly"])
    bars = "".join(f'<div class="bar"><b>{num(m["v"])}</b><i data-h="{round(100*m["v"]/mx)}"></i><span>{esc(m["m"])}</span></div>' for m in C["monthly"])
    secs.append(f"""<section id="s3"><div class="k reveal">Meetings by month</div><h2 class="reveal">{esc(C['monthly_title'])}</h2><p class="lede reveal" style="font-size:15px;opacity:.55">{esc(C.get('monthly_note',''))}</p><div class="bars">{bars}</div></section>""")

    # 4 month by month beats
    for i, chunk in enumerate(C["beats_chunks"]):
        cards = "".join(
            f'<div class="m reveal"><h3>{esc(b["when"])}</h3><p>{esc(b["share_title"] if share and b.get("share_title") else b["title"])}</p>'
            + (f'<small>{esc(b["share_detail"] if share and "share_detail" in b else b.get("detail",""))}</small>' if (b.get("share_detail") if share else b.get("detail")) else "")
            + "</div>"
            for b in chunk["beats"])
        cls = ["plum", "coral", "forest"][i % 3]
        secs.append(f"""<section class="{cls}"><div class="k reveal">{esc(chunk['kicker'])}</div><h2 class="reveal">{esc(chunk['title'])}</h2><div class="months">{cards}</div></section>""")

    # 5 people
    rows = "".join(
        f'<div class="p reveal"><div class="r">{i+1}</div><div><div class="nm">{name(p["name"], share)}</div><div class="sub">{esc(p.get("share_sub", "") if share else p["sub"])}</div></div><div class="v">{num(p["meetings"])}<small>meetings</small></div></div>'
        for i, p in enumerate(C["people"]))
    secs.append(f"""<section class="paper"><div class="k reveal">Your people</div><h2 class="reveal">{esc(C['people_title'])}</h2><p class="lede reveal">{esc(C['people_lede'])}</p><div class="people">{rows}</div></section>""")

    # 6 habits
    hx = max(num(v) for v in C["hours"].values())
    hbars = "".join(f'<div style="height:{max(2,round(100*v/hx))}%" title="{int(h)}:00, {num(v)} meetings"></div>' for h, v in sorted(C["hours"].items(), key=lambda x: int(x[0])))
    hk = sorted(C["hours"], key=int)
    fmt = lambda h: f"{(int(h)-1)%12+1}{'am' if int(h)<12 else 'pm'}"
    lo, hi = fmt(hk[0]), fmt(hk[-1])
    peak = fmt(max(C["hours"], key=lambda h: C["hours"][h]))
    hstats = "".join(f'<div class="stat reveal"><div class="n gold-t">{esc(s["n"])}</div><div class="l">{esc(s["l"])}</div></div>' for s in C["habits"])
    secs.append(f"""<section><div class="k reveal">Your habits</div><h2 class="reveal">{esc(C['habits_title'])}</h2><div class="hours">{hbars}</div><div class="hrs-l"><span>{lo}</span><span>{peak}, your peak</span><span>{hi}</span></div><div class="grid">{hstats}</div></section>""")

    # 7 email (optional)
    if C.get("email"):
        E = C["email"]
        estats = "".join(f'<div class="stat reveal"><div class="n sky-t">{esc(s["n"])}</div><div class="l">{esc(s["share_l"] if share and "share_l" in s else s["l"])}</div></div>' for s in E["stats"])
        secs.append(f"""<section class="plum"><div class="k reveal">Your inbox</div><h2 class="reveal">{esc(E['title'])}</h2><p class="lede reveal">{esc(E.get('lede',''))}</p><div class="grid">{estats}</div></section>""")

    # 8 places
    chips = "".join(f'<span class="chip reveal">{esc(c)}</span>' for c in C["places"])
    pstats = "".join(f'<div class="stat reveal"><div class="n moss-t">{esc(s["n"])}</div><div class="l">{esc(s["l"])}</div></div>' for s in C["places_stats"])
    secs.append(f"""<section class="forest"><div class="k reveal">Your places</div><h2 class="reveal">{esc(C['places_title'])}</h2><div class="grid">{pstats}</div><div class="chips">{chips}</div></section>""")

    # 9 life
    life = "".join(f'<div class="stat reveal"><div class="n coral-t">{esc(s["n"])}</div><div class="l">{esc(s["share_l"] if share and "share_l" in s else s["l"])}</div></div>' for s in C["life"])
    secs.append(f"""<section><div class="k reveal">{esc(C.get("life_kicker","Outside work"))}</div><h2 class="reveal">{esc(C['life_title'])}</h2><div class="grid">{life}</div></section>""")

    # 10 closer
    secs.append(f"""<section class="forest"><div class="k reveal">{esc(C.get("closer_kicker", ""))}</div><p class="quote reveal">{esc(C['closer'])}</p><p class="lede reveal">{esc(C['closer_sub'])}</p><div class="foot"><span>{esc(C.get("closer_footer","Made by Bonsai from your email and calendar."))}</span><span>{esc(C.get("footer_right","bonsai.yaklabs.ai"))}</span></div></section>""")

    ids = []
    for i, s in enumerate(secs):
        if 'id="' not in s.split(">")[0]:
            s = s.replace("<section", f'<section id="s{i}"', 1)
        ids.append(i)
        a(s)
    a('<nav class="dots">' + "".join(f'<a href="#s{i}"></a>' for i in ids) + "</nav>")
    a("""<script>
const secs=[...document.querySelectorAll('section')];const dots=[...document.querySelectorAll('.dots a')];
secs.forEach((s,i)=>{if(!s.id)s.id='s'+i});
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');
e.target.querySelectorAll('.bar i').forEach(b=>b.style.height=b.dataset.h+'%');
const i=secs.indexOf(e.target);dots.forEach((d,j)=>d.classList.toggle('on',j===i));
const light=e.target.classList.contains('paper')||e.target.classList.contains('coral');document.querySelector('.dots').style.color=light?'#0c0d0b':'#f4f0e8';}}),{threshold:.45});
secs.forEach(s=>io.observe(s));
</script></body></html>""")
    return "".join(out)

for share, fn in ((False, "year-in-review.html"), (True, "year-in-review-share.html")):
    (ROOT / fn).write_text(render(share), encoding="utf-8")
    print("wrote", fn)
