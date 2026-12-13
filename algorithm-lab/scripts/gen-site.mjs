#!/usr/bin/env node
// gen-site.mjs — data/chapters/ch*.json 에서 prototype/index.html 과 prototype/ch*.html 을 생성한다.
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(root, "data", "chapters");
const outDir = path.join(root, "prototype");

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const files = (await readdir(dataDir)).filter((f) => /^ch\d+\.json$/.test(f)).sort();
// 주차 순서는 교재 목차와 선수 지식을 따른다. 기존 chNN URL은 유지한다.
const courseOrder = [
  "ch01", "ch02", "ch03", "ch04", "ch05", "ch15", "ch06",
  "ch07", "ch08", "ch09", "ch16", "ch10", "ch11", "ch12",
  "ch13", "ch17", "ch18", "ch19", "ch20", "ch21", "ch22", "ch23", "ch14",
];
if (courseOrder.length !== files.length ||
    new Set(courseOrder).size !== files.length ||
    courseOrder.some((id) => !files.includes(id + ".json"))) {
  throw new Error("courseOrder and chapter files must match");
}
const chapters = await Promise.all(
  courseOrder.map(async (id, index) => {
    const data = JSON.parse(await readFile(path.join(dataDir, id + ".json"), "utf8"));
    return { ...data, week: index + 1 };
  }),
);

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230f766e'/%3E%3Ctext x='5' y='22' font-family='monospace' font-size='16' font-weight='700' fill='%23ffffff'%3E%3E_%3C/text%3E%3C/svg%3E";
const THEME_STYLE =
  ":root{--logo-bg: #0f766e; --logo-fg: #ffffff; --accent: #0f766e; --accent-strong: #115e59; --accent-soft: #ccfbf1;}@media (prefers-color-scheme: dark){:root{--accent: #5eead4; --accent-strong: #99f6e4; --accent-soft: #134e4a; --accent-text: #042f2e;}}";

function renderTopbar(current) {
  const tocItems = chapters
    .map(
      (c) =>
        `          <li><a href="${c.id}.html"${current && current.id === c.id ? ' aria-current="page"' : ""}><span class="toc-num">${c.week}</span><span>${esc(c.title)}</span></a></li>`,
    )
    .join("\n");
  const navItems = chapters
    .map(
      (c) =>
        `        <a href="${c.id}.html"${current && current.id === c.id ? ' aria-current="page"' : ""} title="${esc(c.clrs)} · ${esc(c.title)}">${c.week}</a>`,
    )
    .join("\n");
  const summaryLabel = current
    ? `<span class="toc-num">${current.week}주</span><span class="toc-title">${esc(current.title)}</span>`
    : `<span class="toc-num">목차</span><span>CLRS 4판 · ${chapters.length}주</span>`;
  return `  <div class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="index.html"><span class="logo" aria-hidden="true">&gt;_</span><span>Algorithm Lab</span></a>
      <details class="toc">
        <summary>${summaryLabel}<span class="toc-caret" aria-hidden="true">▾</span></summary>
        <ol class="toc-menu">
${tocItems}
        </ol>
      </details>
      <nav class="chapnav" aria-label="주차 바로가기">
${navItems}
      </nav>
    </div>
  </div>`;
}

// 1. Hub index.html
const byPart = new Map();
for (const c of chapters) {
  if (!byPart.has(c.part)) byPart.set(c.part, []);
  byPart.get(c.part).push(c);
}

const partSections = Array.from(byPart.entries())
  .map(([part, list]) => {
    const cards = list
      .map(
        (c) => `        <a class="chap-card" href="${c.id}.html">
          <div class="chap-card-top">
            <span class="chap-num">${c.week}주차</span>
            <span class="chap-clrs">${esc(c.clrs)}</span>
          </div>
          <h3>${esc(c.title)}</h3>
          <p>${esc(c.short)}</p>
          <div class="chap-meta">실습 ${c.steps.length}단계 <span aria-hidden="true">→</span></div>
        </a>`,
      )
      .join("\n");
    return `      <section class="part-block">
        <h2>${esc(part)}</h2>
        <div class="chap-grid">
${cards}
        </div>
      </section>`;
  })
  .join("\n");

