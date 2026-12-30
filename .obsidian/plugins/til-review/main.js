/*
 * TIL 빈칸 복습 (til-vault 전용 플러그인, 빌드 없이 쓰는 순수 JS)
 *
 * 카드 형식: 개념 노트의 "## 복습 카드" 섹션에서 ==키워드== 가 들어간 줄 하나 = 카드 하나.
 *   - 빈칸 정답이 여러 표현이면 ==ack|확인 응답== 처럼 | 로 나눈다 (앞의 것이 대표 답).
 *   - 일정은 줄 끝 주석에 저장: <!--til:다음복습일,간격(일),복습횟수,맞힌횟수-->
 * 노트 속성(자동 계산): review_count, accuracy, last_reviewed, next_review
 */
const obsidian = require("obsidian");
const { Plugin, Modal, Notice, TFile, Menu, ItemView } = obsidian;

const CONCEPT_FOLDER = "10-concepts/";
const CARD_HEADING = /^##\s+복습 카드\s*$/;
const CLOZE_RE = /==([^=]+?)==/g;
const SCHED_RE = /\s*<!--til:(\d{4}-\d{2}-\d{2}),(\d+),(\d+),(\d+)-->\s*$/;
const INTERVALS = [1, 3, 7, 14, 30];

/*
 * 상태 드롭다운: 폴더별로 고를 수 있는 status 값.
 * auto: true 는 보통 작업·스킬이 바꾸는 값 (메뉴 아래쪽에 따로 보여 준다).
 * 값을 바꾸거나 더하려면 여기만 고친다.
 */
const STATUS_SETS = [
  {
    folder: "20-posts/",
    options: [
      { value: "draft", label: "초안, 검수 전" },
      { value: "approved", label: "검수 끝, velog에 올려도 됨" },
      { value: "uploaded", label: "velog에 비공개로 있음", auto: true },
      { value: "published", label: "공개됨", auto: true },
    ],
  },
  {
    folder: "10-concepts/",
    options: [
      { value: "draft", label: "답 노트, 복습 중" },
      { value: "blog", label: "블로그 초안 만들기" },
      { value: "unexplored", label: "씨앗", auto: true },
      { value: "reviewed", label: "말로 복습 통과", auto: true },
      { value: "drafted", label: "초안 만들어짐", auto: true },
      { value: "published", label: "공개됨", auto: true },
    ],
  },
  {
    folder: "40-demand/",
    options: [
      { value: "candidate", label: "후보" },
      { value: "testing", label: "실험 중" },
      { value: "building", label: "만드는 중" },
      { value: "killed", label: "접음" },
    ],
  },
];
const STATUS_VALUE_SELECTOR = '.metadata-property[data-property-key="status"] .metadata-property-value';

/* ---------- 순수 함수 (테스트 대상) ---------- */

/** 이 경로의 노트에서 고를 수 있는 상태값. 없으면 null */
function statusOptions(path) {
  const p = String(path).replace(/^life\//, "");
  const set = STATUS_SETS.find((x) => p.startsWith(x.folder));
  return set ? set.options : null;
}

function today() {
  return fmtDate(new Date());
}

function fmtDate(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return fmtDate(new Date(y, m - 1, d + days));
}

function normalize(s) {
  return String(s)
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s·.,/()\[\]\-_'"`:;!?~]/g, "");
}

function isCorrect(input, alternatives) {
  const n = normalize(input);
  if (!n) return false;
  return alternatives.some((a) => normalize(a) === n);
}

/** 카드 줄에서 일정 주석을 뗀 본문 (줄 식별 키) */
function cardKey(line) {
  return line.replace(SCHED_RE, "").trim();
}

function parseSchedule(line) {
  const m = line.match(SCHED_RE);
  if (!m) return null;
  return { due: m[1], interval: +m[2], reviews: +m[3], correct: +m[4] };
}

/** 카드 본문을 텍스트·빈칸 조각으로 나눈다 */
function splitCloze(text) {
  const body = text.replace(/^[-*+]\s+/, "");
  const parts = [];
  let last = 0;
  let m;
  CLOZE_RE.lastIndex = 0;
  while ((m = CLOZE_RE.exec(body)) !== null) {
    if (m.index > last) parts.push({ type: "text", value: body.slice(last, m.index) });
    const alts = m[1].split("|").map((s) => s.trim()).filter(Boolean);
    parts.push({ type: "blank", answer: alts[0], alternatives: alts });
    last = m.index + m[0].length;
  }
  if (last < body.length) parts.push({ type: "text", value: body.slice(last) });
  return parts;
}

/** 노트 본문에서 카드 목록을 뽑는다 */
function parseCards(content) {
  const lines = content.split("\n");
  const cards = [];
  let inSection = false;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    if (/^#{1,2}\s/.test(line)) {
      inSection = CARD_HEADING.test(line);
      continue;
    }
    if (!inSection) continue;
    const key = cardKey(line);
    if (!key || !/==[^=]+?==/.test(key)) continue;
    cards.push({ line: i, key, parts: splitCloze(key), schedule: parseSchedule(line) });
  }
  return cards;
}

function isDue(card, onDate) {
  return !card.schedule || card.schedule.due <= onDate;
}

/** 카드 줄의 일정을 바꾼 새 본문을 돌려준다. 카드를 못 찾으면 null */
function applyReview(content, key, ok, intervalDays, onDate) {
  const lines = content.split("\n");
  const cards = parseCards(content);
  const card = cards.find((c) => c.key === key);
  if (!card) return null;
  const prev = card.schedule || { reviews: 0, correct: 0 };
  const due = addDays(onDate, intervalDays);
  const sched = `<!--til:${due},${intervalDays},${prev.reviews + 1},${prev.correct + (ok ? 1 : 0)}-->`;
  const raw = lines[card.line].replace(SCHED_RE, "").replace(/\s+$/, "");
  lines[card.line] = `${raw} ${sched}`;
  return lines.join("\n");
}

/** 노트 속성으로 쓸 요약값 */
function summarize(content, onDate) {
  const cards = parseCards(content);
  let reviews = 0;
  let correct = 0;
  let next = null;
  for (const c of cards) {
    const s = c.schedule;
    if (s) {
      reviews += s.reviews;
      correct += s.correct;
    }
    const due = s ? s.due : onDate;
    if (!next || due < next) next = due;
  }
  return {
    cards: cards.length,
    review_count: reviews,
    accuracy: reviews ? Math.round((correct / reviews) * 100) : null,
    next_review: next,
  };
}

