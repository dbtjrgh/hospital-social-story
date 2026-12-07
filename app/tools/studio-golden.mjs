// 기획 편집기 점검 — 아이 화면 코드가 고친 뒤에도 빠진 것 없이 만들어지나 (A안 ②, CLAUDE.md 1-b)
//   yarn studio-golden save   지금 상태를 기준선으로 저장
//   yarn studio-golden check  기준선과 비교 (기본)
//
// 왜: app/studio/index.html 의 아이 화면 코드는 serviceRuntime 을 문자열로 만든 뒤 덧붙인 층들이 "찾아 바꾸기"로 고침 (약 70곳).
//   찾을 글이 없으면 묶음은 경고(patch skipped)만 남기고 빠지고, 검사 없는 replace 는 아무 표시 없이 빠짐.
//   → 본문을 고칠 때마다 이 도구로 (1) 경고 0 (2) 기준선에 있던 줄이 하나도 안 사라졌는지 봄. 더한 줄만 있어야 함.
// 보는 것 3가지: 사용자용 HTML / 미리보기 HTML / 서버 배포용 ZIP 의 index.html
// 방법: Edge 를 화면 없이 띄워 file:// 로 편집기를 엶 (브라우저 모드 = 기획 기본 내용, 앱의 복구본·설정과 상관없음)
// 기준선은 app/node_modules/.cache/studio-golden/ (git 에는 안 올림 → PC 마다 save 부터. test-results 는 Playwright 가 돌 때마다 비워서 안 씀)
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const APP = join(import.meta.dirname, '..');
const require = createRequire(join(APP, 'package.json'));
const { chromium } = require('@playwright/test');
const STUDIO = join(APP, 'studio', 'index.html');
const OUT = join(APP, 'node_modules', '.cache', 'studio-golden');
const VARIANTS = ['user', 'preview', 'zip'];

const mode = process.argv[2] ?? 'check';
if (mode !== 'save' && mode !== 'check') {
  console.log('쓰는 법: yarn studio-golden save | check');
  process.exit(1);
}

/** 내용(검사 데이터·사진·글꼴)은 빼고 코드만 줄 단위로 */
function codeLines(html) {
  return html
    .replace(/(<script id="story-data" type="application\/json">)[\s\S]*?(<\/script>)/, '$1[story-data]$2')
    .replace(/[A-Za-z0-9+/=]{200,}/g, '[b64]')
    .split('\n')
    .map((line) => line.trimEnd());
}

/** a 에는 있는데 b 에는 없는 줄 (같은 줄이 여러 번이면 개수까지) */
function missing(a, b) {
  const left = new Map();
  for (const line of b) left.set(line, (left.get(line) ?? 0) + 1);
  const out = [];
  for (const line of a) {
    const n = left.get(line) ?? 0;
    if (n > 0) left.set(line, n - 1);
    else out.push(line);
  }
  return out;
}

const browser = await chromium.launch({ channel: 'msedge' });
const messages = [];
const errors = [];
let built;
try {
  const page = await browser.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'warning' || msg.type() === 'error') messages.push(`${msg.type()}: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(pathToFileURL(STUDIO).toString());
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60000 });
  built = await page.evaluate(async () => {
    const user = buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) });
    const preview = buildPlayerHTML(clone(previewContents()), clone(store.assets), { preview: true, startNode: 'home', bridgeToken: 'golden' });
    const files = await v20ServerFiles(user);
    const zip = new TextDecoder().decode(files.find((f) => f.name === 'index.html').data);
    return { user, preview, zip };
  });
  // console 이벤트는 늦게 올 수 있음 → 한 번 더 왕복한 뒤 읽음
  await page.evaluate(() => 0);
} finally {
  await browser.close();
}

const skipped = messages.filter((m) => m.includes('patch skipped'));
const others = messages.filter((m) => !m.includes('patch skipped'));
let fail = skipped.length > 0 || errors.length > 0;
console.log(`patch skipped ${skipped.length} · 화면 오류 ${errors.length} · 다른 경고 ${others.length}`);
for (const m of [...skipped, ...errors.map((e) => `pageerror: ${e}`), ...others]) console.log('  ' + m.slice(0, 300));

mkdirSync(OUT, { recursive: true });
for (const name of VARIANTS) {
  const lines = codeLines(built[name]);
  const file = join(OUT, `${name}.txt`);
  if (mode === 'save') {
    writeFileSync(file, lines.join('\n'), 'utf8');
    console.log(`${name}: 기준선 저장 ${lines.length}줄`);
    continue;
  }
  if (!existsSync(file)) {
    console.log(`${name}: 기준선이 없어요 → yarn studio-golden save`);
    fail = true;
    continue;
  }
  const base = readFileSync(file, 'utf8').split('\n');
  const removed = missing(base, lines);
  const added = missing(lines, base);
  console.log(`${name}: ${lines.length}줄 · 사라진 줄 ${removed.length} · 더한 줄 ${added.length}`);
  for (const line of removed.slice(0, 20)) console.log('  - ' + line.trim().slice(0, 160));
  if (removed.length > 20) console.log(`  … ${removed.length - 20}줄 더`);
  for (const line of added.slice(0, 10)) console.log('  + ' + line.trim().slice(0, 160));
  if (added.length > 10) console.log(`  … ${added.length - 10}줄 더`);
  if (removed.length) fail = true;
}

if (mode === 'check') console.log(fail ? '✗ 확인 필요 (사라진 줄이 맞게 바뀐 것이면 save 로 기준선을 새로)' : '✓ 통과');
process.exit(fail ? 1 : 0);
