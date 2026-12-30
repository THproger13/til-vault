#!/usr/bin/env node
// 이 PC 에서 til-vault 기능을 쓸 준비가 됐는지 점검한다. 아무것도 고치지 않는다.
// 볼트 폴더에서: node .tools/check-pc.mjs
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
import { findBrowser } from "./til-anim/browser.mjs";
const VAULT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), ANIM = path.join(VAULT, ".tools", "til-anim");
const win = process.platform === "win32";
const git = (...a) => { const r = spawnSync("git", ["-C", VAULT, ...a], { encoding: "utf8" }); return r.status === 0 ? r.stdout.trim() : null; };
const runs = (c, a) => { try { return spawnSync(c, a, { shell: win && c === "claude" }).status === 0; } catch { return false; } };
let bad = 0;
const show = (ok, name, fix) => { if (!ok) bad++; console.log(`${ok ? "[됨]  " : "[필요]"} ${name}${ok ? "" : `\n        → ${fix}`}`); };

console.log(`점검: ${VAULT} (${process.platform})\n\n기본`);
const url = git("remote", "get-url", "origin"), repo = url?.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
show(!!repo, "GitHub 저장소 연결", "git clone 으로 받은 폴더에서 실행하세요");
if (repo) {
  // 로그인 없이 보이면 공개 저장소다
  let s = 0; try { s = (await fetch(`https://api.github.com/repos/${repo}`, { signal: AbortSignal.timeout(8000) })).status; } catch {}
  if (s === 200 || s === 404) show(s === 404, "저장소 비공개", "지금 누구나 볼 수 있어요. GitHub 저장소 Settings → Danger Zone → Change visibility → Private");
  else console.log("[모름] 저장소 공개 여부를 확인하지 못했어요. GitHub 에서 직접 확인하세요");
}
if (win) show(git("config", "core.autocrlf") !== "true", "줄바꿈 설정", "git config core.autocrlf false");
show(!/onedrive|dropbox|mobile documents/i.test(VAULT), "동기화 폴더 밖에 있음", "OneDrive·Dropbox·iCloud 밖으로 다시 clone 하세요");
show(fs.existsSync(path.join(VAULT, ".obsidian/plugins/til-review/main.js")), "Obsidian 플러그인 파일", "git pull 을 하세요");
show(runs("claude", ["--version"]), "Claude Code", "명령 줄에서 claude 가 실행되게 설치하세요 (데스크톱 앱의 Claude Code만 쓰면 넘어가도 돼요)");

console.log("\n릴스 만들기");
show(+process.versions.node.split(".")[0] >= 20, `Node 20 이상 (지금 ${process.versions.node})`, "nodejs.org 에서 LTS 를 설치하세요");
const deps = fs.existsSync(path.join(ANIM, "node_modules", "puppeteer-core"));
show(deps, "영상 도구 설치", `아래 두 줄을 차례로 실행하세요\n          cd "${ANIM}"\n          ${win ? "npm.cmd" : "npm"} install`);
show(!!findBrowser(), "Chrome 또는 Edge", "Chrome 을 설치하거나 CHROME_PATH 에 위치를 넣으세요");
let ff = runs("ffmpeg", ["-version"]);
if (!ff && deps) try { ff = runs(createRequire(path.join(ANIM, "package.json"))("ffmpeg-static"), ["-version"]); } catch {}
show(ff, "ffmpeg", deps ? (win ? "winget install Gyan.FFmpeg 을 실행한 뒤 터미널을 새로 여세요" : "brew install ffmpeg") : "위의 영상 도구를 설치하면 보통 함께 설치돼요");

console.log(bad ? `\n${bad}개가 남았어요.` : "\n모두 준비됐어요.");
process.exitCode = bad ? 1 : 0;
