// 기획 편집기 앱 한 바퀴 점검 — yarn studio-app-check (A안 ②, CLAUDE.md 1-b)
//   yarn test:studio 는 편집기를 브라우저로 열어 보는 것 → 이것은 실제 앱(Electron)으로:
//   새 프로젝트 → 정맥주사 연습을 심호흡으로 → [검사 저장] + AI 음성 만들기(설치본 엔진) → 다시 열기 → 내보내기 2종을 바깥 요청 없이 열어 끝까지
// 필요한 것: 음성 엔진(yarn fetch-engine, PC 마다 한 번). 앱 코드는 스크립트가 먼저 빌드함 (electron-vite build)
// 저장 창·묻는 창은 시험용으로 바꿔 둠 (파일은 임시 폴더, 저장할 곳을 묻는 횟수는 셈). 앱 데이터도 임시 폴더라 사용자 복구본은 그대로
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';

const APP = join(import.meta.dirname, '..');
const require = createRequire(join(APP, 'package.json'));
const { _electron: electron, chromium } = require('@playwright/test');
const step = (m) => console.log('·', new Date().toLocaleTimeString(), m);
const problems = [];

// 앱 데이터(복구본·로그)는 점검용 임시 폴더에 (SS_USER_DATA, src/main/index.ts) → 사용자 복구본을 건드리지 않음
const OUT = mkdtempSync(join(tmpdir(), 'studio-app-check-'));
const USER_DATA = join(OUT, 'user-data');
const recDir = join(USER_DATA, 'recovery');
const PROJ = join(OUT, 'check.ssproj');
const kinds = (page) => page.evaluate(() => store.contents.map((c) => c.exam.slice(0, 4) + ':' + fixedPracticeStep(c).practiceKind).join(' '));

