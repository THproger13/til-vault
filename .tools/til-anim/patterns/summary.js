/* 정리: 한 줄 결론과 짧은 목록. 마지막 장면 전용 */
(function (A) {
  const { C, D } = A;
  A.pattern({
    id: "summary", when: "마지막 한 줄 정리",
    slots: {
      one_line: { d: "결론 한 줄, 강조는 *별표*" },
      points: { d: '"이름: 설명"', map: true, opt: true },
      gain: { d: "얻는 것", list: true, max: 3, opt: true }, cost: { d: "대가", list: true, max: 3, opt: true },
    },
    events: { show: "show" },
    build(cut, box, env, F) {
      const items = [], f = F.f.node, sub = F.f.small + 4;
      for (const [k, s] of Object.entries(cut.points || {})) items.push({ h: k, s: String(s), c: C.ink });
      for (const s of cut.gain || []) items.push({ h: "+", s, c: C.ok, one: true });
      for (const s of cut.cost || []) items.push({ h: "−", s, c: C.bad, one: true });
      if (items.length > 5) env.err("E_LIMIT", `${env.where} 항목은 모두 합쳐 5개까지예요`);
      const oh = env.spec.outro ? 120 : 0, step = Math.min(210, (box.h - oh) / Math.max(1, items.length));
      items.forEach((x) => { if (x.one) A.fit(x.s, f, box.w - 80, f - 8, env, env.where); else { A.fit(x.h, f + 6, box.w, f, env, env.where); A.fit(x.s, sub, box.w, sub - 8, env, env.where); } });
      if (env.spec.outro) A.fit(env.spec.outro, sub, box.w - 80, sub - 8, env, "outro");
      let t0 = 0.8;
      return {
        do(e, t) { t0 = t; return items.length * 0.35 + 0.8; },
        draw(t) {
          items.forEach((x, i) => D.alpha((t - t0 - i * 0.35) / 0.3, () => {
            const y = box.y + i * step;
            D.path([[box.x, y], [box.x + box.w, y]], { arrow: false, c: C.line, lw: 3 });
            if (x.one) { D.text(x.h, box.x, y + step / 2, f + 16, { c: x.c, w: 800 }); D.text(x.s, box.x + 70, y + step / 2, A.fit(x.s, f, box.w - 80, f - 8, env, "")); }
            else { D.text(x.h, box.x, y + step * 0.34, f + 6, { w: 800 }); D.text(x.s, box.x, y + step * 0.68, A.fit(x.s, sub, box.w, sub - 8, env, ""), { c: C.soft, w: 600 }); }
          }));
          if (env.spec.outro) D.alpha((t - t0 - items.length * 0.35 - 0.2) / 0.3, () => {
            const y = box.y + Math.min(box.h - 90, items.length * step + 30), b = { x: box.x, y, w: Math.min(box.w, D.width(env.spec.outro, sub) + 80), h: 90 };
            D.box(b, { r: 45, fill: C.ink, stroke: null }); D.text(env.spec.outro, b.x + b.w / 2, y + 45, sub, { a: "center", c: C.bg });
          });
        },
      };
    },
  });
})(TilAnim);
