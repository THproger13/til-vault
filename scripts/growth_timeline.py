#!/usr/bin/env python3
"""til-vault 성장 타임라인 생성기.

10-concepts/ 노트의 날짜 속성을 모아 dashboards/성장 타임라인.html 을 만든다.
외부 라이브러리 없이 python3 표준 라이브러리만 쓴다.

실행 (볼트 루트에서):  python3 scripts/growth_timeline.py
"""
import datetime as dt
import json
import pathlib
import re

VAULT = pathlib.Path(__file__).resolve().parent.parent
SRC_DIRS = ["10-concepts"]
OUT = VAULT / "dashboards" / "성장 타임라인.html"

# 속성 이름 -> (표시 이름, 누가 한 일)
EVENTS = [
    ("captured_at", "질문", "나"),
    ("last_reviewed", "복습", "나"),
    ("answered_at", "답변", "Claude"),
    ("drafted_at", "초안", "Claude"),
    ("published_at", "발행", "나"),
]
DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")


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
            for key, label, _ in EVENTS:
                m = DATE_RE.search(props.get(key, ""))
                if m:
                    events.append({"date": m.group(1), "type": label, "note": path.stem})
    return events


def main():
    events = collect()
    data = {
        "generated": dt.date.today().isoformat(),
        "types": [{"name": n, "who": w} for _, n, w in EVENTS],
        "events": sorted(events, key=lambda e: e["date"]),
    }
    html = TEMPLATE.replace("/*DATA*/null", json.dumps(data, ensure_ascii=False))
    OUT.write_text(html, encoding="utf-8")
    print(f"{len(events)}개 기록 -> {OUT.relative_to(VAULT)}")


