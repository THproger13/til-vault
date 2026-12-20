#!/usr/bin/env node
// til-gate.mjs — 후보(.til-auto/*.md) → 00-inbox 메모 승격 + 분류표 갱신 + 부모 개념 메모 자동 추가
//
//   node scripts/til-auto/til-gate.mjs          실행
//   node scripts/til-auto/til-gate.mjs --dry    아무것도 쓰지 않고 무엇을 할지만 출력
//
// LLM을 호출하지 않는다. 저녁 답변(evening-answer)의 0단계에서 실행한다.
// 이미 정리된 노트(draft 이상)는 건드리지 않는다: CLAUDE.md의 쓰기 범위 규칙을 따른다.
import fs from 'node:fs';
import path from 'node:path';
import {
  loadConfig, ensureDir, today, safeName, parseNote, sanitize, readJson, writeJson,
  loadTaxonomy, saveTaxonomy, findNode, hubOf, indexConcepts, lookup, pendingMemos, pendingGet,
} from './til-lib.mjs';
import { processQueue } from './til-capture.mjs';

const DRY = process.argv.includes('--dry');
const cfg = loadConfig();
const log = (...a) => console.log(...a);
const ANSWERED = new Set(['draft', 'reviewed', 'blog', 'drafted', 'published']);

function childMemo(c, parent, todayStr) {
  const fm = ['---', `captured_at: ${c.captured || todayStr}`, 'source: auto', `concept: ${c.concept}`];
  if (parent) fm.push(`parent: ${parent}`);
  fm.push('---', '');
  const lines = [`질문: ${c.question || `${c.concept}은(는) 무엇이고 왜 필요한가?`}`];
  if (c.situation) lines.push(`상황 한 줄: ${c.situation}`);
  lines.push('환경 한계 작성: 예');
  return fm.join('\n') + '\n' + lines.join('\n') + '\n';
}

function parentMemo(hub, kids, todayStr) {
  const fm = ['---', `captured_at: ${todayStr}`, 'source: auto', `concept: ${hub}`, 'kind: parent', '---', ''];
  const names = kids.map((k) => k.name);
  const lines = [
    `질문: ${hub}은(는) 무엇이고, 하위 개념(${names.join(', ')})은 서로 어떻게 연결되는가?`,
    `하위 개념: ${names.map((n) => `[[${n}]]`).join(', ')}`,
    ...kids.filter((k) => k.situation).map((k) => `하위 개념 상황: ${k.name} — ${k.situation}`),
    '환경 한계 작성: 예',
  ];
  return fm.join('\n') + '\n' + lines.join('\n') + '\n';
}

function write(file, text) {
  if (DRY) { log(`  [dry] 쓰기 ${path.relative(cfg.vaultRoot, file)}`); return; }
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, text, 'utf8');
}

// 대기 중인 부모 메모에 하위 개념 한 줄을 덧붙인다 (메모는 아직 답이 달리기 전이라 고쳐도 된다)
function addKidToParentMemo(memoPath, kid) {
  let t = fs.readFileSync(memoPath, 'utf8');
  if (t.includes(`[[${kid.name}]]`)) return;
  t = t.replace(/^(하위 개념: .*)$/m, `$1, [[${kid.name}]]`);
  t = t.replace(/(하위 개념\()([^)]*)(\)은)/, `$1$2, ${kid.name}$3`); // 질문 문장의 하위 개념 목록도 갱신
  if (kid.situation) t = t.replace(/^환경 한계 작성: 예$/m, `하위 개념 상황: ${kid.name} — ${kid.situation}\n환경 한계 작성: 예`);
  fs.writeFileSync(memoPath, t, 'utf8');
}

function readCandidates() {
  if (!fs.existsSync(cfg.autoDir)) return [];
  return fs.readdirSync(cfg.autoDir)
    .filter((f) => f.endsWith('.md') && !f.startsWith('_'))
    .sort()
    .map((f) => ({ file: path.join(cfg.autoDir, f), ...parseNote(fs.readFileSync(path.join(cfg.autoDir, f), 'utf8')).data }))
    .filter((c) => c.concept);
}

function ensureTaxonomy(tax, c) {
  const msgs = [];
  const key = findNode(tax, c.concept);
  if (!key && c.parent) {
    let pKey = findNode(tax, c.parent);
    if (!pKey) {
      let dKey = c.domain ? findNode(tax, c.domain) : null;
      if (!dKey && c.domain) { tax.nodes[c.domain] = { level: 1, parent: null, aliases: [], source: 'llm' }; dKey = c.domain; }
      tax.nodes[c.parent] = { level: 2, parent: dKey, aliases: [], source: 'llm' };
      pKey = c.parent; msgs.push(`허브 추가: ${c.parent}`);
    }
    tax.nodes[c.concept] = { level: 3, parent: pKey, aliases: [], source: 'llm' };
    msgs.push(`개념 추가: ${c.concept} → ${pKey}`);
  } else if (key && c.parent && tax.nodes[key].parent && findNode(tax, c.parent) !== tax.nodes[key].parent) {
    msgs.push(`분류 유지: ${key} 부모는 ${tax.nodes[key].parent} (제안 ${c.parent} 무시)`);
  }
  return msgs;
}

