/* 양·한도: 정해진 총량을 무엇이 얼마나 쓰는지 */
(function (A) {
  const { C, D, Track } = A;
  A.pattern({
    id: "gauge", when: "한도 안에서 무엇이 얼마나 차지하는지",
    slots: { total: { d: "총량 이름" }, segments: { d: '"이름: 퍼센트"', map: true }, marker: { d: '"이름: 퍼센트", 한도 선 하나', map: true, opt: true } },
    events: { fill: "fill [이름](채우기, 없으면 전부)", mark: "mark(한도 선 표시)", over: "over(넘침 표시)" },
    build(cut, box, env, F) {
      const S = Object.entries(cut.segments).map(([s, v]) => ({ s, v: +v, a: new Track(0) })), sum = S.reduce((a, b) => a + b.v, 0);
      if (S.length > 5 || S.some((x) => !(x.v > 0))) env.err("E_LIMIT", `${env.where}.segments 는 5개까지, 값은 0보다 커야 해요`);
      const mk = Object.entries(cut.marker || {})[0], max = Math.max(100, sum), pal = [C.ink, C.msg, C.ok, C.soft, C.line], mka = new Track(0), ov = new Track(0);
      const bar = F.v ? { x: box.x, y: box.y + 70, w: 260, h: box.h - 80 } : { x: box.x, y: box.y + 150, w: box.w, h: 170 };
      let acc = 0; S.forEach((s, i) => { s.o = acc; acc += s.v; s.c = pal[i]; if (F.v) A.fit(s.s, F.f.node - 4, box.w - 330, 26, env, `${env.where}.segments`); });
      const at = (v) => (F.v ? bar.y + bar.h - (v / max) * bar.h : bar.x + (v / max) * bar.w);
      return {
        do(e, t) {
          if (e.verb === "mark") { if (!mk) env.err("E_SLOT_MISSING", `${env.where}.marker 가 있어야 mark 를 쓸 수 있어요`); mka.to(t, t + 0.4, 1); return 0.6; }
          if (e.verb === "over") { if (sum <= (mk ? +mk[1] : 100)) { env.err("E_EVENT_ARGS", `${e.where} 합이 ${sum}% 라 한도를 넘지 않았어요`); return 0; } ov.to(t, t + 0.3, 1); return 0.7; }
          const L = e.args.length ? S.filter((s) => s.s === e.args[0]) : S.filter((s) => !s.a.last); if (!L.length) { env.err("E_NODE", `${e.where} "${e.args[0] || ""}" 는 segments 에 없거나 이미 채웠어요`); return 0; }
          L.forEach((s, i) => s.a.to(t + i * 0.55, t + i * 0.55 + 0.5, 1)); return L.length * 0.55;
        },
        draw(t) {
          D.text(cut.total, box.x, box.y + 24, F.f.small + 4, { c: C.soft, w: 600 });
          const lim = { ...bar }; if (F.v) { lim.y = at(100); lim.h = bar.y + bar.h - lim.y; } else lim.w = at(100) - bar.x;
          D.box(lim, { r: 12, fill: C.fill, stroke: null });
          S.forEach((s, i) => {
            const a = s.a.at(t); if (a <= 0) return; const p = at(s.o), q = at(s.o + s.v * a);
            const b = F.v ? { x: bar.x, y: q, w: bar.w, h: p - q } : { x: p, y: bar.y, w: q - p, h: bar.h };
            D.box(b, { r: 0, fill: s.c, stroke: C.bg, lw: 4 });
            D.alpha(a, () => {
              if (F.v) { const y = (at(s.o) + at(s.o + s.v)) / 2, fs = A.fit(s.s, F.f.node - 4, box.w - 330, 26, env, ""); D.text(s.s, bar.x + bar.w + 50, y - 24, fs); D.text(`${s.v}%`, bar.x + bar.w + 50, y + 28, F.f.small, { c: C.soft, w: 600 }); }
              else { const y = bar.y + bar.h + 60 + i * 54; D.box({ x: bar.x, y: y - 16, w: 32, h: 32 }, { r: 6, fill: s.c, stroke: null }); D.text(`${s.s} ${s.v}%`, bar.x + 50, y, F.f.small, { w: 600 }); }
            });
          });
          D.box(lim, { r: 12, fill: null, lw: 5, stroke: ov.at(t) > 0.5 ? C.bad : C.ink });
          if (mk) D.alpha(mka.at(t), () => { const p = at(+mk[1]);
            if (F.v) { D.path([[bar.x - 16, p], [bar.x + bar.w + 40, p]], { arrow: false, c: C.bad, lw: 7 }); D.pill(`${mk[0]} ${mk[1]}%`, bar.x + bar.w + 60 + (D.width(`${mk[0]} ${mk[1]}%`, F.f.small) + 40) / 2, p, F.f.small); }
            else { D.path([[p, bar.y - 20], [p, bar.y + bar.h + 16]], { arrow: false, c: C.bad, lw: 7 }); D.pill(`${mk[0]} ${mk[1]}%`, Math.min(p, box.x + box.w - 150), bar.y - 48, F.f.small); } });
          if (ov.at(t) > 0.01) D.alpha(ov.at(t), () => D.pill("한도 초과", bar.x + bar.w / 2, bar.y + bar.h / 2, F.f.small));
        },
      };
    },
  });
})(TilAnim);
