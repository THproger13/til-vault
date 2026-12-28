/* 흐름: 구성요소 사이로 메시지가 오간다. problem 도 이 그림을 쓴다 */
(function (A) {
  const { C, D, Track } = A;
  function parseNodes(list) {
    return list.map((raw) => {
      const m = String(raw).match(/^(.*?)(?:\s+:(\w+))?$/);
      return { role: m[2] || "node", names: m[1].split("|").map((s) => s.trim()).filter(Boolean) };
    });
  }
  function build(cut, box, env, F) {
    const rows = parseNodes(cut.nodes), N = {}, order = [], edges = [], toks = [], fx = [], v = box.h > box.w * 0.62 && F.v;
    const first = env.first, top = box.h < 400 ? 40 : 60;
    const small = Math.min(F.f.small, v ? 38 : 32);
    for (const r of rows) if (!["node", "producer", "core", "queue", "consumer"].includes(r.role)) env.err("E_ROLE", `${env.where}.nodes 역할 ":${r.role}" 은 없어요: producer, core, queue, consumer`);
    if (env.errors.length) return {};
    const k = rows.length, arc = 90;
    const labels = cut.label || {}, lw = Math.max(0, ...Object.values(labels).map((s) => D.width(String(s), small, 600) + 40));
    const gap = v ? Math.min(150, (box.h * 0.42) / Math.max(1, k - 1)) : Math.max(lw, Math.min(170, (box.w * (box.h < 400 ? 0.24 : 0.36)) / Math.max(1, k - 1)));
    if (v ? lw > box.w - 160 : lw > (box.w * 0.5) / (k - 1)) { env.err("E_TEXT_OVERFLOW", `${env.where}.label 이 화살표 자리보다 길어요. 더 짧게`); return {}; }
    const size = v ? Math.min(k < 4 ? 210 : 170, (box.h - gap * (k - 1)) / k) : Math.min(380, (box.w - gap * (k - 1)) / k);
    const total = size * k + gap * (k - 1), o = v ? box.y + (box.h - total) / 2 : box.x + (box.w - total) / 2;
    rows.forEach((r, i) => r.names.forEach((name, j) => {
      const m = r.names.length, g = 24, b = v
        ? { x: box.x + j * ((box.w - arc - g * (m - 1)) / m + g), y: o + i * (size + gap), w: (box.w - arc - g * (m - 1)) / m, h: size }
        : { w: size, h: Math.min(box.h < 400 ? 180 : 260, (box.h - top - (box.h < 400 ? 8 : 50) - g * (m - 1)) / m), x: o + i * (size + gap), y: 0 };
      if (!v) b.y = box.y + (box.h - top - (b.h * m + g * (m - 1))) / 2 + top + j * (b.h + g);
      if (N[name]) env.err("E_DUPLICATE", `${env.where}.nodes "${name}" 이 두 번 나와요`);
      const seat = v ? [b.x + b.w - 90, b.y + b.h / 2] : [b.x + b.w / 2, b.y + b.h * 0.66];
      const n = (N[name] = { name, role: r.role, b, seat, row: i, j, st: new Track("up"), pile: [], tag: null });
      n.fs = A.fit(name, F.f.node, v ? b.w - (r.role === "queue" ? 240 : 170) : b.w - 40, 26, env, `${env.where}.nodes`);
      n.gap = v || r.role !== "queue" ? 74 : Math.min(72, (b.w - 90) / 3); n.cap = r.role !== "queue" ? 1 : v ? Math.max(1, Math.min(4, Math.floor((b.w - 36 - D.width(name, n.fs) - 80) / 74))) : 4;
      order.push(n);
    }));
    if (env.errors.length) return {};
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1].names, b = rows[i].names;
      if (a.length === b.length) a.forEach((x, j) => edges.push([N[x], N[b[j]]])); else a.forEach((x) => b.forEach((y) => edges.push([N[x], N[y]])));
    }
    const ends = (a, b) => (v ? [[a.seat[0], a.b.y + a.b.h + 6], [b.seat[0], b.b.y - 8]] : [[a.b.x + a.b.w + 6, a.seat[1]], [b.b.x - 8, b.seat[1]]]);
    for (const key of Object.keys(labels)) {
      const [a, b] = key.split(">").map((s) => s.trim());
      if (!edges.some((e) => e[0].name === a && e[1].name === b)) env.err("E_NODE", `${env.where}.label "${key}" 는 이어진 두 요소가 아니에요`);
    }
    const node = (name, e) => N[name] || (env.err("E_NODE", `${e.where} "${name}" 은 nodes 에 없어요`), null);
    const slot = (n, i) => (v ? [n.seat[0] - i * n.gap, n.seat[1]] : [n.seat[0] + (n.role === "queue" ? (i - 1.5) * n.gap : 0), n.seat[1]]);
    const make = (n, t, kind) => {
      const k = { pos: new Track(slot(n, n.pile.length)), a: new Track(0), kind: new Track(kind), at: n };
      k.a.to(t, t + 0.2, 1); toks.push(k); n.pile.push(k); return k;
    };
    const settle = (n, t) => n.pile.forEach((k, i) => { const p = slot(n, i); if (k.pos.last[0] !== p[0] || k.pos.last[1] !== p[1]) k.pos.to(t, t + 0.25, p); });
    const take = (n, t, kind) => {
      let k = n.pile.find((x) => x.kind.last === kind) || (kind === "msg" ? n.pile[0] : null);
      if (!k) { k = make(n, t, kind); t += 0.25; }
      n.pile.splice(n.pile.indexOf(k), 1); return [k, t];
    };
    const reach = (a, b, e) => {
      if (edges.some((x) => x[0] === a && x[1] === b)) return true;
      env.err("E_EDGE", `${e.where} "${a.name}>${b.name}" 는 이어져 있지 않아요. nodes 순서를 확인하세요`); return false;
    };
    const go = (k, a, b, t) => {
      const [p, q] = ends(a, b);
      k.pos.to(t, t + 0.12, p); k.pos.to(t + 0.12, t + 0.6, q); b.pile.push(k); if (b.role === "queue" && b.pile.length > b.cap) env.err("E_LIMIT", `${env.where} "${b.name}" 에는 메시지가 ${b.cap}개까지 보여요. 더 많이 쌓으려면 queue 패턴을 쓰세요`); k.pos.to(t + 0.6, t + 0.75, slot(b, b.pile.length - 1)); k.at = b;
      settle(a, t + 0.15); return 0.75;
    };
    const scene = {
      N, order,
      do(e, t) {
        const s = t;
        if (e.verb === "send") {
          const names = e.args.length ? e.args : rows.map((r) => r.names[0]);
          const path = names.map((x) => node(x, e)); if (path.includes(null)) return 0;
          if (path.length < 2) { env.err("E_EVENT_ARGS", `${e.where} send 는 "A>B" 모양이어야 해요`); return 0; }
          for (let i = 1; i < path.length; i++) if (!reach(path[i - 1], path[i], e)) return 0;
          if (e.n > 4) env.err("E_LIMIT", `${e.where} 한 번에 x4 까지예요`);
          let end = t;
          for (let c = 0; c < e.n; c++) {
            let [k, u] = take(path[0], s + c * 0.45, e.bad ? "bad" : "msg");
            for (let i = 1; i < path.length; i++) { u += go(k, path[i - 1], path[i], u) + (i < path.length - 1 ? 0.12 : 0); if (i < path.length - 1) path[i].pile.splice(path[i].pile.indexOf(k), 1); }
            end = Math.max(end, u);
          }
          return end - s;
        }
        const need = { back: 2, block: 2 }[e.verb] || 1, ns = e.args.map((x) => node(x, e));
        if (ns.length !== need) { env.err("E_EVENT_ARGS", `${e.where} ${e.verb} 는 대상이 ${need}개여야 해요`); return 0; }
        if (ns.includes(null)) return 0;
        const [a, b] = ns;
        if (e.verb === "down") { a.st.set(t, "down"); a.t = t; return 0.6; }
        if (e.verb === "up") { a.st.set(t, "up"); return 0.4; }
        if (e.verb === "ack" || e.verb === "drop") {
          const k = a.pile[0]; if (!k) { env.err("E_EVENT_ARGS", `${e.where} "${a.name}" 에 메시지가 없어요. 먼저 send 하세요`); return 0; }
          a.pile.shift();
          if (e.verb === "ack") {
            k.kind.set(t, "ok"); const from = order.find((n) => edges.some((x) => x[0] === n && x[1] === a));
            if (from) { const [p, q] = ends(from, a); fx.push({ type: "pill", s: "ack", c: C.ok, a: t + 0.1, b: t + 0.8, p: q, q: p }); }
            k.a.to(t + 0.5, t + 0.8, 0); return 0.9;
          }
          k.kind.set(t, "soft"); k.a.to(t + 0.45, t + 0.75, 0); fx.push({ type: "cross", a: t, b: t + 1.6, p: k.pos.last }); return 0.9;
        }
        if (e.verb === "block") {
          if (!reach(a, b, e)) return 0;
          const [k, u] = take(a, t, e.bad ? "bad" : "msg"), [p, q] = ends(a, b), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          k.pos.to(u, u + 0.12, p); k.pos.to(u + 0.12, u + 0.4, p.map((c, i) => c + (m[i] - c) * 0.5));
          fx.push({ type: "cross", a: u + 0.35, b: u + 2.4, p: m });
          a.pile.unshift(k); k.pos.to(u + 0.9, u + 1.2, slot(a, 0)); return u + 1.3 - s;
        }
        if (e.verb === "back") {
          const k = a.pile[0]; if (!k) { env.err("E_EVENT_ARGS", `${e.where} "${a.name}" 에 메시지가 없어요. 먼저 send 하세요`); return 0; }
          a.pile.shift();
          const pts = v ? [[a.b.x + a.b.w, a.seat[1]], [box.x + box.w - 12, a.seat[1]], [box.x + box.w - 12, b.seat[1]], [b.b.x + b.b.w + 8, b.seat[1]]]
            : [[a.seat[0], a.b.y], [a.seat[0], a.b.y - 60], [b.seat[0], b.b.y - 60], [b.seat[0], b.b.y - 8]];
          fx.push({ type: "arc", a: t, pts }); let u = t + 0.25;
          for (const [i, p] of pts.entries()) { const d = i === 2 ? 0.55 : 0.18; k.pos.to(u, u + d, p); u += d; }
          b.pile.push(k); k.pos.to(u, u + 0.2, slot(b, b.pile.length - 1)); return u + 0.2 - s;
        }
        return 0;
      },
      draw(t) {
        const show = (i) => (first ? 1 : Math.min(1, Math.max(0, (t - i * 0.1) / 0.25)));
        for (const [a, b] of edges) D.alpha(show(b.row), () => {
          const [p, q] = ends(a, b); D.path([p, q], { c: C.soft });
          const s = labels[`${a.name}>${b.name}`]; if (!s) return;
          if (v) D.text(s, Math.min(p[0], q[0]) - 46, (p[1] + q[1]) / 2, small, { a: "right", c: C.soft, w: 600 });
          else D.text(s, (p[0] + q[0]) / 2, p[1] - 52, small, { a: "center", c: C.soft, w: 600 });
        });
        for (const f of fx) if (f.type === "arc" && t >= f.a) D.alpha((t - f.a) / 0.25, () => D.path(f.pts, { c: C.msg, lw: 5, dash: [4, 14] }));
        for (const n of order) D.alpha(show(n.row), () => {
          const down = n.st.at(t) === "down", core = n.role === "core", q = n.role === "queue", b = { ...n.b };
          if (down && t - n.t < 0.4) b.x += Math.sin((t - n.t) * 60) * 9 * (1 - (t - n.t) / 0.4);
          D.box(b, { fill: down ? C.fill : core ? C.ink : C.bg, stroke: down ? C.bad : C.ink, dash: down ? [14, 12] : [], lw: 5 });
          if (q) for (let i = 0; i < n.cap; i++) { const [x, y] = slot(n, i), w = Math.min(70, n.gap - 4); D.box({ x: x - w / 2, y: y - 28, w, h: 56 }, { r: 10, fill: C.fill, stroke: null }); }
          const c = down ? C.soft : core ? C.bg : C.ink;
          if (v) D.text(n.name, b.x + 36, b.y + b.h / 2, n.fs, { c }); else D.text(n.name, b.x + b.w / 2, b.y + b.h * 0.28, n.fs, { c, a: "center" });
          if (down) D.pill(n.tag || "멈춤", v ? b.x + 36 + D.width(n.tag || "멈춤", small) / 2 : b.x + b.w / 2, b.y, small);
        });
        for (const k of toks) D.alpha(k.a.at(t), () => D.msg(...k.pos.at(t), k.kind.at(t), Math.min(1, Math.min(...order.map((n) => n.gap)) / 70)));
        for (const f of fx) if (f.type !== "arc" && t >= f.a && t < f.b) {
          const u = (t - f.a) / (f.b - f.a);
          if (f.type === "cross") D.alpha(Math.min(1, (f.b - t) / 0.2), () => D.cross(f.p[0], f.p[1], 24 * Math.min(1, (t - f.a) / 0.15)));
          else D.pill(f.s, f.p[0] + (f.q[0] - f.p[0]) * u, f.p[1] + (f.q[1] - f.p[1]) * u, small, f.c);
        }
      },
    };
    return scene;
  }
  A.buildFlow = build;
  A.pattern({
    id: "flow", when: "메시지·요청이 구성요소 사이를 오가는 과정",
    slots: {
      nodes: { d: '순서대로 "이름 :역할", 갈래는 "a | b". 역할 producer·core·queue·consumer', list: true, min: 2, max: 5 },
      label: { d: '"A>B": 짧은 글', map: true, opt: true },
    },
    events: { send: "send A>B [bad] [xN]", ack: "ack B", back: "back B>A(되돌아감)", block: "block A>B(막힘)", drop: "drop B(사라짐)", down: "down B(멈춤)", up: "up B(복구)" },
    build,
  });
})(TilAnim);
