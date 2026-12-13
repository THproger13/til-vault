#!/usr/bin/env python3
"""til-vault 성장 타임라인 생성기.

10-concepts/ 노트의 날짜 속성을 모아 dashboards/성장 타임라인.md 를 만든다.
Obsidian에서 바로 보이도록 그래프는 노트 안의 SVG로 그린다 (플러그인·자바스크립트 없음).
색은 Obsidian 테마 변수를 써서 라이트·다크 모드를 따라간다.
칸이나 막대에 마우스를 올리면 그날·그 주의 내역이 뜬다.

실행 (볼트 루트에서):  python3 scripts/growth_timeline.py
"""
import datetime as dt
import html
import pathlib
import re

VAULT = pathlib.Path(__file__).resolve().parent.parent
SRC_DIRS = ["10-concepts"]
OUT = VAULT / "dashboards" / "성장 타임라인.md"

# 속성 이름, 표시 이름, 누가 한 일, 색 (Obsidian 테마 변수)
EVENTS = [
    ("captured_at", "질문", "나", "var(--color-blue)"),
    ("last_reviewed", "복습", "나", "var(--color-orange)"),
    ("answered_at", "답변", "Claude", "var(--color-cyan)"),
    ("drafted_at", "초안", "Claude", "var(--color-yellow)"),
    ("published_at", "발행", "나", "var(--color-pink)"),
]
NAMES = [e[1] for e in EVENTS]
COLOR = {e[1]: e[3] for e in EVENTS}
WHO = {e[1]: e[2] for e in EVENTS}
DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")
MUTED = "var(--text-muted)"
EMPTY = "var(--background-modifier-border)"
GRID = "var(--background-modifier-border)"


def front_matter(text):
    if not text.startswith("---"):
        return {}
    end = text.find("\n---", 3)
    if end < 0:
        return {}
    props = {}
    for line in text[3:end].splitlines():
        if ":" not in line or line.startswith((" ", "-")):
            continue
        key, _, val = line.partition(":")
        props[key.strip()] = val.split(" #")[0].strip()
    return props


def collect():
    events = []
    for d in SRC_DIRS:
        for path in sorted((VAULT / d).rglob("*.md")):
            props = front_matter(path.read_text(encoding="utf-8", errors="ignore"))
            for key, label, _, _ in EVENTS:
                m = DATE_RE.search(props.get(key, ""))
                if m:
                    events.append((dt.date.fromisoformat(m.group(1)), label, path.stem))
    return sorted(events)


def esc(s):
    return html.escape(str(s), quote=True)


def summary(evts):
    cnt = {}
    for _, t, _ in evts:
        cnt[t] = cnt.get(t, 0) + 1
    return " · ".join(f"{t} {cnt[t]}" for t in NAMES if t in cnt) or "기록 없음"


def heatmap(by_day, start, today):
    c, g, top, left = 13, 3, 18, 26
    weeks = ((today - start).days) // 7 + 1
    w, h = left + weeks * (c + g) + 4, top + 7 * (c + g)
    out = [f'<svg width="{w}" height="{h}" viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" style="font-size:11px">']
    for i, lab in enumerate(["월", "", "수", "", "금", "", ""]):
        if lab:
            out.append(f'<text x="0" y="{top + i * (c + g) + 10}" fill="{MUTED}">{lab}</text>')
    last_month = None
    for wk in range(weeks):
        for d in range(7):
            day = start + dt.timedelta(days=wk * 7 + d)
            if day > today:
                continue
            if d == 0 and day.month != last_month:
                last_month = day.month
                out.append(f'<text x="{left + wk * (c + g)}" y="11" fill="{MUTED}">{day.month}월</text>')
            lst = by_day.get(day, [])
            n = len(lst)
            if n == 0:
                fill, op = EMPTY, 1
            else:
                fill, op = "var(--color-blue)", (0.3 if n == 1 else 0.55 if n <= 3 else 0.8 if n <= 6 else 1)
            out.append(
                f'<rect x="{left + wk * (c + g)}" y="{top + d * (c + g)}" width="{c}" height="{c}" rx="3" '
                f'fill="{fill}" fill-opacity="{op}"><title>{day.isoformat()}: {esc(summary(lst))}</title></rect>'
            )
    out.append("</svg>")
    return "".join(out)