function suggestInterval(ok, prevInterval) {
  if (!ok) return 1;
  const target = Math.max(3, (prevInterval || 0) * 2);
  return INTERVALS.find((d) => d >= target) || 30;
}

/* ---------- 복습 화면 ---------- */

class ReviewModal extends Modal {
  constructor(plugin, queue, title) {
    super(plugin.app);
    this.plugin = plugin;
    this.queue = queue; // [{file, card}]
    this.title = title;
    this.idx = 0;
    this.done = 0;
    this.right = 0;
  }

  onOpen() {
    this.modalEl.addClass("til-review-modal");
    this.render();
  }

  onClose() {
    this.detachKeys();
    this.contentEl.empty();
    this.plugin.refreshStatus();
  }

  detachKeys() {
    if (this._keyHandler) document.removeEventListener("keydown", this._keyHandler, true);
    window.clearTimeout(this._keyTimer);
    this._keyHandler = null;
  }

  render() {
    this.detachKeys();
    const el = this.contentEl;
    el.empty();
    if (this.idx >= this.queue.length) {
      el.createEl("h3", { text: "복습 끝" });
      el.createEl("p", {
        text: this.done ? `${this.done}장 복습, ${this.right}장 맞힘.` : "복습할 카드가 없어요.",
      });
      const btn = el.createEl("button", { text: "닫기", cls: "mod-cta" });
      btn.onclick = () => this.close();
      return;
    }

    const { file, card } = this.queue[this.idx];
    const head = el.createDiv({ cls: "til-review-head" });
    head.createSpan({ text: `${this.title} · ${this.idx + 1}/${this.queue.length}` });
    const link = head.createEl("a", { text: file.basename, cls: "til-review-note" });
    link.onclick = () => {
      this.app.workspace.getLeaf(false).openFile(file);
      this.close();
    };

    const sentence = el.createDiv({ cls: "til-review-sentence" });
    const inputs = [];
    for (const part of card.parts) {
      if (part.type === "text") {
        renderInline(sentence, part.value);
      } else {
        const input = sentence.createEl("input", { type: "text", cls: "til-review-blank" });
        input.style.width = `${Math.max(4, Math.min(24, part.answer.length + 2))}em`;
        input.setAttr("autocomplete", "off");
        input.setAttr("spellcheck", "false");
        inputs.push({ input, part });
      }
    }

    const result = el.createDiv({ cls: "til-review-result" });
    const actions = el.createDiv({ cls: "til-review-actions" });
    const check = actions.createEl("button", { text: "확인 (Enter)", cls: "mod-cta" });
    const reveal = actions.createEl("button", { text: "모르겠음" });

    const grade = (giveUp) => {
      let ok = !giveUp;
      for (const { input, part } of inputs) {
        const good = !giveUp && isCorrect(input.value, part.alternatives);
        ok = ok && good;
        input.disabled = true;
        input.addClass(good ? "is-correct" : "is-wrong");
        if (!good) {
          const ans = createSpan({ cls: "til-review-answer", text: part.answer });
          input.insertAdjacentElement("afterend", ans);
        }
      }
      actions.empty();
      this.showIntervals(result, card, file, ok);
    };

    check.onclick = () => grade(false);
    reveal.onclick = () => grade(true);
    inputs.forEach(({ input }, i) => {
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        if (i < inputs.length - 1 && !e.shiftKey && !inputs[i + 1].input.value) {
          inputs[i + 1].input.focus();
        } else {
          grade(false);
        }
      });
    });
    if (inputs[0]) setTimeout(() => inputs[0].input.focus(), 0);
  }

  showIntervals(result, card, file, ok) {
    let correct = ok;
    result.empty();
    const verdict = result.createDiv({ cls: correct ? "til-review-ok" : "til-review-ng" });
    const setVerdict = () => {
      verdict.setText(correct ? "맞았어요" : "틀렸어요 — 빨간 칸 옆이 정답");
      verdict.className = correct ? "til-review-ok" : "til-review-ng";
    };
    setVerdict();
    if (!ok) {
      const fix = result.createEl("button", { text: "오타라서 맞은 걸로", cls: "til-review-fix" });
      fix.onclick = () => {
        correct = true;
        setVerdict();
        fix.remove();
        drawButtons();
      };
    }

    const prev = card.schedule ? card.schedule.interval : 0;
    result.createDiv({ cls: "til-review-ask", text: "다음 복습은 언제? 숫자키 1~5로 고르거나 Enter = 파란 버튼(추천)" });
    const row = result.createDiv({ cls: "til-review-intervals" });
    const t = today();

    let saving = false;
    const choose = async (days) => {
      if (saving) return;
      saving = true;
      this.detachKeys();
      await this.plugin.recordReview(file, card.key, correct, days);
      this.done += 1;
      if (correct) this.right += 1;
      this.idx += 1;
      this.render();
    };

    const drawButtons = () => {
      row.empty();
      const sug = suggestInterval(correct, prev);
      INTERVALS.forEach((d, i) => {
        const b = row.createEl("button", {
          text: `[${i + 1}] ${d}일 (${addDays(t, d).slice(5)})`,
          cls: d === sug ? "mod-cta" : "",
        });
        b.onclick = () => choose(d);
      });
      const custom = row.createEl("input", { type: "number", cls: "til-review-custom" });
      custom.placeholder = "직접(일)";
      custom.min = "1";
      custom.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const n = parseInt(custom.value, 10);
          if (n > 0) choose(n);
        }
        e.stopPropagation();
      });
      row.dataset.suggest = String(sug);
    };
    drawButtons();

    const keyHandler = (e) => {
      if (e.target && e.target.classList && e.target.classList.contains("til-review-custom")) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= INTERVALS.length) {
        e.preventDefault();
        choose(INTERVALS[n - 1]);
      } else if (e.key === "Enter") {
        e.preventDefault();
        choose(parseInt(row.dataset.suggest, 10));
      }
    };
    // 채점 직후 Enter가 바로 넘어가지 않도록 한 박자 늦게 건다
    this._keyHandler = keyHandler;
    this._keyTimer = window.setTimeout(() => {
      if (this._keyHandler === keyHandler) document.addEventListener("keydown", keyHandler, true);
    }, 150);
  }
}

