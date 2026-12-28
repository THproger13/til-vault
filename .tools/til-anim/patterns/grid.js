/* 저장 단위: 같은 크기 칸을 누가 쓰는지 */
(function (A) {
  const { C, D, Track } = A;
  A.pattern({
    id: "grid", when: "메모리·디스크 칸을 누가 나눠 쓰는지",
    slots: { cells: { d: "칸 개수 4~24" }, owners: { d: "쓰는 쪽 이름", list: true, min: 1, max: 4 } },
    events: { alloc: "alloc 이름 xN(칸 쓰기)", free: "free 이름(모두 비우기)", share: "share A>B xN(A 칸을 B 도 같이 씀)", evict: "evict 이름(쫓겨남)" },
    build(cut, box, env, F) {
      const n = +cut.cells, own = cut.owners.map(String), pal = [C.msg, C.ink, C.ok, C.soft];
      if (!(Number.isInteger(n) && n >= 4 && n <= 24)) { env.err("E_LIMIT", `${env.where}.cells 는 4~24 여야 해요`); return {}; }
      const lh = 80, g = 16, side = (c) => Math.min((box.w - g * (c - 1)) / c, (box.h - lh - g * (Math.ceil(n / c) - 1)) / Math.ceil(n / c)), cols = [2, 3, 4, 5, 6, 7, 8].reduce((a, c) => (side(c) > side(a) + 0.5 ? c : a), 2), rows = Math.ceil(n / cols), s = Math.min((box.w - g * (cols - 1)) / cols, (box.h - lh - g * (rows - 1)) / rows), w = s * cols + g * (cols - 1), y0 = box.y + lh + (box.h - lh - (s * rows + g * (rows - 1))) / 2, x0 = box.x + (box.w - w) / 2;
      const cell = Array.from({ length: n }, (_, i) => ({ x: x0 + (i % cols) * (s + g), y: y0 + Math.floor(i / cols) * (s + g), o: new Track("-"), b: new Track("-"), a: new Track(0), red: new Track(0) }));
      let lw = 0; own.forEach((o) => (lw += 90 + D.width(o, F.f.small))); if (lw > box.w + 40) env.err("E_TEXT_OVERFLOW", `${env.where}.owners 이름이 길어 한 줄에 안 들어가요`);
      const who = (e, i) => { const k = own.indexOf(e.args[i]); if (k < 0) env.err("E_NODE", `${e.where} "${e.args[i]}" 는 owners 에 없어요`); return k; };
      return {
        do(e, t) {
          const k = who(e, 0); if (k < 0) return 0; const mine = cell.filter((c) => c.o.last === String(k));
          if (e.verb === "alloc") { const f = cell.filter((c) => c.o.last === "-"); if (f.length < e.n) { env.err("E_LIMIT", `${e.where} 빈 칸이 ${f.length}개뿐이에요`); return 0; } f.slice(0, e.n).forEach((c, i) => { c.o.set(t + i * 0.14, String(k)); c.a.to(t + i * 0.14, t + i * 0.14 + 0.25, 1); }); return e.n * 0.14 + 0.3; }
          if (!mine.length) { env.err("E_EVENT_ARGS", `${e.where} "${own[k]}" 가 쓰는 칸이 없어요`); return 0; }
          if (e.verb === "share") { const j = who(e, 1); if (j < 0) return 0; mine.slice(0, e.n).forEach((c, i) => c.b.set(t + i * 0.2, String(j))); return e.n * 0.2 + 0.4; }
          const d = e.verb === "evict" ? 0.6 : 0; mine.forEach((c) => { if (d) c.red.set(t, 1); c.a.to(t + d, t + d + 0.3, 0); c.o.set(t + d + 0.31, "-"); c.b.set(t + d + 0.31, "-"); c.red.set(t + d + 0.31, 0); }); return d + 0.5;
        },
        draw(t) {
          let x = box.x; own.forEach((o, i) => { D.box({ x, y: box.y + 6, w: 40, h: 40 }, { r: 8, fill: pal[i], stroke: null }); D.text(o, x + 54, box.y + 26, F.f.small); x += 90 + D.width(o, F.f.small); });
          for (const c of cell) {
            D.box({ x: c.x, y: c.y, w: s, h: s }, { r: 14, fill: C.fill, stroke: C.line, lw: 3 }); const o = c.o.at(t), b = c.b.at(t);
            if (o !== "-") D.alpha(c.a.at(t), () => { D.box({ x: c.x, y: c.y, w: s, h: s }, { r: 14, fill: c.red.at(t) ? C.bad : pal[+o], stroke: null }); if (b !== "-") D.box({ x: c.x + s / 2, y: c.y, w: s / 2, h: s }, { r: 14, fill: pal[+b], stroke: C.bg, lw: 4 }); });
          }
        },
      };
    },
  });
})(TilAnim);