// ---- 1. 앱 ----
const app = await electron.launch({ args: [APP], cwd: APP, env: { ...process.env, SS_USER_DATA: USER_DATA } });
let exported;
try {
  await app.evaluate(({ dialog }, p) => {
    globalThis.__msgs = [];
    // 저장할 곳을 묻는 횟수를 셈 (새 프로젝트 첫 저장에서만 물어야 함)
    globalThis.__saveAsks = 0;
    dialog.showSaveDialog = async () => { globalThis.__saveAsks++; return { canceled: false, filePath: p }; };
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
    dialog.showMessageBox = async (...a) => {
      const o = a.find((x) => x && typeof x === 'object' && 'message' in x);
      globalThis.__msgs.push(o.message);
      return { response: 0 };
    };
  }, PROJ);
  const page = await app.firstWindow();
  page.on('pageerror', (e) => problems.push('편집기: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('patch skipped')) problems.push('편집기: ' + m.text().slice(0, 200)); });
  page.on('dialog', (d) => d.accept().catch(() => {}));
  const ready = () => page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await ready();
  await page.waitForTimeout(1500);
  step(`새 프로젝트: ${await kinds(page)}`);
  // 기관 정보 (11-10): 앱이 병원 팩 hospital.json(개발 때 hospitals/<HOSPITAL 또는 SampleHospital>)을 window.__hvHospital 로 넘기고 새 프로젝트가 그 값
  const hospitalFile = JSON.parse(await readFile(join(APP, '..', 'hospitals', process.env.HOSPITAL || 'SampleHospital', 'hospital.json'), 'utf8'));
  const info = await page.evaluate(() => ({ passed: window.__hvHospital || null, hospital: store.site.brand.hospital, footnote: store.site.home.footnote }));
  step(`기관 정보: ${info.hospital} · ${info.footnote}`);
  if (!info.passed || info.passed.name !== hospitalFile.name || info.hospital !== hospitalFile.name || info.footnote !== (hospitalFile.footnote || `© ${hospitalFile.name} · 병원 방문 지원 콘텐츠`)) problems.push(`기관 정보가 hospital.json 과 다름: ${JSON.stringify(info)}`);

  // 정맥주사 → 심호흡 (화면에서 눌러서), 횟수 1
  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedIvStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedIvStep(c).id);
  });
  await page.waitForTimeout(800);
  await page.click('.v15-step-editor [data-v15-action="event-change"]');
  await page.click('#modal-root label:has-text("심호흡")');
  await page.click('#modal-root [data-v15-action="practice-kind-confirm"]');
  await page.waitForTimeout(400);
  await page.fill('[data-practice-set="count"]', '1');
  await page.press('[data-practice-set="count"]', 'Tab');
  await page.waitForTimeout(400);
  step(`고름: ${await kinds(page)} · 고친 것 ${await page.evaluate(() => window.appIsDirty())}`);

  // 다른 검사(채혈)도 고침 → [검사 저장] 한 번에 둘 다 저장되어야 함 (검사 하나만 저장되던 것)
  await page.evaluate(() => { const c = store.contents.find((x) => fixedBloodStep(x)), s = fixedBloodStep(c); s.practiceSettings = { ...s.practiceSettings, hold: { ...s.practiceSettings.hold, seconds: 7 } }; commit(c); });
  const asks = () => app.evaluate(() => globalThis.__saveAsks);

  // 검사 저장 (화면과 같은 길: 저장 → 확인 창) + AI 음성
  const before = await page.evaluate(() => (store.site.ttsClips?.list || []).map((x) => x.text));
  await page.evaluate(() => v15SaveExam());
  await page.click('#modal-root [data-action="v26-save-ok"]');
  const t0 = Date.now();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(2000);
    const st = await page.evaluate(() => ({ running: V24.running, queue: V24.queue.length }));
    if (!st.running && !st.queue && i > 2) break;
  }
  const made = await page.evaluate(() => (store.site.ttsClips?.list || []).map((x) => x.text));
  const added = made.filter((t) => !before.includes(t));
  step(`AI 음성 ${Math.round((Date.now() - t0) / 1000)}초: ${JSON.stringify(added)}`);
  if (!['시작을 누르고 동그라미와 함께 숨 쉬어요.', '들이마셔요', '내쉬어요', '숨을 천천히 잘 쉬었어요!'].every((t) => made.includes(t))) problems.push('심호흡 AI 음성이 다 만들어지지 않음');
  if (await page.evaluate(() => window.appIsDirty())) problems.push('저장 뒤에도 고친 것이 남음');
  step(`저장: ${statSync(PROJ).size} 바이트 · 저장할 곳 물음 ${await asks()}번`);
  if ((await asks()) !== 1) problems.push('새 프로젝트 첫 저장에서 저장할 곳을 ' + (await asks()) + '번 물음');
  // 왼쪽 아래 안내 칸에 저장한 파일 이름
  const where = await page.evaluate(() => document.querySelector('[data-app-file]')?.textContent || '');
  step(`저장 위치 표시: ${where.replace(/\s+/g, ' ')}`);
  if (!where.includes('check.ssproj')) problems.push('왼쪽 아래에 저장 위치(파일 이름)가 안 보임');

  // 다시 열기
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[1].click());
  await page.waitForTimeout(800);
  await ready();
  await page.waitForTimeout(1500);
  const reopened = await kinds(page);
  step(`다시 엶: ${reopened} · 고친 것 ${await page.evaluate(() => window.appIsDirty())} · 물은 것 ${JSON.stringify(await app.evaluate(() => globalThis.__msgs))}`);
  if (!reopened.includes('위내시경:breathe')) problems.push('다시 열었더니 심호흡이 아님');
  const bloodSecs = await page.evaluate(() => fixedBloodStep(store.contents.find((x) => fixedBloodStep(x))).practiceSettings.hold.seconds);
  step(`다시 엶: 채혈 가만히 있기 ${bloodSecs}초`);
  if (bloodSecs !== 7) problems.push('[검사 저장] 한 번에 다른 검사(채혈)의 고친 것이 저장되지 않음');

  // 기획 [불러오기]로 저장한 .ssproj 를 사본으로 추가
  const count0 = await page.evaluate(() => store.contents.length);
  await page.evaluate(() => { pendingFile = { type: 'import', scope: '', replace: null }; });
  await page.setInputFiles('#file-picker', PROJ);
  await page.waitForSelector('#modal-root input[name="import-mode"]', { timeout: 15_000 });
  await page.check('#modal-root input[name="import-mode"][value="copy"]'); // 사이트 설정이 든 파일은 "전체 교체"가 먼저 골라져 있음
  await page.evaluate(() => acceptImport());
  await page.waitForTimeout(800);
  const imported = await page.evaluate(() => store.contents.filter((c) => c.name.includes('불러온 사본')).map((c) => c.exam.slice(0, 4) + ':' + fixedPracticeStep(c).practiceKind).join(' '));
  step(`불러옴: ${count0}개 → ${await page.evaluate(() => store.contents.length)}개 · ${imported}`);
  if (!imported.includes('위내시경:breathe')) problems.push('.ssproj 불러오기가 안 됨');

  // [불러오기] .ssproj "전체 교체" = 그 파일을 연 것과 같음 → 저장할 곳을 다시 묻지 않음
  const asked0 = await asks();
  // 앞의 사본 추가도 바로 파일에 저장됨 → 지금 파일의 검사 수 = 화면의 검사 수 (고친 것이 없을 때)
  const fileCount = (await page.evaluate(() => window.appIsDirty())) ? null : await page.evaluate(() => store.contents.length);
  await page.waitForTimeout(800);
  await page.evaluate(() => { document.getElementById('file-picker').value = ''; pendingFile = { type: 'import', scope: '', replace: null }; });
  await page.setInputFiles('#file-picker', PROJ);
  await page.waitForSelector('#modal-root input[name="import-mode"]', { timeout: 15_000 }).catch(async (err) => {
    step('전체 교체 창이 안 뜸 · 창: ' + JSON.stringify(await page.evaluate(() => (document.querySelector('#modal-root')?.innerText || '').slice(0, 200))) + ' · 알림: ' + JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.innerText).slice(-2))));
    throw err;
  });
  await page.check('#modal-root input[name="import-mode"][value="replace"]');
  await page.evaluate(() => acceptImport());
  await page.waitForTimeout(1500);
  const afterReplace = { count: await page.evaluate(() => store.contents.length), dirty: await page.evaluate(() => window.appIsDirty()), asked: (await asks()) - asked0 };
  step(`전체 교체로 불러옴: 검사 ${afterReplace.count}개 · 고친 것 ${afterReplace.dirty} · 저장할 곳 물음 ${afterReplace.asked}번`);
  if (afterReplace.asked) problems.push('.ssproj 전체 교체로 불러온 뒤 저장할 곳을 물음');
  if (fileCount !== null && afterReplace.count !== fileCount) problems.push('전체 교체 뒤 검사 수가 ' + afterReplace.count + ' (파일은 ' + fileCount + ')');
  if (afterReplace.dirty) problems.push('전체 교체로 불러온 뒤 고친 것이 남음');

  // 내보내기 2종 (화면의 내보내기와 같은 함수)
  exported = await page.evaluate(async () => {
    const snap = userExportSnapshot();
    const html = buildPlayerHTML(snap.list, snap.assets, { site: snap.site });
    const files = await v20ServerFiles(html);
    const b64 = (u8) => { let t = ''; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(t); };
    return { html, files: files.map((f) => ({ name: f.name, b64: b64(f.data) })) };
  });

  // 저장 안 하고 창 닫기 → 묻는 창에서 [저장하고 닫기] → 파일에 저장한 뒤 닫힘 (다음에 열면 고친 값)
  await page.evaluate(() => { const c = store.contents.find((x) => fixedBloodStep(x)), s = fixedBloodStep(c); s.practiceSettings = { ...s.practiceSettings, hold: { ...s.practiceSettings.hold, seconds: 4 } }; commit(c); });
  const closed = app.waitForEvent('close', { timeout: 180_000 });
  await app.evaluate(({ dialog, BrowserWindow }) => {
    dialog.showMessageBoxSync = () => 0; // 저장하고 닫기
    BrowserWindow.getAllWindows()[0].close();
  });
  await closed;
  const again = await electron.launch({ args: [APP], cwd: APP, env: { ...process.env, SS_USER_DATA: USER_DATA } });
  try {
    await again.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
      dialog.showMessageBox = async () => ({ response: 0 });
    }, PROJ);
    const p2 = await again.firstWindow();
    await p2.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
    await again.evaluate(({ Menu }) => Menu.getApplicationMenu().items[0].submenu.items[1].click());
    await p2.waitForTimeout(800);
    await p2.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
    await p2.waitForTimeout(1500);
    const secs = await p2.evaluate(() => fixedBloodStep(store.contents.find((x) => fixedBloodStep(x))).practiceSettings.hold.seconds);
    step(`저장하고 닫기 → 다시 엶: 채혈 가만히 있기 ${secs}초`);
    if (secs !== 4) problems.push('[저장하고 닫기]로 닫았는데 고친 것이 저장되지 않음');
  } finally {
    await again.close().catch(() => {});
  }
} catch (err) {
  problems.push('앱: ' + err.message);
} finally {
  await app.close().catch(() => {});
}

