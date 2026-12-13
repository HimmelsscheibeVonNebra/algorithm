#!/usr/bin/env node
// check-headless.mjs — 캐시 없는 헤드리스 Chrome에서 페이지를 실제 입력으로 끝까지 확인한다.
//
//   node scripts/check-headless.mjs <단계 쪽 주소> [--cells 11] [--shots <폴더>] [--slow]
//
// 예) 로컬 서버를 열어 둔 뒤
//       node scripts/check-headless.mjs http://127.0.0.1:8136/ch01-3.html --shots /tmp/algolab-shots
//
// 주소는 단계 쪽(chNN-K.html)이다. 셀 개수는 쪽에 적힌 값(data-total)을 쓰며 --cells 로 바꿀 수 있다.
//
// JupyterLite나 노트북, 페이지를 고친 뒤에 돌린다. 입력은 브라우저가 만드는 신뢰된 마우스 이벤트다.
// 사용자 데이터 폴더는 임시 폴더에 새로 만들었다가 지우므로 항상 첫 방문(캐시 없음) 상태다.
// Chrome이 필요하다(기본 /usr/bin/google-chrome, 환경 변수 ALGOLAB_CHROME 로 바꿀 수 있다).
// 파이썬 실행 환경은 CDN에서 받으므로 인터넷이 연결되어 있어야 한다.
//
// 순서
//   1. 첫 방문 → 이 단계의 셀만 보이는가 → ▶ (앞 단계 + 이 단계) → ▶ (이 단계만) →
//      커널 다시 시작 → ▶ → ▶ → 자동 저장
//   2. 백그라운드 탭에서 다시 열기(학생들이 링크를 새 탭으로 열어 두는 경우) →
//      앞으로 가져온 뒤 창이 남지 않는가 → 첫 ▶ 로 커널이 시작되는가 → ▶ 한 번 더
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith("--"));
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
let EXPECTED_CELLS = Number(option("--cells") || 0);   // 0: 쪽에 적힌 data-total
const shotDir = option("--shots");
// --slow: 느린 강의실 연결의 흉내 (CPU 6배 느리게, 내려받기 1.6Mbps, 지연 300ms)
const slow = args.includes("--slow");
if (!url) {
  console.error(
    "usage: node scripts/check-headless.mjs <step page url> [--cells 11] [--shots <dir>] [--slow]",
  );
  process.exit(2);
}

const chrome = process.env.ALGOLAB_CHROME || "/usr/bin/google-chrome";
const profile = await mkdtemp(path.join(tmpdir(), "algolab-chrome-"));
if (shotDir) await mkdir(shotDir, { recursive: true });

