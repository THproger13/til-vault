#!/usr/bin/env node
// til-scan.mjs — 이 PC의 세션 기록을 훑어 "헷갈린 것 / 몰랐던 것" 후보를 만든다
//
//   node til-scan.mjs --list  --days 30      대상 세션과 예상 호출 수만 보기 (LLM 호출 없음)
//   node til-scan.mjs --trial --days 30      시험: .til-auto/_trial/ 에만 결과를 씀 (inbox·노트 그대로)
//   node til-scan.mjs                        실제: 지난 실행 이후 새 대화만 읽어 .til-auto/ 에 후보를 씀
//
//   --since YYYY-MM-DD --until YYYY-MM-DD    기간 지정 (--days 대신)
//   --export <conversations.json 또는 폴더>   claude.ai 데이터 내보내기를 읽음 (Claude Code 대신)
//   --file <세션.jsonl>                       파일 하나만 읽음
//   --exclude 이름1,이름2                     폴더(채팅은 제목)에 이 말이 들어가면 뺌. 늘 뺄 것은 til.config.json의 excludeProjects
//   --limit N                                 최근 세션 N개까지 (시험 모드 기본 20)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, ensureDir, stamp, today, readJson, writeJson, loadTaxonomy, indexConcepts, pendingMemos, routeOf } from './til-lib.mjs';
import { parseClaudeCode, parseChatExport, isExtractorSession, buildExchanges, buildChunks, extract, writeCandidate } from './til-capture.mjs';

const VALUE = new Set(['days', 'since', 'until', 'export', 'file', 'limit', 'exclude']);
const FLAG = new Set(['list', 'trial']);
const opt = {};
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, '');
  if (FLAG.has(k)) opt[k] = true;
  else if (VALUE.has(k) && process.argv[i + 1] !== undefined) opt[k] = process.argv[++i];
  else { console.error(`모르는 옵션이거나 값이 없음: ${process.argv[i]}`); process.exit(2); }
}
const cfg = loadConfig();
const statePath = path.join(cfg.autoDir, '_scan-state.json');
const state = readJson(statePath, { sessions: {} });

