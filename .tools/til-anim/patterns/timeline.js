/* 시간·순서: 줄마다 언제 일하고 언제 기다리는지 */
(function (A) {
  const { C, D, Track } = A;
  A.pattern({
    id: "timeline", when: "여러 일이 언제 시작하고 기다리고 끝나는지",
    slots: { lanes: { d: '"이름: 칸 글자". # 일함, ~ 기다림, . 비어 있음, ! 실패. 예: "..##~~##"', map: true } },
    events: { run: "run(끝까지 재생)", to: "to 글자수(그 칸까지 재생)", mark: "mark 이름(그 줄 강조)" },
    build(cut, box, env, F) {
      const L = Object.entries(cut.lanes).map(([k, s]) => [k, String(s)]), n = Math.max(...L.map((l) => l[1].length));
      if (L.length < 1 || L.length > 5) env.err("E_LIMIT", `${env.where}.lanes 는 1~5줄이어야 해요`);
      if (n > 16) env.err("E_LIMIT", `${env.where}.lanes 는 16칸까지예요`);
      for (const [k, s] of L) if (/[^#~.!]/.test(s)) env.err("E_TYPE", `${env.where}.lanes "${k}" 에는 # ~ . ! 만 쓸 수 있어요`);
      const head = F.v ? 0 : Math.min(330, box.w * 0.24), x0 = box.x + head, cw = (box.w - head) / n, rh = Math.min(F.v ? 190 : 140, (box.h - 90) / L.length), y0 = box.y + (box.h - 90 - rh * L.length) / 2;
      const bar = F.v ? 78 : Math.min(80, rh * 0.66), play = new Track(0), dim = new Track(-1);
      L.forEach((l) => A.fit(l[0], F.f.node - 4, F.v ? box.w : head - 30, 26, env, `${env.where}.lanes`));
      const used = new Set(L.flatMap((l) => [...l[1]]));
      return {
        do(e, t) {
          if (e.verb === "mark") { const i = L.findIndex((l) => l[0] === e.args[0]); if (i < 0) { env.err("E_NODE", `${e.where} "${e.args[0]}" 는 lanes 에 없어요`); return 0; } dim.set(t, i); return 0.5; }
          const to = e.verb === "run" ? n : +e.args[0];
          if (!(to > play.last && to <= n)) { env.err("E_EVENT_ARGS", `${e.where} 이미 재생한 곳보다 뒤, ${n} 이하여야 해요`); return 0; }
          const d = (to - play.last) * 0.32; dim.set(t, -1); play.to(t, t + d, to); return d;
        },
        draw(t) {
          const p = play.at(t), hi = dim.at(t);
          L.forEach(([k, s], i) => D.alpha(hi >= 0 && Math.round(hi) !== i ? 0.25 : 1, () => {
            const y = y0 + i * rh, by = F.v ? y + 62 : y + (rh - bar) / 2, fs = A.fit(k, F.f.node - 4, F.v ? box.w : head - 30, 26, env, "");
            D.text(k, box.x, F.v ? y + 28 : y + rh / 2, fs);
            D.box({ x: x0, y: by, w: cw * n, h: bar }, { r: 10, fill: C.fill, stroke: null });
            for (let a = 0; a < n; ) {
              let b = a; while (b < n && s[b] === s[a]) b++;
              const w = Math.min(b, p) - a, ch = s[a];
              if (w > 0 && ch && ch !== ".") { const r = { x: x0 + a * cw + 2, y: by, w: Math.max(4, w * cw - 4), h: bar }; D.box(r, ch === "~" ? { r: 10, fill: C.bg, stroke: C.soft, dash: [8, 8] } : { r: 10, fill: ch === "!" ? C.bad : C.msg, stroke: null }); }
              a = b;
            }
          }));
          const x = x0 + p * cw; if (p < n) D.path([[x, y0], [x, y0 + rh * L.length]], { arrow: false, lw: 5 });
          let lx = x0; const ly = y0 + rh * L.length + 60;
          for (const [ch, name, c] of [["#", "처리 중", C.msg], ["~", "기다림", C.soft], ["!", "실패", C.bad]]) if (used.has(ch)) {
            D.box({ x: lx, y: ly - 14, w: 44, h: 28 }, ch === "~" ? { r: 6, stroke: c, dash: [8, 8] } : { r: 6, fill: c, stroke: null }); D.text(name, lx + 58, ly, F.f.small, { c: C.soft, w: 600 }); lx += 100 + D.width(name, F.f.small, 600);
          }
        },
      };
    },
  });
})(TilAnim);
