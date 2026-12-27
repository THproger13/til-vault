// til-lib.mjs — til-vault 자동 포착 공용 함수 (의존성 없음, Node 18+)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));

export function loadConfig() {
  const p = process.env.TIL_CONFIG || path.join(TOOLS_DIR, 'til.config.json');
  const c = JSON.parse(fs.readFileSync(p, 'utf8'));
  const root = process.env.TIL_VAULT || path.resolve(TOOLS_DIR, '..', '..');
  c.vaultRoot = root;
  c.inboxDir = path.join(root, c.inbox);
  c.autoDir = path.join(root, c.auto);
  c.taxonomyPath = path.join(root, c.taxonomy);
  c.forbiddenPath = path.join(root, c.forbiddenWords);
  return c;
}

export function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
export function writeJson(p, obj) { fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8'); }
export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }

const p2 = (n) => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const stamp = (d = new Date()) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;

// 파일 이름에 못 쓰는 문자 제거 (윈도우 호환)
export function safeName(name) {
  return String(name).trim().replace(/[\\/:*?"<>|#^\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}
export const slug = (name) => safeName(name).toLowerCase().replace(/\s+/g, '-') || 'untitled';

// ---------- frontmatter: key: value, key: [a, b], 그리고 "key:" 아래 "  - 값" 목록 ----------
const stripLink = (s) => String(s).trim().replace(/^["']|["']$/g, '').replace(/^\[\[|\]\]$/g, '').split('|')[0].trim();

export function parseNote(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text };
  const data = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const k = line.match(/^([A-Za-z0-9_가-힣-]+):\s*(.*)$/);
    if (!k) continue;
    let v = k[2].trim();
    if (v === '') {
      const items = [];
      while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) { items.push(lines[++i].replace(/^\s+-\s+/, '').trim()); }
      data[k[1]] = items.length ? items : '';
      continue;
    }
    if (v.startsWith('"')) { // JSON 형식으로 저장한 값 (따옴표·#·대괄호가 들어 있어도 그대로 복원)
      try { data[k[1]] = JSON.parse(v); continue; } catch { /* 아래 규칙으로 */ }
    }
    if (v.startsWith('[') && v.endsWith(']')) {
      data[k[1]] = v.slice(1, -1).split(/,(?![^\[]*\]\])/).map((s) => s.trim()).filter(Boolean);
    } else {
      data[k[1]] = v.replace(/\s+#.*$/, '').replace(/^"(.*)"$/, '$1');
    }
  }
  return { data, body: m[2] };
}
export const linkNames = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(stripLink).filter(Boolean);

function fmValue(v) {
  const s = String(v ?? '');
  return /[:#"]|^[\s\[\-]|\s$/.test(s) ? JSON.stringify(s) : s;
}
export function buildNote(data, body) {
  const fm = Object.entries(data).map(([k, v]) => `${k}: ${fmValue(v)}`).join('\n');
  return `---\n${fm}\n---\n${body}`;
}

// ---------- 금칙 치환: config/forbidden-words.txt + 내장 규칙(IP, 비밀값) ----------
export function loadForbiddenWords(cfg) {
  try {
    return fs.readFileSync(cfg.forbiddenPath, 'utf8').split(/\r?\n/)
      .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  } catch { return []; }
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function sanitize(text, cfg) {
  let out = String(text ?? '');
  out = out.replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<호스트 IP>');
  out = out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<이메일>');
  out = out.replace(/\b(sk-|ghp_|github_pat_|xox[bp]-|AKIA)[\w-]{8,}/g, '<비밀값>');
  out = out.replace(/(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=<비밀값>');
  // 긴 단어부터 치환해야 "ontactedu.co.kr"이 "ontactedu"에 먼저 잘리지 않는다
  for (const w of loadForbiddenWords(cfg).filter((x) => !/^\d+\.\d+\.$/.test(x)).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(esc(w), 'gi'), '<내부 시스템>');
  }
  return out;
}

// ---------- 분류표 ----------
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, '');
export const loadTaxonomy = (cfg) => readJson(cfg.taxonomyPath, { nodes: {} });
export const saveTaxonomy = (cfg, t) => writeJson(cfg.taxonomyPath, t);

export function findNode(tax, name) {
  const n = norm(name);
  for (const [k, v] of Object.entries(tax.nodes)) {
    if (norm(k) === n || (v.aliases || []).some((a) => norm(a) === n)) return k;
  }
  return null;
}

// 부모를 따라 올라가 level 2(허브)에서 멈춘다. 없으면 null.
export function hubOf(tax, name) {
  let key = findNode(tax, name);
  for (let i = 0; i < 8 && key; i++) {
    const node = tax.nodes[key];
    if (node.level === 2) return key;
    if (node.level === 1) return null;
    key = node.parent ? findNode(tax, node.parent) : null;
  }
  return null;
}

// ---------- 개념 노트 색인 (이름·별칭 → {path,status,noteType,partOf}) ----------
export function indexConcepts(cfg) {
  const idx = new Map();
  for (const rel of cfg.conceptDirs) {
    const dir = path.join(cfg.vaultRoot, rel);
    if (!fs.existsSync(dir)) continue;
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) { if (!e.name.startsWith('.')) walk(full); continue; }
        if (!e.name.endsWith('.md')) continue;
        let data = {};
        try { data = parseNote(fs.readFileSync(full, 'utf8')).data; } catch { /* 무시 */ }
        const info = { path: full, name: e.name.replace(/\.md$/, ''), status: data.status || '', noteType: data.note_type || '', partOf: linkNames(data.part_of) };
        idx.set(norm(info.name), info);
        for (const a of linkNames(data.aliases)) idx.set(norm(a), info);
      }
    })(dir);
  }
  return idx;
}
export const lookup = (idx, name) => idx.get(norm(name)) || null;