/** `코드`만 살리고 나머지는 글자 그대로 */
function renderInline(parent, text) {
  const segs = text.split(/(`[^`]+`)/);
  for (const s of segs) {
    if (!s) continue;
    if (s.startsWith("`") && s.endsWith("`")) parent.createEl("code", { text: s.slice(1, -1) });
    else parent.appendText(s);
  }
}

/* ---------- 홈 화면·노트 안내: 순수 함수 (테스트 대상) ---------- */

const HOME_VIEW = "til-home";
const UPLOAD_PHRASE = "승인된 글 올려줘";
const TOKEN_WARN_DAYS = 23; // 복사한 velog 토큰은 짧으면 23일 뒤에 만료된다

function stripFrontmatter(content) {
  return content.replace(/^---\n[\s\S]*?\n---\n/, "");
}

/** 초안에서 아직 채우지 않은 것. 맨 위 "발행 전 확인" 인용은 올릴 때 빠지므로 세지 않는다 */
function draftTodos(content) {
  const body = stripFrontmatter(content)
    .split("\n")
    .filter((l) => !/^>\s*발행 전 확인/.test(l))
    .join("\n");
  const count = (re) => (body.match(re) || []).length;
  const write = count(/\[직접 작성\]/g);
  const version = count(/버전 확인 필요/g);
  const todos = [];
  if (write) {
    const lines = body.split("\n");
    let heading = "";
    for (const l of lines) {
      if (/^##\s/.test(l)) heading = l.replace(/^##\s+/, "");
      if (l.includes("[직접 작성]")) break;
    }
    todos.push(heading ? `"${heading}" 직접 쓰기` : "[직접 작성] 채우기");
    if (write > 1) todos[0] += ` 외 ${write - 1}곳`;
  }
  if (version) todos.push(`예제 버전 확인 ${version}곳`);
  if (!/```mermaid|!\[/.test(body)) todos.push("도표 넣기");
  return { todos, size: write + version };
}

/** 2026-12-28 → 2026-W53 (ISO 주차) */
function isoWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const start = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - start) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function mondayOf(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const day = new Date(y, m - 1, d).getDay() || 7;
  return addDays(dateStr, 1 - day);
}

/** 퀘스트 파일에서 첫 소제목 앞의 체크박스만 뽑는다 */
function questItems(content) {
  const out = [];
  for (const line of stripFrontmatter(content).split("\n")) {
    if (/^##\s/.test(line)) break;
    const m = line.match(/^- \[( |x|X)\] (.+)$/);
    if (m) out.push({ line, done: m[1] !== " ", text: m[2] });
  }
  return out;
}

function questionMemo(question, situation, date) {
  return `---\ncaptured_at: ${date}\nsource: question\n---\n\n질문: ${question}\n상황 한 줄: ${situation || ""}\n`;
}

function questionFileName(question, date) {
  const name = question
    .normalize("NFC")
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30)
    .trim()
    .replace(/\.+$/, "");
  return `${date}-${name || "질문"}`;
}

/** 지금 할 일 하나를 고른다 */
function pickNext(d) {
  if (d.tokenDaysLeft !== null && d.tokenDaysLeft <= 3) return { kind: "token" };
  if (d.posts.uploaded.length) return { kind: "uploaded", post: d.posts.uploaded[0] };
  if (d.posts.approved.length) return { kind: "approved", count: d.posts.approved.length };
  if (d.posts.draft.length) {
    const post = d.posts.draft[0];
    return { kind: post.todos.length ? "write" : "check", post };
  }
  if (d.due) return { kind: "review" };
  return { kind: "ask" };
}

function isVelogUrl(v) {
  return typeof v === "string" && v.startsWith("https://velog.io/");
}

function daysBetween(from, to) {
  const f = (s) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((f(to) - f(from)) / 86400000);
}

/* ---------- 자동 포착: 이 PC의 Claude Code 대화를 하루 한 번 훑는다 ---------- */

const SCAN_KEY = "til-auto-scan"; // PC마다 따로 켜고 끄므로 동기화되는 data.json 이 아니라 localStorage 에 둔다
const SCAN_RETRY_MS = 60 * 60 * 1000;
const SCAN_MAX_TRIES = 3;
const SCAN_TIMEOUT_MS = 30 * 60 * 1000;

/** 가장 최근 스캔 시각: 평일 17:20, 주말 13:20 (저녁 답변 작업 전에 GitHub 에 올라갈 시간을 둔다) */
function lastScanSlot(now) {
  for (let back = 0; ; back++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    d.setHours(weekend ? 13 : 17, 20, 0, 0);
    if (d <= now) return d.getTime();
  }
}

function scanDue(st, now) {
  if (!st.on) return false;
  const slot = lastScanSlot(now);
  if (st.doneAt && st.doneAt >= slot) return false;
  if (!st.tryAt || st.tryAt < slot) return true;
  return (st.tries || 0) < SCAN_MAX_TRIES && now.getTime() - st.tryAt >= SCAN_RETRY_MS;
}

