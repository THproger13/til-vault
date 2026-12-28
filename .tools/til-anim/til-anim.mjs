#!/usr/bin/env node
// til-anim: 짧은 명세(.anim.yaml) → 영상.  사용법은 --help
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm";
import { spawn, spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url"; import { createRequire } from "node:module";
const HERE = path.dirname(fileURLToPath(import.meta.url)), VAULT = path.resolve(HERE, "../.."), req = createRequire(import.meta.url);
const [cmd, file, ...flags] = process.argv.slice(2);
const HELP = `사용법: node til-anim.mjs <명령> [명세 파일] [옵션]
  catalog               쓸 수 있는 설명 방식 목록
  validate <명세>       검사만 한다. 오류를 한 줄씩 알려 준다
  stills <명세>         단계마다 그림 한 장씩 (빠른 확인용)
  render <명세>         mp4 만들기
옵션  --draft           아직 공개하지 않은 글로도 render 를 허용 (파일 이름에 -draft)`;
const die = (m) => { console.error(m); process.exit(1); };
const need = (m) => { try { return req(m); } catch { die(`필요한 도구가 없어요. 먼저 실행하세요: cd "${HERE}" && npm install`); } };
if (!cmd || cmd === "--help") { console.log(HELP); process.exit(0); }
const code = [path.join(HERE, "core.js"), ...fs.readdirSync(path.join(HERE, "patterns")).filter((f) => f.endsWith(".js")).sort().map((f) => path.join(HERE, "patterns", f))]
  .map((f) => fs.readFileSync(f, "utf8")).join("\n;\n");
if (cmd === "catalog") { vm.runInThisContext(code); console.log(globalThis.TilAnim.catalog()); process.exit(0); }
if (!["validate", "stills", "render"].includes(cmd) || !file) die(HELP);

const YAML = need("yaml"), rules = YAML.parse(fs.readFileSync(path.join(HERE, "rules.yaml"), "utf8"));
let spec; const text = fs.readFileSync(file, "utf8");
try { spec = YAML.parse(text); } catch (e) { die(`E_YAML ${e.message.split("\n")[0]}`); }
const errs = [];
// 회사 정보: 금칙어와 사설 IP
const words = path.join(VAULT, "config/forbidden-words.txt");
if (fs.existsSync(words)) for (const w of fs.readFileSync(words, "utf8").split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#")))
  if (text.toLowerCase().includes(w.toLowerCase())) errs.push("E_FORBIDDEN 금칙어가 들어 있어요 (config/forbidden-words.txt)");
if (/\b(10|172\.(1[6-9]|2\d|3[01])|192\.168)(\.\d{1,3}){2,3}\b/.test(text)) errs.push("E_FORBIDDEN 사설 IP 가 들어 있어요");
// 공개된 글만 영상으로 만든다
const draft = flags.includes("--draft");
if (spec?.source) {
  let src = path.resolve(VAULT, spec.source);
  // 공개하면 drafts 에서 published 로 옮겨지므로 같은 이름을 찾아 따라간다
  const moved = path.join(VAULT, "20-posts/published", path.basename(src)); if (!fs.existsSync(src) && fs.existsSync(moved)) src = moved;
  if (!src.startsWith(VAULT + path.sep) || !fs.existsSync(src)) errs.push(`E_SOURCE ${spec.source} 파일이 없어요`);
  else if (!/^status:\s*published\s*$/m.test(fs.readFileSync(src, "utf8").split("\n---")[0]) && cmd === "render" && !draft) errs.push("E_NOT_PUBLISHED 아직 공개하지 않은 글이에요. 시험용이면 --draft 를 붙이세요");
} else errs.push("E_SOURCE source 에 원본 글 경로를 적으세요");
if (errs.length) die(errs.join("\n"));

const chrome = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));
if (!chrome) die("Chrome 을 찾지 못했어요. CHROME_PATH 로 위치를 알려 주세요");
const puppeteer = need("puppeteer-core");
const font = fs.readFileSync(req.resolve("pretendard/dist/web/variable/woff2/PretendardVariable.woff2")).toString("base64");
const browser = await puppeteer.launch({ executablePath: chrome, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
let ok = false;
try {
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face{font-family:"Pretendard Variable";font-weight:45 920;src:url(data:font/woff2;base64,${font})}</style><canvas id="c"></canvas>`);
  await page.addScriptTag({ content: code });
  const r = await page.evaluate(async (s, R) => {
    await document.fonts.load('700 40px "Pretendard Variable"', "가A");
    const m = (window.M = TilAnim.compile(s, R, document.getElementById("c")));
    return { errors: m.errors, dur: m.dur, scenes: m.scenes };
  }, spec, rules);
  if (r.errors.length) throw new Error([...new Set(r.errors)].join("\n"));
  console.log(`검사 통과 · ${r.dur.toFixed(1)}초 · 장면 ${r.scenes.length}개`);
  const shot = (t) => page.evaluate((t) => { M.draw(t); return document.getElementById("c").toDataURL("image/jpeg", 0.92).slice(23); }, t).then((s) => Buffer.from(s, "base64"));
  const out = path.join(path.dirname(path.resolve(file)), "out"), name = path.basename(file).replace(/\.anim\.ya?ml$|\.ya?ml$/, "") + (draft ? "-draft" : "");
  if (cmd !== "validate") fs.mkdirSync(out, { recursive: true });
  if (cmd === "stills") {
    let i = 0; for (const t of [0, ...r.scenes.flatMap((s) => s.marks)]) fs.writeFileSync(path.join(out, `${name}-${String(i++).padStart(2, "0")}.jpg`), await shot(t));
    console.log(`그림 ${i}장: ${out}`);
  }
  if (cmd === "render") {
    const has = spawnSync("ffmpeg", ["-version"]).status === 0, ff = has ? "ffmpeg" : need("ffmpeg-static");
    const tmp = path.join(out, `.${name}.part.mp4`), dst = path.join(out, `${name}.mp4`), n = Math.ceil((r.dur + 0.8) * rules.fps);
    const p = spawn(ff, ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(rules.fps), "-i", "-", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
      "-shortest", "-vf", "scale=in_range=pc:in_color_matrix=bt601,format=gbrp,scale=out_range=tv:out_color_matrix=bt709,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
      "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", tmp], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((res, rej) => { p.on("error", rej); p.on("close", (c) => (c ? rej(new Error(`ffmpeg 오류 ${c}`)) : res())); });
    p.stdin.on("error", () => {});
    for (let i = 0; i < n; i++) if (!p.stdin.write(await shot(i / rules.fps))) await Promise.race([new Promise((r) => p.stdin.once("drain", r)), done]);
    p.stdin.end(); await done; fs.renameSync(tmp, dst);
    fs.writeFileSync(path.join(out, `${name}-cover.jpg`), await shot(0));
    console.log(`영상: ${dst}\n커버: ${path.join(out, `${name}-cover.jpg`)}`);
  }
  ok = true;
} catch (e) { console.error(e.message); } finally { await browser.close(); }
process.exit(ok ? 0 : 1);
