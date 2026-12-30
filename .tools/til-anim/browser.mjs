// 영상을 그릴 브라우저 찾기 (맥·윈도우·리눅스). 윈도우는 Chrome 이 없으면 기본 설치된 Edge 를 쓴다
import fs from "node:fs"; import path from "node:path";
export function findBrowser(env = process.env, platform = process.platform, exists = fs.existsSync) {
  const list = [env.CHROME_PATH];
  if (platform === "win32") {
    const roots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean);
    for (const app of ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"]) for (const r of roots) list.push(path.win32.join(r, app));
  } else if (platform === "darwin") list.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
  else list.push("/usr/bin/google-chrome", "/usr/bin/chromium");
  return list.find((p) => p && exists(p));
}