function githubRepo(gitConfig) {
  const m = gitConfig.match(/\[remote "origin"\][^[]*?url\s*=\s*\S*github\.com[:/]([^/\s]+\/[^/\s]+)/);
  return m ? m[1].replace(/\.git$/, "") : null;
}

function scanSummary(code, out) {
  const n = out.match(/후보 (\d+)개 기록/);
  if (code === 0 && n) return { ok: true, msg: `후보 ${n[1]}개` };
  if (/ENOENT|not found|not recognized|내부 또는 외부 명령/i.test(out)) {
    return { ok: false, msg: "node 나 claude 명령을 찾지 못했어요. 볼트 폴더에서 node .tools/check-pc.mjs 로 점검하세요" };
  }
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const line = lines.filter((l) => /실패 \(/.test(l)).pop() || lines.pop() || `종료 코드 ${code}`;
  return { ok: false, msg: line.slice(0, 160) };
}

/* ---------- 홈 화면 ---------- */

class HomeView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.seq = 0;
    this.question = "";
    this.situation = "";
  }

  getViewType() {
    return HOME_VIEW;
  }

  getDisplayText() {
    return "홈";
  }

  getIcon() {
    return "home";
  }

  async onOpen() {
    this.contentEl.addClass("til-home");
    await this.refresh(true);
  }

  isTyping() {
    const a = this.contentEl.ownerDocument.activeElement;
    return !!a && this.contentEl.contains(a) && a.matches("input[type=text]");
  }

  async refresh(force) {
    if (!force && this.isTyping()) return; // 질문을 쓰는 중에는 화면을 다시 그리지 않는다
    const seq = ++this.seq;
    const data = await this.plugin.homeData();
    if (seq !== this.seq) return;
    this.draw(data);
  }

  draw(d) {
    const root = this.contentEl;
    const top = root.scrollTop;
    root.empty();
    const page = root.createDiv({ cls: "til-home-page" });
    this.drawNext(page, d);
    const grid = page.createDiv({ cls: "til-home-grid" });
    const left = grid.createDiv();
    const right = grid.createDiv();
    this.drawPosts(left, d);
    this.drawAsk(right, d);
    this.drawScan(right);
    this.drawReview(right, d);
    this.drawWeek(right, d);
    this.drawFoot(page);
    root.scrollTop = top;
  }

  section(parent, title, note) {
    const s = parent.createDiv({ cls: "til-home-section" });
    const h = s.createDiv({ cls: "til-home-title" });
    h.createEl("h4", { text: title });
    if (note) h.createSpan({ text: note });
    return s;
  }

  button(parent, text, onClick, primary) {
    const b = parent.createEl("button", { text, cls: primary ? "mod-cta" : "" });
    b.onclick = onClick;
    return b;
  }

  drawNext(parent, d) {
    const n = pickNext(d);
    const box = parent.createDiv({ cls: "til-home-next" });
    box.createDiv({ cls: "til-home-kicker", text: "지금 할 일" });
    const title = box.createEl("h2");
    const sub = box.createDiv({ cls: "til-home-sub" });
    const act = box.createDiv({ cls: "til-home-actions" });
    const p = this.plugin;
    if (n.kind === "token") {
      title.setText("velog 토큰 바꾸기");
      sub.setText("곧 만료돼서 글을 올릴 수 없게 돼요. Claude Code의 /plugin → Velog → Configure options에서 바꿔요.");
      this.button(act, "오늘 바꿨어요", () => p.markTokenRenewed(), true);
    } else if (n.kind === "uploaded") {
      title.setText("velog에서 확인하고 공개하기");
      sub.setText(n.post.title);
      if (n.post.url) this.button(act, "velog에서 열기", () => window.open(n.post.url), true);
      this.button(act, "\"공개했어\" 복사", () => p.copy("공개했어"));
    } else if (n.kind === "approved") {
      title.setText(`검수 끝난 글 ${n.count}편 올리기`);
      sub.setText(`맥북 Claude Code에서 "${UPLOAD_PHRASE}"라고 하면 비공개로 올라가요.`);
      this.button(act, "문구 복사", () => p.copy(UPLOAD_PHRASE), true);
    } else if (n.kind === "write") {
      title.setText(n.post.todos[0]);
      sub.setText(n.post.title);
      this.button(act, "이어서 쓰기", () => p.openAtTodo(n.post.file), true);
    } else if (n.kind === "check") {
      title.setText("초안 읽고 검수하기");
      sub.setText(n.post.title);
      this.button(act, "글 열기", () => p.openFile(n.post.file), true);
    } else if (n.kind === "review") {
      title.setText("빈칸 복습 5장");
      sub.setText("짧게 5장만 풀어요.");
      this.button(act, "시작", () => p.reviewDue(5), true);
    } else {
      title.setText("오늘 헷갈렸던 것 하나 적기");
      sub.setText("한 줄이면 돼요. 저녁에 답이 붙어요.");
      this.button(act, "질문 쓰기", () => this.focusAsk(), true);
    }
  }

  drawPosts(parent, d) {
    const total = d.posts.draft.length + d.posts.approved.length + d.posts.uploaded.length;
    const s = this.section(parent, "블로그 글", total ? `${total}편 진행 중` : "");
    const group = (name, list, empty) => {
      s.createDiv({ cls: "til-home-group", text: `${name} ${list.length}` });
      if (!list.length) {
        s.createDiv({ cls: "til-home-empty", text: empty });
        return;
      }
      for (const post of list) {
        const row = s.createEl("button", { cls: "til-home-row" });
        row.createDiv({ cls: "til-home-row-title", text: post.title });
        row.createDiv({ cls: "til-home-row-note", text: post.note });
        row.onclick = () => this.plugin.openFile(post.file);
      }
    };
    group("검수할 초안", d.posts.draft, "없어요. 개념 노트의 status를 blog로 바꾸면 저녁에 초안이 생겨요.");
    group("올릴 글", d.posts.approved, "초안의 status를 approved로 바꾸면 여기로 와요.");
    group("공개할 글", d.posts.uploaded, "velog에 비공개로 올라간 글이 여기 보여요.");
    if (d.blogWaiting) {
      s.createDiv({ cls: "til-home-empty", text: `다음 저녁 작업이 초안을 쓸 노트 ${d.blogWaiting}개` });
    }
    if (d.replaced) {
      s.createDiv({ cls: "til-home-empty", text: `새 버전으로 대체된 초안 ${d.replaced}편은 숨겼어요` });
    }
  }

  drawAsk(parent, d) {
    const s = this.section(parent, "빠른 질문", d.inbox ? `답변 대기 ${d.inbox}개` : "");
    const q = s.createEl("input", { type: "text", cls: "til-home-input til-home-question" });
    q.placeholder = "헷갈렸던 것 한 줄";
    q.value = this.question;
    q.oninput = () => (this.question = q.value);
    const c = s.createEl("input", { type: "text", cls: "til-home-input" });
    c.placeholder = "어떤 상황이었는지 (선택)";
    c.value = this.situation;
    c.oninput = () => (this.situation = c.value);
    const save = async () => {
      const text = this.question.trim();
      if (!text) {
        q.focus();
        return;
      }
      if (this.saving) return;
      this.saving = true;
      try {
        await this.plugin.saveQuestion(text, this.situation.trim());
        this.question = "";
        this.situation = "";
        await this.refresh(true);
      } catch (e) {
        new Notice(`저장하지 못했어요: ${e.message}`);
      } finally {
        this.saving = false;
      }
    };
    for (const el of [q, c]) {
      el.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        e.preventDefault();
        save();
      });
    }
    this.button(s.createDiv({ cls: "til-home-actions" }), "저장", save);
    this.askEl = q;
  }

  focusAsk(text) {
    if (text) {
      this.question = text;
      this.askEl.value = text;
    }
    this.askEl.focus();
  }

  drawScan(parent) {
    const p = this.plugin;
    if (!obsidian.Platform.isDesktopApp) return;
    const st = p.scanState();
    const s = this.section(parent, "자동 포착", st.on ? "이 PC에서 켜짐" : "꺼짐");
    const say = (text) => s.createDiv({ cls: "til-home-empty", text });
    const act = s.createDiv({ cls: "til-home-actions" });
    if (p.scanning) say("Claude Code 대화를 읽고 있어요. 몇 분 걸릴 수 있어요.");
    else if (!st.on) {
      say("이 PC의 Claude Code 대화에서 헷갈렸던 개념을 하루 한 번 뽑아 저녁 질문으로 보내요.");
      this.button(act, "이 PC에서 켜기", () => p.setScan(true));
    } else {
      if (st.msg) {
        const at = st.tryAt ? obsidian.moment(st.tryAt).format("M월 D일 HH:mm") : "";
        say(`${at} · ${st.msg}`);
      }
      say("평일 17:20, 주말 13:20 이후 Obsidian이 켜져 있을 때 돌아요.");
      this.button(act, "지금 실행", () => p.runScan());
      this.button(act, "끄기", () => p.setScan(false));
    }
    s.append(act); // 버튼은 설명 아래에 둔다
  }

  drawReview(parent, d) {
    const s = this.section(parent, "빈칸 복습", d.due ? `${d.due}장 밀림` : "");
    if (!d.due) {
      s.createDiv({ cls: "til-home-empty", text: "오늘 할 카드를 다 풀었어요." });
      return;
    }
    const act = s.createDiv({ cls: "til-home-actions" });
    this.button(act, "5장만 풀기", () => this.plugin.reviewDue(5));
    if (d.due > 5) this.button(act, "전부 풀기", () => this.plugin.reviewDue());
  }

  drawWeek(parent, d) {
    const s = this.section(parent, "이번 주", d.week);
    if (d.quest) {
      for (const item of d.quest.items) {
        const label = s.createEl("label", { cls: "til-home-check" });
        const box = label.createEl("input", { type: "checkbox" });
        box.checked = item.done;
        box.onchange = () => this.plugin.toggleQuest(d.quest.file, item.line);
        label.createSpan({ text: item.text.replace(/\*\*/g, "") });
      }
      const link = s.createEl("a", { cls: "til-home-link", text: "퀘스트와 글 후보 보기" });
      link.onclick = () => this.plugin.openFile(d.quest.file);
    } else {
      s.createDiv({ cls: "til-home-empty", text: "이번 주 퀘스트 파일이 아직 없어요." });
    }
    s.createDiv({
      cls: "til-home-facts",
      text: `질문 ${d.activity.asked} · 복습한 노트 ${d.activity.reviewed} · 발행 ${d.activity.published}`,
    });
    if (d.tokenDaysLeft !== null) {
      const row = s.createDiv({ cls: "til-home-facts" });
      row.createSpan({
        text:
          d.tokenDaysLeft > 0
            ? `velog 토큰 교체까지 ${d.tokenDaysLeft}일 (${d.tokenDue})`
            : "velog 토큰을 바꿀 때가 됐어요",
      });
      if (d.tokenDaysLeft <= 7) {
        const a = row.createEl("a", { text: "바꿨어요" });
        a.onclick = () => this.plugin.markTokenRenewed();
      }
    }
  }

  drawFoot(parent) {
    const f = parent.createDiv({ cls: "til-home-foot" });
    const link = (text, path) => {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) return;
      f.createEl("a", { text }).onclick = () => this.plugin.openFile(file);
    };
    link("전체 현황", "dashboards/TIL 현황.base");
    link("개념 목록", "index.md");
    link("운영 가이드", "docs/볼트 폴더 운영 가이드.md");
    const label = f.createEl("label");
    const box = label.createEl("input", { type: "checkbox" });
    box.checked = this.plugin.settings.homeOnStart;
    box.onchange = () => this.plugin.saveSettings({ homeOnStart: box.checked });
    label.createSpan({ text: "켤 때 홈 열기" });
  }
}