const child = spawn(
  chrome,
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-sync",
    "--disable-component-update",
    "--mute-audio",
    "--window-size=1440,900",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
let chromeErr = "";
child.stderr.on("data", (d) => {
  chromeErr += d.toString();
  if (chromeErr.length > 8000) chromeErr = chromeErr.slice(-8000);
});

const rows = [];
const consoleNotes = [];
let failure = null;
let ws = null;

try {
  const portFile = path.join(profile, "DevToolsActivePort");
  let portInfo = null;
  const tStart = Date.now();
  while (Date.now() - tStart < 20000) {
    try {
      portInfo = (await readFile(portFile, "utf8")).trim().split("\n");
      break;
    } catch {
      await sleep(250);
    }
  }
  if (!portInfo) throw new Error("Chrome did not start\n" + chromeErr.slice(-1500));

  ws = new WebSocket(`ws://127.0.0.1:${portInfo[0]}${portInfo[1]}`);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", () => rej(new Error("websocket error")), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error).slice(0, 200)})`));
      else resolve(msg.result);
      return;
    }
    if (msg.method) for (const fn of listeners.get(msg.method) || []) fn(msg.params, msg.sessionId);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  // A notebook with unsaved output asks "leave the page?" when it is reloaded; answer yes.
  on("Page.javascriptDialogOpening", () => {
    send("Page.handleJavaScriptDialog", { accept: true }, sessionId).catch(() => {});
  });
  // What the browser itself reports. Shown with a failure: the notebook app keeps quiet when it
  // loses a cell's reply (the cell then waits with [*] for good).
  const noteConsole = (method, args) => {
    const text = (args || []).map((a) => String(a.value ?? a.description ?? a.type)).join(" ").slice(0, 300);
    consoleNotes.push(`${method}: ${text}`);
    if (consoleNotes.length > 40) consoleNotes.shift();
  };
  on("Runtime.exceptionThrown", (p) => {
    const d = (p.exceptionDetails || {}).exception || {};
    noteConsole("exception", [d.description ? { description: d.description } : { type: "unknown" }]);
  });
  on("Runtime.consoleAPICalled", (p) => {
    if (p.type === "error" || p.type === "warning" || p.type === "assert") noteConsole(p.type, p.args);
  });
  await send(
    "Emulation.setDeviceMetricsOverride",
    { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
    sessionId,
  );
  if (slow) {
    await send("Network.enable", {}, sessionId);
    await send("Emulation.setCPUThrottlingRate", { rate: 6 }, sessionId);
    await send(
      "Network.emulateNetworkConditions",
      { offline: false, downloadThroughput: (1600 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, latency: 300 },
      sessionId,
    );
  }

  const evaluate = async (expression) => {
    let r;
    try {
      r = await Promise.race([
        send(
          "Runtime.evaluate",
          { expression, awaitPromise: true, returnByValue: true },
          sessionId,
        ),
        sleep(20000).then(() => {
          throw new Error("evaluate timed out (20 s)");
        }),
      ]);
    } catch (e) {
      // A sample that straddles a navigation is not an error for the caller.
      if (/navigated or closed|Cannot find context|timed out/.test(String(e))) return { loaded: false, status: "" };
      throw e;
    }
    if (r.exceptionDetails) {
      throw new Error("evaluate failed: " + JSON.stringify(r.exceptionDetails).slice(0, 600));
    }
    return r.result.value;
  };

  // The page as the check sees it: the notebook inside its frame plus the page's own buttons.
  // The page itself may still be arriving when the first sample is taken, so guard everything.
  const STATE = `(() => {
    const f = document.getElementById("nb");
    const d = f && f.contentDocument;
    const status = document.getElementById("status");
    if (!d || !d.defaultView || !status) {
      return { loaded: false, status: "", visible: document.visibilityState, origin: Math.round(performance.timeOrigin) };
    }
    const code = Array.from(d.querySelectorAll(".jp-CodeCell"));
    const frameRect = f.getBoundingClientRect();
    const notebook = d.querySelector(".jp-Notebook");   // absent until the app has loaded the file
    const toolbar = d.querySelector(".jp-NotebookPanel-toolbar");
    return {
      loaded: true,
      // Identifies this page load: a sample of the previous document must not pass for the new one.
      origin: Math.round(performance.timeOrigin),
      visible: document.visibilityState,
      focused: document.hasFocus(),
      frameWidth: Math.round(frameRect.width),
      notebookWidth: notebook ? Math.round(notebook.getBoundingClientRect().width) : 0,
      cells: d.querySelectorAll(".jp-Notebook .jp-Cell").length,
      prompts: code.map((c) => ((c.querySelector(".jp-InputPrompt") || {}).textContent || "").trim()),
      imgs: d.querySelectorAll(".jp-OutputArea img").length,
      errors: d.querySelectorAll(".jp-OutputArea-error").length,
      kernel: ((d.querySelector(".jp-KernelStatus-icon-container > *") || {}).className || ""),
      kernelName: toolbar ? toolbar.textContent : "",
      // The tab's unsaved-changes mark: outputs count as changes until the notebook saves itself.
      dirty: !!d.querySelector("#jp-main-dock-panel .lm-DockPanel-tabBar .lm-TabBar-tab.jp-mod-dirty"),
      // A dialog that is open, or closed but still drawn (the app removes it a moment later).
      shownDialogs: Array.from(d.querySelectorAll(".jp-Dialog"))
        .filter((x) => x.open || d.defaultView.getComputedStyle(x).display !== "none").length,
      status: status.textContent,
      // The step this page shows, as the page itself names it, and what is drawn of the notebook.
      step: { first: +f.dataset.first, runEnd: +f.dataset.runEnd, last: +f.dataset.last, total: +f.dataset.total },
      codeAt: Array.from(d.querySelectorAll(".jp-Notebook .jp-Cell"))
        .flatMap((c, i) => (c.classList.contains("jp-CodeCell") ? [i] : [])),
      shown: Array.from(d.querySelectorAll(".jp-Notebook .jp-Cell"))
        .flatMap((c, i) => (c.getBoundingClientRect().height > 1 ? [i] : [])),
    };
  })()`;
  const state = () => evaluate(STATE);

  // Click a page element the way a user would: scroll it into view, press and release at its center.
  const clickElement = async (selector) => {
    const pt = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!pt || typeof pt.x !== "number") throw new Error(`no element for ${selector} (page not ready)`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: pt.x, y: pt.y }, sessionId);
    await send(
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x: pt.x, y: pt.y, button: "left", buttons: 1, clickCount: 1 },
      sessionId,
    );
    await send(
      "Input.dispatchMouseEvent",
      { type: "mouseReleased", x: pt.x, y: pt.y, button: "left", buttons: 0, clickCount: 1 },
      sessionId,
    );
    return Date.now();
  };

  const shot = async (name) => {
    if (!shotDir || !name) return;
    const r = await send(
      "Page.captureScreenshot",
      { format: "png", captureBeyondViewport: false },
      sessionId,
    );
    await writeFile(path.join(shotDir, name), Buffer.from(r.data, "base64"));
  };

  const idle = (s) => /success/.test(s.kernel);
  // null = the cell must still be unrun ("[ ]:")
  const promptsAre = (s, expected) =>
    expected.every((n, i) => s.prompts[i] === (n === null ? "[ ]:" : `[${n}]:`));
  const clear = (s) => s.errors === 0 && s.shownDialogs === 0;

  // Poll the page until the condition holds. Each line records whether it held and how long it took.
  const until = async (label, startedAt, pred, timeoutMs, sampleMs = 200) => {
    for (;;) {
      const s = await state();
      if (pred(s)) return void rows.push({ label, ok: true, ms: Date.now() - startedAt, s });
      if (Date.now() - startedAt > timeoutMs) {
        rows.push({ label, ok: false, ms: Date.now() - startedAt, s });
        return;
      }
      await sleep(sampleMs);
    }
  };
  const check = (label, ok, detail) => void rows.push({ label, ok, ms: 0, s: detail || {}, detail });

  // A failed line ends the run: the later lines would only repeat the same failure.
  const stopIfFailed = () => {
    const bad = rows.filter((r) => !r.ok).pop();
    if (bad) throw new Error(`${bad.label}: ${JSON.stringify(bad.s).slice(0, 900)}`);
  };

  // 1. First visit: no cache, no stored notebook.
  const tLoad = Date.now();
  await send("Page.navigate", { url }, sessionId);
  await until(
    "첫 방문: 노트북이 보인다",
    tLoad,
    (s) => s.loaded && s.step.total > 0 && s.cells === (EXPECTED_CELLS || s.step.total),
    120000,
  );
  await sleep(800);
  const first = await state();
  EXPECTED_CELLS = EXPECTED_CELLS || first.step.total;
  check(
    "노트북이 틀 폭을 다 쓴다 (사이드바 숨김)",
    first.notebookWidth >= first.frameWidth - 4,
    { frameWidth: first.frameWidth, notebookWidth: first.notebookWidth },
  );
  const stepCells = Array.from({ length: first.step.last - first.step.first + 1 }, (_, k) => first.step.first + k);
  await until(
    "이 단계의 셀만 보인다",
    Date.now(),
    (s) => s.loaded && s.shown.join() === stepCells.join(),
    10000,
  );
  await until("시작을 방해하는 창이 없다", Date.now(), (s) => s.loaded && s.shownDialogs === 0, 15000);
  await shot("01-first-visit.png");
  stopIfFailed();

  // 2. ▶ on a step page. The first press in a kernel runs every code cell up to the end of the
  //    step (the cells before the step are folded away, but run); a later press runs the step only.
  const codeCount = first.codeAt.length;
  const upto = first.codeAt.filter((i) => i <= first.step.runEnd).length;      // code cells run by the first press
  const before = first.codeAt.filter((i) => i < first.step.first).length;      // of those, the ones before the step
  const afterFirstPress = Array.from({ length: codeCount }, (_, j) => (j < upto ? j + 1 : null));
  const afterSecondPress = afterFirstPress.map((n, j) => (j >= before && j < upto ? upto + (j - before) + 1 : n));
  const pressRun = async (label, expected, timeoutMs, shotName) => {
    const t0 = await clickElement("#nb-run-all");
    await until(
      label,
      t0,
      (s) => idle(s) && promptsAre(s, expected) && clear(s) && s.cells === EXPECTED_CELLS && s.shown.join() === stepCells.join(),
      timeoutMs,
    );
    await shot(shotName);
    stopIfFailed();
  };
  await pressRun("▶ 첫 실행: 앞 단계와 이 단계가 실행된다", afterFirstPress, 240000, "02-first-run.png");
  await pressRun("▶ 다시: 이 단계만 실행된다 (빈 셀이 생기지 않는다)", afterSecondPress, 120000, "03-second-run.png");

  // 3. Restart: the notebook asks for confirmation inside its frame and the page answers it.
  //    Watch the open dialogs and the kernel icon until the new kernel is idle.
  const tRestart = await clickElement("#nb-restart");
  let sawBusy = false;
  let settledMs = null;
  for (;;) {
    const s = await state();
    if (!idle(s)) sawBusy = true;
    if (sawBusy && idle(s) && s.shownDialogs === 0) settledMs = Date.now() - tRestart;
    if (settledMs !== null || Date.now() - tRestart > 90000) {
      rows.push({
        label: "커널 다시 시작 (확인 창이 남지 않는다)",
        ok: sawBusy && settledMs !== null && s.shownDialogs === 0,
        ms: settledMs ?? -1,
        s: { kernel: s.kernel, status: s.status, shownDialogs: s.shownDialogs },
      });
      break;
    }
    await sleep(50);
  }
  await shot("05-after-restart.png");
  stopIfFailed();

  // 4. A fresh kernel counts from 1 again, and the cells before the step run again in it.
  await pressRun("다시 시작 뒤 ▶: 실행 번호가 1부터, 앞 단계부터", afterFirstPress, 120000, "06-after-restart-run.png");
  await pressRun("그 뒤 ▶: 이 단계만", afterSecondPress, 120000);
  // Outputs count as unsaved changes. The notebook has to save itself, or closing or reloading the
  // page asks "leave the page?".
  await until(
    "실행 뒤 자동 저장된다 (탭의 변경 표시가 사라진다)",
    Date.now(),
    (s) => idle(s) && s.dirty === false,
    60000,
  );
  stopIfFailed();

  // 6. Revisit in a background tab. The notebook app then starts without its kernel (nothing is
  //    drawn in a hidden tab), and the page has to clear what the app leaves on screen and start
  //    the kernel on the first ▶.
  const other = await send("Target.createTarget", { url: "about:blank" });
  await send("Target.activateTarget", { targetId: other.targetId });
  const oldOrigin = (await state()).origin;
  const tHidden = Date.now();
  await send("Page.navigate", { url }, sessionId);
  await sleep(400);
  // Loading a target may bring it to the front; keep it a background tab while it loads.
  if ((await state()).visible !== "hidden") await send("Target.activateTarget", { targetId: other.targetId });
  // The old document is hidden too: only a new page load counts as loaded.
  await until(
    "백그라운드 탭에서 열어도 노트북이 보인다",
    tHidden,
    (s) => s.loaded && s.cells === EXPECTED_CELLS && s.visible === "hidden" && s.origin !== oldOrigin,
    120000,
  );
  const revisited = await state();
  check("다시 열면 저장된 실행 결과가 그대로 있다", revisited.prompts[0] !== "[ ]:", {
    prompts: revisited.prompts.join(" "),
    kernelName: /Pyodide/.test(revisited.kernelName) ? "Pyodide" : "No Kernel",
  });
  await sleep(10000);
  await send("Target.activateTarget", { targetId });
  const tShown = Date.now();
  await until(
    "앞으로 가져온 뒤 멈춘 창이 화면에 남지 않는다",
    tShown,
    (s) => s.visible === "visible" && s.loaded && s.shownDialogs === 0,
    30000,
  );
  await shot("07-background-tab.png");
  stopIfFailed();
  // On screen again, the page loads the notebook app a second time and the kernel registers.
  await until(
    "앞으로 가져온 뒤 노트북이 스스로 커널을 얻는다",
    tShown,
    (s) => s.visible === "visible" && s.loaded && s.cells === EXPECTED_CELLS && /Pyodide/.test(s.kernelName),
    120000,
  );
  await shot("08-background-reloaded.png");
  stopIfFailed();

  await pressRun("첫 ▶ 로 커널이 시작되고 앞 단계부터 실행된다", afterFirstPress, 240000, "08-background-recovered.png");
  check("커널이 Pyodide다", /Pyodide/.test((await state()).kernelName));
  await pressRun("그 뒤 ▶: 이 단계만", afterSecondPress, 120000);
} catch (e) {
  failure = String(e && e.stack ? e.stack : e).slice(0, 1500);
} finally {
  try {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ id: 999999, method: "Browser.close" }));
  } catch {
    /* ignore */
  }
  try {
    ws && ws.close();
  } catch {
    /* ignore */
  }
  await sleep(500);
  try {
    child.kill("SIGKILL");
  } catch {
    /* ignore */
  }
  await rm(profile, { recursive: true, force: true });
}

// A run that produced no lines has checked nothing: count it as a failure.
const lastBad = rows.filter((r) => !r.ok).pop() || null;
const passed = failure === null && rows.length > 0 && lastBad === null;
for (const r of rows) {
  const time = r.ms > 0 ? `${String(r.ms).padStart(6)} ms` : "           ";
  const detail = r.detail ? `   (${Object.entries(r.detail).map(([k, v]) => `${k}: ${v}`).join(", ")})` : "";
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${time}  ${r.label}${detail}`);
}
const why =
  failure || (lastBad ? `${lastBad.label}: ${JSON.stringify(lastBad.s).slice(0, 900)}` : "no check produced a result");
console.log(passed ? `\nALL PASS (${rows.length} checks)` : `\nFAILED\n${why}`);
if (!passed && consoleNotes.length) {
  console.log("\nbrowser console (oldest first):");
  for (const line of consoleNotes) console.log("  " + line);
}
process.exit(passed ? 0 : 1);
