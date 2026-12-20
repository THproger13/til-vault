#!/usr/bin/env node
// til-capture.mjs — Claude Code SessionEnd 훅 + 백그라운드 추출기
//
//  훅 모드   : node til-capture.mjs            (stdin으로 훅 JSON을 받아 큐에 넣고, 추출은 백그라운드로 넘김)
//  처리 모드 : node til-capture.mjs --process  (큐의 transcript를 읽어 후보 md를 inbox/_auto 에 씀)
//
// 훅 안에서는 오래 걸리는 일을 하지 않는다. 세션 종료 시 훅은 짧게 끝나야 안전하다.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  loadConfig, ensureDir, stamp, today, slug, sanitize, buildNote, readJson, writeJson, loadTaxonomy,
} from './til-lib.mjs';

// 추출용 `claude -p` 안에서 이 훅이 다시 돌면 무한 재귀가 된다.
if (process.env.TIL_CAPTURE_RUNNING === '1') process.exit(0);

const SELF = fileURLToPath(import.meta.url);
const cfg = loadConfig();
const queueDir = path.join(cfg.autoDir, '_queue');
const doneDir = path.join(cfg.autoDir, '_queue_done');

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

// ---------- 훅 모드 ----------
async function hookMode() {
  let payload = {};
  try { payload = JSON.parse(await readStdin() || '{}'); } catch { /* 빈 입력 */ }
  if (!payload.transcript_path) process.exit(0);
  ensureDir(queueDir);
  const item = {
    transcript: payload.transcript_path,
    session: payload.session_id || 'unknown',
    cwd: payload.cwd || '',
    queued: new Date().toISOString(),
  };
  writeJson(path.join(queueDir, `${stamp()}-${String(item.session).slice(0, 8)}.json`), item);
  // 추출은 분리된 프로세스로 넘기고 훅은 바로 끝낸다
  const child = spawn(process.execPath, [SELF, '--process'], {
    detached: true, stdio: 'ignore', env: { ...process.env },
  });
  child.unref();
}

// ---------- transcript → 요약본 ----------
function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
}

export function buildDigest(jsonlText, maxChars) {
  const turns = [];
  for (const line of jsonlText.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const role = o.type || o.message?.role;
    if (role !== 'user' && role !== 'assistant') continue;
    const t = textOf(o.message?.content ?? o.content).trim();
    if (!t || t.startsWith('<system-reminder>') || t.startsWith('<command-')) continue;
    turns.push({ role, text: t });
  }
  const users = turns.filter((t) => t.role === 'user').length;
  // 사용자 발화는 길게, Claude 발화는 앞부분만: 개념 질문은 사용자 쪽에서 나온다
  let out = turns.map((t) => `[${t.role === 'user' ? '나' : 'Claude'}] ${t.text.slice(0, t.role === 'user' ? 900 : 500)}`).join('\n\n');
  if (out.length > maxChars) out = out.slice(0, maxChars / 3) + '\n…(중략)…\n' + out.slice(-(maxChars * 2) / 3);
  return { digest: out, userTurns: users };
}

const PROMPT = `아래는 개발자와 Claude의 작업 세션 요약입니다.
개발자가 "새로 알게 된 개념"으로 정리할 가치가 있는 것만 최대 {max}개 뽑아 JSON 배열로만 답하세요(설명·코드펜스 금지).

뽑는 기준
- 개발자가 "이게 뭐야/왜 그래/어떻게 동작해"처럼 물었거나, Claude가 선행 개념을 풀어 설명한 일반 개념일 것
- 프로젝트 고유 클래스·변수·파일명, 단순 오류 수정, 오타는 제외
- 개념 이름은 널리 쓰이는 표기 하나로(예: XSS, DLQ, 스트리밍 복제)

각 항목 필드
- concept: 개념 이름
- question: 개발자 입장의 질문 한 줄(예: "XSS는 어떤 경로로 들어오고 어떻게 막아?")
- situation: 그 개념을 만난 상황 한 줄. 회사명·IP·계정·내부 경로는 쓰지 말고 "호스트 IP", "내부 서비스"처럼 일반화
- parent: 이 개념이 속한 "허브 수준" 상위 개념. 너무 넓은 분야(컴퓨터 과학, 보안)가 아니라 한 단계 아래(웹 보안, 메시지 큐).
  이미 쓰는 허브가 맞으면 반드시 그 이름을 그대로 쓴다. 기존 허브: {hubs}
- domain: parent가 속한 큰 분야(보안, 메시징, 데이터베이스 등)

뽑을 게 없으면 [] 만 답하세요.

세션:
{digest}`;

