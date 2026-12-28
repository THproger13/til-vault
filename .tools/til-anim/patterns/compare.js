/* 비교: 다른 설명 방식 둘을 나란히 같은 시간에 재생한다 */
(function (A) {
  const { C, D } = A;
  A.pattern({
    id: "compare", when: "두 방식을 나란히 놓고 차이를 볼 때",
    slots: { left: { d: "title, pattern, 그 방식의 칸" }, right: { d: "left 와 같음" } },
    events: { play: "단계마다 left: [동작], right: [동작] 으로 쓴다" },
    build(cut, box, env, F) {
      const g = F.v ? 40 : 100, th = F.v ? 74 : 70, half = F.v ? { w: box.w, h: (box.h - g) / 2 } : { w: (box.w - g) / 2, h: box.h };
      const sides = ["left", "right"].map((k, i) => {
        const c = cut[k], w = `${env.where}.${k}`;
        if (!c || typeof c !== "object" || !A.checkCut(c, w, env, env.R, true)) return null;
        if (["compare", "summary"].includes(c.pattern)) { env.err("E_PATTERN", `${w} 에는 ${c.pattern} 을 넣을 수 없어요`); return null; }
        if (!c.title) { env.err("E_SLOT_MISSING", `${w}.title 이 비었어요`); return null; }
        const o = F.v ? { x: box.x, y: box.y + i * (half.h + g) } : { x: box.x + i * (half.w + g), y: box.y };
        A.fit(c.title, F.f.node, half.w, 30, env, `${w}.title`);
        const sf = { ...F, v: false, f: { ...F.f, node: F.v ? 38 : 34, small: F.v ? 32 : 28 } }, keep = env.where; env.where = w;
        const s = A.P[c.pattern].build(c, { x: o.x, y: o.y + th, w: half.w, h: half.h - th }, env, sf); env.where = keep;
        return { s, c, o, p: A.P[c.pattern] };
      });
      return {
        sides,
        draw(t) { sides.forEach((x) => { D.text(x.c.title, x.o.x, x.o.y + 30, F.f.node, { w: 800 }); x.s.draw(t); }); if (F.v) D.path([[box.x, box.y + half.h + g / 2 - 6], [box.x + box.w, box.y + half.h + g / 2 - 6]], { arrow: false, c: C.line, lw: 3 }); },
      };
    },
    step(scene, s, t, where, env) {
      const ends = scene.sides.map((x, i) => { const k = ["left", "right"][i]; let e = t; for (const ev of A.checkEvents(s[k] || [], x.p, `${where}.${k}`, env)) e += x.s.do(ev, e) || 0; return e; });
      return Math.max(...ends);
    },
  });
})(TilAnim);
