/* 문제: 둘이 직접 이어져 있어 한쪽이 멈추면 같이 실패한다 */
TilAnim.pattern({
  id: "problem", when: "이 개념이 없으면 생기는 문제",
  slots: { actors: { d: "부르는 쪽, 불리는 쪽", list: true, min: 2, max: 2 }, link: { d: "둘을 잇는 방식", opt: true } },
  events: { call: "call(정상 호출)", break: "break(불리는 쪽 멈춤)", retry: "retry(다시 불러도 막힘)", fail: "fail(부르는 쪽도 실패)" },
  build(cut, box, env, F) {
    const [a, b] = cut.actors.map((s) => String(s).trim());
    const s = TilAnim.buildFlow({ nodes: [a, b], label: cut.link ? { [`${a}>${b}`]: cut.link } : {} }, box, env, F);
    if (!s.do) return s;
    const inner = s.do, run = (e, t, ...cmds) => { let u = t; for (const c of cmds) u += inner({ ...TilAnim.parseEvent(c), where: e.where }, u); return u - t; };
    s.do = (e, t) => {
      if (e.verb === "call") return run(e, t, `send ${a}>${b}`, `ack ${b}`);
      if (e.verb === "break") return run(e, t, `down ${b}`);
      if (e.verb === "retry") return run(e, t, `block ${a}>${b}`, `block ${a}>${b}`);
      s.N[a].tag = "실패"; return run(e, t, `down ${a}`);
    };
    return s;
  },
});
