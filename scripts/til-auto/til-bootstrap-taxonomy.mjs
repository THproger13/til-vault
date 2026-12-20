#!/usr/bin/env node
// 한 번만 실행: 기존 개념 노트의 part_of 관계로 config/taxonomy.json 초안을 만든다.
//   node scripts/til-auto/til-bootstrap-taxonomy.mjs          (이미 있으면 덮어쓰지 않음)
//   node scripts/til-auto/til-bootstrap-taxonomy.mjs --force  (덮어씀)
import fs from 'node:fs';
import { loadConfig, indexConcepts, writeJson } from './til-lib.mjs';

const cfg = loadConfig();
if (fs.existsSync(cfg.taxonomyPath) && !process.argv.includes('--force')) {
  console.log('taxonomy.json 이 이미 있습니다. 덮어쓰려면 --force'); process.exit(0);
}
const idx = indexConcepts(cfg);
const notes = [...new Map([...idx.values()].map((n) => [n.path, n])).values()];
const parentOf = new Map(notes.map((n) => [n.name, n.partOf[0] || null]));
const parents = new Set([...parentOf.values()].filter(Boolean));
const nodes = {};
for (const n of notes) {
  const p = parentOf.get(n.name);
  if (!p && !parents.has(n.name)) continue;          // 부모도 자식도 아닌 노트는 제외
  nodes[n.name] = { level: p ? 3 : 2, parent: p, aliases: [], source: 'part_of' };
}
for (const p of parents) if (!nodes[p]) nodes[p] = { level: 2, parent: null, aliases: [], source: 'part_of' };
writeJson(cfg.taxonomyPath, { nodes });
const hubs = Object.values(nodes).filter((n) => n.level === 2).length;
console.log(`분류표 생성: 노드 ${Object.keys(nodes).length}개 (허브 ${hubs}개) → ${cfg.taxonomyPath}`);