// hub 아래에서 볼트에 노트가 있거나 대기 메모가 있는 하위 개념
function kidsOf(tax, hub, idx, memos, extra) {
  const out = []; const seen = new Set();
  for (const [name, node] of Object.entries(tax.nodes)) {
    if (node.level === 2 || hubOf(tax, name) !== hub) continue;
    const note = lookup(idx, name); const memo = pendingGet(memos, name);
    if (!note && !memo) continue;
    seen.add(name);
    out.push({ name, situation: memo?.data?.situation || '' });
  }
  for (const e of extra) if (!seen.has(e.name)) out.push(e);
  return out;
}

function run() {
  const todayStr = today();
  if (!DRY) processQueue(); // 훅이 못 끝낸 transcript가 남아 있으면 먼저 처리
  const cands = readCandidates();
  if (!cands.length) { log('후보 없음'); return; }

  const tax = loadTaxonomy(cfg);
  const statePath = path.join(cfg.autoDir, 'state.json');
  const state = readJson(statePath, {});
  if (state.date !== todayStr) { state.date = todayStr; state.count = 0; }
  const doneDir = path.join(cfg.autoDir, '_done');
  let promoted = 0, skipped = 0, held = 0, parents = 0;

  for (const c of cands) {
    c.concept = sanitize(c.concept, cfg); c.question = sanitize(c.question || '', cfg); c.situation = sanitize(c.situation || '', cfg);
    const canonical = findNode(tax, c.concept);
    if (canonical) c.concept = canonical; // 별칭으로 들어와도 분류표의 대표 이름으로 통일
    const idx = indexConcepts(cfg);
    const memos = pendingMemos(cfg);
    const note = lookup(idx, c.concept);
    const memo = pendingGet(memos, c.concept);
    let consume = true;

    if (note && ANSWERED.has(note.status)) {
      log(`건너뜀(이미 정리됨, ${note.status}): ${c.concept}`); skipped++;
    } else if (memo) {
      log(`건너뜀(inbox에 같은 개념 대기 중): ${c.concept}`); skipped++;
    } else if (state.count >= cfg.dailyCap) {
      log(`보류(일일 상한 ${cfg.dailyCap}): ${c.concept}`); held++; consume = false;
    } else {
      for (const m of ensureTaxonomy(tax, c)) log(`  분류표: ${m}`);
      const node = findNode(tax, c.concept);
      const parent = node ? tax.nodes[node].parent : c.parent;
      write(path.join(cfg.inboxDir, `${todayStr}-${safeName(c.concept)}.md`), childMemo(c, parent, todayStr));
      log(`승격: ${c.concept}${parent ? ` (부모: ${parent})` : ' (부모 없음)'}${note ? ' [기존 씨앗을 답 노트로 키움]' : ''}`);
      state.count++; promoted++;

      // ---- 부모 개념 자동 추가 ----
      const hub = hubOf(tax, c.concept);
      if (hub) {
        const hubNote = lookup(idx, hub);
        const hubMemo = pendingGet(memos, hub);
        const me = { name: safeName(c.concept), situation: c.situation };
        if (hubNote && ANSWERED.has(hubNote.status)) {
          log(`  부모 ${hub}: 이미 정리됨(${hubNote.status}) — 노트는 건드리지 않음, 답 작성 때 part_of로 연결됨`);
        } else if (hubMemo) {
          if (!DRY) addKidToParentMemo(hubMemo.path, me);
          log(`  부모 메모 갱신: ${hub} 에 하위 개념 추가`);
        } else {
          const kids = kidsOf(tax, hub, idx, memos, [me]);
          if (kids.length >= cfg.parentMinChildren) {
            write(path.join(cfg.inboxDir, `${todayStr}-${safeName(hub)}.md`), parentMemo(hub, kids, todayStr));
            log(`  부모 메모 생성: ${hub} (하위 ${kids.length}개)${hubNote ? ' [기존 씨앗을 답 노트로 키움]' : ''}`);
            parents++;
          } else log(`  부모 대기: ${hub} (하위 ${kids.length}/${cfg.parentMinChildren})`);
        }
      }
    }
    if (consume && !DRY) { ensureDir(doneDir); fs.renameSync(c.file, path.join(doneDir, path.basename(c.file))); }
  }

  if (!DRY) { saveTaxonomy(cfg, tax); ensureDir(cfg.autoDir); writeJson(statePath, state); }
  log(`\n요약: 승격 ${promoted} · 건너뜀 ${skipped} · 보류 ${held} · 부모 메모 ${parents}${DRY ? ' (dry-run)' : ''}`);
}

run();