def weekly_bars(by_day, start, today):
    weeks = ((today - start).days) // 7 + 1
    rows = []
    for wk in range(weeks):
        s = start + dt.timedelta(days=wk * 7)
        evts = [e for d in range(7) for e in by_day.get(s + dt.timedelta(days=d), [])]
        rows.append((s, evts))
    mx = max([len(e) for _, e in rows] + [1])
    step = 2 if mx <= 10 else 5 if mx <= 25 else 10
    ymax = -(-mx // step) * step
    bw = max(14, min(34, 640 // weeks - 8))
    gap, left, top, ph = 8, 28, 8, 160
    w, h = left + weeks * (bw + gap) + 4, top + ph + 22
    y = lambda v: top + ph - v / ymax * ph
    out = [f'<svg width="{w}" height="{h}" viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" style="font-size:11px">']
    v = 0
    while v <= ymax:
        out.append(f'<line x1="{left}" x2="{w - 4}" y1="{y(v):.1f}" y2="{y(v):.1f}" stroke="{GRID}" stroke-width="1"/>')
        out.append(f'<text x="{left - 6}" y="{y(v) + 4:.1f}" text-anchor="end" fill="{MUTED}">{v}</text>')
        v += step
    label_every = -(-weeks // 10)
    for i, (s, evts) in enumerate(rows):
        x = left + i * (bw + gap)
        cnt = {t: sum(1 for e in evts if e[1] == t) for t in NAMES}
        segs = [t for t in NAMES if cnt[t]]
        out.append(f'<g><title>{s.isoformat()} 주: {esc(summary(evts))}</title>')
        out.append(f'<rect x="{x - gap / 2}" y="{top}" width="{bw + gap}" height="{ph}" fill="transparent"/>')
        acc = 0
        for j, t in enumerate(segs):
            y0, y1 = y(acc), y(acc + cnt[t])
            acc += cnt[t]
            is_top = j == len(segs) - 1
            hgt = max(0.0, y0 - y1 - (0 if is_top else 2))
            if is_top:
                r = min(4, hgt / 2)
                out.append(
                    f'<path d="M{x},{y0:.1f}V{y1 + r:.1f}Q{x},{y1:.1f} {x + r:.1f},{y1:.1f}H{x + bw - r:.1f}'
                    f'Q{x + bw},{y1:.1f} {x + bw},{y1 + r:.1f}V{y0:.1f}Z" fill="{COLOR[t]}"/>'
                )
            else:
                out.append(f'<rect x="{x}" y="{y1 + 2:.1f}" width="{bw}" height="{hgt:.1f}" fill="{COLOR[t]}"/>')
        out.append("</g>")
        if i % label_every == 0:
            out.append(f'<text x="{x + bw / 2}" y="{top + ph + 16}" text-anchor="middle" fill="{MUTED}">{s.month}/{s.day}</text>')
    out.append("</svg>")
    return "".join(out)


def legend():
    items = "".join(
        f'<span style="margin-right:14px;white-space:nowrap"><span style="display:inline-block;width:10px;height:10px;'
        f'border-radius:2px;background:{COLOR[t]};margin-right:5px"></span>{t} ({WHO[t]})</span>'
        for t in NAMES
    )
    return f'<div style="font-size:12px;color:var(--text-muted)">{items}</div>'


def main():
    events = collect()
    today = dt.date.today()
    first = events[0][0] if events else today
    start = first - dt.timedelta(days=first.weekday())
    by_day = {}
    for e in events:
        by_day.setdefault(e[0], []).append(e)
    mine = [e for e in events if WHO[e[1]] == "나"]
    my_last = mine[-1][0] if mine else None
    gap = f" ({(today - my_last).days}일 전)" if my_last else ""

    lines = [
        "---",
        "type: dashboard",
        f"generated_at: {today.isoformat()}",
        "---",
        "",
        "# 성장 타임라인",
        "",
        f"> {today.isoformat()} 기준 · `10-concepts` 노트의 날짜 속성으로 그림 · 내가 마지막으로 한 일: {my_last or '없음'}{gap}",
        "> 갱신: 볼트 폴더에서 `python3 scripts/growth_timeline.py` · 칸·막대에 마우스를 올리면 내역이 보임",
        "",
        "| " + " | ".join(f"{t} ({WHO[t]})" for t in NAMES) + " |",
        "|" + "---:|" * len(NAMES),
        "| " + " | ".join(str(sum(1 for e in events if e[1] == t)) for t in NAMES) + " |",
        "",
        "## 하루 활동",
        "",
        heatmap(by_day, start, today),
        "",
        "## 주별 활동",
        "",
        legend(),
        "",
        weekly_bars(by_day, start, today),
        "",
        "## 날짜별 기록",
        "",
    ]
    for day in sorted(by_day, reverse=True):
        items = ", ".join(f"{t} [[{n}]]" for _, t, n in by_day[day])
        lines.append(f"- **{day.isoformat()}** — {items}")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"{len(events)}개 기록 -> {OUT.relative_to(VAULT)}")


if __name__ == "__main__":
    main()
