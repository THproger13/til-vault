/* 구조·계층: 아래층부터 쌓는다 */
(function (A) {
  const { C, D, Track } = A;
  A.pattern({
    id: "stack", when: "무엇이 무엇 위에서 도는지",
    slots: { layers: { d: "아래층부터 이름", list: true, min: 2, max: 6 } },
    events: { build: "build(하나씩 쌓기)", highlight: "highlight 이름(강조)", remove: "remove 이름(빠짐)" },
    build(cut, box, env, F) {
      const names = cut.layers.map(String), n = names.length, g = 16, h = Math.min(F.v ? 150 : 110, (box.h - g * (n - 1)) / n), y0 = box.y + (box.h + (h * n + g * (n - 1))) / 2 - h;
      const L = names.map((s, i) => ({ s, y: y0 - i * (h + g), a: new Track(0), dy: new Track(0), fs: A.fit(s, F.f.node, box.w - 80, 26, env, `${env.where}.layers`) })), hi = new Track("");
      const first = env.first; let built = false;
      const ready = (t) => { if (!built) { L.forEach((l) => l.a.set(-1, 1)); built = true; } };
      return {
        do(e, t) {
          if (e.verb === "build") { built = true; L.forEach((l, i) => { l.a.to(t + i * 0.45, t + i * 0.45 + 0.3, 1); l.dy.set(-1, -60); l.dy.to(t + i * 0.45, t + i * 0.45 + 0.35, 0); }); return n * 0.45 + 0.1; }
          ready(t); const l = L.find((x) => x.s === e.args[0]); if (!l) { env.err("E_NODE", `${e.where} "${e.args[0]}" 는 layers 에 없어요`); return 0; }
          if (e.verb === "highlight") { hi.set(t, l.s); return 0.6; }
          l.a.to(t, t + 0.4, 0.12); return 0.6;
        },
        draw(t) {
          const cur = hi.at(t);
          if (first) for (const l of L) D.alpha(0.3, () => { D.box({ x: box.x, y: l.y, w: box.w, h }, { lw: 5 }); D.text(l.s, box.x + box.w / 2, l.y + h / 2, l.fs, { a: "center" }); });
          for (const l of L) D.alpha(l.a.at(t), () => { const on = l.s === cur; D.box({ x: box.x, y: l.y + l.dy.at(t), w: box.w, h }, { lw: 5, fill: on ? C.msg : C.bg, stroke: on ? C.msg : C.ink }); D.text(l.s, box.x + box.w / 2, l.y + l.dy.at(t) + h / 2, l.fs, { a: "center", c: on ? C.bg : C.ink }); });
        },
      };
    },
  });
})(TilAnim);
