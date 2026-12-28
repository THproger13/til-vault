/*
 * til-anim 엔진 (빌드 없이 쓰는 순수 JS). 브라우저 캔버스에서 돈다.
 * 명세 → 검사 → 장면별 계획 → t초의 그림. 같은 명세는 늘 같은 영상이 된다.
 * 새 설명 방식은 patterns/에 파일 하나를 더하면 된다. 이 파일은 고치지 않는다.
 */
(function (G) {
  const P = {};
  const A = (G.TilAnim = { P, pattern: (d) => (P[d.id] = d) });

  /* ---------- 색·글자: 바꾸려면 여기만 ---------- */
  const C = (A.C = {
    bg: "#ffffff", ink: "#111111", soft: "#6b6b6b", line: "#c9c9c9", fill: "#f1f1f1",
    msg: "#1f5eff", bad: "#e4002b", ok: "#0a8f4d",
  });
  const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif';

  /* 화면 틀. 세로는 인스타 버튼·설명이 덮는 아래쪽과 위쪽을 비워 둔다 */
  const FRAMES = {
    v: { v: true, W: 1080, H: 1920, cap: { x: 80, y: 275, w: 920, h: 275 }, st: { x: 80, y: 600, w: 920, h: 870 },
      noteY: 1530, barY: 170, f: { hook: 92, cap: 66, node: 48, small: 38, note: 34 } },
    h: { v: false, W: 1920, H: 1080, cap: { x: 120, y: 110, w: 1680, h: 190 }, st: { x: 120, y: 340, w: 1680, h: 590 },
      noteY: 1010, barY: 60, f: { hook: 76, cap: 58, node: 42, small: 32, note: 28 } },
  };

  /* ---------- 시간에 따라 변하는 값 ---------- */
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  class Track {
    constructor(v) { this.s = [[-99, -99, v, v]]; }
    get last() { return this.s[this.s.length - 1][3]; }
    to(a, b, v) { this.s.push([a, b, this.last, v]); return this; }
    set(a, v) { return this.to(a, a, v); }
    at(t) {
      let g = this.s[0];
      for (const x of this.s) if (x[0] <= t) g = x;
      const [a, b, p, q] = g;
      if (t >= b || typeof q === "string") return q;
      const e = ease((t - a) / (b - a));
      return Array.isArray(q) ? q.map((y, i) => p[i] + (y - p[i]) * e) : p + (q - p) * e;
    }
  }
  A.Track = Track;

  /* ---------- 그리기 도구 ---------- */
  let ctx;
  const D = (A.D = {
    font(size, w = 700) { ctx.font = `${w} ${size}px ${FONT}`; },
    width(s, size, w = 700) { D.font(size, w); return ctx.measureText(s).width; },
    alpha(a, fn) { if (a <= 0.003) return; ctx.save(); ctx.globalAlpha *= Math.min(1, a); fn(ctx); ctx.restore(); },
    text(s, x, y, size, o = {}) {
      D.font(size, o.w || 700); ctx.fillStyle = o.c || C.ink; ctx.textAlign = o.a || "left"; ctx.textBaseline = "middle";
      ctx.fillText(s, x, y + size * 0.03);
    },
    box(b, o = {}) {
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, o.r ?? 18);
      if (o.fill !== null) { ctx.fillStyle = o.fill || C.bg; ctx.fill(); }
      if (o.stroke !== null) {
        ctx.lineWidth = o.lw || 4; ctx.strokeStyle = o.stroke || C.ink; ctx.setLineDash(o.dash || []); ctx.stroke(); ctx.setLineDash([]);
      }
    },
    path(pts, o = {}) {
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.lineWidth = o.lw || 4; ctx.strokeStyle = o.c || C.ink; ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.setLineDash(o.dash || []); ctx.stroke(); ctx.setLineDash([]);
      if (o.arrow === false) return;
      const [a, b] = pts.slice(-2), r = Math.atan2(b[1] - a[1], b[0] - a[0]), h = o.head || 22;
      ctx.beginPath(); ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] - h * Math.cos(r - 0.45), b[1] - h * Math.sin(r - 0.45));
      ctx.lineTo(b[0] - h * Math.cos(r + 0.45), b[1] - h * Math.sin(r + 0.45));
      ctx.closePath(); ctx.fillStyle = o.c || C.ink; ctx.fill();
    },
    /* 메시지: 봉투 모양. 색 하나에 뜻 하나 (파랑 정상 · 빨강 처리 불가 · 초록 완료) */
    msg(x, y, kind = "msg", s = 1) {
      const w = 64 * s, h = 46 * s;
      D.box({ x: x - w / 2, y: y - h / 2, w, h }, { r: 8 * s, fill: C[kind], stroke: C.bg, lw: 4 });
      ctx.beginPath(); ctx.moveTo(x - w * 0.34, y - h * 0.22); ctx.lineTo(x, y + h * 0.1); ctx.lineTo(x + w * 0.34, y - h * 0.22);
      ctx.lineWidth = 5 * s; ctx.strokeStyle = C.bg; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();
    },
    cross(x, y, r, c = C.bad) {
      ctx.lineWidth = r * 0.45; ctx.lineCap = "round"; ctx.strokeStyle = c;
      ctx.beginPath(); ctx.moveTo(x - r, y - r); ctx.lineTo(x + r, y + r); ctx.moveTo(x + r, y - r); ctx.lineTo(x - r, y + r); ctx.stroke();
    },
    pill(s, x, y, size, c = C.bad) {
      const w = D.width(s, size) + size * 1.1, h = size * 1.7;
      D.box({ x: x - w / 2, y: y - h / 2, w, h }, { r: h / 2, fill: c, stroke: C.bg, lw: 5 });
      D.text(s, x, y, size, { a: "center", c: C.bg });
    },
  });

  /* *강조* 표시가 있는 글을 줄로 나눈다. 마지막 줄에 한 단어만 남지 않게 폭을 좁혀 맞춘다 */
  function wrap(text, size, maxW, weight) {
    // 강조한 말은 되도록 한 줄에 둔다. 줄이 너무 늘어나면 보통처럼 끊는다
    const keep = lay(String(text).replace(/\*([^*]+)\*/g, (m, s) => `*${s.replace(/ /g, "\u00a0")}*`), size, maxW, weight), free = lay(text, size, maxW, weight);
    return !keep.over && keep.lines.length <= Math.max(2, free.lines.length) ? keep : free;
  }
  function lay(text, size, maxW, weight) {
    let on = false;
    const words = String(text).split(/[ \n\t]+/).filter(Boolean).map((raw) => {
      const parts = [];
      raw.split("*").forEach((s, i) => { if (i) on = !on; if (s) parts.push({ s, on }); });
      return { parts, w: parts.reduce((a, p) => a + D.width(p.s, size, weight), 0) };
    });
    const sp = D.width(" ", size, weight);
    const fold = (m) => {
      const lines = [[]]; let w = 0;
      for (const d of words) {
        if (w && w + sp + d.w > m) { lines.push([]); w = 0; }
        lines[lines.length - 1].push(d); w += (w ? sp : 0) + d.w;
      }
      return lines;
    };
    const n = fold(maxW).length; let m = maxW;
    while (m > maxW * 0.45 && fold(m - 12).length === n && words.every((d) => d.w <= m - 12)) m -= 12;
    return { lines: fold(m), sp, over: words.some((d) => d.w > maxW) };
  }
  A.wrap = wrap;
  A.para = function (text, x, y, size, maxW, o = {}) {
    const { lines, sp } = wrap(text, size, maxW, o.w || 800), lh = size * 1.32;
    lines.forEach((line, i) => {
      let cx = x;
      for (const d of line) {
        for (const p of d.parts) { D.text(p.s, cx, y + lh * (i + 0.5), size, { w: o.w || 800, c: p.on ? C.msg : o.c }); cx += D.width(p.s, size, o.w || 800); }
        cx += sp;
      }
    });
    return lines.length * lh;
  };
  const plain = (s) => String(s || "").replace(/\*/g, "");

  /* 칸에 맞는 글자 크기. 너무 작아지면 오류로 돌려준다 */
  A.fit = function (text, size, maxW, min, env, where) {
    let s = size;
    while (s > min && D.width(text, s) > maxW) s -= 1;
    if (D.width(text, s) > maxW) env.err("E_TEXT_OVERFLOW", `${where} "${text}" 가 칸보다 길어요. ${Math.max(2, Math.floor((text.length * maxW) / D.width(text, s)))}자 이하로`);
    return s;
  };

  /* ---------- 이벤트 읽기: "동사 대상>대상 xN bad" ---------- */
  A.parseEvent = function (raw) {
    let rest = String(raw).trim();
    const verb = rest.split(/\s+/)[0]; rest = rest.slice(verb.length).trim();
    let n = 1, bad = false, m;
    for (;;) {
      if ((m = rest.match(/(?:^|\s)x(\d+)$/))) { n = +m[1]; rest = rest.slice(0, m.index).trim(); }
      else if ((m = rest.match(/(?:^|\s)bad$/))) { bad = true; rest = rest.slice(0, m.index).trim(); }
      else break;
    }
    return { raw: String(raw), verb, n, bad, args: rest ? rest.split(">").map((s) => s.trim()) : [] };
  };

  /* ---------- 검사 ---------- */
  const TOP = ["concept", "preset", "source", "cuts", "note", "outro"];
  const BANNED = /^(x|y|w|h|color|colour|size|font|sec|seconds|duration|time|delay|speed)$/i;

  function checkCut(cut, where, env, R, nested) {
    const p = P[cut && cut.pattern];
    if (!p) { env.err("E_PATTERN", `${where}.pattern "${cut && cut.pattern}" 은 없어요. 쓸 수 있는 것: ${Object.keys(P).join(", ")}`); return false; }
    const n0 = env.errors.length;
    const allowed = ["pattern", "title", ...(nested ? [] : ["steps"]), ...Object.keys(p.slots)];
    for (const k of Object.keys(cut)) {
      if (BANNED.test(k)) env.err("E_NUMERIC_KEY", `${where}.${k} 는 쓸 수 없어요. 위치·색·시간은 엔진이 정해요`);
      else if (!allowed.includes(k)) env.err("E_UNKNOWN_KEY", `${where}.${k} 는 없는 칸이에요. ${p.id} 의 칸: ${Object.keys(p.slots).join(", ")}`);
    }
    for (const [k, s] of Object.entries(p.slots)) {
      const v = cut[k];
      if (v === undefined || v === null || v === "") { if (!s.opt) env.err("E_SLOT_MISSING", `${where}.${k} 가 비었어요 (${s.d})`); continue; }
      if (s.list && !Array.isArray(v)) env.err("E_TYPE", `${where}.${k} 는 목록이어야 해요`);
      else if (s.map && (typeof v !== "object" || Array.isArray(v))) env.err("E_TYPE", `${where}.${k} 는 "이름: 값" 모양이어야 해요`);
      else if (s.list && (v.length < (s.min || 1) || v.length > (s.max || 6))) env.err("E_LIMIT", `${where}.${k} 는 ${s.min || 1}~${s.max || 6}개여야 해요 (지금 ${v.length}개)`);
    }
    return env.errors.length === n0;
  }

  function checkEvents(list, p, where, env) {
    if (!Array.isArray(list)) { env.err("E_TYPE", `${where} 는 목록이어야 해요`); return []; }
    return list.map((raw, i) => {
      const e = A.parseEvent(raw); e.where = `${where}[${i}]`;
      if (!(e.verb in p.events)) { env.err("E_UNKNOWN_EVENT", `${e.where} "${e.verb}" 는 ${p.id} 에 없는 동작이에요. 쓸 수 있는 것: ${Object.keys(p.events).join(", ")}`); return null; }
      return e;
    }).filter(Boolean);
  }
  A.checkEvents = checkEvents; A.checkCut = checkCut;

  /* ---------- 계획: 초는 전부 여기서 정해진다 ---------- */
  A.compile = function (spec, R, canvas) {
    ctx = canvas.getContext("2d");
    const errors = [], env = { errors, err: (code, msg) => errors.push(`${code} ${msg}`), R };
    if (!spec || typeof spec !== "object") return { errors: ["E_TYPE 명세가 비었어요"] };
    for (const k of Object.keys(spec)) if (!TOP.includes(k)) env.err("E_UNKNOWN_KEY", `${k} 는 없는 칸이에요. 쓸 수 있는 것: ${TOP.join(", ")}`);
    const pre = R.presets[spec.preset || "reel"];
    if (!pre) return { errors: [`E_PRESET "${spec.preset}" 은 없어요: ${Object.keys(R.presets).join(", ")}`] };
    if (!spec.concept) env.err("E_SLOT_MISSING", "concept 가 비었어요");
    const cuts = Array.isArray(spec.cuts) ? spec.cuts : [];
    if (cuts.length < 2 || cuts.length > pre.cuts) env.err("E_LIMIT", `cuts 는 2~${pre.cuts}개여야 해요 (지금 ${cuts.length}개)`);
    if (cuts.length && cuts[cuts.length - 1].pattern !== "summary") env.err("E_ORDER", "마지막 장면은 summary 여야 해요");
    if (cuts[0] && cuts[0].pattern === "summary") env.err("E_ORDER", "첫 장면은 summary 일 수 없어요");
    const F = FRAMES[pre.h > pre.w ? "v" : "h"], T = R.timing;
    canvas.width = pre.w; canvas.height = pre.h;
    const scenes = []; let start = 0;

    cuts.forEach((cut, i) => {
      const where = `cuts[${i}]`;
      if (!checkCut(cut, where, env, R)) return;
      const p = P[cut.pattern];
      const steps = Array.isArray(cut.steps) ? cut.steps : p.id === "summary" ? [{ say: cut.one_line, do: ["show"] }] : [];
      if (!steps.length) { env.err("E_SLOT_MISSING", `${where}.steps 가 비었어요`); return; }
      if (steps.length > R.limits.steps) env.err("E_LIMIT", `${where}.steps 는 ${R.limits.steps}개까지예요`);
      env.first = i === 0; env.F = F; env.where = where; env.spec = spec;
      const scene = p.build(cut, F.st, env, F);
      if (errors.length) return;
      let t = 0; const caps = [];
      steps.forEach((s, j) => {
        const w = `${where}.steps[${j}]`, say = s && s.say;
        if (!say) env.err("E_SLOT_MISSING", `${w}.say 가 비었어요`);
        const len = plain(say).length, hook = i === 0 && j === 0;
        if (len > R.limits.say_chars) env.err("E_LIMIT", `${w}.say 는 ${R.limits.say_chars}자까지예요 (지금 ${len}자)`);
        const size = hook ? F.f.hook : F.f.cap, wr = wrap(say || "", size, F.cap.w, 800);
        if (wr.over || wr.lines.length * size * 1.32 > F.cap.h) env.err("E_TEXT_OVERFLOW", `${w}.say 가 자막 칸을 넘어요. 더 짧게`);
        const t0 = t; let e = t0 + (j ? 0.25 : env.first ? T.hook_lead : T.lead);
        if (p.step) e = p.step(scene, s, e, w, env);
        else for (const ev of checkEvents(s.do || [], p, `${w}.do`, env)) e += scene.do(ev, e) || 0;
        t = Math.max(e + T.hold, t0 + len / T.read_chars_per_sec + 1);
        caps.push({ t0, t1: t, say, size });
      });
      scenes.push({ start, dur: t, caps, draw: scene.draw, summary: p.id === "summary" });
      start += t;
    });
    if (!errors.length && start > pre.max_sec) env.err("E_TOO_LONG", `${start.toFixed(1)}초예요. ${spec.preset || "reel"} 은 ${pre.max_sec}초까지예요. 자막을 줄이거나 단계를 빼세요`);
    if (errors.length) return { errors };

    const draw = (t) => {
      ctx.setTransform(pre.w / F.W, 0, 0, pre.h / F.H, 0, 0);
      ctx.globalAlpha = 1; ctx.fillStyle = C.bg; ctx.fillRect(0, 0, F.W, F.H);
      let k = scenes.length - 1; while (k && t < scenes[k].start) k--;
      const s = scenes[k], u = Math.min(t - s.start, s.dur);
      // 위쪽: 개념 이름과 진행 막대
      const gap = 12, bw = (F.cap.w - gap * (scenes.length - 1)) / scenes.length;
      scenes.forEach((q, i) => {
        const b = { x: F.cap.x + i * (bw + gap), y: F.barY, w: bw, h: 8 }, f = Math.max(0, Math.min(1, (t - q.start) / q.dur));
        D.box(b, { r: 4, fill: C.line, stroke: null }); if (f > 0.02) D.box({ ...b, w: b.w * f }, { r: 4, fill: C.ink, stroke: null });
      });
      D.text(spec.concept, F.cap.x, F.barY + (F.v ? 48 : -26), F.f.note, { c: C.soft, w: 600 });
      const fade = T.fade, last = k === scenes.length - 1;
      const a = (k ? Math.min(1, u / fade) : 1) * (last ? 1 : Math.min(1, (s.dur - u) / fade));
      D.alpha(a, () => {
        for (const c of s.caps) {
          const first = c === s.caps[0], end = c === s.caps[s.caps.length - 1];
          const ca = Math.min(first ? 1 : (u - c.t0) / 0.2, end ? 1 : (c.t1 - u) / 0.12);
          if (u >= c.t0 && (u < c.t1 || end)) D.alpha(ca, () => A.para(c.say, F.cap.x, F.cap.y, c.size, F.cap.w));
        }
        s.draw(u);
      });
      if (spec.note) D.text(spec.note, F.cap.x, F.noteY, F.f.note, { c: C.soft, w: 500 });
    };
    if (spec.note && D.width(spec.note, F.f.note, 500) > F.cap.w) return { errors: ["E_TEXT_OVERFLOW note 가 한 줄을 넘어요"] };
    return { errors, draw, dur: start, w: pre.w, h: pre.h, scenes: scenes.map((s) => ({ start: s.start, dur: s.dur, marks: s.caps.map((c) => s.start + c.t0 + (c.t1 - c.t0) * 0.7) })) };
  };

  A.catalog = () => Object.values(P).map((p) => {
    const slots = Object.entries(p.slots).map(([k, s]) => `${k}${s.opt ? "?" : ""}(${s.d})`).join(", ");
    return `${p.id}: ${p.when}\n  칸: ${slots}\n  동작: ${Object.values(p.events).join(" · ") || "없음"}`;
  }).join("\n");
})(typeof window === "undefined" ? globalThis : window);