TEMPLATE = r"""<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>성장 타임라인</title>
<style>
.viz-root{color-scheme:light;--surface-1:#fff;--surface-2:#f6f6f6;--text-primary:#191919;--text-secondary:#666;--grid:#e4e4e4;
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;
--h0:#efefef;--h1:#b6d5f8;--h2:#6aabf1;--h3:#257de0;--h4:#1757ac}
@media (prefers-color-scheme:dark){.viz-root{color-scheme:dark;--surface-1:#191919;--surface-2:#222;--text-primary:#efefef;--text-secondary:#9c9c9c;--grid:#333;
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;
--h0:#2a2a2a;--h1:#0f4a96;--h2:#1b64be;--h3:#338ced;--h4:#84b9f3}}
body{margin:0;background:var(--surface-1)}
.viz-root{font-family:-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:var(--text-primary);background:var(--surface-1);max-width:1000px;margin:0 auto;padding:28px 20px 60px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:36px 0 12px}
.sub{color:var(--text-secondary);font-size:13px}
.tiles{display:flex;flex-wrap:wrap;gap:12px;margin-top:20px}
.tile{background:var(--surface-2);border-radius:10px;padding:12px 16px;min-width:110px}
.tile b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
.tile span{font-size:12px;color:var(--text-secondary)}
.legend{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--text-secondary);margin-bottom:8px}
.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
svg text{fill:var(--text-secondary);font-size:11px}
.scroll{overflow-x:auto}
#tip{position:fixed;pointer-events:none;background:var(--text-primary);color:var(--surface-1);font-size:12px;padding:6px 9px;border-radius:6px;opacity:0;transition:opacity .1s;max-width:280px;line-height:1.5}
.day{border-top:1px solid var(--grid);padding:8px 0;display:flex;gap:16px;font-size:13px}
.day .d{width:92px;flex:none;color:var(--text-secondary);font-variant-numeric:tabular-nums}
.chip{display:inline-block;margin:0 6px 4px 0}
.chip i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px}
.who{font-size:11px;color:var(--text-secondary)}
</style></head>
<body><div class="viz-root">
<h1>성장 타임라인</h1>
<div class="sub" id="meta"></div>
<div class="tiles" id="tiles"></div>
<h2>하루 활동</h2>
<div class="scroll"><svg id="heat"></svg></div>
<h2>주별 활동</h2>
<div class="legend" id="legend"></div>
<div class="scroll"><svg id="bars"></svg></div>
<h2>날짜별 기록</h2>
<div id="list"></div>
<div id="tip"></div>
</div>
<script>
const DATA=/*DATA*/null;
const COLORS=["var(--s1)","var(--s2)","var(--s3)","var(--s4)","var(--s5)"];
const T=DATA.types.map((t,i)=>({...t,color:COLORS[i]}));
const color=n=>T.find(t=>t.name===n).color;
const NS="http://www.w3.org/2000/svg";
const el=(tag,attrs,parent)=>{const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);parent&&parent.appendChild(e);return e};
const tip=document.getElementById("tip");
const showTip=(ev,html)=>{tip.innerHTML=html;tip.style.opacity=1;tip.style.left=Math.min(ev.clientX+12,innerWidth-290)+"px";tip.style.top=(ev.clientY+12)+"px"};
const hideTip=()=>tip.style.opacity=0;
const iso=d=>d.toISOString().slice(0,10);
const parse=s=>new Date(s+"T00:00:00Z");
const addDays=(d,n)=>new Date(d.getTime()+n*864e5);

const ev=DATA.events;
const byDay={};ev.forEach(e=>(byDay[e.date]=byDay[e.date]||[]).push(e));
const today=parse(DATA.generated);
const first=ev.length?parse(ev[0].date):today;
const last=ev.length?ev[ev.length-1].date:null;

// 메타와 숫자 타일
const mine=ev.filter(e=>T.find(t=>t.name===e.type).who==="나");
const myLast=mine.length?mine[mine.length-1].date:null;
const gap=myLast?Math.round((today-parse(myLast))/864e5):null;
document.getElementById("meta").textContent=`${DATA.generated} 기준 · 10-concepts 노트의 날짜 속성으로 그림 · 내가 마지막으로 한 일: ${myLast||"없음"}${gap!==null?` (${gap}일 전)`:""}`;
const tiles=document.getElementById("tiles");
T.forEach(t=>{const n=ev.filter(e=>e.type===t.name).length;tiles.insertAdjacentHTML("beforeend",`<div class="tile"><b>${n}</b><span>${t.name} <span class="who">(${t.who})</span></span></div>`)});

// 히트맵 (월요일 시작 주 단위)
(()=>{const svg=document.getElementById("heat");const c=13,g=3,top=18,left=28;
const start=addDays(first,-((first.getUTCDay()+6)%7));const weeks=Math.ceil(((today-start)/864e5+1)/7);
const W=left+weeks*(c+g)+10,H=top+7*(c+g)+4;svg.setAttribute("width",W);svg.setAttribute("height",H);
["월","","수","","금","",""].forEach((l,i)=>{if(l)el("text",{x:0,y:top+i*(c+g)+10},svg).textContent=l});
let lastMonth=-1;
for(let w=0;w<weeks;w++)for(let d=0;d<7;d++){const day=addDays(start,w*7+d);if(day>today)continue;
 if(d===0&&day.getUTCMonth()!==lastMonth){lastMonth=day.getUTCMonth();el("text",{x:left+w*(c+g),y:11},svg).textContent=(lastMonth+1)+"월"}
 const k=iso(day),list=byDay[k]||[],n=list.length;
 const lv=n===0?0:n===1?1:n<=3?2:n<=6?3:4;
 const r=el("rect",{x:left+w*(c+g),y:top+d*(c+g),width:c,height:c,rx:3,fill:`var(--h${lv})`},svg);
 r.addEventListener("mousemove",e=>{const cnt={};list.forEach(x=>cnt[x.type]=(cnt[x.type]||0)+1);
  showTip(e,`<b>${k}</b><br>${n?Object.entries(cnt).map(([a,b])=>`${a} ${b}`).join(" · "):"기록 없음"}`)});
 r.addEventListener("mouseleave",hideTip)}})();

// 주별 쌓인 막대
(()=>{const svg=document.getElementById("bars");
document.getElementById("legend").innerHTML=T.map(t=>`<span><i style="background:${t.color}"></i>${t.name} <span class="who">(${t.who})</span></span>`).join("");
const start=addDays(first,-((first.getUTCDay()+6)%7));const weeks=Math.ceil(((today-start)/864e5+1)/7);
const rows=[];for(let w=0;w<weeks;w++){const s=addDays(start,w*7);const r={start:iso(s),c:{}};
 for(let d=0;d<7;d++)(byDay[iso(addDays(s,d))]||[]).forEach(e=>r.c[e.type]=(r.c[e.type]||0)+1);rows.push(r)}
const max=Math.max(1,...rows.map(r=>Object.values(r.c).reduce((a,b)=>a+b,0)));
const step=max<=10?2:max<=25?5:10,yMax=Math.ceil(max/step)*step;
const bw=Math.max(14,Math.min(34,Math.floor(880/weeks)-8)),gapX=8,left=30,top=10,h=180;
const W=left+weeks*(bw+gapX)+10,H=top+h+24;svg.setAttribute("width",W);svg.setAttribute("height",H);
const y=v=>top+h-v/yMax*h;
for(let v=0;v<=yMax;v+=step){el("line",{x1:left,x2:W-10,y1:y(v),y2:y(v),stroke:"var(--grid)","stroke-width":1},svg);el("text",{x:left-6,y:y(v)+4,"text-anchor":"end"},svg).textContent=v}
rows.forEach((r,i)=>{const x=left+i*(bw+gapX);let acc=0;const g=el("g",{},svg);
 const segs=T.filter(t=>r.c[t.name]);
 segs.forEach((t,j)=>{const v=r.c[t.name];const y0=y(acc),y1=y(acc+v);acc+=v;
  const isTop=j===segs.length-1;const hgt=Math.max(0,y0-y1-(isTop?0:2));
  if(isTop){const rr=Math.min(4,hgt/2);el("path",{d:`M${x},${y0}V${y1+rr}Q${x},${y1} ${x+rr},${y1}H${x+bw-rr}Q${x+bw},${y1} ${x+bw},${y1+rr}V${y0}Z`,fill:t.color},g)}
  else el("rect",{x,y:y1+2,width:bw,height:hgt,fill:t.color},g)});
 if((i%Math.ceil(weeks/12))===0)el("text",{x:x+bw/2,y:top+h+16,"text-anchor":"middle"},svg).textContent=r.start.slice(5).replace("-","/");
 const hit=el("rect",{x:x-gapX/2,y:top,width:bw+gapX,height:h,fill:"transparent"},svg);
 hit.addEventListener("mousemove",e=>showTip(e,`<b>${r.start} 주</b><br>${acc?T.filter(t=>r.c[t.name]).map(t=>`${t.name} ${r.c[t.name]}`).join(" · "):"기록 없음"}`));
 hit.addEventListener("mouseleave",hideTip)})})();

// 날짜별 목록 (표 대신)
(()=>{const box=document.getElementById("list");
Object.keys(byDay).sort().reverse().forEach(k=>{const items=byDay[k].map(e=>`<span class="chip"><i style="background:${color(e.type)}"></i>${e.type} · ${e.note}</span>`).join("");
 box.insertAdjacentHTML("beforeend",`<div class="day"><div class="d">${k}</div><div>${items}</div></div>`)})})();
</script></body></html>
"""

if __name__ == "__main__":
    main()
