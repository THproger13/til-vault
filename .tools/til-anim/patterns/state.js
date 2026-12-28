/* 상태 변화: 상태들이 둥글게 놓이고 현재 상태가 옮겨 간다 */
(function (A) {
  const { C, D, Track } = A;
  A.pattern({
    id: "state", when: "상태가 조건에 따라 바뀌는 과정",
    slots: { states: { d: "상태 이름, 첫 번째가 시작", list: true, min: 2, max: 6 }, label: { d: '"A>B": 바뀌는 조건', map: true, opt: true } },
    events: { go: "go A>B(>C)" },
    build(cut, box, env, F) {
      const names = cut.states.map(String), n = names.length, bh = F.v ? 120 : 96, bw = Math.min(340, box.w * 0.36), S = {};
      const rx = (box.w - bw) / 2, ry = (box.h - bh) / 2 - 10, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      names.forEach((s, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, two = n === 2;
        const x = two && !F.v ? cx + (i ? rx : -rx) : cx + rx * Math.cos(a), y = two && !F.v ? cy : cy + ry * Math.sin(a);
        S[s] = { s, x, y, fs: A.fit(s, F.f.node, bw - 40, 26, env, `${env.where}.states`), i };
      });
      const first = env.first, at = new Track([S[names[0]].x, S[names[0]].y]); let cur = names[0]; const arrows = [];
      for (const k of Object.keys(cut.label || {})) if (k.split(">").some((x) => !S[x.trim()])) env.err("E_NODE", `${env.where}.label "${k}" 의 상태가 states 에 없어요`);
      const edge = (p, q, pad) => { const dx = q.x - p.x, dy = q.y - p.y, k = Math.min((bw / 2 + pad) / Math.abs(dx || 1e-6), (bh / 2 + pad) / Math.abs(dy || 1e-6)); return [p.x + dx * k, p.y + dy * k]; };
      return {
        do(e, t) {
          let u = t;
          for (const s of e.args) if (!S[s]) { env.err("E_NODE", `${e.where} "${s}" 는 states 에 없어요`); return 0; }
          if (e.args.length < 2) { env.err("E_EVENT_ARGS", `${e.where} go 는 "A>B" 모양이어야 해요`); return 0; }
          if (e.args[0] !== cur) { env.err("E_EVENT_ARGS", `${e.where} 지금 상태는 "${cur}" 예요. go ${cur}>… 로 시작하세요`); return 0; }
          for (let i = 1; i < e.args.length; i++) {
            const p = S[e.args[i - 1]], q = S[e.args[i]], back = arrows.find((x) => x.p === q && x.q === p);
            if (back) back.off = 42; // 양방향이면 둘 다 비켜 놓는다
            if (!arrows.some((x) => x.p === p && x.q === q)) arrows.push({ p, q, t: u, off: back ? 42 : 0, s: (cut.label || {})[`${p.s}>${q.s}`] });
            at.to(u + 0.25, u + 0.85, [q.x, q.y]); cur = q.s; u += 1.05;
          }
          return u - t;
        },
        draw(t) {
          const show = (i) => (first ? 1 : Math.min(1, Math.max(0, (t - i * 0.1) / 0.25)));
          for (const a of arrows) if (t >= a.t) D.alpha((t - a.t) / 0.2, () => {
            const p = edge(a.p, a.q, 8), q = edge(a.q, a.p, 12), len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (-(q[1] - p[1]) / len) * a.off, ny = ((q[0] - p[0]) / len) * a.off, k = Math.min(1, (t - a.t) / 0.4);
            D.path([[p[0] + nx, p[1] + ny], [p[0] + nx + (q[0] - p[0]) * k, p[1] + ny + (q[1] - p[1]) * k]], { c: C.soft, lw: 5 });
          });
          names.forEach((s, i) => D.alpha(show(i), () => D.box({ x: S[s].x - bw / 2, y: S[s].y - bh / 2, w: bw, h: bh }, { r: bh / 2, lw: 5 })));
          const [x, y] = at.at(t); D.alpha(show(0), () => D.box({ x: x - bw / 2, y: y - bh / 2, w: bw, h: bh }, { r: bh / 2, fill: C.msg, stroke: C.msg, lw: 5 }));
          names.forEach((s, i) => D.alpha(show(i), () => { const o = S[s], near = Math.abs(o.x - x) < bw / 2 && Math.abs(o.y - y) < bh / 2; D.text(s, o.x, o.y, o.fs, { a: "center", c: near ? C.bg : C.ink }); }));
          for (const a of arrows) if (a.s && t >= a.t + 0.2) D.alpha((t - a.t - 0.2) / 0.2, () => {
            const p = edge(a.p, a.q, 8), q = edge(a.q, a.p, 12), len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, w = D.width(a.s, F.f.small, 600) + 24;
            const x = (p[0] + q[0]) / 2 - ((q[1] - p[1]) / len) * a.off, y = (p[1] + q[1]) / 2 + ((q[0] - p[0]) / len) * a.off;
            const lx = Math.max(box.x + w / 2, Math.min(box.x + box.w - w / 2, x));
            D.box({ x: lx - w / 2, y: y - F.f.small * 0.8, w, h: F.f.small * 1.6 }, { r: 8, stroke: null }); D.text(a.s, lx, y, F.f.small, { a: "center", c: C.soft, w: 600 });
          });
        },
      };
    },
  });
})(TilAnim);