function hubList() {
  const tax = loadTaxonomy(cfg);
  const hubs = Object.entries(tax.nodes).filter(([, n]) => n.level === 2).map(([k]) => k);
  return hubs.length ? hubs.join(', ') : '(아직 없음)';
}

function callClaude(prompt) {
  const bin = process.env.TIL_CLAUDE_BIN || cfg.claudeBin || 'claude';
  const r = spawnSync(bin, ['-p', '--model', cfg.model || 'haiku'], {
    input: prompt, encoding: 'utf8', timeout: 120000, shell: process.platform === 'win32',
    env: { ...process.env, TIL_CAPTURE_RUNNING: '1' },
    maxBuffer: 10 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`claude -p 실패: ${(r.stderr || '').slice(0, 300)}`);
  return r.stdout;
}

function parseJsonArray(s) {
  const m = s.match(/\[[\s\S]*\]/);
  if (!m) return [];
  try { const a = JSON.parse(m[0]); return Array.isArray(a) ? a : []; } catch { return []; }
}

export function writeCandidate(c, meta) {
  ensureDir(cfg.autoDir);
  const clean = (v) => sanitize(String(v ?? ''), cfg).replace(/\r?\n/g, ' ').trim();
  const concept = clean(c.concept);
  if (!concept) return null;
  const data = {
    concept,
    question: clean(c.question),
    situation: clean(c.situation),
    parent: clean(c.parent),
    domain: clean(c.domain),
    source: meta.source,
    session: meta.session,
    captured: today(),
  };
  const file = path.join(cfg.autoDir, `${stamp()}-${slug(concept)}.md`);
  fs.writeFileSync(file, buildNote(data, `# ${concept}\n`), 'utf8');
  return file;
}

// ---------- 처리 모드 ----------
function processQueue() {
  if (!fs.existsSync(queueDir)) return [];
  ensureDir(doneDir);
  const written = [];
  for (const f of fs.readdirSync(queueDir).filter((x) => x.endsWith('.json')).sort()) {
    const qp = path.join(queueDir, f);
    const item = readJson(qp, null);
    try {
      if (!item || !fs.existsSync(item.transcript)) throw new Error('transcript 없음');
      const { digest, userTurns } = buildDigest(fs.readFileSync(item.transcript, 'utf8'), cfg.maxDigestChars || 12000);
      if (userTurns >= (cfg.minUserTurns ?? 2) && digest.length >= (cfg.minDigestChars ?? 400)) {
        const prompt = PROMPT.replace('{max}', String(cfg.maxPerSession || 3)).replace('{hubs}', hubList()).replace('{digest}', sanitize(digest, cfg));
        for (const c of parseJsonArray(callClaude(prompt)).slice(0, cfg.maxPerSession || 3)) {
          const w = writeCandidate(c, { source: 'claude-code', session: item.session });
          if (w) written.push(w);
        }
      }
    } catch (e) {
      fs.appendFileSync(path.join(cfg.autoDir, '_capture.log'), `${new Date().toISOString()} ${f} ${e.message}\n`);
    }
    fs.renameSync(qp, path.join(doneDir, f));
  }
  return written;
}

export { processQueue };

// 직접 실행했을 때만 동작 (til-gate가 import할 때는 실행하지 않음)
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(SELF);
if (isMain) {
  if (process.argv.includes('--process')) {
    const w = processQueue();
    console.log(`후보 ${w.length}개 기록`);
  } else {
    await hookMode();
  }
}
