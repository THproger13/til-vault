/* 대기열: 들어오는 속도와 나가는 속도가 다를 때 */
(function (A) {
  const { C, D, Track } = A;
  A.pattern({
    id: "queue", when: "쌓이고 빠지는 대기열, 가득 찼을 때",
    slots: { producer: { d: "넣는 쪽" }, queue: { d: "대기열 이름" }, consumer: { d: "빼는 쪽" }, slots: { d: "칸 개수 3~12" } },
    events: { push: "push xN(넣기)", pop: "pop xN(빼기)", reject: "reject(가득 차서 거절)" },
    build(cut, box, env, F) {
      const n = +cut.slots; if (!(Number.isInteger(n) && n >= 3 && n <= 12)) { env.err("E_LIMIT", `${env.where}.slots 는 3~12 여야 해요`); return {}; }
      const v = F.v, eh = v ? 130 : 200, ew = v ? 420 : 330, gap = v ? 90 : 120, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      const p = v ? { x: cx - ew / 2, y: box.y, w: ew, h: eh } : { x: box.x, y: cy - eh / 2, w: ew, h: eh }, c = v ? { ...p, y: box.y + box.h - eh } : { ...p, x: box.x + box.w - ew };
      const q = v ? { x: box.x, y: p.y + eh + gap, w: box.w, h: box.h - 2 * (eh + gap) } : { x: p.x + ew + gap, y: cy - 170, w: box.w - 2 * (ew + gap), h: 340 };
      const cols = Math.min(n, v ? 4 : 4), rows = Math.ceil(n / cols), g = 16, s = Math.min((q.w - 60 - g * (cols - 1)) / cols, (q.h - 110 - g * (rows - 1)) / rows), x0 = q.x + (q.w - (s * cols + g * (cols - 1))) / 2, y0 = q.y + 84;
      const seat = (i) => [x0 + (i % cols) * (s + g) + s / 2, y0 + Math.floor(i / cols) * (s + g) + s / 2];
      const pc = [p.x + p.w / 2, p.y + p.h / 2], cc = [c.x + c.w / 2, c.y + c.h / 2], qi = v ? [cx, q.y] : [q.x, cy], qo = v ? [cx, q.y + q.h] : [q.x + q.w, cy];
      const fit = (x, w) => A.fit(x, F.f.node, w, 26, env, env.where), fp = fit(cut.producer, ew - 40), fc = fit(cut.consumer, ew - 40), fq = fit(cut.queue, q.w - 60);
      const all = [], line = [], full = new Track(0), fx = [];
      const mk = (t) => { const k = { pos: new Track(pc), a: new Track(0), kind: "msg" }; k.a.to(t, t + 0.15, 1); all.push(k); return k; };
      return {
        do(e, t) {
          if (e.verb === "push") { if (line.length + e.n > n) { env.err("E_LIMIT", `${e.where} 칸이 ${n - line.length}개 남았어요. 넘치는 건 reject 로`); return 0; } for (let i = 0; i < e.n; i++) { const u = t + i * 0.3, k = mk(u); k.pos.to(u + 0.1, u + 0.4, qi); k.pos.to(u + 0.4, u + 0.7, seat(line.length)); line.push(k); } if (line.length === n) full.set(t + e.n * 0.3 + 0.4, 1); return e.n * 0.3 + 0.5; }
          if (e.verb === "pop") { if (line.length < e.n) { env.err("E_EVENT_ARGS", `${e.where} 대기열에 ${line.length}개뿐이에요`); return 0; } for (let i = 0; i < e.n; i++) { const u = t + i * 0.65, k = line.shift(); full.set(u, 0); k.pos.to(u, u + 0.25, qo); k.pos.to(u + 0.25, u + 0.5, cc); k.a.to(u + 0.45, u + 0.65, 0); line.forEach((m, j) => m.pos.to(u + 0.2, u + 0.45, seat(j))); } return e.n * 0.65 + 0.3; }
          if (line.length < n) { env.err("E_EVENT_ARGS", `${e.where} 아직 가득 차지 않았어요 (${line.length}/${n})`); return 0; }
          const k = mk(t), m = pc.map((a, i) => a + (qi[i] - a) * 0.86); k.kind = "bad"; k.pos.to(t + 0.1, t + 0.45, m); fx.push({ a: t + 0.45, b: t + 1.3, p: m }); k.a.to(t + 1.1, t + 1.3, 0); return 1.4;
        },
        draw(t) {
          const red = full.at(t) > 0.5;
          D.path([v ? [cx, p.y + p.h + 6] : [p.x + p.w + 6, cy], v ? [cx, q.y - 8] : [q.x - 8, cy]], { c: C.soft }); D.path([v ? [cx, q.y + q.h + 6] : [q.x + q.w + 6, cy], v ? [cx, c.y - 8] : [c.x - 8, cy]], { c: C.soft });
          for (const [b, s, f] of [[p, cut.producer, fp], [c, cut.consumer, fc]]) { D.box(b, { lw: 5 }); D.text(s, b.x + b.w / 2, b.y + b.h / 2, f, { a: "center" }); }
          D.box(q, { lw: 5, stroke: red ? C.bad : C.ink }); D.text(cut.queue, q.x + 30, q.y + 44, fq); if (red) D.pill("가득 참", q.x + q.w - 110, q.y, F.f.small);
          for (let i = 0; i < n; i++) { const [x, y] = seat(i); D.box({ x: x - s / 2, y: y - s / 2, w: s, h: s }, { r: 12, fill: C.fill, stroke: null }); }
          for (const k of all) D.alpha(k.a.at(t), () => D.msg(...k.pos.at(t), k.kind, Math.min(1.5, s / 74)));
          for (const f of fx) if (t >= f.a && t < f.b) D.cross(...f.p, 26);
        },
      };
    },
  });
})(TilAnim);
