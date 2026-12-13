(function () {
  "use strict";
  const frame = document.getElementById("nb");
  const statusEl = document.getElementById("status");
  const runAll = document.getElementById("nb-run-all");
  const restart = document.getElementById("nb-restart");
  const stepButtons = Array.from(document.querySelectorAll("[data-run]"));
  const stepNote = document.getElementById("step-note");

  // A step page shows one step of the notebook: the frame names the cells of the step
  // (data-first … data-last, counted over all cells), the last code cell to run (data-run-end)
  // and the number of cells the notebook had when the page was generated (data-total).
  // The whole notebook is loaded all the same, so what a student changed in an earlier step
  // is what this step runs with.
  const step = frame.dataset.total
    ? { first: +frame.dataset.first, runEnd: +frame.dataset.runEnd, last: +frame.dataset.last, total: +frame.dataset.total }
    : null;
  let stepShown = false;      // the cells outside the step are hidden
  let prefixRan = false;      // the cells before the step have run in the kernel that is up now
  let countOffSince = 0;

  function setStatus(text, state) {
    statusEl.textContent = text;
    statusEl.dataset.state = state || "";
  }

  // The notebook app is on the same origin, so the page may restyle it. On a first visit the app
  // opens its file browser sidebar, which takes a third of the width. This page supplies the
  // guidance, so both sidebars are hidden here and the notebook spans the frame. The app places
  // its boxes itself with inline styles, which is why every rule is marked !important.
  // (The notebook opened in its own tab is not restyled and keeps the full interface.)
  function fitNotebookToFrame() {
    const d = frame.contentDocument;
    if (!d || !d.head) return;
    const style = d.createElement("style");
    style.textContent = `
#jp-main-content-panel > .jp-SideBar,
#jp-main-split-panel > .jp-SideArea,
#jp-main-split-panel > .lm-SplitPanel-handle { display: none !important; }
#jp-main-content-panel > #jp-main-vsplit-panel,
#jp-main-vsplit-panel > #jp-main-split-panel,
#jp-main-split-panel > #jp-main-dock-panel,
#jp-main-dock-panel > *,
#jp-main-dock-panel > .lm-DockPanel-widget > * { left: 0 !important; width: 100% !important; }
/* Closing the notebook's tab would leave an empty frame that the ▶ buttons cannot reach. */
#jp-main-dock-panel > .lm-DockPanel-tabBar .lm-TabBar-tabCloseIcon { display: none !important; }`;
    // A step page: nothing is drawn until the cells outside the step are folded away. Those cells
    // keep a box (of no height) so that they can still be focused and run.
    if (step) style.textContent += `
.jp-Notebook:not(.lab-step-ready) .jp-Cell { visibility: hidden !important; }
.jp-Notebook .jp-Cell.lab-off { height: 0 !important; min-height: 0 !important; margin: 0 !important;
  padding: 0 !important; border: 0 !important; overflow: hidden !important; opacity: 0 !important;
  pointer-events: none !important; }
/* A cell added at the end would shift the cell positions the step is cut by. */
.jp-Notebook-footer { display: none !important; }`;
    d.head.appendChild(style);
  }
  frame.addEventListener("load", () => {
    prefixRan = false;        // a new document means a new kernel
    fitNotebookToFrame();
  });
  fitNotebookToFrame();

  // JupyterLite does not expose its application object to the embedding page, so the page
  // drives the notebook through its own DOM: the cells, the toolbar buttons, the kernel icon.
  function app() {
    const w = frame.contentWindow;
    const d = w && w.document;
    return d && d.readyState === "complete" ? { w, d } : null;
  }

  function nb() {
    const ctx = app();
    if (!ctx) return null;
    const cells = Array.from(ctx.d.querySelectorAll(".jp-Notebook .jp-Cell"));
    const run = ctx.d.querySelector('[data-command="notebook:run-cell-and-select-next"]');
    return cells.length && run ? { w: ctx.w, d: ctx.d, cells, run } : null;
  }

  // A toolbar button built with noFocusOnClick acts on mousedown; the others act on click.
  // Send the whole sequence so either kind fires exactly once.
  function press(w, button) {
    button.dispatchEvent(new w.MouseEvent("mousedown", { bubbles: true, composed: true, cancelable: true, view: w, button: 0, buttons: 1 }));
    button.dispatchEvent(new w.MouseEvent("mouseup", { bubbles: true, composed: true, cancelable: true, view: w, button: 0, buttons: 0 }));
    button.dispatchEvent(new w.MouseEvent("click", { bubbles: true, composed: true, cancelable: true, view: w, button: 0, buttons: 0 }));
  }

  function activateCell(ctx, cell) {
    // Focusing a cell makes it the active one (the notebook listens for focusin) and hands
    // focus to the notebook: its commands act on the notebook that has focus.
    ctx.w.focus();
    cell.focus({ preventScroll: true });
    if (cell.classList.contains("jp-mod-active")) return;
    // Nothing moved — the browser window itself does not have focus. The notebook's own
    // handler also sets the active cell when its border (outside the code editor) is pressed.
    const area = cell.querySelector(".jp-OutputArea") || cell.querySelector(".jp-InputArea") || cell;
    area.dispatchEvent(new ctx.w.MouseEvent("mousedown", { bubbles: true, composed: true, cancelable: true, view: ctx.w, button: 0, buttons: 1 }));
  }

  function isCode(cell) {
    return cell.classList.contains("jp-CodeCell");
  }

  // Run the code cells with the given numbers (0 = first code cell). Each button press runs
  // the active cell and moves down one cell, so markdown cells in between are just re-rendered.
  // The notebook must not end with a code cell: pressing on the last cell inserts a new one.
  function runCodeCells(ctx, numbers) {
    const codes = ctx.cells.filter(isCode);
    const cells = ctx.cells;
    const groups = [];   // [first cell index, last cell index]
    let first = null, prev = null;
    for (const n of [...numbers, null]) {
      if (first === null) { first = prev = n; continue; }
      if (n !== null && n === prev + 1) { prev = n; continue; }
      groups.push([cells.indexOf(codes[first]), cells.indexOf(codes[prev])]);
      first = prev = n;
    }
    return groups.map(([a, b]) => [a, b - a + 1]);
  }

  function run(ctx, start, count) {
    activateCell(ctx, ctx.cells[start]);
    // Each press runs the active cell and moves down at once, so the presses go back to back.
    // No timers in between: a throttled or hidden tab would stretch them out.
    for (let k = 0; k < count; k += 1) press(ctx.w, ctx.run);
  }

  // Fold away the cells outside the step. A notebook whose cell count differs from the original
  // (the student added or removed cells) cannot be cut by position: it is shown whole.
  function showStep(ctx) {
    if (!step) return;
    const matches = ctx.cells.length === step.total;
    countOffSince = matches ? 0 : countOffSince || Date.now();
    if (!matches && Date.now() - countOffSince < 3000) return;   // the cells may still be arriving
    stepShown = matches;
    ctx.cells.forEach((cell, i) => cell.classList.toggle("lab-off", matches && (i < step.first || i > step.last)));
    const notebook = ctx.d.querySelector(".jp-Notebook");
    if (notebook) notebook.classList.add("lab-step-ready");
    if (stepNote) stepNote.hidden = matches;
  }
  // What ▶ runs on a step page: the step, after everything before it on the first run.
  const stepPlan = () => (prefixRan
    ? [[step.first, step.runEnd - step.first + 1]]
    : [[0, step.runEnd + 1]]);

  let ranOnce = false;
  let lastPlan = null;
  let lastPlanAt = -1e12;
  let startWhenReady = null;     // a ▶ pressed before the notebook is in
  const issueRun = (ctx, plan) => {
    ranOnce = true;
    lastPlan = plan;
    lastPlanAt = Date.now();
    lastNotebookInputAt = Date.now();
    for (const [start, count] of plan) run(ctx, start, count);
  };
  const startRun = (plan) => {
    const ctx = nb();
    if (!ctx) {
      // The notebook is still loading (first visit, or being loaded again): keep the request.
      startWhenReady = plan;
      setStatus("노트북이 뜨면 실행한다…", "");
      return;
    }
    issueRun(ctx, plan);
  };

  stepButtons.forEach((b) => b.addEventListener("click", () => {
    const ctx = nb();
    if (ctx) startRun(runCodeCells(ctx, b.dataset.run.split(",").map(Number)));
  }));
  runAll.addEventListener("click", () => {
    const ctx = nb();
    if (!ctx) return;
    if (step && stepShown) {
      startRun(stepPlan());
      prefixRan = true;
      return;
    }
    startRun([[0, ctx.cells.length - 1]]);   // the last cell is markdown: it stays selected, not run
  });
  restart.addEventListener("click", () => {
    const ctx = nb();
    if (!ctx) return;
    const button = ctx.d.querySelector('[data-command="notebook:restart-kernel"]');
    if (!button) return;
    prefixRan = false;
    press(ctx.w, button);
    // The notebook asks for confirmation inside its own window; answer "Restart". Watch for the
    // dialog instead of polling on a timer: a throttled tab would delay the answer.
    const accept = () => {
      const dialog = Array.from(ctx.d.querySelectorAll(".jp-Dialog")).find((x) => /Restart/.test(x.textContent));
      const yes = dialog && dialog.querySelector("button.jp-mod-accept");
      if (!yes) return false;
      yes.click();
      return true;
    };
    if (accept()) return;
    const observer = new MutationObserver(() => {
      if (accept()) observer.disconnect();
    });
    observer.observe(ctx.d.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 10000);
  });

  // A page loaded out of sight (in a background tab, or in a pane that is not being drawn) gives
  // the notebook app no drawing frames, and the app then starts only halfway: its Python kernel
  // never gets registered, so the notebook shows "No Kernel". The app puts up a "Select Kernel"
  // picker that offers nothing, and its "loading is taking a long time" notice may stay as well.
  // - Such leftovers are closed ("keep waiting", never "clear workspace").
  // - A picker that follows a run means the notebook is still without its kernel; loading the app
  //   again now, in view, starts it properly, and the interrupted run is repeated.
  // A picker the student opens from the notebook's own toolbar came right after their pointer,
  // so it is left alone.
  const STALLED_DIALOG = /Select kernel for|taking a long time/;
  const dialogPolicy = new WeakMap();       // dialog element -> the student asked for it
  let lastPointerInNotebook = -1e12;
  let lastNotebookInputAt = -1e12;
  let reloadsLeft = 2;
  let resumePlan = null;
  let staleTimeOrigin = 0;
  let resumeDeadline = 0;

  function watchNotebookInput(ctx) {
    if (ctx.d.labInputWatched) return;
    ctx.d.labInputWatched = true;
    const pointer = () => { lastNotebookInputAt = lastPointerInNotebook = Date.now(); };
    const key = (event) => {
      lastNotebookInputAt = Date.now();
      if (event.key === "Enter") ranOnce = true;   // the student ran a cell with Shift+Enter
    };
    ctx.d.addEventListener("pointerdown", pointer, true);
    ctx.d.addEventListener("keydown", key, true);
  }

  function tendDialogs(ctx) {
    watchNotebookInput(ctx);
    const afterPointer = Date.now() - lastPointerInNotebook < 2000;
    for (const dialog of ctx.d.querySelectorAll(".jp-Dialog")) {
      if (!dialogPolicy.has(dialog)) dialogPolicy.set(dialog, afterPointer);
      if (dialogPolicy.get(dialog) || !STALLED_DIALOG.test(dialog.textContent)) continue;
      const picker = /Select kernel for/.test(dialog.textContent);
      if (picker && reloadsLeft > 0 && Date.now() - lastNotebookInputAt < 10000) {
        reloadsLeft -= 1;
        // The new kernel starts empty, so a step is repeated together with what comes before it.
        resumePlan = Date.now() - lastPlanAt < 10000
          ? (step && stepShown ? [[0, step.runEnd + 1]] : lastPlan)
          : null;
        staleTimeOrigin = ctx.w.performance.timeOrigin;
        resumeDeadline = Date.now() + 60000;
        setStatus("커널을 찾지 못해 노트북을 다시 띄운다…", "");
        ctx.w.location.reload();
        return;
      }
      if (!dialog.open) dialog.style.display = "none";   // already closed, only still drawn
      const reject = dialog.querySelector("button.jp-mod-reject");
      if (reject) reject.click();
    }
  }

  // After that reload: once the new notebook has its kernel, repeat what was asked for.
  function resumeRun(ctx, notebook) {
    if (!resumePlan) return false;
    if (Date.now() > resumeDeadline) {
      // The reload did not happen or the kernel did not come up: give up, but keep the page alive.
      resumePlan = null;
      setStatus("노트북을 다시 띄우지 못했다 — 페이지를 새로고침하면 다시 열린다", "closed");
      return false;
    }
    if (ctx.w.performance.timeOrigin === staleTimeOrigin) return true;   // old document still there
    const toolbar = ctx.d.querySelector(".jp-NotebookPanel-toolbar");
    if (!notebook || !toolbar || !/Pyodide/.test(toolbar.textContent)) {
      setStatus("노트북을 다시 띄운다…", "");
      return true;
    }
    const plan = resumePlan;
    resumePlan = null;
    // Counted as a fresh request, so a picker that follows can trigger the remaining reload.
    lastPlan = plan;
    lastPlanAt = Date.now();
    lastNotebookInputAt = Date.now();
    for (const [start, count] of plan) run(notebook, start, count);
    if (step) prefixRan = true;
    return false;
  }

  // Kernel state of the embedded notebook, read from its kernel icon. Before the first run
  // there is no kernel yet and the icon is a spinner too, so that state is reported separately.
  // Frames only arrive while the page is being drawn, so their arrival tells a hidden load from
  // one that is on screen.
  let lastFrameAt = 0;
  requestAnimationFrame(function tick() { lastFrameAt = Date.now(); requestAnimationFrame(tick); });
  let panelEmptySince = 0;
  let noKernelSince = 0;
  let stalledSince = 0;
  let reloadedHalfStart = false;
  setInterval(() => {
    const ctx = app();
    if (!ctx) { setStatus("노트북을 불러오는 중…", ""); return; }
    tendDialogs(ctx);
    const notebook = nb();
    if (resumeRun(ctx, notebook)) return;
    if (!notebook) {
      // The app draws its main panel before the notebook lands in it: "closed" only after a while.
      const panel = ctx.d.getElementById("jp-main-dock-panel");
      if (panel && !panel.querySelector(".lm-DockPanel-widget")) {
        panelEmptySince = panelEmptySince || Date.now();
        if (Date.now() - panelEmptySince > 8000) {
          setStatus("노트북이 닫혔다 — 페이지를 새로고침하면 다시 열린다", "closed");
          return;
        }
      } else {
        panelEmptySince = 0;
      }
      setStatus("노트북을 불러오는 중…", "");
      return;
    }
    showStep(notebook);
    const icon = notebook.d.querySelector(".jp-KernelStatus-icon-container > *");
    const cls = icon ? icon.className : "";
    panelEmptySince = 0;
    if (startWhenReady) {
      const plan = startWhenReady;
      startWhenReady = null;
      issueRun(notebook, plan);
    }
    // A notebook that arrived while the page was out of sight stays without its kernel (see
    // tendDialogs). Now that the page is being drawn, loading it again starts the kernel, and
    // the student does not have to find that out by pressing ▶.
    const toolbarText = (notebook.d.querySelector(".jp-NotebookPanel-toolbar") || {}).textContent || "";
    if (!ranOnce && !reloadedHalfStart && Date.now() - lastFrameAt < 1000 && /No Kernel/.test(toolbarText)) {
      noKernelSince = noKernelSince || Date.now();
      if (Date.now() - noKernelSince > 5000) {
        reloadedHalfStart = true;
        noKernelSince = 0;
        setStatus("노트북을 다시 띄운다 — 페이지가 보이지 않는 동안 불려와 멈춰 있었다", "");
        ctx.w.location.reload();
        return;
      }
    } else {
      noKernelSince = 0;
    }
    // The kernel reports an error when it could not fetch the Python runtime (no internet, or the
    // CDN did not answer); cells then wait forever with [*]. The icon spins while the runtime is
    // being fetched and while cells run.
    // A waiting kernel with a cell still at [*] is stuck as well: the notebook app has lost that
    // cell's reply (seen once on a heavily loaded machine, and when the runtime failed to load).
    // Nothing in the notebook moves again until the kernel is restarted.
    const queued = Array.from(notebook.d.querySelectorAll(".jp-CodeCell .jp-InputPrompt"))
      .some((p) => /\[\*\]/.test(p.textContent));
    stalledSince = queued && /success/.test(cls) ? stalledSince || Date.now() : 0;
    if (/error|dead/.test(cls)) setStatus("파이썬이 시작되지 않았다 — 인터넷 연결을 확인한 뒤 ↻ 커널 다시 시작", "down");
    else if (stalledSince && Date.now() - stalledSince > 15000) setStatus("셀이 실행을 끝내지 못했다 — ↻ 커널 다시 시작 뒤 다시 실행한다", "down");
    else if (!ranOnce) setStatus("준비됨 — ▶ 를 누르면 파이썬이 시작된다", "ready");
    else if (/success/.test(cls)) setStatus("실행 가능", "ready");
    else if (/none/.test(cls)) setStatus("커널이 없다 — ▶ 를 누르면 파이썬이 시작된다", "ready");
    else setStatus("실행 중… (첫 실행은 환경을 내려받아 오래 걸린다)", "");
  }, 500);
})();