/* ---------- 플러그인 ---------- */

class TilReviewPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({ homeOnStart: true, velogTokenAt: null }, await this.loadData());
    this.registerView(HOME_VIEW, (leaf) => new HomeView(leaf, this));
    this.addRibbonIcon("home", "TIL 홈", () => this.openHome());
    this.addCommand({ id: "open-home", name: "홈 열기", callback: () => this.openHome() });
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("mod-clickable");
    this.statusEl.onclick = () => this.reviewDue();

    this.addRibbonIcon("brain", "TIL 빈칸 복습 (오늘 할 카드)", () => this.reviewDue());

    this.addCommand({ id: "review-due", name: "오늘 복습할 카드 풀기", callback: () => this.reviewDue() });
    this.addCommand({
      id: "review-current",
      name: "지금 노트의 카드 전부 풀기",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!this.isConcept(f)) return false;
        if (!checking) this.reviewFile(f);
        return true;
      },
    });
    this.addCommand({
      id: "mark-blog",
      name: "이 노트를 블로그 초안 대상으로 (status: blog)",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!this.isConcept(f)) return false;
        if (!checking) this.markBlog(f);
        return true;
      },
    });

    this.addCommand({
      id: "change-status",
      name: "이 노트의 상태 바꾸기 (status)",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!this.hasStatus(f)) return false;
        if (!checking) this.openStatusMenu(f, { x: window.innerWidth / 2 - 120, y: window.innerHeight / 4 });
        return true;
      },
    });
    // 속성 창의 status 값을 누르면 글자 입력 대신 목록을 연다
    this.watchStatusClicks(document);
    this.registerEvent(this.app.workspace.on("window-open", (_w, win) => this.watchStatusClicks(win.document)));

    this.app.workspace.onLayoutReady(() => {
      this.refreshStatus();
      this.updateBanners();
      if (this.settings.homeOnStart) this.openHome();
      // 시작할 때 쏟아지는 create 이벤트를 피하려고 화면이 준비된 뒤에 건다
      for (const ev of ["create", "modify", "delete", "rename"]) {
        this.registerEvent(this.app.vault.on(ev, () => this.scheduleHome()));
      }
      this.registerEvent(this.app.metadataCache.on("changed", () => this.scheduleHome()));
      this.registerEvent(this.app.workspace.on("file-open", () => this.updateBanners()));
      this.registerEvent(this.app.workspace.on("layout-change", () => this.updateBanners()));
    });
    this.registerEvent(this.app.vault.on("modify", (f) => this.isConcept(f) && this.scheduleRefresh()));
    this.registerInterval(window.setInterval(() => this.refreshStatus(), 30 * 60 * 1000));
    if (obsidian.Platform.isDesktopApp) {
      this.addCommand({ id: "scan-now", name: "자동 포착 지금 실행", callback: () => this.runScan() });
      this.registerInterval(window.setInterval(() => scanDue(this.scanState(), new Date()) && this.runScan(), 60 * 1000));
    }
  }

  onunload() {
    document.querySelectorAll(".til-banner").forEach((el) => el.remove());
    document.querySelectorAll(".til-has-banner").forEach((el) => el.classList.remove("til-has-banner"));
  }

  isConcept(f) {
    return f instanceof TFile && f.extension === "md" && f.path.startsWith(CONCEPT_FOLDER);
  }

  conceptFiles() {
    return this.app.vault.getMarkdownFiles().filter((f) => this.isConcept(f));
  }

  scheduleRefresh() {
    window.clearTimeout(this._t);
    this._t = window.setTimeout(() => this.refreshStatus(), 2000);
  }

  async collect(onlyDue) {
    const t = today();
    const queue = [];
    for (const file of this.conceptFiles()) {
      const content = await this.app.vault.cachedRead(file);
      for (const card of parseCards(content)) {
        if (!onlyDue || isDue(card, t)) queue.push({ file, card });
      }
    }
    // 밀린 카드(오래된 날짜) 먼저, 새 카드는 뒤로
    queue.sort((a, b) => {
      const da = a.card.schedule ? a.card.schedule.due : "9999";
      const db = b.card.schedule ? b.card.schedule.due : "9999";
      return da < db ? -1 : da > db ? 1 : 0;
    });
    return queue;
  }

  async refreshStatus() {
    const due = await this.collect(true);
    this.statusEl.setText(due.length ? `복습 ${due.length}장` : "복습 0장");
  }

  async reviewDue(limit) {
    const all = await this.collect(true);
    const queue = limit ? all.slice(0, limit) : all;
    if (!queue.length) {
      new Notice("오늘 복습할 카드가 없어요.");
      return;
    }
    new ReviewModal(this, queue, "오늘 복습").open();
  }

  async reviewFile(file) {
    const content = await this.app.vault.cachedRead(file);
    const queue = parseCards(content).map((card) => ({ file, card }));
    if (!queue.length) {
      new Notice("이 노트에는 ==빈칸== 카드가 없어요.");
      return;
    }
    new ReviewModal(this, queue, file.basename).open();
  }

  async recordReview(file, key, ok, days) {
    const t = today();
    let written = false;
    let summary = null;
    await this.app.vault.process(file, (data) => {
      const next = applyReview(data, key, ok, days, t);
      if (next === null) return data;
      written = true;
      summary = summarize(next, t);
      return next;
    });
    if (!written) {
      new Notice(`카드를 찾지 못해 기록하지 못했어요: ${file.basename}`);
      return;
    }
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.review_count = summary.review_count;
      fm.accuracy = summary.accuracy;
      fm.last_reviewed = t;
      fm.next_review = summary.next_review;
    });
  }

  hasStatus(f) {
    return f instanceof TFile && f.extension === "md" && !!statusOptions(f.path);
  }

  watchStatusClicks(doc) {
    const handle = (e, open) => {
      if (e.button !== 0) return;
      const el = e.target && e.target.closest ? e.target.closest(STATUS_VALUE_SELECTOR) : null;
      if (!el) return;
      const file = this.fileForElement(el);
      if (!this.hasStatus(file)) return; // 다른 폴더의 노트는 원래대로 글자 입력
      e.preventDefault();
      e.stopPropagation();
      if (!open) return;
      const box = el.getBoundingClientRect();
      this.openStatusMenu(file, { x: box.left, y: box.bottom }, doc);
    };
    this.registerDomEvent(doc, "mousedown", (e) => handle(e, false), { capture: true });
    this.registerDomEvent(doc, "click", (e) => handle(e, true), { capture: true });
  }

  /** 누른 속성 칸이 들어 있는 창의 노트 (화면을 나눠 쓸 때 다른 노트를 고치지 않도록) */
  fileForElement(el) {
    let file = null;
    this.app.workspace.iterateAllLeaves((leaf) => {
      const v = leaf.view;
      if (v && v.containerEl && v.containerEl.contains(el) && v.file) file = v.file;
    });
    return file || this.app.workspace.getActiveFile();
  }

  openStatusMenu(file, pos, doc) {
    const options = statusOptions(file.path);
    const fm = (this.app.metadataCache.getFileCache(file) || {}).frontmatter || {};
    const current = fm.status;
    const menu = new Menu();
    const add = (o) =>
      menu.addItem((item) =>
        item
          .setTitle(`${o.value} · ${o.label}`)
          .setChecked(o.value === current)
          .onClick(() => this.setStatus(file, o.value, current))
      );
    options.filter((o) => !o.auto).forEach(add);
    const auto = options.filter((o) => o.auto);
    if (auto.length) {
      menu.addSeparator();
      menu.addItem((item) => item.setTitle("아래는 보통 자동으로 바뀌는 값").setDisabled(true));
      auto.forEach(add);
    }
    menu.showAtPosition(pos, doc);
  }

  async setStatus(file, value, current) {
    if (value === current) return;
    if (value === "blog") {
      await this.markBlog(file);
      return;
    }
    await this.app.fileManager.processFrontMatter(file, (f) => {
      f.status = value;
    });
    new Notice(`status: ${value}`);
  }

  /* ----- 자동 포착 ----- */

  scanState() {
    try {
      return JSON.parse(window.localStorage.getItem(SCAN_KEY)) || {};
    } catch {
      return {};
    }
  }

  saveScan(patch) {
    window.localStorage.setItem(SCAN_KEY, JSON.stringify(Object.assign(this.scanState(), patch)));
    this.refreshHome();
  }

  setScan(on) {
    this.saveScan({ on, tries: 0, msg: "" });
    if (on) this.runScan();
  }

  /** 대화에서 뽑은 내용이 GitHub 에 올라가므로, 비공개로 확인될 때만 돌린다 */
  async scanBlockedReason() {
    let repo = null;
    try {
      repo = githubRepo(await this.app.vault.adapter.read(".git/config"));
    } catch {
      /* 아래에서 알린다 */
    }
    if (!repo) return "GitHub 저장소를 찾지 못해 멈췄어요";
    let status = 0;
    try {
      status = (await obsidian.requestUrl({ url: `https://github.com/${repo}`, throw: false })).status;
    } catch {
      /* 인터넷 연결 없음 */
    }
    if (status === 404) return null; // 로그인 없이 안 보이면 비공개
    if (status === 200) return "GitHub 저장소가 공개 상태라 멈췄어요. Settings → Danger Zone에서 Private으로 바꾸면 돌아요";
    return "저장소가 비공개인지 확인하지 못해 멈췄어요";
  }

  async runScan() {
    if (this.scanning) return;
    this.scanning = true;
    const before = this.scanState();
    const slot = lastScanSlot(new Date());
    this.saveScan({ tryAt: Date.now(), tries: before.tryAt >= slot ? (before.tries || 0) + 1 : 1 });
    let r;
    try {
      const blocked = await this.scanBlockedReason();
      r = blocked ? { ok: false, msg: blocked } : await this.spawnScan();
    } catch (e) {
      r = { ok: false, msg: String(e.message || e).slice(0, 160) };
    }
    this.scanning = false;
    this.saveScan(r.ok ? { msg: r.msg, doneAt: Date.now() } : { msg: r.msg });
    if (!r.ok) new Notice(`자동 포착: ${r.msg}`);
  }

  spawnScan() {
    const { spawn } = require("child_process");
    const script = "scripts/til-auto/til-scan.mjs";
    const opt = { cwd: this.app.vault.adapter.getBasePath(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] };
    // 맥에서 앱은 터미널의 PATH 를 모르므로 로그인 셸을 거친다
    const child = obsidian.Platform.isWin
      ? spawn("node", [script], opt)
      : spawn(process.env.SHELL || "/bin/zsh", ["-lic", `node ${script}`], opt);
    return new Promise((resolve) => {
      let out = "";
      const timer = window.setTimeout(() => {
        out += "\n30분이 넘어 멈췄어요";
        child.kill();
      }, SCAN_TIMEOUT_MS);
      for (const s of [child.stdout, child.stderr]) {
        s.setEncoding("utf8");
        s.on("data", (t) => (out = (out + t).slice(-20000)));
      }
      const end = (code, extra) => {
        window.clearTimeout(timer);
        resolve(scanSummary(code, out + (extra || "")));
      };
      child.on("error", (e) => end(-1, `\n${e.message}`));
      child.on("close", (code) => end(code));
    });
  }

  /* ----- 홈 화면 ----- */

  async saveSettings(patch) {
    // 다른 기기에서 바뀐 값을 덮어쓰지 않도록 파일을 다시 읽고 고친다
    this.settings = Object.assign({}, this.settings, await this.loadData(), patch);
    await this.saveData(this.settings);
  }

  async markTokenRenewed() {
    await this.saveSettings({ velogTokenAt: today() });
    new Notice("오늘 바꾼 것으로 적어 뒀어요.");
    this.refreshHome(true);
  }

  async copy(text) {
    await navigator.clipboard.writeText(text);
    new Notice(`복사했어요: ${text}`);
  }

  frontmatter(file) {
    return (this.app.metadataCache.getFileCache(file) || {}).frontmatter || {};
  }

  async openFile(file) {
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    return leaf;
  }

  /** 초안을 열고 [직접 작성] 자리로 간다 */
  async openAtTodo(file) {
    const leaf = await this.openFile(file);
    const content = await this.app.vault.cachedRead(file);
    const line = content.split("\n").findIndex((l) => l.includes("[직접 작성]") && !/^>\s*발행 전 확인/.test(l));
    if (line >= 0) leaf.view.setEphemeralState({ line });
  }

  async openHome() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(HOME_VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: HOME_VIEW, active: true });
    }
    await ws.revealLeaf(leaf);
    ws.setActiveLeaf(leaf, { focus: true });
    return leaf.view;
  }

  refreshHome(force) {
    for (const leaf of this.app.workspace.getLeavesOfType(HOME_VIEW)) {
      if (leaf.view instanceof HomeView) leaf.view.refresh(force);
    }
  }

  scheduleHome() {
    window.clearTimeout(this._h);
    this._h = window.setTimeout(() => {
      this.refreshHome();
      this.updateBanners();
    }, 800);
  }

  async homeData() {
    const t = today();
    const monday = mondayOf(t);
    const md = this.app.vault.getMarkdownFiles();
    const posts = { draft: [], approved: [], uploaded: [] };
    let replaced = 0;
    for (const file of md.filter((f) => f.path.startsWith("20-posts/"))) {
      const fm = this.frontmatter(file);
      if (!posts[fm.status]) continue;
      if (fm.superseded_by) {
        replaced += 1;
        continue;
      }
      const { todos, size } = draftTodos(await this.app.vault.cachedRead(file));
      const url = isVelogUrl(fm.velog_url) ? fm.velog_url : null;
      const note =
        fm.status === "draft"
          ? todos.join(" · ") || "다 채웠어요. 읽고 검수하면 돼요"
          : fm.status === "approved"
            ? `Claude Code에서 "${UPLOAD_PHRASE}"`
            : "velog에서 확인하고 공개";
      posts[fm.status].push({ file, title: String(fm.title || file.basename), todos, size, note, url, created: String(fm.created_at || "") });
    }
    // 남은 일이 적은 글, 그다음 최근 글 먼저
    posts.draft.sort(
      (a, b) => a.size - b.size || b.created.localeCompare(a.created) || a.file.path.localeCompare(b.file.path)
    );
    const concepts = this.conceptFiles().map((f) => this.frontmatter(f));
    const thisWeek = (v) => !!v && String(v) >= monday && String(v) <= t;
    const inbox = md.filter((f) => f.path.startsWith("00-inbox/"));
    const activity = {
      asked:
        concepts.filter((c) => thisWeek(c.captured_at) && c.note_type !== "seed").length +
        inbox.filter((f) => thisWeek(this.frontmatter(f).captured_at)).length,
      reviewed: concepts.filter((c) => thisWeek(c.last_reviewed)).length,
      published: md.filter((f) => f.path.startsWith("20-posts/published/") && thisWeek(this.frontmatter(f).published_at)).length,
    };
    const week = isoWeek(t);
    const questFile = this.app.vault.getAbstractFileByPath(`90-daily/${week}-quest.md`);
    const quest =
      questFile instanceof TFile
        ? { file: questFile, items: questItems(await this.app.vault.cachedRead(questFile)) }
        : null;
    const at = this.settings.velogTokenAt;
    const tokenDue = at ? addDays(at, TOKEN_WARN_DAYS) : null;
    return {
      posts,
      replaced,
      blogWaiting: concepts.filter((c) => c.status === "blog").length,
      due: (await this.collect(true)).length,
      inbox: inbox.length,
      activity,
      week,
      quest,
      tokenDue,
      tokenDaysLeft: tokenDue ? daysBetween(t, tokenDue) : null,
    };
  }

  async saveQuestion(question, situation) {
    const t = today();
    const base = `00-inbox/${questionFileName(question, t)}`;
    let path = `${base}.md`;
    for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) path = `${base}-${i}.md`;
    await this.app.vault.create(path, questionMemo(question, situation, t));
    new Notice("inbox에 넣었어요. 다음 저녁 작업에서 답이 붙어요.");
  }

  async toggleQuest(file, line) {
    const flipped = line.startsWith("- [ ]") ? line.replace("- [ ]", "- [x]") : line.replace(/^- \[[xX]\]/, "- [ ]");
    await this.app.vault.process(file, (data) => {
      const lines = data.split("\n");
      const i = lines.indexOf(line);
      if (i < 0) return data;
      lines[i] = flipped;
      return lines.join("\n");
    });
  }

  /* ----- 노트 위 안내 한 줄 ----- */

  updateBanners() {
    this.app.workspace.getLeavesOfType("markdown").forEach((leaf) => this.updateBanner(leaf.view));
  }

  async updateBanner(view) {
    if (!view || !view.contentEl || !view.file) return;
    const file = view.file;
    const info = await this.bannerFor(file);
    if (view.file !== file) return; // 그 사이 다른 노트로 바뀜
    view.contentEl.querySelectorAll(":scope > .til-banner").forEach((el) => el.remove());
    view.contentEl.toggleClass("til-has-banner", !!info);
    if (!info) return;
    const bar = createDiv({ cls: "til-banner" });
    bar.createSpan({ text: info.text });
    for (const a of info.actions || []) {
      bar.createEl("button", { text: a.text }).onclick = a.run;
    }
    view.contentEl.prepend(bar);
  }

  async bannerFor(file) {
    const fm = this.frontmatter(file);
    if (file.path.startsWith("20-posts/")) {
      if (fm.superseded_by) return { text: "새 버전으로 대체된 초안이에요. 홈에는 보이지 않아요." };
      const url = isVelogUrl(fm.velog_url) ? fm.velog_url : null;
      const open = url ? [{ text: "velog에서 열기", run: () => window.open(url) }] : [];
      if (fm.status === "draft") {
        const { todos } = draftTodos(await this.app.vault.cachedRead(file));
        if (todos.length) return { text: `남은 일: ${todos.join(" · ")}` };
        return {
          text: "빈 곳이 없어요. 읽어 보고 괜찮으면 검수를 끝내세요.",
          actions: [{ text: "검수 끝 (approved)", run: () => this.setStatus(file, "approved", fm.status) }],
        };
      }
      if (fm.status === "approved") {
        return {
          text: `맥북 Claude Code에서 "${UPLOAD_PHRASE}"라고 하면 비공개로 올라가요.`,
          actions: [{ text: "문구 복사", run: () => this.copy(UPLOAD_PHRASE) }],
        };
      }
      if (fm.status === "uploaded") {
        return {
          text: "velog에 비공개로 있어요. 확인하고 공개한 뒤 Claude Code에 \"공개했어\"라고 하세요.",
          actions: [...open, { text: "\"공개했어\" 복사", run: () => this.copy("공개했어") }],
        };
      }
      if (fm.status === "published") {
        const reel = `이 글로 릴스 만들어줘: ${file.path}`;
        return { text: "공개된 글이에요.", actions: [...open, { text: "릴스 요청 복사", run: () => this.copy(reel) }] };
      }
      return null;
    }
    if (!this.isConcept(file)) return null;
    if (fm.status === "unexplored") {
      return {
        text: "아직 질문하지 않은 개념이에요. 궁금한 걸 적으면 저녁에 답이 붙어요.",
        actions: [{ text: "질문하기", run: async () => (await this.openHome()).focusAsk(`${file.basename}: `) }],
      };
    }
    if (fm.status === "blog") return { text: "다음 저녁 작업에서 블로그 초안이 만들어져요." };
    const actions = [];
    const t = today();
    const cards = parseCards(await this.app.vault.cachedRead(file));
    const due = cards.filter((c) => isDue(c, t)).length;
    if (due) actions.push({ text: `복습 ${due}장`, run: () => this.reviewFile(file) });
    if (fm.status === "draft" || fm.status === "reviewed") {
      actions.push({ text: "글로 쓰기 (blog)", run: () => this.markBlog(file) });
      return { text: due ? "복습할 카드가 있어요." : "오늘 복습할 카드는 없어요.", actions };
    }
    if (fm.status === "drafted") {
      const post = fm.draft_path && this.app.vault.getAbstractFileByPath(String(fm.draft_path));
      if (post instanceof TFile) actions.push({ text: "초안 열기", run: () => this.openFile(post) });
      return { text: "이 노트로 쓴 초안이 있어요.", actions };
    }
    return null;
  }

  async markBlog(file) {
    const fm = (this.app.metadataCache.getFileCache(file) || {}).frontmatter || {};
    if (fm.sensitivity === "internal") {
      new Notice("sensitivity: internal 노트는 블로그 초안 대상으로 바꿀 수 없어요.");
      return;
    }
    await this.app.fileManager.processFrontMatter(file, (f) => {
      f.status = "blog";
      f.blog_requested_at = today();
    });
    new Notice("status: blog — 다음 저녁 작업(평일 18:07·주말 14:07)에서 초안이 만들어져요.");
  }
}

module.exports = TilReviewPlugin;
module.exports.default = TilReviewPlugin;
module.exports._pure = {
  normalize,
  isCorrect,
  splitCloze,
  parseCards,
  parseSchedule,
  applyReview,
  summarize,
  suggestInterval,
  addDays,
  isDue,
  statusOptions,
  lastScanSlot,
  scanDue,
  githubRepo,
  scanSummary,
  draftTodos,
  isoWeek,
  mondayOf,
  questItems,
  questionMemo,
  questionFileName,
  pickNext,
  daysBetween,
};