const indexHtml = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Algorithm Lab — CLRS 4판 알고리즘 실습</title>
  <link rel="icon" href="${FAVICON}">
  <link rel="stylesheet" href="css/style.css">
  <style>${THEME_STYLE} .toc-title{min-width:0;overflow:hidden;text-overflow:ellipsis;}</style>
  <style>
    .part-block { margin: 28px 0; }
    .part-block h2 { font-size: 1.05rem; color: var(--accent-strong); border-bottom: 1px solid var(--border, #e2e8f0); padding-bottom: 6px; margin-bottom: 14px; }
    .chap-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap: 14px; }
    .chap-card { display: flex; flex-direction: column; gap: 6px; padding: 16px; border-radius: 10px; border: 1px solid var(--border, #d8dee4); text-decoration: none; color: inherit; background: var(--panel, Canvas); transition: border-color .15s, transform .15s; }
    .chap-card:hover { border-color: var(--accent); transform: translateY(-1px); }
    .chap-card-top { display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; font-weight: 600; }
    .chap-num { color: var(--accent); }
    .chap-clrs { padding: 2px 7px; border-radius: 999px; background: var(--accent-soft); color: var(--accent-text, var(--accent-strong)); font-size: 0.76rem; }
    .chap-card h3 { margin: 2px 0 0; font-size: 1.02rem; }
    .chap-card p { margin: 0; font-size: 0.88rem; opacity: .82; line-height: 1.45; }
    .chap-meta { margin-top: auto; padding-top: 8px; font-size: 0.78rem; opacity: .7; }
  </style>
</head>
<body>
${renderTopbar(null)}

  <div class="page">
    <header class="hero">
      <div class="hero-text">
        <p class="eyebrow">CLRS 4판 · ${chapters.length}주</p>
        <h1>알고리즘을 실행하며 배우는 수업</h1>
        <p class="lead">정렬과 그래프 탐색부터 NP-완전성과 근사 알고리즘까지, 개념을 읽고 Jupyter 노트북의 입력을 바꿔 결과를 확인합니다.</p>
        <div class="hero-actions">
          <a class="btn primary" href="ch01.html">1주차 실습 시작</a>
          <a class="btn" href="#weeks">전체 강의 목차</a>
        </div>
        <p class="hero-stats">브라우저에서 실행하려면 인터넷 연결이 필요합니다. 각 주차에서 .ipynb 파일도 받을 수 있습니다.</p>
      </div>
      <div class="hero-term">
        <div class="term-bar"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>6주차 예제 · 트리 탐색</span></div>
        <pre><span class="p">In [1]</span> print(walk(tree, "A", True))
['A', 'B', 'C', 'D', 'E', 'F']

<span class="p">In [2]</span> print(walk(tree, "A", False))
['A', 'B', 'D', 'E', 'C', 'F']</pre>
      </div>
    </header>

    <main id="weeks" style="display: block;">
${partSections}
    </main>
    <footer class="notes">
      <p>선수 지식은 Python 함수·리스트, 기초 자료구조, 이산수학입니다. 합과 확률 표기가 필요하면 교재 부록 A–C를, 행렬 연산은 부록 D를 참고하세요.</p>
      <p>교재: Cormen, Leiserson, Rivest, Stein, <em>Introduction to Algorithms</em>, 4th ed., MIT Press, 2022.</p>
    </footer>
  </div>
</body>
</html>
`;

await writeFile(path.join(outDir, "index.html"), indexHtml, "utf8");

// 2. 주차별 실습 페이지
for (let i = 0; i < chapters.length; i += 1) {
  const c = chapters[i];
  const prev = i > 0 ? chapters[i - 1] : null;
  const next = i + 1 < chapters.length ? chapters[i + 1] : null;
  const notebookPath = c.notebook.split("/").map(encodeURIComponent).join("/");
  const pagerLinks = [
    prev ? `<a class="prev" href="${prev.id}.html">← ${prev.week}주차</a>` : "",
    next ? `<a class="next" href="${next.id}.html">${next.week}주차 →</a>` : "",
    `<a href="notebooks/lab/index.html?path=${encodeURIComponent(c.notebook)}" target="_blank" rel="noopener">JupyterLab 새 탭 ↗</a>`,
    `<a href="notebooks/files/${notebookPath}" download>.ipynb 받기</a>`,
  ]
    .filter(Boolean)
    .join(" ");

  const stepItems = c.steps
    .map(
      (s) => `            <li>
              <div class="cmd"><button type="button" data-run="${esc(s.run)}" title="노트북 셀 실행 (${esc(s.run)})" aria-label="${esc(s.label)} 실행">▶</button><code>${esc(s.label)}</code></div>
              <p>${esc(s.desc)}</p>
            </li>`,
    )
    .join("\n");

  const summaryItems = (c.summary || []).map((line) => `        <li>${esc(line)}</li>`).join("\n");
  const qaItems = (c.qa || [])
    .map(
      (item) =>
        `      <details><summary>${esc(item.q)}</summary><p>${esc(item.a)}</p></details>`,
    )
    .join("\n");

  const chHtml = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${c.week}주차 ${esc(c.title)} · Algorithm Lab</title>
  <link rel="icon" href="${FAVICON}">
  <link rel="stylesheet" href="css/style.css">
  <style>${THEME_STYLE} .toc-title{min-width:0;overflow:hidden;text-overflow:ellipsis;}</style>
  <style>
    .machine { flex: 1 1 720px; }
    .guide { flex: 0 1 340px; }
    .nb-frame { display: block; width: 100%; height: min(84vh, 920px); border: 0; background: Canvas; }
  </style>
</head>
<body>
${renderTopbar(c)}

  <div class="page">
    <header class="page-head">
      <div class="page-head-top">
        <span class="eyebrow">${c.week}주차 · ${esc(c.part)} · CLRS 4판 ${esc(c.clrs)}</span>
        <nav class="pager" aria-label="주차 이동">${pagerLinks}</nav>
      </div>
      <h1>${esc(c.title)}</h1>
      <div class="lead"><p>${esc(c.short)} <span class="muted">·</span> <a href="#notes-${esc(c.id)}">핵심 정리 ↓</a></p></div>
    </header>

    <main>
      <section class="machine">
        <div class="toolbar">
          <button id="nb-run-all" type="button">▶ 모두 실행</button>
          <button id="nb-restart" type="button">↻ 커널 다시 시작</button>
          <span id="status" role="status" data-state="">노트북을 불러오는 중…</span>
        </div>
        <div class="term-window">
          <div class="term-bar" aria-hidden="true"><span class="dots"><i></i><i></i><i></i></span><span>${esc(c.notebook)} · JupyterLite — 내 브라우저 안에서 실행된다</span></div>
          <iframe id="nb" class="nb-frame" src="notebooks/lab/index.html?path=${encodeURIComponent(c.notebook)}" title="노트북 — ${esc(c.title)}"></iframe>
        </div>
        <div class="hint"><p>첫 실행 때는 브라우저가 파이썬 실행 환경(Pyodide)과 패키지를 내려받아 시간이 더 걸린다. 고친 노트북은 자기 브라우저 저장소에만 남는다.</p></div>
      </section>

      <aside class="guide">
        <section class="ex-panel">
          <h2>노트북 실험 <span class="muted">${esc(c.notebook)}</span></h2>
          <h3>실행 순서</h3>
          <ol class="steps">
${stepItems}
          </ol>
          <p class="callout">노트북 안의 셀을 직접 고쳐도 된다. 셀을 고른 뒤 <code>Shift+Enter</code>로 실행하고, 꼬였으면 <strong>↻ 커널 다시 시작</strong> 뒤 다시 실행한다.</p>
        </section>
      </aside>
    </main>

    <article class="notes" id="notes-${esc(c.id)}">
      <h2>핵심 정리</h2>
      <ul>
${summaryItems}
      </ul>
      ${c.exercise ? `<h2>제출 실습</h2><p>${esc(c.exercise)}</p>` : ""}
      <h2>확인 문제</h2>
${qaItems}
    </article>
  </div>

  <script src="js/lab-notebook.js" defer></script>
</body>
</html>
`;

  await writeFile(path.join(outDir, `${c.id}.html`), chHtml, "utf8");
}

console.log(`Generated index.html + ${chapters.length} chapter pages in ${outDir}`);