// 00-inbox 최상위 메모 중 frontmatter에 concept: 가 있는 것 (자동 포착 메모)
export function pendingMemos(cfg) {
  const map = new Map();
  if (!fs.existsSync(cfg.inboxDir)) return map;
  for (const f of fs.readdirSync(cfg.inboxDir)) {
    if (!f.endsWith('.md')) continue;
    const full = path.join(cfg.inboxDir, f);
    const { data } = parseNote(fs.readFileSync(full, 'utf8'));
    if (data.concept) map.set(norm(data.concept), { path: full, data });
  }
  return map;
}
export const pendingGet = (map, name) => map.get(norm(name)) || null;

// ---------- 후보가 볼트의 어디로 갈지 (게이트와 시험 모드가 같은 규칙을 쓴다) ----------
export const ANSWERED = new Set(['draft', 'reviewed', 'blog', 'drafted', 'published']);
// 노트에 같은 근거가 이미 적혀 있는가 (복습 기록 포함). 짧은 말은 우연히 겹치므로 근거 줄만 본다.
function alreadyNoted(note, evidence) {
  const sq = (s) => String(s).replace(/\s+/g, ''); // 원본 메모는 여러 줄일 수 있어 줄바꿈·공백은 무시하고 비교
  const t = sq(fs.readFileSync(note.path, 'utf8')); const ev = sq(evidence);
  return t.includes(sq(`근거 (내 말): ${evidence}`)) || (ev.length >= 10 && t.includes(ev));
}
// 반환: { to: 'inbox' | 'supplement' | 'pending' | 'skip', name, note }
export function routeOf(c, tax, idx, memos) {
  const name = findNode(tax, c.concept) || c.concept;
  const note = lookup(idx, name);
  if (note && ANSWERED.has(note.status)) return { to: c.evidence && !alreadyNoted(note, c.evidence) ? 'supplement' : 'skip', name, note };
  if (pendingGet(memos, name)) return { to: 'pending', name, note };
  return { to: 'inbox', name, note };
}

// 후보의 공통 필드. 순서대로 후보 파일에 쓴다.
export const CAND_FIELDS = ['kind', 'concept', 'confused_with', 'question', 'situation', 'prior', 'actual', 'evidence', 'parent', 'domain'];