// ---- 2. 내보낸 것을 이 PC 안 서버로만 열기 (바깥 주소는 막고 셈) ----
if (exported) {
  writeFileSync(join(OUT, 'user.html'), exported.html);
  for (const f of exported.files) {
    mkdirSync(dirname(join(OUT, 'zip', f.name)), { recursive: true });
    writeFileSync(join(OUT, 'zip', f.name), Buffer.from(f.b64, 'base64'));
  }
  step(`내보냄: 사용자용 HTML ${(exported.html.length / 1048576).toFixed(1)}MB · 서버 ZIP 파일 ${exported.files.length}개`);
  const TYPES = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'audio/webm', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
  const server = createServer(async (req, res) => {
    try {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const data = await readFile(join(OUT, p));
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ channel: 'msedge' });
  try {
    for (const [name, path] of [['사용자용 HTML', 'user.html'], ['서버 ZIP', 'zip/index.html']]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const outside = [];
      await ctx.route('**/*', (route) => {
        const u = route.request().url();
        if (u.startsWith(base) || /^(data|blob):/.test(u)) return route.continue();
        outside.push(u);
        return route.abort();
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => problems.push(name + ': ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error') problems.push(name + ': ' + m.text().slice(0, 160)); });
      await page.goto(base + path, { waitUntil: 'load' });
      // 처음 설정 창(기본 끔)을 켠 파일이면 건너뜀 (뜨고 0.7초 안에 누른 것은 무시). 화면이 바뀌고 0.7초 안에 누른 것도 무시하므로 0.8초씩 기다림
      if (await page.locator('.our-setup').waitFor({ timeout: 4000 }).then(() => true, () => false)) {
        await page.waitForTimeout(800);
        await page.click('[data-our="setup-skip"]');
      }
      await page.waitForTimeout(800);
      await page.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
      // 11-09 오늘의 미션: 처음에 미션 안내 창 → [시작하기]. 안내 단계의 미션 연습(누르기·가만히 있기)은 연습 먼저 하기(기본 켬)라 해야 [다음]이 열림
      for (let i = 0; i < 40 && !(await page.$('.kind-layout[data-kind="breathe"]')); i++) {
        await page.waitForTimeout(800);
        if (await page.locator('[data-our="mission-start"]:visible').count()) {
          await page.click('[data-our="mission-start"]');
          continue;
        }
        const ready = page.locator('.kind-layout[data-practice-state="ready"]');
        const kind = (await ready.count()) ? await ready.getAttribute('data-kind') : null;
        if (kind === 'tapArea') await page.locator(`[data-kind-part="${await page.locator('[data-kind-target]').getAttribute('data-kind-target')}"]`).dispatchEvent('click');
        if (kind === 'hold') {
          const b = await page.locator('[data-kind-hold]').boundingBox();
          await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
          await page.mouse.down();
        }
        if (kind) {
          const ok = await page
            .waitForFunction(() => document.querySelector('.kind-layout')?.dataset.practiceState === 'success', null, { timeout: 15_000 })
            .then(() => true, () => false);
          if (kind === 'hold') await page.mouse.up();
          if (!ok) problems.push(`${name}: 미션 연습(${kind})이 끝나지 않음`);
          continue;
        }
        await page.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
      }
      await page.click('[data-kind-act="start"]');
      const done = await page
        .waitForFunction(() => document.querySelector('.kind-layout')?.dataset.practiceState === 'success', null, { timeout: 15_000 })
        .then(() => true, () => false);
      step(`${name}: 심호흡 ${done ? '끝까지 됨' : '안 끝남'} · 바깥 요청 ${outside.length}`);
      if (!done) problems.push(name + ': 심호흡이 끝나지 않음');
      if (outside.length) problems.push(name + ': 바깥 요청 ' + outside.slice(0, 3).join(', '));
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}

if (existsSync(recDir)) step('참고: 점검용 복구본이 남았었음 (임시 폴더째 지움)');
rmSync(OUT, { recursive: true, force: true });
console.log(problems.length ? '✗ 확인 필요\n  ' + problems.join('\n  ') : '✓ 통과');
process.exit(problems.length ? 1 : 0);