// ---------- 기간 ----------
const day = (s, name) => {
  const d = new Date(`${s}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(+d)) { console.error(`--${name} 날짜 형식은 YYYY-MM-DD: ${s}`); process.exit(2); }
  return d;
};
const num = (v, name) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) { console.error(`--${name} 은 1 이상의 정수`); process.exit(2); } return n; };
let since;
if (opt.since) since = day(opt.since, 'since');
else if (opt.days) since = new Date(Date.now() - num(opt.days, 'days') * 864e5);
else if (opt.file) since = new Date(0);
else if (!opt.trial && !opt.list && state.lastRun) since = new Date(new Date(state.lastRun) - 864e5); // 겹쳐 읽어도 세션별 기록으로 걸러짐
else since = new Date(Date.now() - 864e5);
let until = new Date(8.64e15);
if (opt.until) { until = day(opt.until, 'until'); until.setDate(until.getDate() + 1); }
const limit = opt.limit ? num(opt.limit, 'limit') : (opt.trial ? 20 : Infinity);

// ---------- 세션 모으기 ----------
function claudeCodeSessions() {
  const root = process.env.TIL_CLAUDE_PROJECTS || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  if (!fs.existsSync(root)) { console.error(`Claude Code 기록 폴더가 없음: ${root}`); process.exit(1); }
  const out = [];
  for (const proj of fs.readdirSync(root, { withFileTypes: true })) {
    if (!proj.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(root, proj.name))) {
      if (!f.endsWith('.jsonl') || f.startsWith('agent-')) continue;
      const full = path.join(root, proj.name, f);
      if (fs.statSync(full).mtime < since) continue;
      out.push({ id: f.replace(/\.jsonl$/, ''), title: proj.name, source: 'claude-code', turns: () => parseClaudeCode(fs.readFileSync(full, 'utf8')) });
    }
  }
  return out;
}
function exportSessions(p) {
  const file = fs.statSync(p).isDirectory() ? path.join(p, 'conversations.json') : p;
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) { console.error('conversations.json 형식이 예상과 다름(배열이 아님)'); process.exit(1); }
  return list.map((c) => ({ id: c.uuid || 'chat', title: c.name || '(제목 없음)', source: 'chat', turns: () => parseChatExport(c) }));
}
// 내보내기에는 개인적인 대화도 있으므로, 개발 용어가 보이는 대화만 모델에 보낸다
const DEV = /spring|java|vue|sql|postgres|redis|rabbitmq|docker|podman|linux|리눅스|서버|쿼리|api|git|배포|컨테이너|네트워크|방화벽|포트|스레드|트랜잭션|캐시|코드|함수|클래스|메서드|프레임워크|vllm|gpu/i;

let sessions;
if (opt.file) sessions = [{ id: path.basename(opt.file, '.jsonl'), title: path.basename(opt.file), source: 'claude-code', turns: () => parseClaudeCode(fs.readFileSync(opt.file, 'utf8')) }];
else sessions = opt.export ? exportSessions(opt.export) : claudeCodeSessions();

const skipNames = [...(cfg.excludeProjects || []), ...(opt.exclude || '').split(',')].map((x) => x.trim().toLowerCase()).filter(Boolean);
const jobs = []; let nonDev = 0, excluded = 0;
for (const s of sessions) {
  if (skipNames.some((n) => s.title.toLowerCase().includes(n))) { excluded++; continue; } // 내용을 읽기 전에 뺀다
  const turns = s.turns();
  if (!turns.length || isExtractorSession(turns)) continue;
  const last = opt.trial || opt.list || opt.file ? '' : state.sessions[s.id] || '';
  const ex = buildExchanges(turns).filter((e) => {
    const d = e.ts ? new Date(e.ts) : null;
    if (!d || Number.isNaN(+d)) return Boolean(opt.file);
    return d >= since && d < until && (!last || d > new Date(last));
  });
  if (!ex.length) continue;
  if (s.source === 'chat' && !DEV.test(ex.map((e) => e.user).join('\n'))) { nonDev++; continue; }
  jobs.push({ ...s, ex, lastTs: ex[ex.length - 1].ts, calls: buildChunks(ex).length });
}
jobs.sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs)));
const picked = jobs.slice(0, limit);
const calls = picked.reduce((n, j) => n + j.calls, 0);
console.log(`대상 세션 ${picked.length}개${jobs.length > picked.length ? ` (전체 ${jobs.length}개 중 최근 것)` : ''} · 예상 호출 ${calls}회${excluded ? ` · 이름으로 제외 ${excluded}개` : ''}${nonDev ? ` · 개발과 무관해 뺀 채팅 ${nonDev}개` : ''}`);
if (opt.list) {
  for (const j of picked) console.log(`  ${j.lastTs ? today(new Date(j.lastTs)) : '날짜 없음 '}  내 말 ${String(j.ex.length).padStart(3)}개  호출 ${j.calls}  ${j.title}`);
  process.exit(0);
}

// ---------- 추출 ----------
const trialDir = path.join(cfg.autoDir, '_trial', stamp());
const rows = []; let dropped = 0; const failed = [];
for (const [i, j] of picked.entries()) {
  try {
    const r = extract(j.ex);
    dropped += r.dropped;
    for (const c of r.found) { writeCandidate(c, { source: j.source, session: j.id }, opt.trial ? trialDir : cfg.autoDir); rows.push(c); }
    if (!opt.trial && !opt.file) state.sessions[j.id] = j.lastTs;
    console.log(`  [${i + 1}/${picked.length}] ${j.title}: ${r.found.length}개`);
  } catch (e) {
    failed.push(`${j.title}: ${e.message}`);
    console.log(`  [${i + 1}/${picked.length}] ${j.title}: 실패 (${e.message})`);
  }
}

if (!opt.trial) {
  if (!opt.file) {
    if (!failed.length) state.lastRun = new Date().toISOString(); // 실패한 세션이 있으면 다음에 같은 기간을 다시 본다
    ensureDir(cfg.autoDir); writeJson(statePath, state);
  }
  console.log(`\n후보 ${rows.length}개 기록 · 근거가 없어 버림 ${dropped} · 실패 ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

// ---------- 시험 결과표 ----------
const tax = loadTaxonomy(cfg), idx = indexConcepts(cfg), memos = pendingMemos(cfg);
const seen = new Set();
const WHERE = { inbox: '새 inbox 메모', supplement: '보강 제안', pending: '건너뜀 (inbox에 대기 중)', skip: '건너뜀 (같은 기록이 노트에 이미 있음)' };
const SUSPECT = /\b[\w-]+\.(co\.kr|kr|com|net|io|local|internal)\b|https?:\/\/|\/(home|Users|opt|srv)\/\S+/i;
let warn = 0;
const items = rows.map((c, i) => {
  const r = routeOf(c, tax, idx, memos);
  let where = WHERE[r.to] + (r.to === 'supplement' ? ` → ${r.note.name}` : r.note && r.to === 'inbox' ? ' (기존 씨앗을 키움)' : '');
  if (r.to === 'inbox') { if (seen.has(r.name)) where = '건너뜀 (이번 후보 안에서 중복)'; seen.add(r.name); }
  const sus = SUSPECT.test(Object.values(c).join(' ')); if (sus) warn++;
  return [`## ${i + 1}. ${c.concept} — ${c.kind}`, `- 날짜: ${c.captured}`, `- 상황: ${c.situation || '(대화에 없음)'}`, `- 질문: ${c.question}`,
    ...(c.confused_with ? [`- 헷갈린 상대: ${c.confused_with}`] : []), ...(c.prior ? [`- 처음 생각: ${c.prior}`] : []), `- 실제: ${c.actual || '(없음)'}`, `- 근거 (내 말): ${c.evidence}`, `- 갈 곳: ${where}`,
    ...(sus ? ['- **주의: 주소·도메인·경로처럼 보이는 말이 남아 있음**'] : []),
    '- [ ] 맞음', '- [ ] 지어낸 오해가 있음', '- [ ] 회사 정보가 남아 있음', ''].join('\n');
});
ensureDir(trialDir);
const report = path.join(trialDir, '_report.md');
fs.writeFileSync(report, [`# 스캔 시험 결과 (${today()})`, '',
  `세션 ${picked.length}개 · 후보 ${rows.length}개 (헷갈림 ${rows.filter((r) => r.kind === '헷갈림').length} / 모름 ${rows.filter((r) => r.kind === '모름').length}) · 근거가 없어 버림 ${dropped} · 실패 ${failed.length} · 주의 표시 ${warn}`, '',
  ...(failed.length ? ['실패한 세션', ...failed.map((f) => `- ${f}`), ''] : []), ...items].join('\n'), 'utf8');
console.log(`\n후보 ${rows.length}개 · 근거가 없어 버림 ${dropped} · 실패 ${failed.length} · 주의 표시 ${warn}\n결과표: ${report}`);
process.exit(failed.length ? 1 : 0);
