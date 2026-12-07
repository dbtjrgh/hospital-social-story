// 연습 종류 고르기 점검 (A안 ②, CLAUDE.md 1-b) — yarn test:studio
//   편집기(app/studio/index.html)를 브라우저 모드로 열어 데이터 · 편집 칸 · 아이 화면 · AI 음성 문장 · 내보내기를 확인
//   편집기 코드는 기본 JS 라 이 파일도 JS (page.evaluate 안에서 편집기 전역 이름 store·UI 등을 그대로 씀)
//   아이 화면은 AI 음성 걷기와 같은 V22_WALK_HEAD(시간 25배속, 읽은 문장을 window.__hvSaid 에 모음)를 붙여서 빨리 돌림
//   (걷기용은 화면이 늘 보이는 것으로 고정 → 시험에서는 window.__testHidden 으로 숨김을 흉내 낼 수 있게 그 한 곳만 바꿈)
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { devices, expect, test, webkit } from '@playwright/test';
import QRCode from 'qrcode';

const STUDIO = pathToFileURL(join(process.cwd(), 'studio', 'index.html')).toString();

/** 편집기를 열고 기본 내용이 뜰 때까지. 화면 오류·패치 빠짐 경고를 모아 돌려줌 */
async function openStudio(page) {
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('patch skipped')) problems.push(m.type() + ': ' + m.text());
  });
  await page.goto(STUDIO);
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  // 고친 것 판정의 기준점(V24)은 열고 0.3초 뒤에 잡힘 → 그 뒤에 고침
  await page.waitForTimeout(1200);
  return problems;
}

/** 11-09 나머지 4종 기본 내용은 안내 단계 2개씩이 오늘의 미션 연습(부위 고르기 · 가만히 있기 · 숨 참기, 편집기 OUR_EXAM_MISSION_STEPS).
    고정 연습 하나만 보는 시험은 그 단계를 안내 단계로 되돌리고 감 (미션 연습은 아래 "오늘의 미션 4종" 시험에서) */
const plainGuideSteps = (page) => page.evaluate(() => {
  for (const c of store.contents) if (v15Kind(c) !== 'xray') for (const s of c.steps) if (s !== fixedPracticeStep(c) && ourIsPractice(c, s)) ourMakeExtra(c, s, '');
});

/** 연습 먼저 하기(기본 켬, 11-06 기획): 연습 전에는 [다음]이 잠기고 이유를 보여 줌 */
const expectNextGated = async (child) => {
  await expect(child.locator('#pNext')).toBeDisabled();
  await expect(child.locator('#pNext')).toHaveText('먼저 연습해 봐요');
};

/** 화면 숨김·보임 흉내 */
const setHidden = (child, hidden) => child.evaluate((h) => { window.__testHidden = h; document.dispatchEvent(new Event('visibilitychange')); }, hidden);

/** 정맥주사 연습 단계를 편집기에서 고름 */
async function selectIvPractice(page) {
  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedIvStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedIvStep(c).id);
  });
  await page.waitForTimeout(500);
}

/** [연습 변경] 창에서 종류를 골라 적용 */
async function pickKind(page, name) {
  await page.click('.v15-step-editor [data-v15-action="event-change"]');
  await page.click(`#modal-root label:has-text("${name}")`);
  await page.click('#modal-root [data-v15-action="practice-kind-confirm"]');
  await page.waitForTimeout(300);
}

/** 칸이 없는 내용의 기본 연습 = PDF 쪽 연습 (A안 결정 2). 엑스레이는 숨 참기 3단계 (11-06 스토리보드 XR 12) */
const DEFAULT_KINDS = { xray: 'breathHold', ultrasound: 'tapArea', ecg: 'placePads', blood: 'hold', iv: 'sequence' };
/** 검사별 연습 종류 {xray: …} (편집기 안에서 부름: 검사 내용 목록을 받음) */
function kindsByExam(list) {
  const kind = (find) => { const c = list.find((x) => find(x)); return c ? find(c).practiceKind : null; };
  return { xray: kind(fixedXrayStep), ultrasound: kind(fixedUltrasoundStep), ecg: kind(fixedEcgStep), blood: kind(fixedBloodStep), iv: kind(fixedIvStep) };
}
const kindsOf = (page) => page.evaluate(`(${kindsByExam})(store.contents)`);

test('아이 화면 코드: 패치가 빠지지 않고, 스크립트를 끊는 글이 없음', async ({ page }) => {
  const problems = await openStudio(page);
  const sizes = await page.evaluate(async () => {
    const user = buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) });
    const preview = buildPlayerHTML(clone(previewContents()), clone(store.assets), { preview: true, startNode: 'home', bridgeToken: 'test' });
    const zip = await v20ServerFiles(user);
    return { user: user.length, preview: preview.length, zip: zip.length, closer: serviceRuntime.toString().includes('</' + 'script') };
  });
  await page.evaluate(() => 0);
  expect(sizes.closer, '아이 화면 코드 안에 </script 가 있으면 HTML 이 깨짐').toBe(false);
  expect(sizes.user).toBeGreaterThan(1_000_000);
  expect(sizes.zip).toBeGreaterThan(2);
  expect(problems).toEqual([]);
});

test('데이터: 칸이 없는 내용은 검사마다 PDF 쪽 연습, 고른 종류는 저장 형식으로 다시 열어도 남음', async ({ page }) => {
  const problems = await openStudio(page);
  // 새 프로젝트: 초음파 고정 연습("숨 참기 연습" 단계)은 11-10부터 제목대로 숨 참기 (젤 바를 곳 누르기는 젤 바르는 단계로). 칸이 없는 옛 파일은 아래처럼 PDF 쪽 연습
  expect(await kindsOf(page)).toEqual({ ...DEFAULT_KINDS, ultrasound: 'breathHold' });
  expect(await page.evaluate(() => store.contents.some((c) => v24ExamDirty(c))), '열자마자 고친 것 없음').toBe(false);

  const r = await page.evaluate(() => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'breathe';
    ensurePractice(s, iv);
    const raw = projectData(store.contents);
    const back = normalizeProject(raw).contents.find((c) => c.id === iv.id);
    const rs = raw.contents.find((c) => c.id === iv.id).steps.find((x) => x.id === s.id);
    // 새 버전 앱의 모르는 종류 + 틀린 값
    rs.practiceKind = 'future-kind';
    rs.practiceSettings = { v: 2, 'future-kind': { a: 1 }, breathe: { count: 99, ready: 5 } };
    const unknown = fixedIvStep(normalizeProject(raw).contents.find((c) => c.id === iv.id));
    rs.practiceKind = 'breathe';
    const fixed = fixedIvStep(normalizeProject(raw).contents.find((c) => c.id === iv.id));
    // 빈 문구
    rs.practiceSettings = { v: 1, breathe: { count: 2, ready: '   ', success: '' } };
    const blank = fixedIvStep(normalizeProject(raw).contents.find((c) => c.id === iv.id));
    return { dirty: v24ExamDirty(iv), back: fixedIvStep(back), unknown, fixed, blank };
  });
  // 칸이 없는 옛 파일 (저장 형식에서 종류·설정 칸을 다 지우고 다시 엶)
  const old = await page.evaluate(`(${kindsByExam})(normalizeProject((() => {
    const raw = projectData(store.contents);
    for (const c of raw.contents) for (const x of c.steps) { delete x.practiceKind; delete x.practiceSettings; }
    return raw;
  })()).contents)`);
  expect(r.dirty).toBe(true);
  expect(r.back.practiceKind).toBe('breathe');
  expect(r.back.practiceSettings.breathe).toEqual({ count: 3, ready: '시작을 누르고 동그라미와 함께 숨 쉬어요.', success: '숨을 천천히 잘 쉬었어요!' });
  expect(r.unknown.practiceKind, '모르는 종류는 지우지 않음').toBe('future-kind');
  expect(r.unknown.practiceSettings['future-kind']).toEqual({ a: 1 });
  expect(r.fixed.practiceSettings.breathe.count, '범위 밖 횟수는 기본값').toBe(3);
  expect(r.fixed.practiceSettings.breathe.ready).toBe('시작을 누르고 동그라미와 함께 숨 쉬어요.');
  expect(r.fixed.practiceSettings.v, '앞선 형식 번호는 그대로').toBe(2);
  expect(r.blank.practiceSettings.breathe, '빈 문구는 기본 문구').toEqual({ count: 2, ready: '시작을 누르고 동그라미와 함께 숨 쉬어요.', success: '숨을 천천히 잘 쉬었어요!' });
  expect(old, '칸이 없는 옛 파일도 검사마다 PDF 쪽 연습').toEqual(DEFAULT_KINDS);
  expect(problems).toEqual([]);
});

test('편집기: [연습 변경]으로 고르고 되돌리면 고친 것 없음, 횟수는 1~5', async ({ page }) => {
  const problems = await openStudio(page);
  await selectIvPractice(page);
  const dirty = () => page.evaluate(() => v24ExamDirty(current()));
  await expect(page.locator('.v15-step-editor'), '정맥주사 기본 = 순서 고르기').toContainText('연습 종류 · 순서 고르기');
  await pickKind(page, '심호흡');
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 심호흡');
  await expect(page.locator('[data-practice-set="count"]')).toHaveValue('3');
  await expect(page.locator('.v15-step-editor .practice-read-mode'), '기본 연습 문구 칸은 숨김').toHaveCount(0);
  expect(await dirty()).toBe(true);
  await pickKind(page, '순서 고르기');
  expect(await dirty(), '손대지 않고 되돌리면 고친 것 없음').toBe(false);
  await pickKind(page, '기본 연습');
  await expect(page.locator('.v15-step-editor')).toContainText('연습 시간 (초)');
  expect(await dirty(), '기획 기본 연습으로 바꾸면 고친 것').toBe(true);

  await pickKind(page, '심호흡');
  await page.fill('[data-practice-set="count"]', '7');
  await page.press('[data-practice-set="count"]', 'Tab');
  await expect(page.locator('[data-practice-set="count"]')).toHaveValue('5');
  await page.fill('[data-practice-set="count"]', '2');
  await page.press('[data-practice-set="count"]', 'Tab');
  expect(await page.evaluate(() => fixedIvStep(current()).practiceSettings.breathe.count)).toBe(2);
  // 기본 연습으로 갔다 와도 고친 횟수는 남음
  await pickKind(page, '기본 연습');
  await pickKind(page, '심호흡');
  await expect(page.locator('[data-practice-set="count"]')).toHaveValue('2');
  // 칸을 비우면 이전 값
  await page.fill('[data-practice-set="count"]', '');
  await page.press('[data-practice-set="count"]', 'Tab');
  await expect(page.locator('[data-practice-set="count"]')).toHaveValue('2');
  // 단계 목록 줄에도 고른 연습 이름
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '심호흡 연습' })).not.toHaveCount(0);
  // 검사 저장 뒤 다른 단계를 눌러도 고친 것 없음
  await page.evaluate(() => v24Save(current().id, false));
  expect(await dirty()).toBe(false);
  await page.evaluate(() => { v15Selection(current().steps[0].id); render(); });
  await page.waitForTimeout(300);
  expect(await dirty(), '저장 뒤 다른 단계를 눌러도 저장 전이 아님').toBe(false);
  await selectIvPractice(page);
  // 오른쪽 미리보기도 심호흡 화면
  await expect(page.frameLocator('#preview-iframe').locator('.kind-layout')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('편집기: 심호흡 ①·③ 문구 칸 — 듣기 · 기본 문구 · 글자 수, 비우면 기본 문구', async ({ page }) => {
  const problems = await openStudio(page);
  const READY = '시작을 누르고 동그라미와 함께 숨 쉬어요.', SUCCESS = '숨을 천천히 잘 쉬었어요!';
  await selectIvPractice(page);
  await pickKind(page, '심호흡');
  const ready = page.locator('[data-practice-copy="ready"]'), success = page.locator('[data-practice-copy="success"]');
  const count = (key) => page.locator(`[data-practice-copy-count="${key}"]`);
  const saved = () => page.evaluate(() => ({ ...fixedIvStep(current()).practiceSettings.breathe }));
  const dirty = () => page.evaluate(() => v24ExamDirty(current()));
  const bodyBefore = await page.evaluate(() => fixedIvStep(current()).body);

  // 처음 = 기본 문구, 글자 수 30·20
  await expect(ready).toHaveValue(READY);
  await expect(success).toHaveValue(SUCCESS);
  await expect(ready).toHaveAttribute('maxlength', '30');
  await expect(success).toHaveAttribute('maxlength', '20');
  await expect(count('ready')).toHaveText(`${READY.length} / 30자`);
  await expect(count('success')).toHaveText(`${SUCCESS.length} / 20자`);
  await expect(page.locator('.v15-step-editor')).toContainText('"들이마셔요", "내쉬어요"');
  // 심호흡으로 바꾼 것까지 저장해 두고, 그 뒤 문구만 보며 고친 것 판정
  await page.evaluate(() => v24Save(current().id, false));
  expect(await dirty()).toBe(false);

  // ① 고치기 → 데이터 · 글자 수 · 오른쪽 미리보기
  const MINE = '동그라미를 보며 숨 쉬어 봐요.';
  await ready.fill(MINE);
  await expect(count('ready')).toHaveText(`${MINE.length} / 30자`);
  expect((await saved()).ready).toBe(MINE);
  expect(await dirty()).toBe(true);
  await expect(page.frameLocator('#preview-iframe').locator('#storyTitle')).toHaveText(MINE);
  expect(await page.evaluate(() => fixedIvStep(current()).body), '기본 연습 문구 처리기(step.body)와 섞이지 않음').toBe(bodyBefore);

  // [기본 문구] → 처음 글, 고친 것 없음
  await page.click('[data-practice-copy-reset="ready"]');
  await expect(ready).toHaveValue(READY);
  await expect(count('ready')).toHaveText(`${READY.length} / 30자`);
  expect((await saved()).ready).toBe(READY);
  expect(await dirty(), '기본 문구로 되돌리면 고친 것 없음').toBe(false);

  // 비우면 저장 값은 기본 문구, 칸을 떠나면 칸에도 기본 문구
  await success.fill('');
  await expect(count('success')).toHaveText('0 / 20자');
  expect((await saved()).success).toBe(SUCCESS);
  await success.press('Tab');
  await expect(success).toHaveValue(SUCCESS);
  await expect(count('success')).toHaveText(`${SUCCESS.length} / 20자`);

  // [듣기] = 칸에 있는 글
  await page.evaluate(() => { window.__said = []; window.v17Say = (t) => window.__said.push(t); });
  await success.fill('잘했어요, 최고!');
  await page.click('[data-practice-copy-say="success"]');
  await page.click('[data-practice-copy-say="ready"]');
  expect(await page.evaluate(() => window.__said)).toEqual(['잘했어요, 최고!', READY]);

  // 기본 연습으로 갔다 와도 고친 문구는 남음
  await pickKind(page, '기본 연습');
  await pickKind(page, '심호흡');
  await expect(success).toHaveValue('잘했어요, 최고!');
  expect(problems).toEqual([]);
});

test('아이 화면: 심호흡을 끝까지 하고, 진행 중에는 다음이 막히고, 멈추면 더 읽지 않음', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const html = await page.evaluate(() => {
    const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'breathe';
    s.practiceSettings = { ...s.practiceSettings, breathe: { count: 2 } };
    ensurePractice(s, iv);
    const site = clone(store.site);
    site.story.autoRead = true;
    site.story.audioEnabled = true;
    site.features.practiceGate = true;
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  const lay = child.locator('.kind-layout');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(child.locator('#storyTitle')).toHaveText('시작을 누르고 동그라미와 함께 숨 쉬어요.');
  // 연습 먼저 하기(이 시험에서 켬): 연습 전에는 [다음]이 잠기고 이유를 보여 줌
  await expect(child.locator('#pNext')).toBeDisabled();
  await expect(child.locator('#pNext')).toHaveText('먼저 연습해 봐요');
  await expect(child.locator('.practice-execution'), '다른 층의 타이머 보조 스크립트가 붙는 자리는 안 씀').toHaveCount(0);
  await expect.poll(async () => (await said()).includes('시작을 누르고 동그라미와 함께 숨 쉬어요.'), { message: '들어오면 ① 을 읽음' }).toBe(true);

  const before = (await said()).length;
  await child.click('[data-kind-act="start"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'running');
  await expect(child.locator('#pNext')).toBeDisabled();
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await expect(child.locator('#storyTitle')).toHaveText('숨을 천천히 잘 쉬었어요!');
  await expect(child.locator('.kind-dot.on')).toHaveCount(2);
  await expect(child.locator('#pNext')).toBeEnabled();
  await expect.poll(async () => (await said()).slice(before)).toEqual(['들이마셔요', '내쉬어요', '들이마셔요', '내쉬어요', '숨을 천천히 잘 쉬었어요!']);
  // 진행 중 [다시 듣기] = 지금 숨 신호
  await child.click('[data-kind-act="again"]');
  await child.click('[data-kind-act="start"]');
  await child.waitForTimeout(20);
  const beforeSay = (await said()).length;
  await child.click('[data-kind-act="say"]');
  expect((await said())[beforeSay]).toMatch(/^(들이마셔요|내쉬어요)$/);
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  // 다음으로 가면 확인 도장에 고른 연습 이름 (숨 참기·팔 고정 이름이 아님)
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('심호흡 연습');
  await child.click('[data-p="prev"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');

  // 멈추기
  await child.click('[data-kind-act="start"]');
  await child.waitForTimeout(60);
  await child.click('[data-kind-act="stop"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  const stopped = (await said()).length;
  await child.waitForTimeout(600); // 25배속 15초
  expect((await said()).length, '멈춘 뒤 남은 예약이 읽지 않음').toBe(stopped);

  // 진행 중에 화면이 숨으면(다른 탭) 처음 상태로 (원래 연습처럼)
  await child.click('[data-kind-act="start"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'running');
  await setHidden(child, true);
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await setHidden(child, false);

  // 진행 중에 다른 단계로 가면 남은 예약이 그 화면에서 읽지 않음
  await child.click('[data-kind-act="start"]');
  await child.click('[data-p="prev"]');
  const left = (await said()).length;
  await child.waitForTimeout(600);
  expect((await said()).slice(left).filter((t) => /들이마셔요|내쉬어요|잘 쉬었어요/.test(t))).toEqual([]);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('연습 이름: 편집기 PRACTICE_KINDS 한 곳만 바꾸면 편집기·아이 화면이 같이 바뀜', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  expect(await page.evaluate(() => serviceRuntime.toString().includes('심호흡 연습')), '아이 화면 코드에 이름을 따로 적지 않음').toBe(false);
  await page.evaluate(() => { PRACTICE_KINDS.breathe.name = '숨 쉬기'; });
  await selectIvPractice(page);
  await pickKind(page, '숨 쉬기');
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 숨 쉬기');
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '숨 쉬기 연습' })).not.toHaveCount(0);

  const html = await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }).replace('<head>', '<head>' + V22_WALK_HEAD));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '숨 쉬기 연습');
  await child.click('[data-kind-act="start"]');
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await child.click('#pNext');
  await expect(child.locator('.v14-moment'), '확인 도장').toContainText('숨 쉬기 연습');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 심전도에서 심호흡을 골라도 심전도 문구를 읽지 않음 (탭 돌아옴·소리 켜기)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const r = await page.evaluate(() => {
    const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
    const ecg = store.contents.find((c) => fixedEcgStep(c)), s = fixedEcgStep(ecg);
    s.practiceKind = 'breathe';
    ensurePractice(s, ecg);
    const site = clone(store.site);
    site.story.autoRead = true;
    site.story.audioEnabled = true;
    return { exam: ecg.exam, html: buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk) };
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(r.html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: r.exam }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  await expect(child.locator('.kind-layout')).toHaveCount(1);
  await child.waitForTimeout(300);
  const before = await child.evaluate(() => window.__hvSaid.length);
  await setHidden(child, true);
  await setHidden(child, false);
  // 진행 중에 숨기면 처음 상태로, 숨긴 동안 더 읽지 않음
  await child.click('[data-kind-act="start"]');
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'running');
  await setHidden(child, true);
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'ready');
  const hiddenAt = await child.evaluate(() => window.__hvSaid.length);
  await child.waitForTimeout(600);
  expect(await child.evaluate(() => window.__hvSaid.length), '숨긴 동안 읽지 않음').toBe(hiddenAt);
  await setHidden(child, false);
  const shown = await child.evaluate(() => window.__hvSaid.length);
  await child.click('[data-p="sound"]');
  await child.click('[data-p="sound"]');
  await child.waitForTimeout(300);
  expect(await child.evaluate((n) => window.__hvSaid.slice(n), shown), '다시 보이거나 소리를 켜도 심전도 문구를 읽지 않음').toEqual([]);
  void before;
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'ready');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 심호흡 문장이 모이고, 안 쓰게 된 타이머 문장은 빠짐', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(async () => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(iv);
    s.practiceKind = 'breathe';
    ensurePractice(s, iv);
    const after = await v24CollectExam(iv);
    // 편집기에서 ①·③ 문구를 고치면 고친 글로 만듦
    s.practiceSettings = { ...s.practiceSettings, breathe: { count: 1, ready: '동그라미를 보며 숨 쉬어 봐요.', success: '잘했어요, 최고!' } };
    ensurePractice(s, iv);
    const edited = await v24CollectExam(iv);
    return { added: after.filter((t) => !before.includes(t)), removed: before.filter((t) => !after.includes(t)), edited };
  });
  expect(r.added.sort()).toEqual(['내쉬어요', '들이마셔요', '숨을 천천히 잘 쉬었어요!', '시작을 누르고 동그라미와 함께 숨 쉬어요.'].sort());
  expect(r.removed.length).toBeGreaterThan(0);
  expect(r.edited).toEqual(expect.arrayContaining(['동그라미를 보며 숨 쉬어 봐요.', '잘했어요, 최고!']));
  expect(r.edited, '고치기 전 문구는 안 만듦').not.toContain('시작을 누르고 동그라미와 함께 숨 쉬어요.');
  expect(r.edited).not.toContain('숨을 천천히 잘 쉬었어요!');
  expect(problems).toEqual([]);
});

const SEQ_READY = '빛나는 카드부터 차례로 빈칸에 넣어요.', SEQ_SUCCESS = '순서를 다 알았어요!';
const SEQ_ITEMS = ['고무줄 묶기', '솜으로 닦기', '주사 바늘 넣기 (따끔)', '테이프 붙이기'];

test('순서 고르기 데이터·편집기: 카드 칸(2~6개 · 15자 · 같은 이름 없음), 문구 칸, 미리보기', async ({ page }) => {
  const problems = await openStudio(page);
  // 데이터: 틀린 카드 목록은 기본 카드로, 빈 문구는 기본 문구로
  const r = await page.evaluate(() => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    const keep = { kind: s.practiceKind, set: s.practiceSettings };
    const fixWith = (items) => {
      s.practiceKind = 'sequence';
      s.practiceSettings = { v: 1, sequence: { items, ready: '', success: '다 했어요!' } };
      ensurePractice(s, iv);
      return s.practiceSettings.sequence;
    };
    const def = fixWith(undefined);
    def.items.push('바꿔 봄'); // 기본값 배열을 같이 쓰지 않는지
    const out = {
      def, ok: fixWith(['하나', '둘', '셋']).items, one: fixWith(['하나']).items, seven: fixWith(['1', '2', '3', '4', '5', '6', '7']).items,
      dup: fixWith(['하나', '하나']).items, long: fixWith(['가'.repeat(16), '둘']).items, text: fixWith('하나').items, nul: fixWith(null).items,
      defaults: PRACTICE_KINDS.sequence.defaults.items,
    };
    s.practiceKind = keep.kind;
    s.practiceSettings = keep.set;
    return out;
  });
  expect(r.def).toEqual({
    items: [...SEQ_ITEMS, '바꿔 봄'], ready: SEQ_READY, success: '다 했어요!',
    showIcons: true, icons: { '고무줄 묶기': 'pressure', '솜으로 닦기': 'cold', '주사 바늘 넣기 (따끔)': 'sting', '테이프 붙이기': 'touch' },
  });
  expect(r.defaults, '기본값은 그대로').toEqual(SEQ_ITEMS);
  expect(r.ok).toEqual(['하나', '둘', '셋']);
  for (const k of ['one', 'seven', 'dup', 'long', 'text', 'nul']) expect(r[k], k).toEqual(SEQ_ITEMS);

  // 편집기
  await selectIvPractice(page);
  await pickKind(page, '순서 고르기');
  const box = page.locator('[data-practice-items]'), cnt = page.locator('[data-practice-items-count]');
  const items = () => page.evaluate(() => fixedIvStep(current()).practiceSettings.sequence.items);
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 순서 고르기');
  await expect(box).toHaveValue(SEQ_ITEMS.join('\n'));
  await expect(cnt).toHaveText('4 / 6개');
  await expect(page.locator('[data-practice-copy="ready"]')).toHaveValue(SEQ_READY);
  await expect(page.locator('[data-practice-copy="success"]')).toHaveValue(SEQ_SUCCESS);
  await expect(page.locator('.v15-step-editor')).toContainText('"다음은 ○○예요"');
  await expect(page.frameLocator('#preview-iframe').locator('.kind-layout[data-kind="sequence"]')).toHaveCount(1);
  // 3장으로 (앞뒤 빈칸·빈 줄은 뺌) → 저장 · 미리보기
  await box.fill('손 씻기\n  고무줄 묶기 \n\n솜으로 닦기');
  await expect(cnt).toHaveText('3 / 6개');
  expect(await items()).toEqual(['손 씻기', '고무줄 묶기', '솜으로 닦기']);
  await expect(page.frameLocator('#preview-iframe').locator('.kind-slot')).toHaveCount(3);
  await box.press('Tab');
  await expect(box, '괜찮은 카드는 칸을 떠나도 그대로 (빈 줄·빈칸만 정리)').toHaveValue('손 씻기\n고무줄 묶기\n솜으로 닦기');
  expect(await items()).toEqual(['손 씻기', '고무줄 묶기', '솜으로 닦기']);
  await box.click();
  // 문제가 있으면 이유를 보여 주고 저장 안 함, 칸을 떠나면 저장된 카드로
  await box.fill('손 씻기');
  await expect(cnt).toContainText('2개 이상');
  await box.fill('하나\n하나');
  await expect(cnt).toContainText('이름이 같은 카드');
  await box.fill('가'.repeat(16) + '\n둘');
  await expect(cnt).toContainText('15자까지');
  expect(await items()).toEqual(['손 씻기', '고무줄 묶기', '솜으로 닦기']);
  await box.press('Tab');
  await expect(box).toHaveValue('손 씻기\n고무줄 묶기\n솜으로 닦기');
  await expect(cnt).toHaveText('3 / 6개');
  // 기본 연습으로 갔다 와도 남음 · 단계 목록 이름
  await pickKind(page, '기본 연습');
  await pickKind(page, '순서 고르기');
  await expect(box).toHaveValue('손 씻기\n고무줄 묶기\n솜으로 닦기');
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '순서 고르기 연습' })).not.toHaveCount(0);
  expect(problems).toEqual([]);
});

test('아이 화면: 순서 고르기 — 노란 테두리, 틀린 카드는 제자리 + "다음은 ○○예요", 다 넣으면 ③', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const html = await page.evaluate(() => {
    const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'sequence';
    ensurePractice(s, iv);
    const site = clone(store.site);
    site.story.autoRead = true;
    site.story.audioEnabled = true;
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  const lay = child.locator('.kind-layout[data-kind="sequence"]'), title = child.locator('#storyTitle');
  const card = (i) => child.locator(`[data-kind-card="${i}"]`);
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(SEQ_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '순서 고르기 연습');
  await expectNextGated(child);
  await expect.poll(async () => (await said()).includes(SEQ_READY), { message: '들어오면 ① 을 읽음' }).toBe(true);

  // 섞여 있음 (늘 같은 모양, 맞는 순서는 아님) · 노란 테두리는 칸 하나 · 카드 하나
  const order = await child.locator('[data-kind-card]').evaluateAll((bs) => bs.map((b) => b.dataset.kindCard));
  expect(order).not.toEqual(['0', '1', '2', '3']);
  expect(order.slice().sort()).toEqual(['0', '1', '2', '3']);
  await expect(child.locator('.kind-slot[data-next="true"]')).toHaveCount(1);
  await expect(child.locator('[data-kind-card][data-next="true"]')).toHaveText('고무줄 묶기');
  const cardBox = await card(0).boundingBox();
  expect(cardBox.height, '누르는 곳 64px 이상').toBeGreaterThanOrEqual(64);

  const before = (await said()).length;
  // 차례가 아닌 카드 → 들어가지 않고 안내만
  await card(2).click();
  await expect(title).toHaveText('처음은 고무줄 묶기예요.');
  await expect(child.locator('.kind-slot[data-filled="true"]')).toHaveCount(0);
  await expect(card(2)).toBeEnabled();
  // 맞는 카드 → 칸에 들어가고 ① 로 돌아감
  await card(0).click();
  await expect(child.locator('.kind-slot').first()).toContainText('고무줄 묶기');
  await expect(card(0)).toBeDisabled();
  await expect(title).toHaveText(SEQ_READY);
  await expect(child.locator('[data-kind-card][data-next="true"]')).toHaveText('솜으로 닦기');
  await card(3).click();
  await expect(title).toHaveText('다음은 솜으로 닦기예요.');
  // [다시 듣기] = 지금 제목
  await child.click('[data-kind-act="say"]');
  await card(1).click();
  await card(2).click();
  await card(3).click();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(SEQ_SUCCESS);
  await expect(child.locator('.kind-slot[data-filled="true"]')).toHaveCount(4);
  await expect(child.locator('.kind-seq-cards')).toBeHidden();
  await expect(child.locator('[data-kind-act="again"]')).toBeVisible();
  await expect.poll(async () => (await said()).slice(before)).toEqual([
    '처음은 고무줄 묶기예요.', '고무줄 묶기', '다음은 솜으로 닦기예요.', '다음은 솜으로 닦기예요.', '솜으로 닦기', '주사 바늘 넣기, 따끔', SEQ_SUCCESS,
  ]);

  // 다시 해 보기 → 처음 상태
  await child.click('[data-kind-act="again"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(child.locator('.kind-slot[data-filled="true"]')).toHaveCount(0);
  await expect(child.locator('.kind-seq-cards')).toBeVisible();
  // 화면이 숨으면 처음 상태로 (기획의 다른 연습과 같음)
  await card(0).click();
  await setHidden(child, true);
  await setHidden(child, false);
  await expect(child.locator('.kind-slot[data-filled="true"]')).toHaveCount(0);
  // 다 하고 다음으로 → 확인 도장에 연습 이름
  for (const i of [0, 1, 2, 3]) await card(i).click();
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('순서 고르기 연습');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 순서 고르기 끌어다 놓기 — 칸에 놓으면 들어감, 칸 밖이면 안내, 차례가 아니면 "다음은"', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const html = await page.evaluate(() => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'sequence';
    ensurePractice(s, iv);
    const site = clone(store.site);
    site.story.autoRead = true;
    site.story.audioEnabled = true;
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + V22_WALK_HEAD);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  const title = child.locator('#storyTitle'), filled = child.locator('.kind-slot[data-filled="true"]'), ghost = child.locator('.kind-seq-drag');
  const card = (i) => child.locator(`[data-kind-card="${i}"]`);
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect.poll(async () => (await said()).includes(SEQ_READY)).toBe(true);
  /** 카드 i 를 칸 목록 가운데(slots) 또는 카드 아래 60px(away = 칸 둘레 24px 밖)에 끌어다 놓음 */
  const drag = async (i, target) => {
    const b = await card(i).boundingBox(), s = await child.locator('.kind-slots').boundingBox();
    const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const to = target === 'slots' ? { x: s.x + s.width / 2, y: s.y + s.height / 2 } : { x: from.x, y: from.y + 60 };
    await child.mouse.move(from.x, from.y);
    await child.mouse.down();
    await child.mouse.move(from.x + 4, from.y + 4);
    await expect(ghost, '8px 안쪽은 아직 끌기가 아님').toHaveCount(0);
    await child.mouse.move(to.x, to.y, { steps: 6 });
    await expect(ghost, '손가락을 따라오는 카드').toHaveCount(1);
    await expect(card(i)).toHaveAttribute('data-lifted', 'true');
    await child.mouse.up();
    await expect(ghost).toHaveCount(0);
    await expect(card(i)).toHaveAttribute('data-lifted', 'false');
  };
  const before = (await said()).length;
  // 맞는 카드를 칸 밖에 → 안 들어가고 안내
  await drag(0, 'away');
  await expect(title).toHaveText('위의 빈칸에 놓아 봐요. 카드를 눌러도 들어가요.');
  await expect(filled).toHaveCount(0);
  // 차례가 아닌 카드를 칸에 → 안 들어가고 "처음은"
  await drag(2, 'slots');
  await expect(title).toHaveText('처음은 고무줄 묶기예요.');
  await expect(filled).toHaveCount(0);
  // 맞는 카드를 칸에 → 들어감 (뒤따르는 click 으로 두 번 세지 않음)
  await drag(0, 'slots');
  await expect(filled).toHaveCount(1);
  await expect(child.locator('.kind-slot').first()).toContainText('고무줄 묶기');
  await expect(title).toHaveText(SEQ_READY);
  // 누르기도 그대로 됨
  await card(1).click();
  await expect(filled).toHaveCount(2);
  await drag(3, 'slots');
  await expect(title).toHaveText('다음은 주사 바늘 넣기예요.');
  await drag(2, 'slots');
  await drag(3, 'slots');
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(SEQ_SUCCESS);
  await expect.poll(async () => (await said()).slice(before)).toEqual([
    '위의 빈칸에 놓아 봐요. 카드를 눌러도 들어가요.', '처음은 고무줄 묶기예요.', '고무줄 묶기', '솜으로 닦기', '다음은 주사 바늘 넣기예요.', '주사 바늘 넣기, 따끔', SEQ_SUCCESS,
  ]);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 순서 고르기 손가락(터치)으로 끌기 — 화면이 스크롤되지 않고 칸에 들어감', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const html = await page.evaluate(() => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'sequence';
    ensurePractice(s, iv);
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }).replace('<head>', '<head>' + V22_WALK_HEAD);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().tap();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().tap();
    await child.waitForTimeout(60);
  }
  await expect(child.locator('.kind-layout[data-kind="sequence"]')).toHaveCount(1);
  // 카드가 화면 안에 오게 한 번 내려 둠 (폰에서는 아래쪽에 있을 수 있음)
  await child.locator('[data-kind-card="0"]').scrollIntoViewIfNeeded();
  const cdp = await ctx.newCDPSession(child);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const b = await child.locator('[data-kind-card="0"]').boundingBox(), s = await child.locator('.kind-slots').boundingBox();
  const scrollBefore = await child.evaluate(() => window.scrollY);
  const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 }, to = { x: s.x + s.width / 2, y: Math.max(s.y + 10, s.y + s.height / 2) };
  await touch('touchStart', from.x, from.y);
  for (let k = 1; k <= 8; k++) await touch('touchMove', from.x + ((to.x - from.x) * k) / 8, from.y + ((to.y - from.y) * k) / 8);
  await expect(child.locator('.kind-seq-drag')).toHaveCount(1);
  await touch('touchEnd');
  await expect(child.locator('.kind-slot[data-filled="true"]')).toHaveCount(1);
  await expect(child.locator('.kind-seq-drag')).toHaveCount(0);
  expect(await child.evaluate(() => window.scrollY), '끄는 동안 화면이 스크롤되지 않음').toBe(scrollBefore);
  // 손가락으로 톡 눌러도 들어감
  await child.locator('[data-kind-card="1"]').tap();
  await expect(child.locator('.kind-slot[data-filled="true"]')).toHaveCount(2);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 순서 고르기 — ①, "처음은/다음은 ○○예요", 카드 이름, 칸 밖 안내, ③', async ({ page }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const r = await page.evaluate(async () => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(iv);
    s.practiceKind = 'sequence';
    ensurePractice(s, iv);
    const after = await v24CollectExam(iv);
    return after.filter((t) => !before.includes(t));
  });
  expect(r.sort()).toEqual([
    SEQ_READY, '처음은 고무줄 묶기예요.', '다음은 솜으로 닦기예요.', '다음은 주사 바늘 넣기예요.', '고무줄 묶기', '솜으로 닦기', '주사 바늘 넣기, 따끔',
    '위의 빈칸에 놓아 봐요. 카드를 눌러도 들어가요.', SEQ_SUCCESS,
  ].sort());
  expect(problems).toEqual([]);
});

const TAP_READY = '젤을 바를 곳을 눌러 봐요.', TAP_SUCCESS = '맞아요! 배에 젤을 발라요.', TAP_FEEL = '차갑고 미끌미끌할 수 있어요.';

/** 아이 화면 HTML (초음파 연습 단계를 부위 고르기로). settings 로 tapArea 값을 바꿀 수 있음 */
const tapAreaHTML = (page, settings = {}) => page.evaluate((settings) => {
  const us = store.contents.find((c) => fixedUltrasoundStep(c)), s = fixedUltrasoundStep(us);
  s.practiceKind = 'tapArea';
  s.practiceSettings = { ...s.practiceSettings, tapArea: { ...(s.practiceSettings?.tapArea || {}), ...settings } };
  ensurePractice(s, us);
  const site = clone(store.site);
  site.story.autoRead = true;
  site.story.audioEnabled = true;
  return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + V22_WALK_HEAD);
}, settings);

/** 아이 화면을 열고 초음파 연습 단계까지 감 */
async function openTapArea(browser, html, problems) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '초음파' }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  return { ctx, child };
}

test('부위 고르기 데이터·편집기: 누를 곳 고르기, 문구 칸 3개(① · ③ · 느낌), 미리보기', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => {
    const us = store.contents.find((c) => fixedUltrasoundStep(c)), s = fixedUltrasoundStep(us);
    const keep = { kind: s.practiceKind, set: s.practiceSettings };
    const fixWith = (set) => { s.practiceKind = 'tapArea'; s.practiceSettings = { v: 1, tapArea: set }; ensurePractice(s, us); return s.practiceSettings.tapArea; };
    const out = { def: fixWith(undefined), nose: fixWith({ target: 'nose' }).target, blank: fixWith({ target: '', feel: '  ' }), arm: fixWith({ target: 'arm', feel: '살짝 눌러요.' }) };
    s.practiceKind = keep.kind;
    s.practiceSettings = keep.set;
    return out;
  });
  expect(r.def).toEqual({ target: 'belly', mark: 'gel', ready: TAP_READY, success: TAP_SUCCESS, feel: TAP_FEEL });
  expect(r.nose, '모르는 부위는 배').toBe('belly');
  expect(r.blank.target).toBe('belly');
  expect(r.blank.feel, '빈 느낌 안내는 기본 문구').toBe(TAP_FEEL);
  expect(r.arm).toMatchObject({ target: 'arm', feel: '살짝 눌러요.' });

  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedUltrasoundStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedUltrasoundStep(c).id);
  });
  await page.waitForTimeout(500);
  await pickKind(page, '부위 고르기');
  const target = page.locator('[data-practice-set="target"]');
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 부위 고르기');
  await expect(target).toHaveValue('belly');
  await expect(target.locator('option')).toHaveText(['머리', '가슴', '배', '팔', '다리', '턱', '허리', '서는 곳']);
  await expect(page.locator('[data-practice-copy="ready"]')).toHaveValue(TAP_READY);
  await expect(page.locator('[data-practice-copy="success"]')).toHaveValue(TAP_SUCCESS);
  await expect(page.locator('[data-practice-copy="feel"]')).toHaveValue(TAP_FEEL);
  await expect(page.locator('[data-practice-copy="feel"]')).toHaveAttribute('maxlength', '30');
  await expect(page.frameLocator('#preview-iframe').locator('.kind-body[data-kind-target="belly"]')).toHaveCount(1);
  // 누를 곳 바꾸기 → 저장 · 미리보기
  await target.selectOption('arm');
  expect(await page.evaluate(() => fixedUltrasoundStep(current()).practiceSettings.tapArea.target)).toBe('arm');
  await expect(page.frameLocator('#preview-iframe').locator('.kind-body[data-kind-target="arm"]')).toHaveCount(1);
  // 느낌 안내 고치기 · 기본 문구
  await page.locator('[data-practice-copy="feel"]').fill('살짝 눌러요.');
  expect(await page.evaluate(() => fixedUltrasoundStep(current()).practiceSettings.tapArea.feel)).toBe('살짝 눌러요.');
  await page.click('[data-practice-copy-reset="feel"]');
  await expect(page.locator('[data-practice-copy="feel"]')).toHaveValue(TAP_FEEL);
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '부위 고르기 연습' })).not.toHaveCount(0);
  expect(problems).toEqual([]);
});

test('아이 화면: 부위 고르기 — 다른 곳은 "여기는 ○○예요" + 맞는 곳 빛남, 맞는 곳은 젤 + 느낌', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const { ctx, child } = await openTapArea(browser, await tapAreaHTML(page), problems);
  const lay = child.locator('.kind-layout[data-kind="tapArea"]'), title = child.locator('#storyTitle');
  const part = (name) => child.locator(`[data-kind-part="${name}"]`);
  const gel = child.locator('.kind-gel'), feel = child.locator('.kind-feel');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(TAP_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '부위 고르기 연습');
  await expect(part('belly').locator('path'), '배가 보이게 윗옷을 올린 모습').toHaveAttribute('fill', '#f6d7c3');
  await expectNextGated(child);
  await expect.poll(async () => (await said()).includes(TAP_READY)).toBe(true);
  const before = (await said()).length;

  // 다른 곳 → 안내 + 맞는 곳이 빛남, 젤·느낌 없음
  await part('head').click();
  await expect(title).toHaveText('여기는 머리예요. 배를 눌러 봐요.');
  await expect(part('belly')).toHaveAttribute('filter', 'url(#kind-glow)');
  await expect(gel).toBeHidden();
  await expect(feel).toBeHidden();
  await part('arm').dispatchEvent('click');
  await expect(title).toHaveText('여기는 팔이에요. 배를 눌러 봐요.');
  // 맞는 곳 → 젤 + 느낌 상자, 빛은 사라짐
  await part('belly').click();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(TAP_SUCCESS);
  await expect(gel).toBeVisible();
  await expect(feel).toHaveText(TAP_FEEL);
  await expect(feel).toBeVisible();
  await expect(part('belly')).not.toHaveAttribute('filter', /.+/);
  await expect.poll(async () => (await said()).slice(before)).toEqual(['여기는 머리예요. 배를 눌러 봐요.', '여기는 팔이에요. 배를 눌러 봐요.', TAP_SUCCESS + ' ' + TAP_FEEL]);
  // 다 한 뒤: 맞는 곳을 또 누르면 느낌만, 다른 곳은 그대로, [다시 듣기] = ③ + 느낌
  const n = (await said()).length;
  await part('belly').click();
  await part('head').click();
  await expect(title).toHaveText(TAP_SUCCESS);
  await child.click('[data-kind-act="say"]');
  await expect.poll(async () => (await said()).slice(n)).toEqual([TAP_FEEL, TAP_SUCCESS + ' ' + TAP_FEEL]);
  // 다시 해 보기 → 처음 모양
  await child.click('[data-kind-act="again"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(gel).toBeHidden();
  await expect(feel).toBeHidden();
  // 키보드 (Enter)
  await part('belly').dispatchEvent('keydown', { key: 'Enter' });
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('부위 고르기 연습');
  await ctx.close();

  // 누를 곳 = 팔: 배는 옷 위, "팔을" (받침), 젤은 팔에
  const arm = await openTapArea(browser, await tapAreaHTML(page, { target: 'arm', success: '맞아요! 팔이에요.', feel: '팔을 쭉 펴요.' }), problems);
  await expect(arm.child.locator('[data-kind-part="belly"] path')).toHaveAttribute('fill', '#bcd7f5');
  await arm.child.locator('[data-kind-part="belly"]').click();
  await expect(arm.child.locator('#storyTitle')).toHaveText('여기는 배예요. 팔을 눌러 봐요.');
  await arm.child.locator('[data-kind-part="arm"]').dispatchEvent('click');
  await expect(arm.child.locator('.kind-gel ellipse').first()).toHaveAttribute('cx', '40');
  await expect(arm.child.locator('.kind-feel')).toHaveText('팔을 쭉 펴요.');
  await arm.ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 부위 고르기 — ①, 다른 곳 4가지 안내, ③ + 느낌, 느낌만', async ({ page }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const r = await page.evaluate(async () => {
    const us = store.contents.find((c) => fixedUltrasoundStep(c)), s = fixedUltrasoundStep(us);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(us);
    s.practiceKind = 'tapArea';
    ensurePractice(s, us);
    const after = await v24CollectExam(us);
    return after.filter((t) => !before.includes(t));
  });
  expect(r.sort()).toEqual([
    TAP_READY, '여기는 머리예요. 배를 눌러 봐요.', '여기는 가슴이에요. 배를 눌러 봐요.', '여기는 팔이에요. 배를 눌러 봐요.', '여기는 다리예요. 배를 눌러 봐요.',
    TAP_SUCCESS + ' ' + TAP_FEEL, TAP_FEEL,
  ].sort());
  expect(problems).toEqual([]);
});

const PAD_READY = '선생님이 붙일 자리에 패드를 붙여 봐요.', PAD_SUCCESS = '패드를 다 붙였어요!', PAD_FEEL = '차갑고 끈적하거나, 꼭 잡는 느낌이 날 수 있어요.';
const PAD_MISS = '점선 동그라미 위에 놓아 봐요. 동그라미를 눌러도 붙어요.';
const PAD_ALL = ['chest-1', 'chest-2', 'chest-3', 'wrist-left', 'wrist-right', 'ankle-left', 'ankle-right'];

/** 아이 화면 HTML (심전도 연습 단계를 패드 붙이기로). settings 로 placePads 값을 바꿀 수 있음 */
const padsHTML = (page, settings = {}) => page.evaluate((settings) => {
  const ecg = store.contents.find((c) => fixedEcgStep(c)), s = fixedEcgStep(ecg);
  s.practiceKind = 'placePads';
  s.practiceSettings = { ...s.practiceSettings, placePads: { ...(s.practiceSettings?.placePads || {}), ...settings } };
  ensurePractice(s, ecg);
  const site = clone(store.site);
  site.story.autoRead = true;
  site.story.audioEnabled = true;
  return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + V22_WALK_HEAD);
}, settings);

/** 아이 화면을 열고 심전도 연습 단계까지 감 */
async function openPads(browser, html, problems, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  const press = (loc) => (options.hasTouch ? loc.tap() : loc.click());
  await press(child.locator('[data-p="choose"]', { hasText: '심전도' }).first());
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await press(child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first());
    await child.waitForTimeout(60);
  }
  return { ctx, child };
}

test('패드 붙이기 데이터·편집기: 붙일 자리 체크(하나 이상), 문구 칸 3개, 미리보기', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => {
    const ecg = store.contents.find((c) => fixedEcgStep(c)), s = fixedEcgStep(ecg);
    const keep = { kind: s.practiceKind, set: s.practiceSettings };
    const fixWith = (set) => { s.practiceKind = 'placePads'; s.practiceSettings = { v: 1, placePads: set }; ensurePractice(s, ecg); return s.practiceSettings.placePads; };
    const out = {
      def: fixWith(undefined), mixed: fixWith({ spots: ['ankle-left', 'chest-1', 'chest-1', 'nose'] }).spots,
      empty: fixWith({ spots: [] }).spots, text: fixWith({ spots: 'chest-1' }).spots, blank: fixWith({ feel: ' ' }).feel,
    };
    s.practiceKind = keep.kind;
    s.practiceSettings = keep.set;
    return out;
  });
  expect(r.def).toEqual({ spots: PAD_ALL, ready: PAD_READY, success: PAD_SUCCESS, feel: PAD_FEEL, twoStages: false });
  expect(r.mixed, '아는 자리만 · 겹치지 않게 · 정한 순서').toEqual(['chest-1', 'ankle-left']);
  expect(r.empty).toEqual(PAD_ALL);
  expect(r.text).toEqual(PAD_ALL);
  expect(r.blank).toBe(PAD_FEEL);

  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedEcgStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedEcgStep(c).id);
  });
  await page.waitForTimeout(500);
  await pickKind(page, '패드 붙이기');
  const box = (k) => page.locator(`[data-practice-spot="${k}"]`);
  const spots = () => page.evaluate(() => fixedEcgStep(current()).practiceSettings.placePads.spots);
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 패드 붙이기');
  for (const k of PAD_ALL) await expect(box(k)).toBeChecked();
  await expect(page.locator('[data-practice-copy="ready"]')).toHaveValue(PAD_READY);
  await expect(page.locator('[data-practice-copy="success"]')).toHaveValue(PAD_SUCCESS);
  await expect(page.locator('[data-practice-copy="feel"]')).toHaveValue(PAD_FEEL);
  await expect(page.frameLocator('#preview-iframe').locator('[data-kind-spot]')).toHaveCount(7);
  // 하나 빼기 → 저장 · 미리보기
  await box('wrist-left').uncheck();
  expect(await spots()).toEqual(PAD_ALL.filter((k) => k !== 'wrist-left'));
  await expect(page.frameLocator('#preview-iframe').locator('[data-kind-spot]')).toHaveCount(6);
  // 다 빼려 해도 하나는 남음
  for (const k of PAD_ALL.filter((k) => k !== 'chest-1' && k !== 'wrist-left')) await box(k).uncheck();
  expect(await spots()).toEqual(['chest-1']);
  await box('chest-1').click();
  await expect(box('chest-1')).toBeChecked();
  expect(await spots()).toEqual(['chest-1']);
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '패드 붙이기 연습' })).not.toHaveCount(0);
  expect(problems).toEqual([]);
});

test('아이 화면: 패드 붙이기 — 누르기 · 끌어다 놓기 · 키보드, 첫 패드에 느낌, 다 붙이면 ③', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const { ctx, child } = await openPads(browser, await padsHTML(page), problems);
  const lay = child.locator('.kind-layout[data-kind="placePads"]'), title = child.locator('#storyTitle');
  const spot = (k) => child.locator(`[data-kind-spot="${k}"]`), pad = (k) => child.locator(`[data-kind-padded="${k}"]`);
  const count = child.locator('.kind-tray-count'), trayPad = child.locator('[data-kind-pad]:not([disabled])');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  const rings = () => child.evaluate(() => [...document.querySelectorAll('.kind-spot-next')].filter((c) => c.style.display !== 'none' && c.closest('[data-kind-spot]').style.display !== 'none').map((c) => c.closest('[data-kind-spot]').dataset.kindSpot));
  /** 더미의 패드를 끌어 to 에 놓음 */
  const dragTo = async (to) => {
    const b = await trayPad.boundingBox();
    await child.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await child.mouse.down();
    await child.mouse.move(to.x, to.y, { steps: 6 });
    await expect(child.locator('.kind-pad-drag')).toHaveCount(1);
    await child.mouse.up();
    await expect(child.locator('.kind-pad-drag')).toHaveCount(0);
  };
  const centerOf = async (k) => { const b = await spot(k).locator('circle').first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(PAD_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '패드 붙이기 연습');
  await expect(child.locator('[data-kind-spot]')).toHaveCount(7);
  expect(await rings(), '노란 고리는 다음 자리 하나').toEqual(['chest-1']);
  await expect(count).toHaveText('붙인 패드 0 / 7');
  await expect(child.locator('.kind-body path[d^="M60 98"]'), '윗옷을 올린 가슴').toHaveAttribute('fill', '#f6d7c3');
  await expect(child.locator('.kind-body ellipse[cx="82"]'), '양말을 벗은 발').toHaveAttribute('fill', '#f6d7c3');
  await expect.poll(async () => (await said()).includes(PAD_READY)).toBe(true);
  const before = (await said()).length;

  // 자리 누르기 → 패드가 붙고 자리는 사라짐, 첫 패드에 느낌
  await spot('chest-1').click();
  await expect(pad('chest-1')).toBeVisible();
  await expect(spot('chest-1')).toBeHidden();
  await expect(count).toHaveText('붙인 패드 1 / 7');
  expect(await rings()).toEqual(['chest-2']);
  // 더미를 그냥 누름 → 안내만
  await trayPad.click();
  await expect(title).toHaveText(PAD_MISS);
  await expect(count).toHaveText('붙인 패드 1 / 7');
  // 더미에서 끌어 자리에 놓기 → 붙음
  await dragTo(await centerOf('chest-2'));
  await expect(pad('chest-2')).toBeVisible();
  await expect(count).toHaveText('붙인 패드 2 / 7');
  await expect(title).toHaveText(PAD_READY);
  // 자리에서 먼 곳(화면 왼쪽 위)에 놓기 → 안 붙고 안내
  await dragTo({ x: 8, y: 8 });
  await expect(title).toHaveText(PAD_MISS);
  await expect(count).toHaveText('붙인 패드 2 / 7');
  // 키보드
  await spot('chest-3').dispatchEvent('keydown', { key: 'Enter' });
  await expect(count).toHaveText('붙인 패드 3 / 7');
  for (const k of ['wrist-left', 'wrist-right', 'ankle-left', 'ankle-right']) await spot(k).click();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(PAD_SUCCESS);
  await expect(child.locator('.kind-feel')).toHaveText(PAD_FEEL);
  await expect(child.locator('.kind-feel')).toBeVisible();
  await expect(child.locator('.kind-tray')).toBeHidden();
  for (const k of PAD_ALL) await expect(pad(k)).toBeVisible();
  await expect.poll(async () => (await said()).slice(before)).toEqual([PAD_FEEL, PAD_MISS, PAD_MISS, PAD_SUCCESS]);
  // 다시 해 보기 → 처음 모양
  await child.click('[data-kind-act="again"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(count).toHaveText('붙인 패드 0 / 7');
  for (const k of PAD_ALL) await expect(pad(k)).toBeHidden();
  await expect(child.locator('.kind-feel')).toBeHidden();
  for (const k of PAD_ALL) await spot(k).click();
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('패드 붙이기 연습');
  await ctx.close();

  // 자리가 하나: 첫 패드 = 마지막 → ③ + 느낌을 한 문장으로, 손목·발목이 없으면 양말 그대로
  const one = await openPads(browser, await padsHTML(page, { spots: ['chest-1'] }), problems);
  await expect(one.child.locator('.kind-body ellipse[cx="82"]')).toHaveAttribute('fill', '#5a6f94');
  await expect.poll(async () => (await one.child.evaluate(() => window.__hvSaid.slice())).includes(PAD_READY)).toBe(true);
  const n = await one.child.evaluate(() => window.__hvSaid.length);
  await one.child.locator('[data-kind-spot="chest-1"]').click();
  await expect.poll(async () => (await one.child.evaluate(() => window.__hvSaid.slice())).slice(n)).toEqual([PAD_SUCCESS + ' ' + PAD_FEEL]);
  await one.ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 패드 붙이기 손가락(터치) — 끌어다 놓은 바로 뒤 톡도 붙음', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const { ctx, child } = await openPads(browser, await padsHTML(page), problems, { hasTouch: true, isMobile: true });
  await expect(child.locator('.kind-layout[data-kind="placePads"]')).toHaveCount(1);
  await child.locator('[data-kind-pad]:not([disabled])').scrollIntoViewIfNeeded();
  const cdp = await ctx.newCDPSession(child);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const b = await child.locator('[data-kind-pad]:not([disabled])').boundingBox(), s = await child.locator('[data-kind-spot="ankle-left"] circle').first().boundingBox();
  const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 }, to = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
  const scrollBefore = await child.evaluate(() => window.scrollY);
  await touch('touchStart', from.x, from.y);
  for (let k = 1; k <= 8; k++) await touch('touchMove', from.x + ((to.x - from.x) * k) / 8, from.y + ((to.y - from.y) * k) / 8);
  await expect(child.locator('.kind-pad-drag')).toHaveCount(1);
  await touch('touchEnd');
  await expect(child.locator('[data-kind-padded="ankle-left"]')).toBeVisible();
  expect(await child.evaluate(() => window.scrollY), '끄는 동안 화면이 스크롤되지 않음').toBe(scrollBefore);
  await child.locator('[data-kind-spot="ankle-right"]').tap();
  await expect(child.locator('[data-kind-padded="ankle-right"]'), '끈 바로 뒤 첫 톡').toBeVisible();
  await expect(child.locator('.kind-tray-count')).toHaveText('붙인 패드 2 / 7');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 패드 붙이기 — ①, 칸 밖 안내, 느낌, ③', async ({ page }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const r = await page.evaluate(async () => {
    const ecg = store.contents.find((c) => fixedEcgStep(c)), s = fixedEcgStep(ecg);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(ecg);
    s.practiceKind = 'placePads';
    ensurePractice(s, ecg);
    const after = await v24CollectExam(ecg);
    return after.filter((t) => !before.includes(t));
  });
  expect(r.sort()).toEqual([PAD_READY, PAD_MISS, PAD_FEEL, PAD_SUCCESS].sort());
  expect(problems).toEqual([]);
});

const HOLD_READY = '팔 그림을 꾹 누르고 숫자를 같이 세어요.', HOLD_SUCCESS = '끝까지 셌어요! 잘 참았어요.', HOLD_FEEL = '따끔할 수 있지만 금방 끝나요.';
const HOLD_RETRY = '괜찮아요. 다시 꾹 눌러 봐요.';
const HOLD_COUNT = ['하나', '둘', '셋', '넷', '다섯'];

/** 아이 화면 HTML (채혈 연습 단계를 가만히 있기로). settings 로 hold 값을 바꿀 수 있음 */
const holdHTML = (page, settings = {}) => page.evaluate((settings) => {
  const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
  const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
  s.practiceKind = 'hold';
  s.practiceSettings = { ...s.practiceSettings, hold: { ...(s.practiceSettings?.hold || {}), ...settings } };
  ensurePractice(s, blood);
  const site = clone(store.site);
  site.story.autoRead = true;
  site.story.audioEnabled = true;
  return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk);
}, settings);

/** 아이 화면을 열고 채혈 연습 단계까지 감 */
async function openHold(browser, html, problems) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '채혈' }).first().click();
  for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
    await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await child.waitForTimeout(60);
  }
  return { ctx, child };
}

test('가만히 있기 데이터·편집기: 시간 1~10초, 그림, 숫자 세기, 문구 칸 3개', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => {
    const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
    const keep = { kind: s.practiceKind, set: s.practiceSettings };
    const fixWith = (set) => { s.practiceKind = 'hold'; s.practiceSettings = { v: 1, hold: set }; ensurePractice(s, blood); return s.practiceSettings.hold; };
    const out = { def: fixWith(undefined), bad: fixWith({ seconds: 99, picture: 'x', countAloud: 'yes' }), off: fixWith({ seconds: 3, picture: 'finger', countAloud: false }) };
    s.practiceKind = keep.kind;
    s.practiceSettings = keep.set;
    return out;
  });
  expect(r.def).toEqual({ seconds: 5, picture: 'arm', countAloud: true, ready: HOLD_READY, success: HOLD_SUCCESS, feel: HOLD_FEEL, freeze: false, photo: false });
  expect(r.bad).toMatchObject({ seconds: 5, picture: 'arm', countAloud: true });
  expect(r.off).toMatchObject({ seconds: 3, picture: 'finger', countAloud: false });

  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedBloodStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedBloodStep(c).id);
  });
  await page.waitForTimeout(500);
  await pickKind(page, '가만히 있기');
  const secs = page.locator('[data-practice-set="seconds"]'), saved = () => page.evaluate(() => ({ ...fixedBloodStep(current()).practiceSettings.hold }));
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 가만히 있기');
  await expect(secs).toHaveValue('5');
  await expect(page.locator('[data-practice-set="picture"]')).toHaveValue('arm');
  await expect(page.locator('[data-practice-set="countAloud"]')).toBeChecked();
  await expect(page.locator('[data-practice-copy="ready"]')).toHaveValue(HOLD_READY);
  await expect(page.locator('[data-practice-copy="feel"]')).toHaveValue(HOLD_FEEL);
  await expect(page.frameLocator('#preview-iframe').locator('.kind-hold .kind-hold-arm')).toHaveCount(1);
  // 시간: 범위 밖이면 가장 가까운 값, 비우면 이전 값
  await secs.fill('12');
  await secs.press('Tab');
  await expect(secs).toHaveValue('10');
  expect((await saved()).seconds).toBe(10);
  await secs.fill('');
  await secs.press('Tab');
  await expect(secs).toHaveValue('10');
  // 그림 · 숫자 세기
  await page.locator('[data-practice-set="picture"]').selectOption('finger');
  await page.locator('[data-practice-set="countAloud"]').uncheck();
  expect(await saved()).toMatchObject({ seconds: 10, picture: 'finger', countAloud: false });
  await expect(page.frameLocator('#preview-iframe').locator('.kind-hold .kind-hold-dot')).toHaveCount(1);
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '가만히 있기 연습' })).not.toHaveCount(0);
  expect(problems).toEqual([]);
});

test('아이 화면: 가만히 있기 — 꾹 누르면 숫자, 떼면 "다시", 끝까지 누르면 ③ + 느낌', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const { ctx, child } = await openHold(browser, await holdHTML(page), problems);
  const lay = child.locator('.kind-layout[data-kind="hold"]'), title = child.locator('#storyTitle'), btn = child.locator('[data-kind-hold]');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  const center = async () => { const b = await btn.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; };
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(HOLD_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '가만히 있기 연습');
  await expect(btn.locator('.kind-hold-arm')).toHaveCount(1);
  await expectNextGated(child);
  await expect.poll(async () => (await said()).includes(HOLD_READY)).toBe(true);

  // 누르는 동안: 숫자 · 다음으로 못 감 → 바로 떼면 "다시"
  const c = await center();
  await child.mouse.move(c.x, c.y);
  await child.mouse.down();
  await expect(lay).toHaveAttribute('data-practice-state', 'running');
  await expect(title).toHaveText('좋아요, 가만히…');
  await expect(child.locator('#pNext')).toBeDisabled();
  await child.mouse.up();
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(HOLD_RETRY);
  // 누른 채 손가락이 동그라미 밖으로 → "다시"
  await child.mouse.down();
  await child.mouse.move(c.x, c.y + c.w / 2 + 80, { steps: 3 });
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await child.mouse.up();
  await expect.poll(async () => (await said()).filter((t) => t === HOLD_RETRY).length).toBe(2);

  // 끝까지 누르기 → 하나…다섯, ③ + 느낌
  const n0 = (await said()).length;
  await child.mouse.move(c.x, c.y);
  await child.mouse.down();
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await child.mouse.up();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(HOLD_SUCCESS);
  await expect(btn.locator('.kind-hold-num')).toHaveText('✓');
  await expect(btn.locator('.kind-hold-hint')).toHaveText('한 번 더 해도 돼요');
  await expect(child.locator('.kind-feel')).toHaveText(HOLD_FEEL);
  await expect(child.locator('.kind-feel')).toBeVisible();
  await expect.poll(async () => (await said()).slice(n0)).toEqual([...HOLD_COUNT, HOLD_SUCCESS + ' ' + HOLD_FEEL]);
  // 해낸 뒤 다시 해 보다 떼면 성공 화면 그대로
  await child.mouse.down();
  await child.mouse.up();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(HOLD_SUCCESS);
  // 화면이 숨으면 처음 상태로 → 키보드(스페이스)로도
  await setHidden(child, true);
  await setHidden(child, false);
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await btn.dispatchEvent('keydown', { key: ' ' });
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await btn.dispatchEvent('keyup', { key: ' ' });
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('가만히 있기 연습');
  await ctx.close();

  // 숫자 세기 끔 · 손가락 자리: 숫자를 읽지 않음, 느낌은 읽음
  const quiet = await openHold(browser, await holdHTML(page, { countAloud: false, picture: 'finger', seconds: 2 }), problems);
  const qb = quiet.child.locator('[data-kind-hold]');
  await expect(qb.locator('.kind-hold-dot')).toHaveCount(1);
  await expect.poll(async () => (await quiet.child.evaluate(() => window.__hvSaid.slice())).includes(HOLD_READY)).toBe(true);
  const q0 = await quiet.child.evaluate(() => window.__hvSaid.length);
  const qbox = await qb.boundingBox();
  await quiet.child.mouse.move(qbox.x + qbox.width / 2, qbox.y + qbox.height / 2);
  await quiet.child.mouse.down();
  await expect(quiet.child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await quiet.child.mouse.up();
  await expect.poll(async () => (await quiet.child.evaluate(() => window.__hvSaid.slice())).slice(q0)).toEqual([HOLD_SUCCESS + ' ' + HOLD_FEEL]);
  await quiet.ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 가만히 있기 — ①, 숫자, "다시", ③ + 느낌', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(async () => {
    const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(blood);
    s.practiceKind = 'hold';
    ensurePractice(s, blood);
    const after = await v24CollectExam(blood);
    return { after, added: after.filter((t) => !before.includes(t)) };
  });
  const EXPECTED = [HOLD_READY, ...HOLD_COUNT, HOLD_RETRY, HOLD_SUCCESS + ' ' + HOLD_FEEL];
  expect(r.after).toEqual(expect.arrayContaining(EXPECTED));
  expect(r.added.filter((t) => !EXPECTED.includes(t)), '그 밖의 새 문장 없음').toEqual([]);
  expect(problems).toEqual([]);
});

const LOOK_READY = '피를 뽑는 동안 볼 것을 골라 봐요.', LOOK_SUCCESS = '다른 곳을 보며 잘 기다렸어요!';
// 11-13 본인 「함께 가는 사람」 빼기 + "이름은 보호자 같은 걸로": 사람 그림 기본 이름 「엄마 아빠」 → 「보호자」
const LOOK_DEFAULT = [{ label: '풍선', picture: 'balloon' }, { label: '별', picture: 'star' }, { label: '보호자', picture: 'people' }];

/** 아이 화면 HTML (채혈 연습 단계를 볼 곳 고르기로) */
const lookHTML = (page, settings = {}) => page.evaluate((settings) => {
  const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
  const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
  s.practiceKind = 'lookAway';
  s.practiceSettings = { ...s.practiceSettings, lookAway: { ...(s.practiceSettings?.lookAway || {}), ...settings } };
  ensurePractice(s, blood);
  const site = clone(store.site);
  site.story.autoRead = true;
  site.story.audioEnabled = true;
  return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk);
}, settings);

test('볼 곳 고르기 데이터·편집기: 시간, 볼 것 2~4개(그림 + 이름), 문구 칸', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => {
    const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
    const keep = { kind: s.practiceKind, set: s.practiceSettings };
    const fixWith = (set) => { s.practiceKind = 'lookAway'; s.practiceSettings = { v: 1, lookAway: set }; ensurePractice(s, blood); return s.practiceSettings.lookAway; };
    const out = {
      def: fixWith(undefined),
      one: fixWith({ choices: [{ label: '별', picture: 'star' }] }).choices,
      long: fixWith({ choices: [{ label: '아주아주긴이름입니다', picture: 'star' }, { label: '꽃', picture: 'flower' }] }).choices,
      pic: fixWith({ choices: [{ label: '별', picture: 'moon' }, { label: '꽃', picture: 'flower' }] }).choices,
      dup: fixWith({ choices: [{ label: '별', picture: 'star' }, { label: '별', picture: 'heart' }] }).choices,
      ok: fixWith({ seconds: 3, choices: [{ label: '꽃', picture: 'flower' }, { label: '차', picture: 'car' }] }),
      // 예전 기본 이름 그대로인 사람 그림만 「보호자」로, 다르게 적은 이름 · 옛 companionLabel 은 남기지 않음
      old: fixWith({ choices: [{ label: '별', picture: 'star' }, { label: '엄마 아빠', picture: 'people' }], companionLabel: true }),
      mine: fixWith({ choices: [{ label: '별', picture: 'star' }, { label: '할머니', picture: 'people' }] }).choices,
    };
    s.practiceKind = keep.kind;
    s.practiceSettings = keep.set;
    return out;
  });
  expect(r.def).toEqual({ seconds: 5, choices: LOOK_DEFAULT, ready: LOOK_READY, success: LOOK_SUCCESS });
  expect(r.old.choices[1]).toEqual({ label: '보호자', picture: 'people' });
  expect(r.old).not.toHaveProperty('companionLabel');
  expect(r.mine[1].label).toBe('할머니');
  for (const k of ['one', 'long', 'pic', 'dup']) expect(r[k], k).toEqual(LOOK_DEFAULT);
  expect(r.ok).toMatchObject({ seconds: 3, choices: [{ label: '꽃', picture: 'flower' }, { label: '차', picture: 'car' }] });

  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedBloodStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedBloodStep(c).id);
  });
  await page.waitForTimeout(500);
  await pickKind(page, '볼 곳 고르기');
  const pic = (i) => page.locator('[data-choice-pic]').nth(i), label = (i) => page.locator('[data-choice-label]').nth(i);
  const choices = () => page.evaluate(() => fixedBloodStep(current()).practiceSettings.lookAway.choices);
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 볼 곳 고르기');
  await expect(page.locator('[data-choice-row]')).toHaveCount(4);
  await expect(pic(0)).toHaveValue('balloon');
  await expect(label(2)).toHaveValue('보호자');
  await expect(page.locator('[data-practice-set="companionLabel"]'), '「함께 가는 사람」 칸 없음').toHaveCount(0);
  await expect(pic(3)).toHaveValue('');
  await expect(page.locator('[data-practice-set="seconds"]')).toHaveValue('5');
  await expect(page.frameLocator('#preview-iframe').locator('[data-kind-look]')).toHaveCount(3);
  // 넷째 줄에 그림을 고르면 이름이 먼저 채워지고 저장
  await pic(3).selectOption('heart');
  await expect(label(3)).toHaveValue('하트');
  expect(await choices()).toEqual([...LOOK_DEFAULT, { label: '하트', picture: 'heart' }]);
  await expect(page.frameLocator('#preview-iframe').locator('[data-kind-look]')).toHaveCount(4);
  // 이름 고치기
  await label(3).fill('좋아하는 것');
  await label(3).press('Tab');
  expect((await choices())[3]).toEqual({ label: '좋아하는 것', picture: 'heart' });
  // 같은 이름 → 알리고 저장된 것으로 되돌림
  await label(3).fill('별');
  await label(3).press('Tab');
  await expect(label(3)).toHaveValue('좋아하는 것');
  expect((await choices())[3].label).toBe('좋아하는 것');
  // 줄을 하나씩 빼면 2개가 남는 동안은 저장, 하나만 남기려 하면 알리고 저장된 2개로 다시 그림
  for (const i of [1, 2, 3]) await pic(i).selectOption('');
  expect(await choices()).toEqual([{ label: '풍선', picture: 'balloon' }, { label: '좋아하는 것', picture: 'heart' }]);
  await expect(pic(0)).toHaveValue('balloon');
  await expect(pic(1)).toHaveValue('heart');
  await expect(pic(2)).toHaveValue('');
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '볼 곳 고르기 연습' })).not.toHaveCount(0);
  expect(problems).toEqual([]);
});

test('아이 화면: 볼 곳 고르기 — 고르면 크게 + 하나부터 셈, 멈추기, 다 세면 ③, 다른 것 골라 보기', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const { ctx, child } = await openHold(browser, await lookHTML(page), problems);
  const lay = child.locator('.kind-layout[data-kind="lookAway"]'), title = child.locator('#storyTitle');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(LOOK_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '볼 곳 고르기 연습');
  await expect(child.locator('[data-kind-look]')).toHaveText(['풍선', '별', '보호자']);
  await expectNextGated(child);
  await expect.poll(async () => (await said()).includes(LOOK_READY)).toBe(true);

  // 별 → 크게 보이고 셈, 다음으로 못 감 → 멈추기 → 다시 고르기
  await child.locator('[data-kind-look="1"]').click();
  await expect(lay).toHaveAttribute('data-practice-state', 'running');
  await expect(title).toHaveText('별을 보며 같이 세어요.');
  await expect(child.locator('.kind-look-view .kind-look-pic')).toHaveAttribute('aria-label', '별 보기');
  await expect(child.locator('#pNext')).toBeDisabled();
  await child.click('[data-kind-act="stop"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(child.locator('[data-kind-look]')).toHaveCount(3);
  await expect(child.locator('.kind-look-choices')).toBeVisible();
  // 보호자 → 끝까지: 하나…다섯 → ③
  const n0 = (await said()).length;
  await child.locator('[data-kind-look="2"]').click();
  await expect(title).toHaveText('보호자를 보며 같이 세어요.');
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await expect(title).toHaveText(LOOK_SUCCESS);
  await expect.poll(async () => (await said()).slice(n0)).toEqual([...HOLD_COUNT, LOOK_SUCCESS]);
  await expect(child.locator('[data-kind-act="again"]')).toHaveText('다른 것 골라 보기');
  await child.click('[data-kind-act="again"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(child.locator('.kind-look-choices')).toBeVisible();
  // 다 하고 다음으로 → 확인 도장
  await child.locator('[data-kind-look="0"]').click();
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('볼 곳 고르기 연습');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 볼 곳 고르기 — ①, 숫자, ③', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(async () => {
    const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(blood);
    s.practiceKind = 'lookAway';
    ensurePractice(s, blood);
    const after = await v24CollectExam(blood);
    return { after, added: after.filter((t) => !before.includes(t)) };
  });
  const EXPECTED = [LOOK_READY, ...HOLD_COUNT, LOOK_SUCCESS];
  expect(r.after).toEqual(expect.arrayContaining(EXPECTED));
  expect(r.added.filter((t) => !EXPECTED.includes(t)), '그 밖의 새 문장 없음').toEqual([]);
  expect(problems).toEqual([]);
});

const NAME_READY = '이름을 부르면 “네!” 하고 대답해 봐요.', NAME_SUCCESS = '잘했어요! 이름을 듣고 대답했어요.', NAME_CALL = '우리 친구, 들어오세요.';

/** 아이 화면 HTML (채혈 연습 단계를 이름 부르기로) */
const nameHTML = (page, settings = {}) => page.evaluate((settings) => {
  const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
  const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
  s.practiceKind = 'nameCall';
  s.practiceSettings = { ...s.practiceSettings, nameCall: { ...(s.practiceSettings?.nameCall || {}), ...settings } };
  ensurePractice(s, blood);
  const site = clone(store.site);
  site.story.autoRead = true;
  site.story.audioEnabled = true;
  return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk);
}, settings);

test('이름 부르기 데이터·편집기: 문구 칸 3개(① · ③ · 부르는 말), 비우면 기본 문구, 미리보기', async ({ page }) => {
  const problems = await openStudio(page);
  const def = await page.evaluate(() => {
    const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
    const keep = { kind: s.practiceKind, set: s.practiceSettings };
    s.practiceKind = 'nameCall';
    s.practiceSettings = { v: 1, nameCall: { call: '  ' } };
    ensurePractice(s, blood);
    const out = s.practiceSettings.nameCall;
    s.practiceKind = keep.kind;
    s.practiceSettings = keep.set;
    return out;
  });
  expect(def).toEqual({ call: NAME_CALL, ready: NAME_READY, success: NAME_SUCCESS, useName: true });

  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedBloodStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedBloodStep(c).id);
  });
  await page.waitForTimeout(500);
  await pickKind(page, '이름 부르기');
  const call = page.locator('[data-practice-copy="call"]');
  const saved = () => page.evaluate(() => fixedBloodStep(current()).practiceSettings.nameCall.call);
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 이름 부르기');
  await expect(page.locator('.v17-copy-note')).toContainText('“딩동”');
  await expect(page.locator('[data-practice-copy]')).toHaveCount(3);
  await expect(page.locator('[data-practice-copy="ready"]')).toHaveValue(NAME_READY);
  await expect(page.locator('[data-practice-copy="success"]')).toHaveValue(NAME_SUCCESS);
  await expect(call).toHaveValue(NAME_CALL);
  await expect(page.locator('[data-practice-copy-count="call"]')).toHaveText('13 / 30자');
  await expect(page.frameLocator('#preview-iframe').locator('[data-kind-act="start"]')).toHaveText('이름 불러 보기');
  // 고치면 저장, 비운 채로 떠나면 기본 문구
  await call.fill('환자분, 들어오세요.');
  expect(await saved()).toBe('환자분, 들어오세요.');
  await call.fill('');
  await call.press('Tab');
  await expect(call).toHaveValue(NAME_CALL);
  expect(await saved()).toBe(NAME_CALL);
  await expect(page.locator('.v15-stage-title small').filter({ hasText: '이름 부르기 연습' })).not.toHaveCount(0);
  expect(problems).toEqual([]);
});

test('아이 화면: 이름 부르기 — 부르는 동안 “네!”는 자리만, 다 부르면 “네!” → ③, 멈추기, 끝 신호가 없어도 나옴, 다시 불러 보기', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const CALL = '환자분, 들어오세요.';
  const { ctx, child } = await openHold(browser, await nameHTML(page, { call: CALL }), problems);
  const lay = child.locator('.kind-layout[data-kind="nameCall"]'), title = child.locator('#storyTitle'), yes = child.locator('[data-kind-yes]');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(NAME_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '이름 부르기 연습');
  await expect(yes).toBeHidden();
  await expectNextGated(child);
  await expect.poll(async () => (await said()).includes(NAME_READY)).toBe(true);

  // 누른 바로 그때: “네!”는 자리만 차지하고 눌리지 않음
  const n0 = (await said()).length;
  const atClick = await child.evaluate(() => {
    document.querySelector('[data-kind-act="start"]').click();
    const y = document.querySelector('[data-kind-yes]');
    return { hidden: y.hidden, disabled: y.disabled, wait: y.dataset.wait, aria: y.getAttribute('aria-hidden'), state: document.querySelector('.kind-layout').dataset.practiceState };
  });
  expect(atClick).toEqual({ hidden: false, disabled: true, wait: 'true', aria: 'true', state: 'running' });
  await expect(title).toHaveText(CALL);
  await expect(child.locator('#pNext')).toBeDisabled();
  // 다 부르면 “네!”
  await expect(yes).toBeEnabled();
  await expect(yes).toBeVisible();
  expect((await said()).slice(n0)).toEqual([CALL]);
  // 멈추기 → 처음
  await child.click('[data-kind-act="stop"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(NAME_READY);
  await expect(yes).toBeHidden();

  // 읽기가 끝 신호를 보내지 않아도 “네!”가 나옴 (6초, 이 시험은 25배 빠름)
  await child.evaluate(() => {
    window.__stuck = [];
    window.__hvCollect = (t) => { window.__hvSaid.push(t); const u = { text: t, onend: null, onerror: null }; window.__stuck.push(u); return u; };
  });
  await child.click('[data-kind-act="start"]');
  await expect(yes).toBeEnabled({ timeout: 5000 });
  expect(await child.evaluate(() => window.__stuck.map((u) => u.text))).toEqual([CALL]);
  // “네!” → 성공 소리 → ③
  const n1 = (await said()).length;
  await yes.click();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText(NAME_SUCCESS);
  await expect(yes).toBeHidden();
  await expect.poll(async () => (await said()).slice(n1)).toEqual([NAME_SUCCESS]);
  // 다시 불러 보기 = 바로 다시 부름
  await expect(child.locator('[data-kind-act="again"]')).toHaveText('다시 불러 보기');
  await child.click('[data-kind-act="again"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'running');
  await expect(title).toHaveText(CALL);
  await yes.click();
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await child.click('#pNext');
  await expect(child.locator('.v14-moment')).toContainText('이름 부르기 연습');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 이름 부르기 — ①, 부르는 말, ③', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(async () => {
    const blood = store.contents.find((c) => fixedBloodStep(c)), s = fixedBloodStep(blood);
    s.practiceKind = 'timer'; // 기획 기본 연습(타이머)과 비교 — 기본값이 PDF 쪽 연습이라 그대로 두면 같은 종류끼리 비교됨
    const before = await v24CollectExam(blood);
    s.practiceKind = 'nameCall';
    ensurePractice(s, blood);
    const after = await v24CollectExam(blood);
    return { after, added: after.filter((t) => !before.includes(t)) };
  });
  const EXPECTED = [NAME_READY, NAME_CALL, NAME_SUCCESS];
  expect(r.after).toEqual(expect.arrayContaining(EXPECTED));
  expect(r.added.filter((t) => !EXPECTED.includes(t)), '그 밖의 새 문장 없음').toEqual([]);
  expect(problems).toEqual([]);
});

test('아이 화면: 가만히 있기 — 다른 손가락이 닿거나 떼져도 풀리지 않음, 누르는 중 다른 화면으로 가면 새 화면을 건드리지 않음', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const { ctx, child } = await openHold(browser, await holdHTML(page), problems);
  await expect(child.locator('.kind-layout[data-kind="hold"]')).toHaveAttribute('data-practice-state', 'ready');
  // 이 시험은 시간이 25배 빨라서, 누르기·다른 손가락·떼기를 한 번에 보냄 (손가락 7 = 누르는 손가락, 99 = 보호자 손가락)
  const fingers = await child.evaluate(() => {
    const btn = document.querySelector('[data-kind-hold]'), lay = document.querySelector('.kind-layout');
    const ev = (target, type, id, buttons) => target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', bubbles: true, button: 0, buttons, clientX: 5, clientY: 5 }));
    ev(btn, 'pointerdown', 7, 1);
    const down = lay.dataset.practiceState;
    ev(document, 'pointermove', 99, 1);
    ev(document, 'pointerup', 99, 0);
    ev(document, 'pointercancel', 99, 0);
    const other = lay.dataset.practiceState;
    ev(document, 'pointerup', 7, 0);
    return { down, other, up: lay.dataset.practiceState };
  });
  expect(fingers).toEqual({ down: 'running', other: 'running', up: 'ready' });

  // 누르는 중에 이전 화면으로 감 → 손을 떼도 그 화면 제목·말은 그대로
  await child.waitForTimeout(300);
  const away = await child.evaluate(() => {
    const ev = (target, type, id, buttons) => target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', bubbles: true, button: 0, buttons, clientX: 5, clientY: 5 }));
    ev(document.querySelector('[data-kind-hold]'), 'pointerdown', 7, 1);
    document.querySelector('[data-p="prev"]').click();
    const title = document.getElementById('storyTitle').textContent, n = window.__hvSaid.length;
    ev(document, 'pointerup', 7, 0);
    return { layout: !!document.querySelector('.kind-layout'), before: title, after: document.getElementById('storyTitle').textContent, said: window.__hvSaid.slice(n) };
  });
  expect(away.layout).toBe(false);
  expect(away.after).toBe(away.before);
  expect(away.said).not.toContain(HOLD_RETRY);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 해낸 바로 뒤 [다시]는 잠깐 잠기고, 버튼이 손가락 밑으로 올라오지 않음 (순서 고르기 · 이름 부르기)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  // 이름 부르기: “네!”는 처음부터 자리를 차지 → 시작 · 멈추기 · 다시 버튼이 같은 자리
  const { ctx, child } = await openHold(browser, await nameHTML(page), problems);
  const yes = child.locator('[data-kind-yes]');
  const startBox = await child.locator('[data-kind-act="start"]').boundingBox();
  expect(await yes.boundingBox(), '처음에도 “네!” 자리가 있음').not.toBeNull();
  await child.click('[data-kind-act="start"]');
  const stopBox = await child.locator('[data-kind-act="stop"]').boundingBox();
  expect(Math.round(stopBox.y)).toBe(Math.round(startBox.y));
  await expect(yes).toBeEnabled({ timeout: 5000 });
  const atYes = await child.evaluate(() => {
    const y = document.querySelector('[data-kind-yes]'), r = y.getBoundingClientRect(), finger = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    y.click();
    const again = document.querySelector('[data-kind-act="again"]'), a = again.getBoundingClientRect();
    const under = finger.x >= a.left && finger.x <= a.right && finger.y >= a.top && finger.y <= a.bottom;
    return { state: document.querySelector('.kind-layout').dataset.practiceState, disabled: again.disabled, under };
  });
  expect(atYes.state).toBe('success');
  expect(atYes.disabled, '해낸 바로 뒤에는 잠김').toBe(true);
  // 제목 줄 수가 바뀌면(폰에서 ① 두 줄 → ③ 한 줄) 버튼 줄이 조금 움직임 → 제목 자리 고정은 디자인 원칙 단계에서
  expect(atYes.under, '“네!”를 누른 자리에 [다시 불러 보기]가 오지 않음').toBe(false);
  await expect(child.locator('[data-kind-act="again"]')).toBeEnabled();
  await ctx.close();

  // 순서 고르기: 다 넣어도 카드 자리는 그대로 (안 보이기만)
  const html = await page.evaluate(() => {
    const walk = V22_WALK_HEAD.replace('{get:()=>false}', '{get:()=>!!window.__testHidden}');
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'sequence';
    ensurePractice(s, iv);
    const site = clone(store.site);
    site.story.autoRead = true;
    site.story.audioEnabled = true;
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + walk);
  });
  const ctx2 = await browser.newContext({ viewport: { width: 820, height: 1180 } });
  const seq = await ctx2.newPage();
  seq.on('pageerror', (e) => problems.push('child: ' + e.message));
  await seq.setContent(html, { waitUntil: 'load' });
  await seq.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
  for (let i = 0; i < 30 && !(await seq.$('.kind-layout')); i++) {
    await seq.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
    await seq.waitForTimeout(60);
  }
  const boxBefore = await seq.locator('.kind-seq-cards').boundingBox();
  for (let i = 0; i < SEQ_ITEMS.length - 1; i++) await seq.click(`[data-kind-card="${i}"]`);
  await seq.waitForTimeout(400); // 손을 뗀 뒤 0.35초 안에 오는 click 은 무시함 (끌기 바로 뒤 톡 겹침 막기)
  const atLast = await seq.evaluate((last) => {
    document.querySelector(`[data-kind-card="${last}"]`).click();
    const again = document.querySelector('[data-kind-act="again"]'), box = document.querySelector('.kind-seq-cards').getBoundingClientRect();
    return { disabled: again.disabled, againY: again.getBoundingClientRect().y, boxBottom: box.bottom, boxH: box.height };
  }, SEQ_ITEMS.length - 1);
  expect(atLast.disabled).toBe(true);
  expect(Math.round(atLast.boxH)).toBe(Math.round(boxBefore.height));
  expect(atLast.againY, '[다시 해 보기]는 카드 자리 아래').toBeGreaterThanOrEqual(atLast.boxBottom);
  await expect(seq.locator('.kind-seq-cards')).toBeHidden();
  await ctx2.close();
  expect(problems).toEqual([]);
});

test('편집기: 연습 숫자 칸·볼 것 이름은 칸을 떠나기 전에도 저장됨 (Ctrl+S · 창 닫기 대비)', async ({ page }) => {
  const problems = await openStudio(page);
  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedBloodStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedBloodStep(c).id);
  });
  await page.waitForTimeout(500);
  await pickKind(page, '가만히 있기');
  const secs = page.locator('[data-practice-set="seconds"]');
  const hold = () => page.evaluate(() => fixedBloodStep(current()).practiceSettings.hold.seconds);
  await secs.fill('7');
  expect(await hold(), '바른 값은 입력하는 동안 반영').toBe(7);
  expect(await page.evaluate(() => v24AnyDirty())).toBe(true);
  await secs.fill('12');
  expect(await hold(), '범위 밖은 칸을 떠날 때 고침').toBe(7);
  await secs.press('Tab');
  await expect(secs).toHaveValue('10');
  expect(await hold()).toBe(10);

  await pickKind(page, '볼 곳 고르기');
  const label = page.locator('[data-choice-label]').first();
  await label.fill('곰 인형');
  expect(await page.evaluate(() => fixedBloodStep(current()).practiceSettings.lookAway.choices[0].label)).toBe('곰 인형');
  await label.fill('');
  expect(await page.evaluate(() => fixedBloodStep(current()).practiceSettings.lookAway.choices[0].label), '지우는 중에는 그대로').toBe('곰 인형');
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 자동 읽기를 끈 병원 — 가만히 있기·패드 붙이기(자리 하나)의 "느낌만" 문장도 모음', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(async () => {
    const keep = store.site.story.autoRead;
    store.site.story.autoRead = false;
    const blood = store.contents.find((c) => fixedBloodStep(c)), bs = fixedBloodStep(blood);
    bs.practiceKind = 'hold';
    ensurePractice(bs, blood);
    const hold = await v24CollectExam(blood);
    const ecg = store.contents.find((c) => fixedEcgStep(c)), es = fixedEcgStep(ecg);
    es.practiceKind = 'placePads';
    es.practiceSettings = { ...es.practiceSettings, placePads: { ...(es.practiceSettings?.placePads || {}), spots: ['chest-1'] } };
    ensurePractice(es, ecg);
    const pads = await v24CollectExam(ecg);
    store.site.story.autoRead = keep;
    return { hold, pads, holdFeel: bs.practiceSettings.hold.feel, padFeel: es.practiceSettings.placePads.feel };
  });
  expect(r.hold).toContain(r.holdFeel);
  expect(r.pads).toContain(r.padFeel);
  expect(problems).toEqual([]);
});

test('내보내기: 사용자용 HTML · 서버 ZIP 을 바깥 요청 없이 끝까지', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await plainGuideSteps(page);
  const out = await page.evaluate(async () => {
    const iv = store.contents.find((c) => fixedIvStep(c)), s = fixedIvStep(iv);
    s.practiceKind = 'breathe';
    s.practiceSettings = { ...s.practiceSettings, breathe: { count: 1 } };
    ensurePractice(s, iv);
    const snap = userExportSnapshot();
    const html = buildPlayerHTML(snap.list, snap.assets, { site: snap.site });
    const files = await v20ServerFiles(html);
    const b64 = (u8) => { let t = ''; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(t); };
    return { html, walk: V22_WALK_HEAD, files: files.map((f) => ({ name: f.name, b64: b64(f.data) })) };
  });
  const dir = mkdtempSync(join(tmpdir(), 'studio-export-'));
  // 25배속을 붙여서 씀 (내보낸 코드는 그대로)
  writeFileSync(join(dir, 'user.html'), out.html.replace('<head>', '<head>' + out.walk));
  for (const f of out.files) {
    mkdirSync(dirname(join(dir, 'zip', f.name)), { recursive: true });
    const data = Buffer.from(f.b64, 'base64');
    writeFileSync(join(dir, 'zip', f.name), f.name === 'index.html' ? data.toString('utf8').replace('<head>', '<head>' + out.walk) : data);
  }
  const TYPES = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.webm': 'audio/webm', '.mp4': 'video/mp4', '.svg': 'image/svg+xml' };
  const server = createServer(async (req, res) => {
    try {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const data = await readFile(join(dir, p));
      res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  try {
    for (const path of ['user.html', 'zip/index.html']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const outside = [];
      await ctx.route('**/*', (route) => {
        const u = route.request().url();
        if (u.startsWith(base) || /^(data|blob):/.test(u)) return route.continue();
        outside.push(u);
        return route.abort();
      });
      const child = await ctx.newPage();
      child.on('pageerror', (e) => problems.push(path + ': ' + e.message));
      child.on('console', (m) => { if (m.type() === 'error') problems.push(path + ': ' + m.text()); });
      await child.goto(base + path);
      await child.locator('[data-p="choose"]', { hasText: '정맥주사' }).first().click();
      for (let i = 0; i < 30 && !(await child.$('.kind-layout')); i++) {
        await child.locator('[data-p="next"]:visible, [data-p="start"]:visible').first().click();
        await child.waitForTimeout(60);
      }
      await child.click('[data-kind-act="start"]');
      await expect(child.locator('.kind-layout'), path).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
      await child.click('#pNext');
      await expect(child.locator('.kind-layout'), path + ' 다음 단계로').toHaveCount(0);
      expect(outside, path + ' 바깥 요청').toEqual([]);
      await ctx.close();
    }
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
  expect(problems).toEqual([]);
});

test('앞사람 기록 지우기: 방금 끝까지 본 검사의 "다 봤어요"도 지운 바로 뒤 사라짐', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const html = await page.evaluate(() => {
    const site = clone(store.site);
    site.features.nextPerson = true; // 11-12 본인 "에디터에 기본으로 켜 놔야" → 기본 켬 (예전 저장본이 꺼 둔 경우를 대비해 그대로 켬)
    site.features.practiceGate = false; // 이 시험은 지우기만 봄 (기본 켬이면 시작 버튼 없는 부위 고르기에서 [다음]이 잠김)
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + V22_WALK_HEAD);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '초음파' }).first().click();
  for (let i = 0; i < 60 && !(await child.locator('[data-p="choose"]').count()); i++) {
    const done = child.locator('[data-p="home"]:visible', { hasText: '다른 검사' }); // 마친 화면
    const next = child.locator('[data-p="next"]:visible:enabled').first();
    const sticker = child.locator('#complete .our-done-next:visible'); // 11-13 끝 화면 차례로: 첫 화면은 [칭찬 스티커 고르러 가기] 하나
    if (await sticker.count()) await sticker.first().click();
    else if (await done.count()) await done.first().click();
    else if (await next.count()) await next.click();
    else if (await child.locator('[data-kind-act="start"]:visible').count()) await child.click('[data-kind-act="start"]');
    await child.waitForTimeout(80);
  }
  await expect(child.locator('.ux-done'), '끝까지 보면 첫 화면 카드에 표시').toHaveCount(1);
  await child.locator('[data-our-long]', { hasText: '보호자' }).focus();
  await child.keyboard.press('Enter'); // 키보드는 길게 누르지 않아도 바로
  await child.locator('[data-our="reset"]').focus();
  await child.keyboard.press('Enter');
  await child.click('[data-our="reset-yes"]');
  await expect(child.locator('[data-p="choose"]').first()).toBeVisible();
  await expect(child.locator('.ux-done'), '지운 바로 뒤 (새로고침 없이)').toHaveCount(0);
  await ctx.close();
  expect(problems).toEqual([]);
});

/* ==== 11-06 흉부 엑스레이 스토리보드 v1.1 (CLAUDE.md 1-c) ==== */
const BH_READY = '시작을 누르고 숨 참기를 해 봐요.', BH_SUCCESS = '이제 숨을 쉬어도 돼요. 잘했어요!';

/** 아이 화면 HTML (기본 내용 그대로: 엑스레이 첫 화면 그림, 서기·가슴·허리·턱 누르기, 숨 참기 3단계. 연습 먼저 하기 기본 켬) */
const xrayHTML = (page) => page.evaluate(() => {
  const site = clone(store.site);
  site.story.autoRead = true;
  site.story.audioEnabled = true;
  return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + V22_WALK_HEAD);
});

/** 11-25 엑스레이 기본 내용의 사진 칸이 기획 움직이는 안내 영상(hospital_xray_stepN_final, 대표 그림 = 원래 병원 사진)이 됨 →
 *  사진 기능(넘기기 · 사진 위 표시 · 크게 보기 · 문 열기 · 연습 작은 사진) 시험은 병원이 영상을 원래 사진으로 바꿔 넣은 것처럼 해 두고 봄 */
const MOTION_PHOTOS = {
  hospital_xray_radiology_entrance: ['소아영상의학과 입구와 복도', '소아영상의학과로 들어가요.'], hospital_xray_gown: ['검사복을 꺼내는 옷장'],
  hospital_xray_waiting_chairs: ['검사복을 입고 의자에 앉아 기다리는 모습'], hospital_xray_name_board: ['검사실 앞 이름이 나오는 화면'],
  hospital_xray_footstool: ['엑스레이 기계와 발판'], hospital_xray_chest_posture: ['가슴을 판에 대고 선 모습'], hospital_xray_leaving: ['웃으며 검사실을 나가는 모습'],
};
const motionToPhotos = (page) => page.evaluate((photos) => {
  for (const c of store.contents) for (const s of c.steps || []) {
    if (!(s.media || []).some((m) => /^hospital_xray_step\d+_final$/.test(m.assetId))) continue;
    s.media = s.media.map((m) => {
      const p = /^hospital_xray_step\d+_final$/.test(m.assetId) && photos[m.posterId];
      return p ? { assetId: m.posterId, alt: p[0], fit: 'contain', align: 'center', posterId: null, title: p[0], source: '예시병원 (10-30 초안)', replacedAt: '2026-10-30', ...(p[1] ? { desc: p[1] } : {}) } : m;
    });
    s.visualKind = 'image';
  }
  commit();
}, MOTION_PHOTOS);

/** 엑스레이를 고르고, until(child) 가 참이 될 때까지 감 (가는 길의 누르기 연습은 맞는 곳을 눌러 넘김) */
async function openXray(browser, html, problems, until) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click();
  for (let i = 0; i < 30 && !(await until(child)); i++) {
    if (await child.locator('.kind-layout[data-kind="tapArea"][data-practice-state="ready"]').count()) {
      const t = await child.locator('[data-kind-target]').getAttribute('data-kind-target');
      for (const pt of t === 'waist' ? ['waist-left', 'waist-right'] : [t]) await child.locator(`[data-kind-part="${pt}"]`).dispatchEvent('click');
    }
    // 숨 참기 3단계도 해내고 넘어감 (연습 먼저 하기 기본 켬)
    if (await child.locator('.kind-layout[data-kind="breathHold"][data-practice-state="ready"]').count()) {
      await child.click('[data-kind-act="start"]');
      await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
    }
    await child.locator('#pNext:enabled, [data-p="next"]:visible:enabled').first().click();
    await child.waitForTimeout(60);
  }
  return { ctx, child };
}

test('엑스레이 기본 내용: 서기·가슴·허리·턱은 누르기 연습(체크), 고정 연습은 숨 참기 3단계(1~10초), 연습 먼저 하기 켬', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => {
    const x = store.contents.find((c) => fixedXrayStep(c)), taps = {};
    for (const s of x.steps) if (s.practiceKind === 'tapArea') taps[s.scenarioRole] = { target: s.practiceSettings.tapArea.target, mark: s.practiceSettings.tapArea.mark, extra: !!s.practiceSettings.ourExtra };
    const s = fixedXrayStep(x), keep = s.practiceSettings;
    ensurePractice(s, x);
    const hold = s.practiceSettings.breathHold;
    const fix = (set) => { s.practiceSettings = { v: 1, breathHold: set }; ensurePractice(s, x); return s.practiceSettings.breathHold.seconds; };
    const seconds = [fix({ seconds: 0 }), fix({ seconds: 11 }), fix({ seconds: 2.5 }), fix({ seconds: 5 }), fix(undefined)];
    s.practiceSettings = keep;
    return { taps, kind: s.practiceKind, hold, seconds, gate: store.site.features.practiceGate };
  });
  expect(r.taps).toEqual({
    'xray-3': { target: 'stand', mark: 'check', extra: true },
    'xray-4': { target: 'chest', mark: 'check', extra: true },
    'xray-5': { target: 'waist', mark: 'check', extra: true },
    'xray-6': { target: 'chin', mark: 'check', extra: true },
  });
  expect(r.kind).toBe('breathHold');
  expect(r.hold).toEqual({ seconds: 3, ready: BH_READY, success: BH_SUCCESS });
  expect(r.seconds, '범위 밖·소수는 3초').toEqual([3, 3, 3, 5, 3]);
  expect(r.gate, '연습을 마쳐야 다음으로 (11-06 기획)').toBe(true);

  // 편집기: 숨 참기 칸 (멈추는 시간) · 미리보기
  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedXrayStep(x));
    UI.route = 'editor';
    UI.activeId = c.id;
    v15Selection(fixedXrayStep(c).id);
  });
  await page.waitForTimeout(500);
  await expect(page.locator('.v15-step-editor')).toContainText('연습 종류 · 숨 참기 3단계');
  const sec = page.locator('[data-practice-set="seconds"]');
  await expect(sec).toHaveValue('3');
  await sec.fill('5');
  await sec.blur();
  expect(await page.evaluate(() => fixedXrayStep(current()).practiceSettings.breathHold.seconds)).toBe(5);
  await expect(page.frameLocator('#preview-iframe').locator('.kind-breathhold')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test('아이 화면: 숨 참기 3단계 — 준비 → 들이마셔요 → 멈춰요(3·2·1) → 숨 쉬어도 돼요, 멈추면 처음으로, 연습 전에는 [다음] 잠김, 엑스레이는 검사실 장면 (11-25)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, (c) => c.$('.kind-breathhold'));
  const lay = child.locator('.kind-layout[data-kind="breathHold"]'), title = child.locator('#storyTitle'), box = child.locator('.kind-breathhold');
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(title).toHaveText(BH_READY);
  await expect(child.locator('.kind-card')).toHaveAttribute('aria-label', '숨 참기 3단계 연습');
  await expectNextGated(child);
  await expect.poll(async () => (await said()).includes(BH_READY), { message: '들어오면 ① 을 읽음' }).toBe(true);

  // 동그라미 글자 바뀜을 모음 (25배속이라 빨리 지나감)
  await child.evaluate(() => {
    window.__bhSeen = [];
    new MutationObserver(() => {
      const b = document.querySelector('.kind-breathhold');
      if (!b || b.dataset.phase === 'idle') return;
      const n = b.querySelector('.our-bh-num'), v = b.dataset.phase + ':' + b.querySelector('.kind-word').textContent + (n ? '/' + n.textContent : '');
      if (window.__bhSeen.at(-1) !== v) window.__bhSeen.push(v);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  const before = (await said()).length;
  await child.click('[data-kind-act="start"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  await expect(title).toHaveText(BH_SUCCESS);
  // 11-25 엑스레이는 검사실 장면 (기획 모션안내 v1): 위 글 + 동그라미 숫자
  expect(await child.evaluate(() => window.__bhSeen)).toEqual(['ready:준비/3', 'in:들이마셔요/3', 'hold:숨을 참아요/3', 'hold:숨을 참아요/2', 'hold:숨을 참아요/1', 'done:잘했어요/✓']);
  await expect.poll(async () => (await said()).slice(before)).toEqual(['준비해요.', '숨을 들이마셔요.', '그대로 멈춰요.', BH_SUCCESS]);
  await expect(box).toHaveClass(/our-bh-scene/);
  await expect(box).toHaveAttribute('data-phase', 'done');
  await expect(child.locator('#pNext')).toBeEnabled();

  // 멈추기 → 처음 모양, 남은 말은 읽지 않음 (실패 아님)
  await child.click('[data-kind-act="again"]');
  await child.click('[data-kind-act="start"]');
  await child.waitForTimeout(60);
  await child.click('[data-kind-act="stop"]');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(box).toHaveAttribute('data-phase', 'idle');
  await expect(title).toHaveText(BH_READY);
  await expect(box.locator('.kind-word')).toHaveText('함께 연습해요');
  await expect(box.locator('.our-bh-num')).toHaveText('3');
  const stopped = (await said()).length;
  await child.waitForTimeout(600); // 25배속 15초
  expect((await said()).length, '멈춘 뒤 남은 예약이 읽지 않음').toBe(stopped);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 엑스레이 누르기 연습 — 서는 곳·가슴·허리(두 곳)·턱, 다른 곳은 안내 + 빛남, 맞으면 체크', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, (c) => c.$('.kind-layout[data-kind="tapArea"]'));
  const lay = child.locator('.kind-layout[data-kind="tapArea"]'), title = child.locator('#storyTitle');
  const part = (name) => child.locator(`[data-kind-part="${name}"]`), mark = (name) => child.locator(`[data-kind-mark="${name}"]`);
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  const next = async () => { await child.click('#pNext'); await child.waitForTimeout(60); };

  // 서기: 발 밑 발판을 누름
  await expect(child.locator('[data-kind-target]')).toHaveAttribute('data-kind-target', 'stand');
  await expect(child.locator('.kind-body')).toHaveAttribute('viewBox', '0 0 200 330');
  await expect(title).toHaveText('검사 기계 앞에 서요. 서는 곳을 눌러 봐요.');
  await expectNextGated(child);
  await part('head').dispatchEvent('click');
  await expect(title).toHaveText('여기는 머리예요. 서는 곳을 눌러 봐요.');
  await expect(part('stand')).toHaveClass(/kind-hint/);
  await part('stand').dispatchEvent('click');
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText('잘했어요! 여기에 서요.');
  await expect(mark('stand')).toBeVisible();
  await expect(child.locator('.kind-feel')).toHaveText('발판이 필요하면 선생님이 알려 줘요.');
  await expect(child.locator('.kind-gel'), '엑스레이는 젤 방울이 아니라 체크').toHaveCount(0);
  await next();

  // 가슴
  await expect(child.locator('[data-kind-target]')).toHaveAttribute('data-kind-target', 'chest');
  await expect(child.locator('.kind-body')).toHaveAttribute('viewBox', '0 0 200 300');
  await part('chest').dispatchEvent('click');
  await expect(title).toHaveText('맞아요! 가슴을 판에 대요.');
  await expect(mark('chest')).toBeVisible();
  await expect(child.locator('.kind-plate'), '11-12: 해내면 검사판이 내려와 가슴 앞에').toBeVisible();
  await next();

  // 허리: 양쪽 두 곳 (순서 상관없음)
  await expect(child.locator('[data-kind-target]')).toHaveAttribute('data-kind-target', 'waist');
  await expect(title).toHaveText('양손을 허리에 올려요. 허리를 눌러 봐요.');
  const n = (await said()).length;
  await part('belly').dispatchEvent('click');
  await expect(title).toHaveText('여기는 배예요. 허리를 눌러 봐요.');
  await expect(child.locator('.kind-hint')).toHaveCount(2);
  await part('waist-right').dispatchEvent('click');
  await expect(title).toHaveText('좋아요! 다른 쪽 허리도 눌러 봐요.');
  await expect(lay).toHaveAttribute('data-practice-state', 'ready');
  await expect(mark('waist-right')).toBeVisible();
  await expect(mark('waist-left')).toBeHidden();
  await expectNextGated(child);
  await part('belly').dispatchEvent('click');
  await expect(child.locator('.kind-hint'), '남은 한쪽만 빛남').toHaveCount(1);
  await expect(part('waist-left')).toHaveClass(/kind-hint/);
  await part('waist-left').dispatchEvent('click');
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await expect(title).toHaveText('잘했어요! 양손을 허리에 올려요.');
  await expect(mark('waist-left')).toBeVisible();
  await expect(mark('waist-right')).toBeVisible();
  await expect.poll(async () => (await said()).slice(n)).toEqual([
    '여기는 배예요. 허리를 눌러 봐요.', '좋아요! 다른 쪽 허리도 눌러 봐요.', '여기는 배예요. 허리를 눌러 봐요.', '잘했어요! 양손을 허리에 올려요. 선생님이 알려 주면 그때 올려요.',
  ]);
  // 다시 해 보기 → 누른 곳도 처음부터
  await child.click('[data-kind-act="again"]');
  await expect(mark('waist-left')).toBeHidden();
  await expect(mark('waist-right')).toBeHidden();
  await part('waist-left').dispatchEvent('click');
  await expect(title).toHaveText('좋아요! 다른 쪽 허리도 눌러 봐요.');
  await part('waist-right').dispatchEvent('click');
  await expect(lay).toHaveAttribute('data-practice-state', 'success');
  await next();

  // 턱: 머리를 누르면 머리 안내 (턱 칸이 머리 가운데를 덮지 않음)
  await expect(child.locator('[data-kind-target]')).toHaveAttribute('data-kind-target', 'chin');
  await part('head').dispatchEvent('click');
  await expect(title).toHaveText('여기는 머리예요. 턱을 눌러 봐요.');
  const head = await part('head').boundingBox();
  await child.mouse.click(head.x + head.width / 2, head.y + head.height * 0.25);
  await expect(title, '머리 위쪽을 손가락으로 눌러도 머리').toHaveText('여기는 머리예요. 턱을 눌러 봐요.');
  await part('chin').dispatchEvent('click');
  await expect(title).toHaveText('맞아요! 턱을 받침대에 올려요.');
  await expect(mark('chin')).toBeVisible();
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 엑스레이 첫 화면 — 실제 사진 대신 그림 + "아프지 않아요", [실제 사진 보기]를 눌러야 사진', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const html = await xrayHTML(page);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click();
  await expect(child.locator('.our-xr-intro')).toBeVisible();
  await expect(child.locator('.our-xr-calm')).toContainText('아프지 않아요');
  const bigPhotos = () => child.locator('#story img').evaluateAll((a) => a.filter((i) => i.offsetParent && i.naturalWidth > 600).length);
  expect(await bigPhotos(), '처음에는 실제 사진이 안 보임').toBe(0);
  // 11-11 본인 "안 놀라게끔 팝업 말고 저 활동 범위 내에서": 같은 사진 칸 안에서 그림 → 사진, [그림으로 돌아가기]
  await child.click('[data-our-xr-real]');
  await expect(child.locator('.our-xr-wrap .our-xr-shown .our-xr-img')).toBeVisible();
  expect(await child.locator('.our-xr-shown .our-xr-img').evaluate((i) => i.naturalWidth > 0), '사진이 실제로 열림').toBe(true);
  await expect(child.locator('.our-layer'), '팝업 아님').toHaveCount(0);
  await child.click('[data-our-xr-back]');
  await expect(child.locator('.our-xr-shown')).toHaveCount(0);
  await expect(child.locator('.our-xr-intro>.kind-body')).toBeVisible();
  // 그림은 원래 사진 자리 안에 (화면 전체 넘침은 원래 화면과 같음 — 390×844 에서 9px, 기획 배치)
  const fit = await child.evaluate(() => {
    const a = document.querySelector('.our-xr-intro').getBoundingClientRect(), w = document.querySelector('.our-xr-wrap').getBoundingClientRect();
    return a.top >= w.top - 1 && a.bottom <= w.bottom + 1 && a.left >= w.left - 1 && a.right <= w.right + 1;
  });
  expect(fit, '그림이 사진 자리 밖으로 안 나감').toBe(true);
  // 11-11 본인 "준비 1단계 공백이 왜 이리 많아": PC 에서는 그림이 사진 칸 높이를 따라 커짐 (폰은 그대로)
  const figH = () => child.evaluate(() => [document.querySelector('.our-xr-intro>.kind-body').getBoundingClientRect().height, document.querySelector('.our-xr-wrap>.visual-stage').getBoundingClientRect().height]);
  const [phoneFig] = await figH();
  expect(phoneFig).toBeGreaterThanOrEqual(150);
  await child.setViewportSize({ width: 1440, height: 900 });
  await child.waitForTimeout(400);
  const [pcFig, pcStage] = await figH();
  expect(pcFig, 'PC: 그림이 칸 높이의 70% 이상').toBeGreaterThan(pcStage * 0.7);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('4종 첫 화면 (11-16 본인 "1단계 그림 먼저 보이기"): 초음파 · 심전도 · 채혈 · 정맥주사도 그림 + 안심 한 줄이 먼저, 사진이 없으면 빈 상자 대신 그림만, 사진을 넣으면 [실제 사진 보기] → 같은 칸에서 사진, 병원용 편집기 1단계에 그림 이름 안내', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const plain = await xrayHTML(page);
  // 병원이 4종 검사 소개에 사진을 넣었을 때 (엑스레이 소개 사진을 빌려 씀)
  const withPhoto = await page.evaluate(() => {
    const list = clone(previewContents()), xr = list.find((c) => fixedXrayStep(c)).sections.purpose.media[0];
    for (const c of list) if (!fixedXrayStep(c)) c.sections.purpose.media = [{ ...xr }];
    return buildPlayerHTML(list, clone(store.assets), { site: clone(store.site) });
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  const open = async (html, name, wide = true) => {
    await child.setContent(html, { waitUntil: 'load' });
    await child.locator('[data-p="choose"]', { hasText: name }).first().click();
    const go = child.locator('[data-our="mission-start"]');
    if (await go.isVisible().catch(() => false)) await go.click();
    if (wide) await expect(child.locator('#story .our-xr-wrap .our-intro-wide')).toBeVisible();
  };
  const want = { 초음파: ['kind-lying', '아프지 않아요'], 심전도: ['kind-lying', '아프지 않아요'], 채혈: ['our-intro-arm', '무서우면 말해요'], 정맥주사: ['our-intro-arm', '무서우면 말해요'] };
  for (const [name, [art, calm]] of Object.entries(want)) {
    await open(plain, name);
    await expect(child.locator(`.our-intro-wide>svg.${art}`), name + ' 그림').toBeVisible();
    await expect(child.locator('.our-intro-wide .our-xr-calm'), name + ' 안심 한 줄').toHaveText('✓ ' + calm);
    await expect(child.locator('[data-our-xr-real]'), name + ' 사진이 없으면 버튼 없음').toHaveCount(0);
    expect(await child.locator('.our-xr-wrap').getAttribute('data-media-state'), '원래 빈 상자 자리').toBe('empty');
    const inBox = await child.evaluate(() => {
      const a = document.querySelector('.our-intro-wide>svg').getBoundingClientRect(), w = document.querySelector('.our-xr-wrap>.visual-stage').getBoundingClientRect();
      return a.height > 60 && a.top >= w.top - 1 && a.bottom <= w.bottom + 1 && a.left >= w.left - 1 && a.right <= w.right + 1;
    });
    expect(inBox, name + ' 그림이 사진 칸 안에').toBe(true);
  }
  for (const name of ['초음파', '채혈']) {
    await open(withPhoto, name);
    await expect(child.locator('.our-intro-wide .our-xr-calm')).toBeVisible();
    await child.click('[data-our-xr-real]');
    await expect(child.locator('.our-xr-wrap .our-xr-shown .our-xr-img')).toBeVisible();
    await expect(child.locator('.our-xr-shown .our-xr-cap')).toHaveText('실제 사진이에요');
    await expect(child.locator('.our-layer'), '팝업 아님').toHaveCount(0);
    await child.click('[data-our-xr-back]');
    await expect(child.locator('.our-intro-wide>svg')).toBeVisible();
  }
  // 엑스레이는 그대로 (세운 몸 + 오른쪽 칸)
  await open(plain, '엑스레이', false);
  await expect(child.locator('.our-xr-intro:not(.our-intro-wide)>.kind-body')).toBeVisible();
  await ctx.close();
  // 병원용 편집기: 1단계 사진 칸 위 안내가 검사마다 그림 이름으로
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  for (const [role, art] of [['xray', '가슴 그림'], ['ultrasound', '누워서 배를 보는 그림'], ['blood', '팔 그림']]) {
    await page.evaluate((r) => { UI.route = 'editor'; UI.activeId = store.contents.find((c) => c.steps.some((s) => String(s.scenarioRole || '').startsWith(r + '-'))).id; v15Selection('purpose'); }, role);
    await expect(page.locator('.ss-xr-hint')).toHaveText(`아이 화면에는 ${art}이 먼저 나오고, 이 사진은 실제 사진 보기를 누르면 나와요.`);
  }
  expect(problems).toEqual([]);
});

test('4종 꾹 누르기 그림 (11-16 본인 "꾹 누르기 그림 검사마다 다르게"): 초음파 · 심전도는 누운 몸(① "그림을 꾹 누르고"), 채혈은 팔 + 고무줄, 정맥주사는 팔 + 붙여 둔 관 · 약 주머니(① "팔 그림을"), 동그라미 안에 들어감, 다 하면 숨김', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const html = await page.evaluate(() => {
    const site = clone(store.site);
    site.features = { ...site.features, practiceGate: false }; // 가는 길의 연습은 건너뜀
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site }).replace('<head>', '<head>' + V22_WALK_HEAD);
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  const want = {
    초음파: ['kind-lying', '그림을 꾹 누르고 숫자를 같이 세어요.'],
    심전도: ['kind-lying', '그림을 꾹 누르고 숫자를 같이 세어요.'],
    채혈: ['our-intro-arm', '팔 그림을 꾹 누르고 숫자를 같이 세어요.', 'rect[fill="#9d8fd8"]'],
    정맥주사: ['our-intro-arm', '팔 그림을 꾹 누르고 숫자를 같이 세어요.', 'rect[fill="#cfe8ff"]'], // 약 주머니 안 약
  };
  for (const [name, [art, ready, extra]] of Object.entries(want)) {
    await child.setContent(html, { waitUntil: 'load' });
    await child.locator('[data-p="choose"]', { hasText: name }).first().click();
    for (let i = 0; i < 20 && !(await child.locator('#story .kind-hold').count()); i++) {
      for (const sel of ['[data-our="mission-start"]', '.our-layer [data-our="sched-ok"]', '.our-layer [data-our="close"]']) {
        const go = child.locator(sel).filter({ visible: true }).first();
        if (await go.count()) await go.click();
      }
      await child.locator('#pNext:enabled, [data-p="next"]:visible:enabled').first().click({ timeout: 5_000 });
      await child.waitForTimeout(80);
    }
    const scene = child.locator(`#story .kind-hold .kind-hold-center>svg.kind-hold-scene.${art}`);
    await expect(scene, name + ' 그림').toBeVisible();
    await expect(child.locator('#storyTitle'), name + ' ①').toHaveText(ready);
    if (extra) await expect(scene.locator(extra), name + ' 고무줄 · 약 주머니').toHaveCount(1);
    expect(await scene.getAttribute('aria-hidden'), '읽지 않는 그림').toBe('true');
    const fit = await child.evaluate(() => {
      const r = document.querySelector('#story .kind-hold').getBoundingClientRect(), s = document.querySelector('#story .kind-hold-scene').getBoundingClientRect();
      return s.width > r.width * 0.5 && s.width < r.width * 0.75 && s.left > r.left && s.right < r.right;
    });
    expect(fit, name + ' 동그라미 폭의 반 넘게, 안에').toBe(true);
    // 다 하면 그림 대신 ✓
    const b = await child.locator('[data-kind-hold]').boundingBox();
    await child.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await child.mouse.down();
    await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 12_000 });
    await child.mouse.up();
    await expect(scene).toBeHidden();
  }
  await ctx.close();
  expect(problems).toEqual([]);
});

test('기록: 이 창(탭)에만 남고 창을 닫으면 지워짐 — 전에 기기에 남긴 기록(localStorage)은 열 때 지움', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const html = await page.evaluate(() => {
    const site = clone(store.site);
    site.features = { ...site.features, setup: true };
    return buildPlayerHTML(clone(previewContents()), clone(store.assets), { site });
  });
  // 저장소가 있는 주소로 엶 (setContent 의 about:blank 는 저장소를 못 씀)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route('http://hv.test/**', (r) => r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }));
  const open = async () => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => problems.push('child: ' + e.message));
    await p.goto('http://hv.test/');
    return p;
  };
  const a = await open();
  await a.evaluate(() => { localStorage.setItem('hv-our:예시병원:v1', '{"setupSeen":true}'); localStorage.setItem('hv-ux:예시병원:done:x', '1'); localStorage.setItem('other', 'keep'); });
  await a.reload();
  expect(await a.evaluate(() => Object.keys(localStorage)), '우리 기록만 지움').toEqual(['other']);
  // 처음 설정 창 → 건너뛰기: 이 창에는 남음 (새로고침해도 안 뜸)
  await expect(a.locator('.our-setup')).toBeVisible();
  await a.waitForTimeout(800); // 창이 뜬 바로 뒤 0.7초는 누름을 받지 않음
  await a.click('[data-our="setup-skip"]');
  await expect(a.locator('.our-setup')).toHaveCount(0);
  expect(await a.evaluate(() => Object.keys(sessionStorage).some((k) => k.startsWith('hv-our:')))).toBe(true);
  expect(await a.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hv-'))), '기기에는 안 남김').toEqual([]);
  await a.reload();
  await a.waitForTimeout(800);
  await expect(a.locator('.our-setup')).toHaveCount(0);
  // 새 창 = 창을 닫고 다시 연 것 → 처음부터
  const b = await open();
  await expect(b.locator('.our-setup')).toBeVisible();
  await ctx.close();
  expect(problems).toEqual([]);
});

test('AI 음성 문장: 엑스레이 기본 내용 — 숨 참기 3단계 말, 누르기 연습 말(허리 두 곳 · 느낌만 포함)이 모임', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => v24CollectExam(store.contents.find((c) => fixedXrayStep(c))));
  for (const t of [
    BH_READY, '준비해요.', '숨을 들이마셔요.', '그대로 멈춰요.', BH_SUCCESS,
    '검사 기계 앞에 서요. 서는 곳을 눌러 봐요.', '여기는 머리예요. 서는 곳을 눌러 봐요.', '잘했어요! 여기에 서요. 발판이 필요하면 선생님이 알려 줘요.',
    '양손을 허리에 올려요. 허리를 눌러 봐요.', '여기는 배예요. 허리를 눌러 봐요.', '좋아요! 다른 쪽 허리도 눌러 봐요.',
    '잘했어요! 양손을 허리에 올려요. 선생님이 알려 주면 그때 올려요.', '선생님이 알려 주면 그때 올려요.',
    '턱을 받침대에 올려요. 턱을 눌러 봐요.', '여기는 머리예요. 턱을 눌러 봐요.', '맞아요! 턱을 받침대에 올려요. 어려우면 선생님에게 도움을 요청해요.',
    // 11-09 2단계: 쉬기와 도움 요청 카드 · 오늘의 미션 · 기다리는 동안 고르기
    '잠깐 쉬고 싶어요', '무서워요', '다시 설명해 주세요', '보호자와 함께하고 싶어요', '계속할 수 있어요',
    '오늘은 세 가지를 연습해요.', '기계 앞에 서기', '손과 턱을 제자리에 놓기', '숨을 참고 가만히 있기', '별 스티커를 골랐어요.', '하트 스티커를 골랐어요.', '꽃 스티커를 골랐어요.',
    '의자에 앉아 조용히 기다려요. 천천히 숨을 쉬어요.', '좋아하는 장난감이나 책을 가지고 기다려요. 마음이 편해져요.',
  ]) expect(r, t).toContain(t);
  expect(problems).toEqual([]);
});

/* ==== 11-09 스토리보드 2단계 ==== */
const HELP_CARDS = ['잠깐 쉬고 싶어요', '무서워요', '다시 설명해 주세요', '보호자와 함께하고 싶어요', '계속할 수 있어요'];

test('아이 화면: 잠깐만요(예전 쉬고 싶어요) = 쉬기와 도움 요청 — 말 카드 5장, 고르면 크게 + 읽기, [계속하기]는 같은 단계로 (저절로 읽지 않음), 턱 연습은 [도와주세요] 대신 위 [잠깐만요] 안내', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#storyTitle').innerText()).includes('검사실로 가요'));
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  const title = await child.locator('#storyTitle').innerText();
  await expect(child.locator('.our-rest-btn')).toHaveText('⏸ 잠깐만요');
  await child.click('[data-our-rest]');
  const layer = child.locator('.our-rest');
  await expect(layer).toBeVisible();
  await expect(layer.locator('h2')).toHaveText('어떻게 도와드릴까요?');
  await expect(layer.locator('.our-help-card')).toHaveText(HELP_CARDS);
  await expect(layer.locator('.our-help-say')).toBeHidden();
  const n = (await said()).length;
  await layer.locator('[data-our-help="scared"]').click();
  await expect(layer.locator('.our-help-big')).toHaveText('무서워요');
  await expect(layer.locator('.our-help-card[data-our-help="scared"]')).toHaveAttribute('aria-pressed', 'true');
  await layer.locator('.our-help-card[data-our-help="rest"]').click();
  await expect(layer.locator('.our-help-big')).toHaveText('잠깐 쉬고 싶어요');
  await expect(layer.locator('.our-ball'), '쉬고 싶어요는 풍선 숨쉬기도').toBeVisible();
  await layer.locator('.our-help-again').click();
  await expect.poll(async () => (await said()).slice(n)).toEqual(['무서워요', '잠깐 쉬고 싶어요', '잠깐 쉬고 싶어요']);
  await layer.locator('[data-our="rest-close"]').click();
  await expect(layer).toHaveCount(0);
  await expect(child.locator('#storyTitle')).toHaveText(title);
  const m = (await said()).length;
  await child.waitForTimeout(400); // 25배속 10초
  expect((await said()).length, '닫은 뒤 저절로 다시 읽지 않음').toBe(m);
  await ctx.close();

  // 턱 받침대 연습: 11-12 본인 "도와주세요 버튼 없애고 위 버튼을 안내" → [도와주세요] 없음, 「어려우면 위의 [⏸ 잠깐만요]를 눌러요.」, 위 버튼이 같은 창, 해낸 뒤엔 안내 숨김
  const chin = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('[data-kind-target="chin"]').count()) > 0);
  await expect(chin.child.locator('#story button', { hasText: '도와주세요' })).toHaveCount(0);
  const hint = chin.child.locator('.kind-help-hint');
  await expect(hint).toHaveText('어려우면 위의 ⏸ 잠깐만요를 눌러요.');
  await expect(hint.locator('.kind-help-pill')).toBeVisible();
  await chin.child.locator('.our-rest-btn').click();
  await expect(chin.child.locator('.our-rest .our-help-card')).toHaveCount(5);
  await chin.child.locator('[data-our="rest-close"]').click();
  await chin.child.locator('[data-kind-part="chin"]').dispatchEvent('click');
  await expect(hint).toBeHidden();
  await chin.ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 오늘의 미션 — 처음 시작하면 미션 창(미션을 누르면 읽음), [시작하기]로 1단계', async ({ page, browser }) => {
  const problems = await openStudio(page);
  // 미션 창은 AI 음성 걸음(V22_WALK_HEAD)에서는 안 뜸 → 걸음 없이 (누름 막이 0.7초)
  const html = await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  const intro = child.locator('.our-mission-intro');
  for (let k = 0; k < 6 && !(await intro.count()); k++) {
    await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click();
    await child.waitForTimeout(900);
  }
  await expect(intro).toBeVisible();
  await expect(intro.locator('h2')).toHaveText('오늘은 세 가지를 연습해요.');
  await expect(intro.locator('.our-mission')).toHaveCount(3);
  await expect(intro.locator('.our-mission').nth(1)).toContainText('손과 턱을 제자리에 놓기');
  await child.waitForTimeout(800);
  await intro.locator('[data-our="mission-start"]').click();
  await expect(intro).toHaveCount(0);
  await expect(child.locator('#storyTitle')).toHaveText('흉부 엑스레이란?');
  await expect(child.locator('.our-xr-intro p, #story .helper').first()).toBeVisible();
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 미션 체크 → 끝 화면 미션 완료 + 칭찬 스티커 고르기 → 첫 화면 카드에 스티커, 단계 활동(크게 보기 · 기다리는 동안 · 문)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  // 11-13 [크게 보기]가 사진 단계 다에 붙어서(공통) 검사 준비를 해요(XR 04) 단계는 제목으로 찾음
  // 11-25 XR 04 · 05 · 06 은 기획 움직이는 안내 영상 (사진 칸 → 영상, [크게 보기] 대신 [원본 사진]) — 자세히는 「움직이는 안내 영상」 시험
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story h1', { hasText: '검사 준비를 해요' }).count()) > 0 && (await c.locator('#story .our-mo').count()) > 0);
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await expect(child.locator('#story .our-zoom')).toHaveCount(0);
  await child.click('#pNext');
  // XR 05 기다리는 동안 고르기
  await expect(child.locator('[data-our-wait]')).toHaveText(['조용히 기다리기', '좋아하는 것 갖고 기다리기']);
  await child.click('[data-our-wait="favorite"]');
  await expect(child.locator('[data-our-wait="favorite"]')).toHaveAttribute('aria-pressed', 'true');
  // 11-12 XR 05 반응 「선택 행동을 짧게 보여 주고」: 고른 행동 그림 + 문장이 펼쳐지고 그 문장을 읽음
  await expect.poll(async () => (await said()).includes('좋아하는 장난감이나 책을 가지고 기다려요. 마음이 편해져요.'), '고른 행동 문장을 읽음').toBe(true);
  await expect(child.locator('.our-waits .our-wait-show')).toContainText('좋아하는 장난감이나 책을 가지고 기다려요.');
  await expect(child.locator('.our-waits .our-wait-show svg')).toHaveCount(1);
  await child.click('#pNext');
  // XR 06: 11-25 본인 "가이드대로" → [이름을 불렀어요] · 문 열기 대신 이름판 확인 → 걸어 들어가는 영상 (병원이 사진으로 바꾸면 문 열기가 돌아옴)
  await expect(child.locator('#story .our-mo .our-mo-pre')).toHaveCount(1);
  await expect(child.locator('.our-called')).toHaveCount(0);

  // 끝까지: 누르기 연습·숨 참기를 해내며 감 → 미션 완료 알림 (25배속이라 금방 사라짐 → 붙는 것을 셈)
  await child.evaluate(() => {
    window.__missionToasts = [];
    new MutationObserver((list) => { for (const r of list) for (const n of r.addedNodes) if (n.classList && n.classList.contains('our-mission-toast')) window.__missionToasts.push(n.querySelector('span').textContent); }).observe(document.body, { childList: true });
  });
  for (let i = 0; i < 40 && !(await child.locator('#complete').count()); i++) {
    const tap = child.locator('.kind-layout[data-kind="tapArea"][data-practice-state="ready"]');
    if (await tap.count()) {
      const t = await child.locator('[data-kind-target]').getAttribute('data-kind-target');
      for (const pt of t === 'waist' ? ['waist-left', 'waist-right'] : [t]) await child.locator(`[data-kind-part="${pt}"]`).dispatchEvent('click');
    }
    if (await child.locator('.kind-layout[data-kind="breathHold"][data-practice-state="ready"]').count()) {
      await child.click('[data-kind-act="start"]');
      await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
    }
    await child.locator('#pNext:enabled').click();
    await child.waitForTimeout(60);
  }
  expect(await child.evaluate(() => window.__missionToasts), '미션마다 한 번 (허리·턱 둘 다 해야 미션 2)').toEqual([
    '미션 1 완료!기계 앞에 서기', '미션 2 완료!손과 턱을 제자리에 놓기', '미션 3 완료!숨을 참고 가만히 있기',
  ]);
  const board = child.locator('.our-mission-done');
  await expect(board.locator('h2')).toHaveText('미션 완료');
  await expect(board).toContainText('잘했어요. 오늘의 세 가지 미션을 모두 연습했어요.');
  await expect(board.locator('.our-mission-mark')).toHaveText(['✓ 완료', '✓ 완료', '✓ 완료']);
  await expect(board.locator('[data-our-pick]')).toHaveText(['별 스티커', '하트 스티커', '꽃 스티커']);
  // 11-13 본인 "밑에 내용이 더 있는 줄 모를 수도" → 시안 ③: 폰은 두 번에. 첫 화면 = 잘했어요 + 미션(한 화면), 아래 버튼은 [칭찬 스티커 고르러 가기] 하나
  const cmp = child.locator('#complete');
  await expect(cmp).toHaveAttribute('data-our-done', 'a');
  await expect(board.locator('.our-mission').last()).toBeInViewport();
  await expect(board.locator('.our-picks')).toBeHidden();
  await expect(child.locator('#complete .complete-actions button:visible')).toHaveText(['칭찬 스티커 고르러 가기 →']);
  expect(await child.evaluate(() => { const a = document.querySelector('#complete .complete-actions').getBoundingClientRect().top; return [...document.querySelectorAll('#complete .our-mission')].every((r) => r.getBoundingClientRect().bottom <= a + 1); }), '미션 셋이 아래 버튼 위에 다 보임').toBe(true);
  await child.locator('#complete .our-done-next').click();
  // 다음 화면 = 칭찬 스티커가 맨 위 (위 그림 · 미션 줄은 숨김), 아래 버튼은 원래대로
  await expect(cmp).toHaveAttribute('data-our-done', 'b');
  await expect(child.locator('#complete .complete-hero')).toBeHidden();
  await expect(board.locator('.our-done-sum')).toHaveText('오늘의 미션을 다 했어요 ✓');
  await expect(board.locator('.our-picks')).toBeInViewport();
  await expect(child.locator('#complete [data-p="home"]')).toBeVisible();
  await board.locator('[data-our-pick="flower"]').click();
  await expect(board.locator('[data-our-pick="flower"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(board.locator('.our-pick-said')).toHaveText('꽃 스티커를 골랐어요.');
  // XR 16 다시 보기: 4구간으로 접힘 (처음엔 다 접힘), 줄 14개, "연습 이벤트" 대신 "연습"
  const secs = child.locator('#complete .our-secs.is-recap .our-sec');
  await expect(secs.locator('summary b')).toHaveText(['준비하기', '기다리기', '자세 잡기', '촬영하기']);
  await expect(child.locator('#complete .our-sec[open]')).toHaveCount(0);
  await expect(child.locator('#complete .our-sec-list > li')).toHaveCount(14);
  await expect(child.locator('#complete')).not.toContainText('연습 이벤트');
  await child.locator('#complete [data-p="home"]').first().click();
  await expect(child.locator('[data-p="choose"]', { hasText: '엑스레이' }).locator('.our-card-pick')).toHaveCount(1);
  await expect(child.locator('.our-card-pick')).toHaveCount(1);
  // 11-11 본인 "스티커는 어차피 하나만 → 크게 좋은 위치로": 카드 그림 칸 모서리에 크게 (폰 52px~)
  await expect(child.locator('[data-p="choose"]', { hasText: '엑스레이' }).locator('.exam-icon-panel .our-card-pick')).toHaveCount(1);
  expect(await child.locator('.our-card-pick').evaluate((e) => e.offsetWidth), '붙는 움직임(크기 변화)과 상관없이 칸 크기').toBeGreaterThanOrEqual(50);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('넓은 가로 화면 두 칸 (11-11 본인 검수 "PC 빈 곳 · 소스 크게"): 왼쪽 사진·연습 칸, 오른쪽 단계 글 + [이전]·[다음] — 단계가 바뀌어도 버튼 자리 같음, 글이 버튼 줄에 안 가림, 세로 화면은 한 줄 그대로', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story h1', { hasText: '검사 준비를 해요' }).count()) > 0 && (await c.locator('.our-zoom').count()) > 0);
  const rect = (sel) => child.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; });
  const media = '#story .story-main>.shell>.visual-wrap', text = '#story .story-main>.shell>.instruction-grid', nav = '#story .story-nav';
  // 다음 단계 버튼 줄에 가린 글·버튼 (스크롤해야 보이는 것)
  const hidden = () => child.evaluate(() => {
    const n = document.querySelector('#story .story-nav').getBoundingClientRect();
    return [...document.querySelectorAll('#story .story-main h1, #story .story-main p, #story .story-main button:not(.nav-btn)')].filter((el) => {
      if (el.closest('.story-nav')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > n.top + 4 && r.top < n.bottom && r.right > n.left + 4 && r.left < n.right - 4;
    }).map((el) => el.textContent.trim().slice(0, 20));
  });
  // 세로 폰(390): 사진 위 · 글 아래 한 줄
  let m = await rect(media), t = await rect(text);
  expect(t.t, '세로: 글은 사진 아래').toBeGreaterThanOrEqual(m.b - 1);
  // PC 1440×900: 두 칸, 사진 칸이 예전 한 줄 폭(633px)보다 큼
  await child.setViewportSize({ width: 1440, height: 900 });
  await child.waitForTimeout(400);
  m = await rect(media); t = await rect(text);
  const nav1 = await rect(nav);
  expect(m.r, 'PC: 사진 칸 오른쪽에 글 칸').toBeLessThanOrEqual(t.l);
  expect(m.w).toBeGreaterThan(700);
  expect(nav1.l, '[이전]·[다음]은 글 칸 아래').toBeGreaterThanOrEqual(t.l - 1);
  expect(nav1.b).toBeLessThanOrEqual(900);
  expect(await hidden()).toEqual([]);
  // 11-12 본인 "왼쪽 오른쪽 화면이 안 맞아": 사진·그림 칸이 4:3 이라 오른쪽(글 칸 + 버튼 줄)보다 짧았음
  //   → 단계마다 왼쪽 칸 위 = 글 칸 위, 왼쪽 칸 아래 = 버튼 줄 끝 16px 위 (연습 칸과 같음). 그림·사진 여러 장·사진 단계를 지나며 잼
  const gaps = [];
  // 연습 단계(부위 고르기)까지: 버튼 줄이 같은 자리, 연습 칸은 왼쪽
  for (let i = 0; i < 20 && !(await child.locator('.kind-layout').count()); i++) {
    if (await child.locator(media).count()) { const a = await rect(media), b = await rect(text), n = await rect(nav); gaps.push([Math.round(a.t - b.t), Math.round(n.b - a.b)]); }
    await child.locator('#pNext:enabled, [data-p="next"]:visible:enabled').first().click(); await child.waitForTimeout(80);
  }
  expect(gaps.length, '사진·그림 단계를 지남').toBeGreaterThanOrEqual(3);
  expect(gaps.filter(([top, bottom]) => Math.abs(top) > 1 || Math.abs(bottom - 16) > 1), '왼쪽 칸 위·아래가 오른쪽과 맞음 [위 차이, 버튼 줄 끝까지]').toEqual([]);
  await expect(child.locator('.kind-layout')).toHaveCount(1);
  await child.waitForTimeout(300);
  const nav2 = await rect(nav), card = await rect('#story .story-main>.shell>.kind-card'), head = await rect(text);
  expect([Math.round(nav2.l), Math.round(nav2.r), Math.round(nav2.b)], '단계가 바뀌어도 버튼 자리 같음').toEqual([Math.round(nav1.l), Math.round(nav1.r), Math.round(nav1.b)]);
  expect(card.r).toBeLessThanOrEqual(head.l);
  expect(Math.abs(nav2.b - card.b - 16), '연습 칸도 버튼 줄 끝 16px 위').toBeLessThanOrEqual(1);
  expect(await hidden()).toEqual([]);
  // 11-11 본인 "PC 오른쪽 여백 심심" → 연습 결과 글·버튼 줄은 오른쪽 글 칸 제목 아래로, 맨 아래 오늘의 미션 3개 (지금 연습 = is-now)
  const side = '#story .kind-layout.our-side>.instruction-grid>.instruction-card';
  await expect(child.locator(side + '>.kind-actions')).toHaveCount(1);
  await expect(child.locator(side + '>.kind-feel')).toHaveCount(1);
  await expect(child.locator('#story .kind-card>.kind-actions, #story .kind-card>.kind-feel')).toHaveCount(0);
  await expect(child.locator(side + ' .our-side-missions .our-mission')).toHaveCount(3);
  await expect(child.locator(side + ' .our-mission.is-now')).toHaveCount(1);
  // 해내면 결과 글·[다시 해 보기]가 오른쪽 칸에 보이고 지금 미션에 ✓ (옮겨도 연습 코드가 그대로 켜고 끔)
  expect(await child.locator('.kind-layout').getAttribute('data-kind')).toBe('tapArea');
  const target = await child.locator('[data-kind-target]').getAttribute('data-kind-target');
  for (const pt of target === 'waist' ? ['waist-left', 'waist-right'] : [target]) await child.locator(`[data-kind-part="${pt}"]`).dispatchEvent('click');
  await expect(child.locator(side + '>.kind-feel')).toBeVisible();
  const again = child.locator(side + ' [data-kind-act="again"]');
  await expect(again).toBeVisible();
  await expect(child.locator(side + ' .our-mission.is-now.ok')).toHaveCount(1);
  expect(await hidden()).toEqual([]);
  // 버튼 안은 낱말 묶음이 없음 (11-11 본인 그림 「다시  해 보기」 사이 벌어짐)
  await expect(child.locator('#story button .our-nb')).toHaveCount(0);
  await expect(again).toBeEnabled();
  await again.click();
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'ready');
  // 폰 세로로 바꾸면 제자리(연습 칸 아래)로, 미션 칸은 없어짐 → 다시 PC 면 다시 오른쪽
  await child.setViewportSize({ width: 390, height: 844 });
  await expect(child.locator('#story .kind-card>.kind-actions')).toHaveCount(1);
  await expect(child.locator('#story .kind-card>.kind-feel')).toHaveCount(1);
  await expect(child.locator('#story .kind-layout.our-side, #story .our-side-missions')).toHaveCount(0);
  await child.setViewportSize({ width: 1440, height: 900 });
  await expect(child.locator(side + '>.kind-actions')).toHaveCount(1);
  await expect(child.locator(side + ' .our-side-missions .our-mission')).toHaveCount(3);
  await ctx.close();
  expect(problems).toEqual([]);
});

/* ==== 11-09 병원용 잠금 (설치본 yarn build:app --locked → window.ssStudio.isEditLocked, 브라우저 시험은 ?lock=1) ==== */
test('병원용 잠금: 단계 글·사이트 글·기능 켜기·검사 카드 글은 안 바뀌고, 사진·소리 쪽(editable media)과 보호자 설정만 됨, 못 고치는 칸·카드는 화면에서 숨김', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  // 11-10 본인 "수정 못 하는 건 아예 없애": 안내 띠 없음, 메인 화면은 로고 · 검사 카드 그림 · 보호자 설정 · 주소·QR 만
  await expect(page.locator('.ss-lock-bar')).toHaveCount(0);
  expect(await page.evaluate(() => [editable('media'), editable()]), '사진·소리만 됨').toEqual([true, false]);
  // 11-12 본인 "개발용이면 티 좀 내": 개발용 표시는 병원용엔 없음
  await expect(page.locator('.our-dev-badge')).toHaveCount(0);
  await page.evaluate(() => { UI.route = 'site'; UI.sitePage = 'home'; render(); });
  await page.waitForTimeout(600);
  await expect(page.locator('main .edit-card:visible h2')).toHaveText(['병원 로고', '검사 카드 그림', '보호자 설정', '아이 화면 주소 · QR']);
  await expect(page.locator('[data-site="brand.hospital"]')).toBeHidden();
  await expect(page.locator('[data-bind="content.exam"]')).toBeHidden();
  await expect(page.locator('[data-action="site-image"][data-path="brand.logoAssetId"]')).toBeVisible();
  await expect(page.locator('[data-our-qr-url]')).toBeVisible();
  // 11-10 본인 "병원용 에디터에 보호자 설정은 되게": 아이 화면 기능 중 보호자·병원용 5줄 + (11-11) 쉬고 싶어요만 보이고 켜고 끔. 나머지(미션·연습 먼저 하기 등)는 숨김
  await expect(page.locator('.our-feature-row:visible strong')).toHaveText(['잠깐만요', '보호자 메뉴', '처음 설정 창', '앞사람 기록 지우기', '검사 날짜 기억', '바늘·피 사진 가리기']);
  await expect(page.locator('.our-feature-group:visible')).toHaveCount(0);
  await expect(page.locator('[data-site="features.missions"]')).toBeHidden();
  await expect(page.locator('[data-site="features.nextPerson"]')).toBeEnabled();
  // 5개 다 눌러서 바뀌고 되돌아오는지 (기본으로 켜진 기능은 예전 파일에 값이 없을 수 있음 → updateSiteField 가 그냥 넘기면 안 됨)
  for (const k of ['rest', 'guardianMenu', 'setup', 'nextPerson', 'rememberDate', 'needleHide']) {
    const on = () => page.evaluate((k) => ourFeatureOn(store.site.features || {}, k), k);
    const v0 = await on();
    await page.locator(`.toggle-label:has([data-site="features.${k}"])`).click();
    await expect.poll(on, k).toBe(!v0);
    await page.locator(`.toggle-label:has([data-site="features.${k}"])`).click();
    await expect.poll(on, k).toBe(v0);
  }
  // 단계 편집: 제목 칸은 읽기 전용 + 숨김, 억지로 값을 넣어도 저장 안 됨, 단계 더하기·연습 바꾸기 버튼 없음. 사진 올리기·사진 정보는 보임
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); UI.route = 'editor'; UI.activeId = c.id; v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-1').id); });
  await page.waitForTimeout(600);
  const title = page.locator('[data-bind="step.title"]').first();
  await expect(title).toHaveJSProperty('readOnly', true);
  await expect(title).toBeHidden();
  await expect(page.locator('[data-bind="step.body"]').first()).toBeHidden();
  await expect(page.locator('article.v15-stage.selected .v15-media').first()).toBeVisible();
  // 11-11 사진 관리 기록은 한 줄로 접힘 (제목·출처·교체일은 [고치기]로 펼침)
  await expect(page.locator('article.v15-stage.selected .our-photo-meta > summary').first()).toBeVisible();
  await expect(page.locator('.v15-tabs')).toBeHidden();
  await expect(page.locator('.v10-user-input-row')).toBeHidden();
  await expect(page.locator('article.v15-stage.selected .our-card-content > .our-card-head b')).toHaveText('사진·영상');
  const read = () => page.evaluate(() => store.contents.find((x) => fixedXrayStep(x)).steps.find((s) => s.scenarioRole === 'xray-1').title);
  const before = await read();
  await title.evaluate((el) => { el.readOnly = false; el.value = '바꾼 제목'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(await read(), '단계 글은 그대로').toBe(before);
  await expect(page.locator('[data-v15-action="add-step"]')).toBeHidden();
  await expect(page.locator('[data-v15-action="step-delete"]').first()).toBeHidden();
  // 숨긴 버튼을 억지로 눌러도 단계 수·순서 그대로
  const order = () => page.evaluate(() => store.contents.find((x) => fixedXrayStep(x)).steps.map((s) => s.id).join(','));
  const o1 = await order();
  await page.evaluate(() => document.querySelector('[data-v15-action="step-down"]').click());
  await page.evaluate(() => document.querySelector('[data-v15-action="add-step"]')?.click());
  expect(await order(), '단계 순서·개수 그대로').toBe(o1);
  // 연습 단계: 연습 넣기·방식·문구 카드는 숨김
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); v15Selection(fixedXrayStep(c).id); });
  await page.waitForTimeout(600);
  for (const card of ['.our-card-extra', '.our-card-way', '.our-card-copy']) await expect(page.locator('article.v15-stage.selected ' + card)).toBeHidden();
  // 사이트 글 · 아이 화면 기능 · 검사 카드 글
  const site = await page.evaluate(() => {
    const before = { hospital: store.site.brand.hospital, missions: store.site.features.missions, exam: store.contents[0].exam };
    const input = (attrs) => { const el = document.createElement('input'); Object.assign(el, attrs.props || {}); Object.assign(el.dataset, attrs.data); return el; };
    updateSiteField(input({ data: { site: 'brand.hospital' }, props: { value: '다른 병원' } }), true);
    updateSiteField(input({ data: { site: 'features.missions' }, props: { type: 'checkbox', checked: false } }), true);
    updateCardField(input({ data: { cardField: 'exam', id: store.contents[0].id }, props: { value: '다른 검사' } }), true);
    return { before, after: { hospital: store.site.brand.hospital, missions: store.site.features.missions, exam: store.contents[0].exam } };
  });
  expect(site.after).toEqual(site.before);
  expect(problems).toEqual([]);
});

test('병원용 잠금이 아닐 때(기본): 편집은 그대로 됨, 안내 줄 없음, 왼쪽 아래 「개발용 편집기」 표시(누를 수 없음)', async ({ page }) => {
  const problems = await openStudio(page);
  await expect(page.locator('.ss-lock-bar')).toHaveCount(0);
  const badge = page.locator('.our-dev-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('개발용 편집기');
  expect(await badge.evaluate((b) => { const r = b.getBoundingClientRect(); return [getComputedStyle(b).pointerEvents, r.left < 40, innerHeight - r.bottom < 40]; })).toEqual(['none', true, true]);
  expect(await page.evaluate(() => [editable('media'), editable()])).toEqual([true, true]);
  expect(problems).toEqual([]);
});

/* 11-10 기본 AI 음성: 새 프로젝트를 막 만든 때 연습 문구 칸이 비어 연습 기본 문장 14개에 음성이 안 붙던 것 (편집기 [우리 기능] v32Flat · v32AddVoices) */
test('기본 AI 음성: 새 프로젝트에서 아이 화면이 읽는 문장은 모두 미리 만든 음성이 있음 (연습 기본 문장 포함), 고치기 전에 저장한 프로젝트도 열면 채워짐', async ({ page }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(async () => {
    const have = (p) => new Set((p.site.ttsClips?.list || []).map((x) => x.hash));
    const said = new Set();
    for (const c of store.contents) for (const t of await v24CollectExam(c)) said.add(t);
    const miss = [...said].filter((t) => !have(store).has(v22Hash(t)));
    // 고치기 전에 저장한 프로젝트 = 표시는 rev 인데 연습 문장 음성이 없음 → 열면(normalizeProject) 다시 붙음
    const seed = v32Seed(), gel = seed.list.find((s) => s.text === '젤을 바를 곳을 눌러 봐요.');
    const old = JSON.parse(JSON.stringify({ format: FORMAT, schemaVersion: SCHEMA, site: store.site, assets: store.assets, contents: store.contents }));
    old.site.ttsClips.list = old.site.ttsClips.list.filter((x) => x.hash !== gel.hash);
    delete old.assets['tts_' + gel.hash];
    old.site.ttsClips.seed = seed.rev;
    const reopened = normalizeProject(old);
    return { said: said.size, miss, mark: store.site.ttsClips.seed === seed.rev + '+p', back: have(reopened).has(gel.hash), backMime: reopened.assets['tts_' + gel.hash]?.mime, reMark: reopened.site.ttsClips.seed === seed.rev + '+p' };
  });
  expect(r.said).toBeGreaterThan(150);
  expect(r.miss, '음성이 없어 기기 음성으로 읽을 문장').toEqual([]);
  expect(r).toMatchObject({ mark: true, back: true, backMime: 'audio/mp4', reMark: true });
  // 11-12 본인 "반영 안 된 거 아냐?": 기본 음성을 고친 뒤(큰 음절 낮추기 등) 예전 목록 버전으로 저장한 프로젝트를 열면 같은 문장 음성이 고친 것으로 바뀜 (한 번만, 같은 버전이면 안 건드림)
  const fix = await page.evaluate(() => {
    const seed = v32Seed(), s = seed.list.find((x) => x.text.startsWith('흉부 엑스레이는 가슴 안쪽을 사진으로 찍는 검사예요.\n사진을 찍을'));
    const raw = JSON.parse(JSON.stringify({ ...store, format: FORMAT, schemaVersion: SCHEMA })), it = raw.site.ttsClips.list.find((x) => x.hash === s.hash);
    raw.assets[it.audio].data = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
    const same = JSON.parse(JSON.stringify(raw));
    raw.site.ttsClips.seed = 'our-old-rev+p';
    return { old: normalizeProject(raw).assets[it.audio].data === s.data, same: normalizeProject(same).assets[it.audio].data === 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==' };
  });
  expect(fix, '예전 버전 프로젝트는 고친 음성으로, 같은 버전은 그대로').toEqual({ old: true, same: true });
  expect(problems).toEqual([]);
});

/* 11-10 기관 정보 병원별 (과업지시서 E03): 앱이 설치본 병원 팩 hospital.json 을 window.__hvHospital 로 넘김 (src/main/studio.ts) */
test('기관 정보 병원별: 다른 병원 설치본은 새 프로젝트의 병원명·탭 제목·하단 정보·검사 병원명이 그 병원, 예시병원 로고는 빠짐 / 잠금에서 병원명·하단 정보는 읽기 전용, 로고는 바꿈 / 예시병원는 그대로', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await page.addInitScript(() => { window.__hvHospital = { id: 'TestHospital', name: '테스트병원', footnote: '© 테스트병원 · 대표 전화 02-000-0000' }; });
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  const read = () => page.evaluate(() => {
    const b = store.site.brand;
    return { hospital: b.hospital, title: b.browserTitle, alt: b.logoAlt, logo: b.logoAssetId, splash: store.site.splash.logoAssetId, asset: !!store.assets.ref_asset_1, foot: store.site.home.footnote, contents: [...new Set(store.contents.map((c) => c.hospital))] };
  });
  expect(await read()).toEqual({ hospital: '테스트병원', title: '테스트병원 · 검사 전에 미리 보고 연습해요', alt: '테스트병원', logo: null, splash: null, asset: false, foot: '© 테스트병원 · 대표 전화 02-000-0000', contents: ['테스트병원'] });
  // 아이 화면: 로고 대신 병원명 글, 탭 제목·하단 정보
  const html = await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }));
  expect(html).toContain('<title>테스트병원 · 검사 전에 미리 보고 연습해요</title>');
  const child = await page.context().newPage();
  await child.setContent(html, { waitUntil: 'load' });
  await child.locator('.splash').click().catch(() => {});
  await expect(child.locator('#home .brand-text')).toHaveText('테스트병원');
  await expect(child.locator('#home')).toContainText('대표 전화 02-000-0000');
  await child.close();
  // 편집기 잠금: 병원명·하단 정보 칸은 읽기 전용(억지로 넣어도 그대로), 로고 등록 버튼은 있음
  await page.evaluate(() => { UI.route = 'site'; UI.sitePage = 'home'; render(); });
  await expect(page.locator('[data-site="brand.hospital"]')).toHaveJSProperty('readOnly', true);
  await expect(page.locator('[data-site="home.footnote"]')).toHaveJSProperty('readOnly', true);
  await expect(page.locator('[data-action="site-image"][data-path="brand.logoAssetId"]')).toBeVisible();
  await page.locator('[data-site="brand.hospital"]').evaluate((el) => { el.readOnly = false; el.value = '다른 병원'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  expect((await read()).hospital).toBe('테스트병원');
  expect(problems).toEqual([]);

  // 예시병원 설치본(hospital.json 값이 기본 내용과 같음) → 로고까지 기본 내용 그대로
  const sample = await page.context().newPage();
  await sample.addInitScript(() => { window.__hvHospital = { id: 'SampleHospital', name: '예시병원', footnote: '© 예시병원 · 병원 방문 지원 콘텐츠' }; });
  await sample.goto(STUDIO);
  await sample.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  const same = await sample.evaluate(() => {
    const p = makeReferenceWorkspace(); window.__hvHospital = undefined; const q = makeReferenceWorkspace();
    return [JSON.stringify(p.site) === JSON.stringify(q.site), p.contents.every((c, i) => c.hospital === q.contents[i].hospital), p.site.brand.logoAssetId, !!p.assets.ref_asset_1];
  });
  expect(same).toEqual([true, true, 'ref_asset_1', true]);
  await sample.close();
});

/* ==== 11-09 스토리보드 3단계 ==== */
test('아이 화면: 일정 빠른 선택 — [오늘]·[내일]은 날짜를 넣어 큰 글자로, [아직 몰라요]는 비움, 연·월·일 칸은 [날짜 선택]을 눌러야', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('.our-sched-quick').count()) > 0);
  const fields = child.locator('#story .schedule-date-fields'), sentence = child.locator('#v14-schedule-sentence');
  await expect(child.locator('[data-our-sched]')).toHaveText(['오늘', '내일', '날짜 선택', '아직 몰라요']);
  await expect(fields, '연·월·일 칸은 처음엔 숨김').toBeHidden();
  // 글은 스토리보드 XR 02 원문 (아이에게, 보호자와 함께)
  await expect(child.locator('.schedule-greeting')).toHaveCount(0);
  await expect(child.locator('.schedule-question')).toHaveText('검사 날짜를 알고 있나요?');
  await expect(child.locator('.schedule-description')).toHaveText('날짜를 알고 있으면 보호자와 함께 선택해요.');
  await expect(child.locator('#v10-date-hint')).toHaveText('몰라도 괜찮아요.');
  // 11-25 본인: 날짜를 안 골랐으면 [건너뛰기], 고르면 [다음 단계] ([아직 몰라요]도 대답이라 [다음 단계])
  await expect(child.locator('#pNext')).toHaveText('건너뛰기');
  await child.click('[data-our-sched="tomorrow"]');
  await expect(child.locator('#pNext')).toHaveText('다음 단계 →');
  const t = new Date(); t.setDate(t.getDate() + 1);
  await expect(child.locator('select[data-appointment="day"]')).toHaveValue(String(t.getDate()));
  await expect(child.locator('#v10-date-hint'), '날짜를 골라도 안내 줄은 원문 그대로').toHaveText('몰라도 괜찮아요.');
  await expect(sentence).toContainText(`${t.getMonth() + 1}월 ${t.getDate()}일`);
  await expect(child.locator('[data-our-sched="tomorrow"]')).toHaveAttribute('aria-pressed', 'true');
  await child.click('[data-our-sched="unknown"]');
  await expect(child.locator('select[data-appointment="year"]')).toHaveValue('');
  await expect(sentence).toHaveText('아직 몰라요.');
  await expect(child.locator('#pNext'), '몰라도 다음으로').toBeEnabled();
  await expect(child.locator('#pNext')).toHaveText('다음 단계 →');
  await child.click('[data-our-sched="pick"]');
  await expect(fields).toBeVisible();
  await child.selectOption('select[data-appointment="year"]', String(t.getFullYear()));
  await expect(child.locator('#pNext'), '날짜를 반만 고르면 아직 건너뛰기').toHaveText('건너뛰기');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 전체 검사 순서 4구간 — 지금 구간만 펼침, "지금은 ○○ 단계예요.", 단계 바로 가기 그대로, [현재 단계로 돌아가기] / 보호자 메뉴 검사 안내 5가지', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('[data-kind-target="waist"]').count()) > 0);
  const said = () => child.evaluate(() => window.__hvSaid.slice());
  await child.locator('#story [data-p="schedule"]').first().click();
  const sheet = child.locator('#pSheet');
  await expect(sheet.locator('.our-sec summary b')).toHaveText(['준비하기', '기다리기', '자세 잡기', '촬영하기']);
  await expect(sheet.locator('.our-sec[open] summary b')).toHaveText(['자세 잡기']);
  await expect(sheet.locator('.our-sec-now')).toHaveText('지금은 자세 잡기 단계예요.');
  await expect(sheet.locator('.our-sec').nth(0).locator('summary small')).toHaveText('완료 · 4 / 4');
  await expect(sheet.locator('.our-sec').nth(2).locator('summary small')).toHaveText('지금 · 2 / 4');
  await expect(sheet.locator('[data-our-jump]:not(ol)'), '단계 바로 가기 14줄').toHaveCount(14);
  await expect(sheet.locator('[data-our-jump="8"]')).toHaveAttribute('aria-current', 'step');
  // 11-11 본인 "단계 마음대로 이동": 지금 연습(허리)을 안 했어도 뒤 단계로 바로 감 (잠긴 줄 없음)
  await expect(sheet.locator('.our-jump.is-locked')).toHaveCount(0);
  await expect(sheet.locator('[data-our-jump="10"] .our-jump-go')).toHaveText('가기 ›');
  await expect.poll(async () => (await said()).includes('지금은 자세 잡기 단계예요.')).toBe(true);
  await sheet.locator('.our-sec-back').click();
  await expect(sheet).toHaveCount(0);

  // 보호자 메뉴: 검사 안내 (보호자용) 5가지 — 글은 검사 내용에서
  await child.locator('[data-our-long="guardian"]').focus();
  await child.keyboard.press('Enter');
  const gi = child.locator('.our-menu .our-gi');
  await expect(gi.locator('summary')).toHaveText(['검사 일정', '준비사항', '어려워할 수 있는 감각', '도움 요청 방법', '개인정보 안내']);
  await expect(gi.nth(1)).toContainText('옷을 갈아입어요');
  await expect(gi.nth(2)).toContainText('판이 조금 차갑게 느껴질 수 있어요.');
  await expect(gi.nth(4)).toContainText('창을 닫으면 지워져요');
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 영상 큰 재생 버튼 — [영상 보기] → 끝나면 [다시 보기], 못 불러오면 대표 그림 + 자막 전체(자막 없으면 단계 글) (다음은 막지 않음)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story .visual-wrap:not(.our-mo-wrap) video').count()) > 0);
  const play = child.locator('.our-play');
  await expect(play).toHaveText('▶영상 보기');
  await expect(play).toBeVisible();
  const box = await play.boundingBox();
  expect(box.height, '버튼 높이 48px 이상 (8장)').toBeGreaterThanOrEqual(48);
  await child.locator('#story video').dispatchEvent('play');
  await expect(play).toBeHidden();
  await child.locator('#story video').evaluate((v) => { Object.defineProperty(v, 'ended', { value: true }); v.dispatchEvent(new Event('ended')); });
  await expect(play).toHaveText('▶다시 보기');
  await child.locator('#story video').dispatchEvent('error');
  await expect(child.locator('.our-video-fail')).toContainText('영상을 불러오지 못했어요.');
  // 기본 촬영 영상에는 자막 초안이 있음 → 단계 글 대신 자막 전체 (자막 없는 영상은 단계 글, 아래 자막 시험)
  await expect(child.locator('.our-video-fail')).toContainText('선생님이 기계 앞에서 자세를 잡아 줘요.');
  await expect(child.locator('#pNext')).toBeEnabled();
  await ctx.close();
  expect(problems).toEqual([]);
});

/* ==== 11-09 스토리보드 남은 것: 검사 카드 선택 표시 · 음성 재생 표시 · 사진 대체 상자 · 영상 자막 ==== */
test('아이 화면: 검사 카드를 누르면 0.2초 선택 표시 뒤 들어감 · 읽는 동안 [다시 듣기] 표시', async ({ page, browser }) => {
  const problems = await openStudio(page);
  // 둘 다 AI 음성 걸음(V22_WALK_HEAD)에서는 꺼짐 → 걸음 없이
  const html = await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  // 연타 막기(화면이 바뀐 뒤 0.7초)가 지난 뒤에 누름 — 막기에 걸린 누름은 표시도 안 함.
  // 처음엔 병원 로고 화면(약 1.3초) → 첫 화면이 그려진 뒤부터 셈
  await child.waitForFunction(() => !!document.getElementById('home') && typeof window.__hvTapAt === 'number' && performance.now() - window.__hvTapAt > 800);
  await child.locator('#home .exam-card[data-p="choose"]', { hasText: '엑스레이' }).first().click();
  expect(await child.evaluate(() => [!!document.querySelector('#home .exam-card.our-picked'), !!document.getElementById('home')]), '바로 뒤: 선택 표시, 아직 첫 화면').toEqual([true, true]);
  await expect(child.locator('.our-mission-intro')).toBeVisible();
  await child.waitForTimeout(800);
  await child.locator('[data-our="mission-start"]').click();
  await expect(child.locator('#storyTitle')).toHaveText('흉부 엑스레이란?');
  // 읽는 중(AI 음성 소리가 나오는 것처럼) → [다시 듣기] 파랗게, 끝나면 원래대로.
  // 아이 화면이 그 사이 AI 음성을 또 틀 수 있어서(같은 오디오를 다시 씀) 진짜 오디오에 재생 중 상태만 덮어씀
  await child.evaluate(() => {
    try { speechSynthesis.cancel(); } catch (e) {}
    const a = new Audio();
    let playing = true;
    Object.defineProperty(a, 'paused', { get: () => !playing });
    Object.defineProperty(a, 'ended', { get: () => false });
    a.__stop = () => { playing = false; };
    window.__uxClipAudio = a;
  });
  await expect(child.locator('body')).toHaveClass(/our-speaking/);
  // 11-09 자동 읽기 기본 끔 → 이 순간에 파래지기 시작함 (색이 천천히 바뀜) → 다 바뀔 때까지
  await expect.poll(() => child.locator('#story .ux-replay').first().evaluate((b) => getComputedStyle(b).backgroundColor)).toBe('rgb(25, 118, 210)');
  await child.evaluate(() => { window.__uxClipAudio.__stop(); });
  await expect(child.locator('body')).not.toHaveClass(/our-speaking/);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('아이 화면: 사진을 못 불러오면 깨진 그림 대신 "사진을 불러오지 못했어요" 상자 (단계 사진 · 첫 화면 카드), 다음은 막지 않음', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const html = await xrayHTML(page);
  // 첫 화면 카드 그림
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const child = await ctx.newPage();
    child.on('pageerror', (e) => problems.push('child: ' + e.message));
    await child.setContent(html, { waitUntil: 'load' });
    await child.locator('#home .exam-card img').first().evaluate((i) => { i.src = 'file:///없는-그림.webp'; });
    await expect(child.locator('#home .exam-card .our-img-fail')).toHaveCount(1);
    await ctx.close();
  }
  // 11-25 엑스레이 사진 단계가 움직이는 안내 영상이 되어 검사실로 가요의 둘째 장(접수 사진)으로 넘겨서 봄
  const { ctx, child } = await openXray(browser, html, problems, async (c) => (await c.locator('#story .our-gal-btn[data-our-gal="1"]:not([disabled])').count()) > 0);
  await child.locator('#story .our-gal-btn[data-our-gal="1"]').click();
  await expect(child.locator('#story .our-mo')).toHaveCount(0);
  await child.locator('#story .ux-frame img, #story .visual-stage img').evaluateAll((a) => a.forEach((i) => { i.src = 'file:///없는-사진.webp'; }));
  await expect(child.locator('#story .our-img-fail')).toHaveCount(1); // 흐린 배경 사진(ux-fill)은 숨기기만
  await expect(child.locator('#story .our-img-fail')).toHaveText('사진을 불러오지 못했어요');
  await expect(child.locator('#story img.our-img-broken:visible')).toHaveCount(0);
  await expect(child.locator('#pNext')).toBeEnabled();
  await ctx.close();
  expect(problems).toEqual([]);
});

test('영상 자막: 기본 촬영 영상에 초안 4줄(시간대로), 영상 위 우리 자막 칸(아이폰도 같은 모양), 못 불러오면 자막 전체 · 편집기 자막 칸(한 줄씩이면 고르게, 저장 왕복, 병원용 잠금에서도 고침)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const cues = (child) => child.locator('#story .visual-wrap:not(.our-mo-wrap) video').evaluate(async (v) => {
    if (v.readyState < 1) await new Promise((r) => { v.addEventListener('loadedmetadata', r, { once: true }); setTimeout(r, 5000); });
    const t = v.textTracks[0];
    return { mode: t && t.mode, dur: v.duration, list: t && t.cues ? [...t.cues].map((q) => [Math.round(q.startTime * 10) / 10, Math.round(q.endTime * 10) / 10, q.text]) : [] };
  });
  const toVideo = async (c) => (await c.locator('#story .visual-wrap:not(.our-mo-wrap) video').count()) > 0;
  {
    const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, toVideo);
    const r = await cues(child);
    // 11-13 본인 "아이폰 자막 모양 확인하고 적용": 화면에서는 우리가 그리는 자막 칸(.our-cap, 모든 기기 같은 모양) → 기기 자막은 hidden (전체 화면일 때만 showing)
    expect(r.mode).toBe('hidden');
    expect(r.list.map((x) => x[2])).toEqual(['선생님이 기계 앞에서 자세를 잡아 줘요.', '선생님은 잠깐 옆방으로 가요.', '가슴을 판에 대고 숨을 참아요.\n움직이지 않아요.', '다 찍었어요. 잘했어요!']);
    expect(r.list[2].slice(0, 2)).toEqual([5, 12]);
    // 11-13 본인 "자막도 폰으로 보니까 아직도 커 보여" → 시안 B: 폰(폭 600 아래)은 영상 위가 아니라 영상 바로 아래 줄(.our-cap-line, 13px, 자막 없을 때도 한 줄 자리)
    const cap = child.locator('#story .our-cap'), line = child.locator('#story .our-cap-line');
    await expect(cap).toBeHidden();
    await expect(line).toBeVisible();
    await expect(line).toHaveText(''); // 0초 (첫 자막 앞) — 자리만
    const lineH = await line.evaluate((e) => e.getBoundingClientRect().height);
    expect(lineH, '자막 없을 때도 한 줄 자리').toBeGreaterThan(14);
    await child.locator('#story video').evaluate((v) => { v.currentTime = 6; });
    await expect(line).toHaveText('가슴을 판에 대고 숨을 참아요. 움직이지 않아요.');
    await expect(cap).toBeHidden();
    expect(await child.evaluate(() => { const c = document.querySelector('#story .our-cap-line').getBoundingClientRect(), v = document.querySelector('#story video').getBoundingClientRect(); return { size: getComputedStyle(document.querySelector('#story .our-cap-line')).fontSize, below: c.top >= v.bottom - 1 }; })).toEqual({ size: '13px', below: true });
    await child.locator('#story video').dispatchEvent('error');
    await expect(child.locator('.our-video-fail .our-video-text')).toContainText('다 찍었어요. 잘했어요!');
    await expect(line, '못 불러오면 자막 줄은 빼고 아래 글에 자막 전체').toHaveCount(0);
    await ctx.close();
  }
  { // PC 는 전처럼 영상 위 우리 자막 칸 (20px, 조작 막대 위)
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const child = await ctx.newPage();
    child.on('pageerror', (e) => problems.push('child: ' + e.message));
    await child.setContent(await xrayHTML(page), { waitUntil: 'load' });
    await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click();
    for (let k = 0; k < 6 && (await child.locator('.our-mission-intro').count()); k++) { await child.waitForTimeout(600); await child.locator('[data-our="mission-start"]').click().catch(() => {}); }
    await child.locator('#story [data-p="schedule"]').first().click();
    await child.locator('#pSheet button[data-our-jump]', { hasText: '사진을 찍어요' }).first().evaluate((el) => { const d = el.closest('details'); if (d) d.open = true; el.click(); });
    await expect(child.locator('#story .visual-wrap:not(.our-mo-wrap) video')).toHaveCount(1);
    await child.locator('#story video').evaluate(async (v) => { if (v.readyState < 1) await new Promise((r) => { v.addEventListener('loadedmetadata', r, { once: true }); setTimeout(r, 5000); }); v.currentTime = 6; });
    const cap = child.locator('#story .our-cap');
    await expect(cap).toHaveText('가슴을 판에 대고 숨을 참아요. 움직이지 않아요.');
    await expect(child.locator('#story .our-cap-line')).toBeHidden();
    expect(await child.evaluate(() => { const c = document.querySelector('#story .our-cap').getBoundingClientRect(), v = document.querySelector('#story video').getBoundingClientRect(); return { size: getComputedStyle(document.querySelector('#story .our-cap')).fontSize, inVideo: c.left >= v.left - 1 && c.right <= v.right + 1 && c.bottom <= v.bottom - 30 && c.top >= v.top }; })).toEqual({ size: '20px', inVideo: true });
    await ctx.close();
  }
  // 편집기: 촬영 단계 "영상 자막" 칸 (기본은 초안 안내) → 한 줄씩 두 문장
  const pick = () => page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); UI.route = 'editor'; UI.activeId = c.id; v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-photograph').id); });
  const saved = () => page.evaluate(() => store.contents.find((x) => fixedXrayStep(x)).steps.find((s) => s.scenarioRole === 'xray-photograph').media[0].captions);
  await pick();
  const box = page.locator('textarea[data-media-prop="captions"]');
  await expect(box).toBeVisible();
  await expect(page.locator('.our-cap-note')).toContainText('초안');
  // 칸을 떠나기 전에도 반영 (Ctrl+S · 창 닫기 대비)
  await box.fill('첫 문장이에요.\n둘째 문장이에요.');
  await expect.poll(saved).toBe('첫 문장이에요.\n둘째 문장이에요.');
  await box.blur();
  // 저장 → 다시 열기(정리) 뒤에도 남음
  expect(await page.evaluate(() => {
    const back = normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 });
    return back.contents.find((x) => fixedXrayStep(x)).steps.find((s) => s.scenarioRole === 'xray-photograph').media[0].captions;
  })).toBe('첫 문장이에요.\n둘째 문장이에요.');
  {
    const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, toVideo);
    const r = await cues(child);
    expect(r.list.map((x) => x[2])).toEqual(['첫 문장이에요.', '둘째 문장이에요.']);
    expect(Math.abs(r.list[0][1] - r.dur / 2), '영상 길이에 고르게').toBeLessThan(0.2);
    await ctx.close();
  }
  // 11-11 본인 "자막 00:00.000 말고 분초로만": 0:00 ~ 0:02 아래 문장(빈 줄 없이) · 같은 줄 뒤 문장 · '-' 도 됨
  await box.fill('0:00 ~ 0:02\n첫 문장이에요.\n0:02 - 0:04 둘째 문장이에요.');
  await expect.poll(saved).toBe('0:00 ~ 0:02\n첫 문장이에요.\n0:02 - 0:04 둘째 문장이에요.');
  await box.blur();
  {
    const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, toVideo);
    expect((await cues(child)).list).toEqual([[0, 2, '첫 문장이에요.'], [2, 4, '둘째 문장이에요.']]);
    await ctx.close();
  }
  // 병원용 잠금: 자막 칸은 영상과 같이 바뀌는 것이라 고칠 수 있음
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await pick();
  await expect(box).toHaveJSProperty('readOnly', false);
  await box.fill('잠금에서 고친 자막이에요.');
  await box.blur();
  await expect.poll(saved).toBe('잠금에서 고친 자막이에요.');
  expect(problems).toEqual([]);
});

test('과업지시서 C 03 · 8장 검수 기준 (5종, 폰 320×640): 단계 글 2문장 이하 · 가로 넘침 없음 · 가만히 두면 저절로 넘어가지 않음', async ({ page, browser }) => {
  // 11-09 엑스레이만 보던 것을 5종으로 (나머지 4종 소개 + 정맥주사 "약이 들어갈 수 있어요"를 2문장으로 줄임 — 편집기 OUR_EXAM_INTRO_TWO)
  const problems = await openStudio(page);
  const html = await xrayHTML(page);
  const count = (t) => String(t || '').replace(/s+/g, ' ').trim().split(/(?<=[.!?])s+/).filter((x) => x.trim()).length;
  for (const [exam, min] of [['엑스레이', 12], ['초음파', 12], ['심전도', 8], ['채혈', 12], ['정맥주사', 12]]) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const child = await ctx.newPage();
    child.on('pageerror', (e) => problems.push(exam + ': ' + e.message));
    await child.setContent(html, { waitUntil: 'load' });
    await child.locator('[data-p="choose"]', { hasText: exam }).first().click();
    const bad = [], seen = [];
    for (let i = 0; i < 30; i++) {
      const s = await child.evaluate(() => {
        const card = document.querySelector('#story .instruction-card:not(.kind-card)');
        return {
          done: !!document.querySelector('#complete.active'),
          title: document.getElementById('storyTitle')?.innerText || '',
          body: card ? [...card.querySelectorAll('p, .helper')].map((p) => p.innerText).join(' ') : '',
          overX: document.documentElement.scrollWidth - innerWidth,
        };
      });
      if (s.overX > 0) bad.push(`${s.title || '끝 화면'}: 가로 ${s.overX}px 넘침`);
      if (s.done) break;
      seen.push(s.title);
      if (count(s.title) > 2) bad.push(`${s.title}: 제목 ${count(s.title)}문장`);
      if (count(s.body) > 2) bad.push(`${s.title}: 글 ${count(s.body)}문장`);
      // 가만히 0.4초 (걷기 25배속 → 약 10초): 다른 단계로 넘어가지 않음
      await child.waitForTimeout(400);
      if ((await child.evaluate(() => document.getElementById('storyTitle')?.innerText || '')) !== s.title) bad.push(`${s.title}: 저절로 넘어감`);
      await solvePractice(child);
      await child.locator('#pNext:enabled, [data-p="next"]:visible:enabled').first().click();
      await child.waitForTimeout(60);
    }
    expect(seen.length, exam + ' 단계를 끝까지 봄').toBeGreaterThanOrEqual(min);
    expect(bad, exam).toEqual([]);
    await ctx.close();
  }
  expect(problems).toEqual([]);
});

test('미디어 권장 규격 (스토리보드 6·7장): 작은 사진을 올리면 알림, 내보내기 화면에 "권장 규격과 다른 것"(자막 없는 영상 포함) — 막지는 않음', async ({ page }) => {
  const problems = await openStudio(page);
  // 엑스레이 3단계 사진을 800×600 으로 바꿈 (단계 사진 칸과 같은 길)
  const toasts = await page.evaluate(async () => {
    const c = store.contents.find((x) => fixedXrayStep(x)), s = c.steps.find((x) => x.scenarioRole === 'xray-1');
    UI.route = 'editor'; UI.activeId = c.id; v15Selection(s.id);
    const cv = document.createElement('canvas'); cv.width = 800; cv.height = 600; cv.getContext('2d').fillRect(0, 0, 800, 600);
    const f = new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'small.png', { type: 'image/png' });
    await receiveFiles([f], { type: 'visual', scope: 'step', replace: s.media.findIndex((m) => store.assets[m.assetId]?.kind === 'image'), c, node: 'process', sid: s.id, wbKind: 'image' });
    return [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).join(' | ');
  });
  expect(toasts).toContain('권장 규격: 사진이 권장보다 작아요 (긴 쪽 800px, 권장 1600px 이상)');
  // 촬영 영상 자막을 비우면 내보내기 화면에 "영상 자막이 없어요"
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); c.steps.find((s) => s.scenarioRole === 'xray-photograph').media[0].captions = ''; });
  await page.locator('button', { hasText: '전체 파일 내보내기' }).first().click();
  const spec = page.locator('.our-spec');
  await expect(spec).toBeVisible({ timeout: 30_000 });
  await expect(spec).toContainText('[03] 검사실로 가요 — 사진이 권장보다 작아요 (긴 쪽 800px');
  await expect(spec).toContainText('[13] 사진을 찍어요 — 영상 자막이 없어요');
  await expect(page.locator('#modal-root button', { hasText: '사용자용 HTML 내보내기' })).toBeEnabled();
  expect(problems).toEqual([]);
});

test('기본 AI 음성은 m4a(AAC, 문서 7장): 기본 음성 목록·새 프로젝트 모두 m4a, 예전 webm 기본 음성도 다시 열면 m4a, 아이 화면이 m4a 를 틂', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const r = await page.evaluate(() => {
    const seed = v32Seed().list, tts = Object.values(store.assets).filter((a) => a.id.startsWith('tts_'));
    const old = JSON.parse(JSON.stringify(store)), one = tts[0].id;
    old.assets[one] = { ...old.assets[one], mime: 'audio/webm', data: 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==', name: 'x.webm' };
    const p = normalizeProject({ ...old, format: FORMAT, schemaVersion: 2 });
    return {
      seed: seed.every((x) => x.mime === 'audio/mp4' && x.data.startsWith('data:audio/mp4')),
      fresh: tts.length > 100 && tts.every((a) => a.mime === 'audio/mp4' && a.name.endsWith('.m4a')),
      upgraded: p.assets[one].mime === 'audio/mp4' && p.assets[one].data.startsWith('data:audio/mp4'),
    };
  });
  expect(r).toEqual({ seed: true, fresh: true, upgraded: true });
  // 아이 화면(걷기 없이): webm 을 못 트는 기기(아이폰 일부)처럼 해도 첫 화면 문장을 m4a AI 음성으로 읽음
  // (기획은 webm 을 못 틀면 AI 음성을 통째로 끔 → 기기 음성)
  const html = (await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) })))
    .replace('<head>', '<head><script>HTMLMediaElement.prototype.canPlayType = function (t) { return /webm/.test(t) ? "" : "probably"; };</script>');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(html, { waitUntil: 'load' });
  // 재생하는 소리 기록 (setContent 에는 addInitScript 가 안 돌아서 넣은 뒤에)
  await child.evaluate(() => { window.__plays = []; const p = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.__plays.push(String(this.currentSrc || this.src || '').slice(0, 30)); const r = p.call(this); if (r && r.catch) r.catch(() => {}); return r; }; });
  const intro = child.locator('.our-mission-intro');
  for (let k = 0; k < 6 && !(await intro.count()); k++) { await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click(); await child.waitForTimeout(900); }
  await child.waitForTimeout(800);
  await intro.locator('[data-our="mission-start"]').click();
  // 11-11 본인 "안내 자동 재생 기본으로" (11-09 기본 끔을 뒤집음) → 들어가면 저절로 m4a AI 음성으로 읽음
  // (읽기는 터치 소리 오디오를 그대로 이어 써서 play() 순간엔 wav 일 수 있음 → 실제로 재생 중인 AI 음성 오디오(__uxClipAudio)도 봄)
  await expect.poll(() => child.evaluate(() => { const a = window.__uxClipAudio; return window.__plays.some((s) => s.startsWith('data:audio/mp4')) || (!!a && String(a.currentSrc || a.src).startsWith('data:audio/mp4') && !a.paused && a.currentTime > 0); }), { timeout: 10_000 }).toBe(true);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('사진 정보 (문서 7장 제목·출처·교체일): 기본 초안 사진은 채워 둠, 입력하는 동안 반영, 사진을 바꾸면 교체일 오늘 + 제목·출처 이어받음, 저장 왕복, 병원용 잠금에서도 고침, 비면 내보내기 메모', async ({ page }) => {
  const problems = await openStudio(page);
  const pick = () => page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); UI.route = 'editor'; UI.activeId = c.id; v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-1').id); });
  const meta = () => page.evaluate(() => { const s = store.contents.find((x) => fixedXrayStep(x)).steps.find((x) => x.scenarioRole === 'xray-1'); const m = s.media.find((m) => store.assets[m.assetId]?.kind === 'image'); return [m.title, m.source, m.replacedAt]; });
  // 11-25 검사실로 가요 첫 장(입구)은 움직이는 안내 영상 → 사진 정보는 둘째 장(접수 사진)만 (영상은 사진 정보 칸 없음)
  expect(await meta()).toEqual(['소아영상의학과 접수 창구', '예시병원 (10-30 초안)', '2026-10-30']);
  await pick();
  const title = page.locator('.our-photo-info input[data-media-prop="title"]').first();
  await expect(title).toHaveValue('소아영상의학과 접수 창구');
  // 11-11 본인 "처음 고치는 사람이 혼동" → 접힌 한 줄(요약 + [고치기]), 눌러야 칸이 보임
  await expect(title).toBeHidden();
  await expect(page.locator('.our-photo-meta-sum').first()).toHaveText('소아영상의학과 접수 창구 · 예시병원 (10-30 초안) · 2026-10-30');
  await page.locator('.our-photo-meta > summary').first().click();
  await title.fill('검사실 입구');
  await expect(page.locator('.our-photo-meta-sum').first()).toContainText('검사실 입구');
  await expect.poll(async () => (await meta())[0]).toBe('검사실 입구');
  const today = await page.evaluate(() => ourToday());
  await page.evaluate(async () => {
    const c = store.contents.find((x) => fixedXrayStep(x)), s = c.steps.find((x) => x.scenarioRole === 'xray-1');
    const cv = document.createElement('canvas'); cv.width = 2000; cv.height = 1500; cv.getContext('2d').fillRect(0, 0, 2000, 1500);
    const f = new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'big.png', { type: 'image/png' });
    await receiveFiles([f], { type: 'visual', scope: 'step', replace: s.media.findIndex((m) => store.assets[m.assetId]?.kind === 'image'), c, node: 'process', sid: s.id, wbKind: 'image' });
  });
  expect(await meta()).toEqual(['검사실 입구', '예시병원 (10-30 초안)', today]);
  expect(await page.evaluate(() => {
    const back = normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 });
    const m = back.contents.find((x) => fixedXrayStep(x)).steps.find((s) => s.scenarioRole === 'xray-1').media.find((m) => back.assets[m.assetId]?.kind === 'image');
    return [m.title, m.source, m.replacedAt];
  })).toEqual(['검사실 입구', '예시병원 (10-30 초안)', today]);
  // 11-11 이어받을 것이 없으면 제목 = 파일 이름, 출처 = 병원 이름 (사람이 안 채워도 됨)
  expect(await page.evaluate(async () => {
    const c = store.contents.find((x) => fixedXrayStep(x)), s = c.steps.find((x) => x.scenarioRole === 'xray-1');
    const i = s.media.findIndex((m) => store.assets[m.assetId]?.kind === 'image'); s.media[i].title = ''; s.media[i].source = '';
    const cv = document.createElement('canvas'); cv.width = 2000; cv.height = 1500; cv.getContext('2d').fillRect(0, 0, 2000, 1500);
    const f = new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], '검사실 앞 복도.png', { type: 'image/png' });
    await receiveFiles([f], { type: 'visual', scope: 'step', replace: i, c, node: 'process', sid: s.id, wbKind: 'image' });
    return [s.media[i].title, s.media[i].source === store.site.brand.hospital && !!store.site.brand.hospital];
  })).toEqual(['검사실 앞 복도', true]);
  // 비면 내보내기 화면 메모
  // 11-25 내 차례를 기다려요는 움직이는 안내 영상 → 사진이 남은 검사실로 가요 둘째 장 (위에서 2000px 로 바꿔 크기 메모는 없음)
  const spec = await page.evaluate(async () => { const s = store.contents.find((x) => fixedXrayStep(x)).steps.find((s) => s.scenarioRole === 'xray-1'); s.media.find((m) => store.assets[m.assetId]?.kind === 'image').source = ''; return (await ourSpecAudit(userExportSnapshot())).map((r) => r.title + ' — ' + r.message).join(' | '); });
  expect(spec).toContain('검사실로 가요 — 사진 제목·출처가 없어요');
  expect(spec, '기본 안내 영상은 제목·출처를 채워 둠').not.toMatch(/(검사 준비를 해요|내 차례를 기다려요|옷을 정리하고 나가요) — [^|]*제목·출처/);
  // 병원용 잠금
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await pick();
  await expect(title).toHaveJSProperty('readOnly', false);
  await page.locator('.our-photo-meta > summary').first().click();
  await title.fill('잠금에서 고친 제목');
  await expect.poll(async () => (await meta())[0]).toBe('잠금에서 고친 제목');
  expect(problems).toEqual([]);
});

test('아이 화면 주소 · QR (기획 요청 · 과업지시서 E13): qrcode 패키지와 칸이 똑같음, 주소를 넣으면 QR · 내려받기(PNG), 잘못된 주소는 막고 알림, 저장 왕복, 병원용 잠금에서도 고침', async ({ page }) => {
  const problems = await openStudio(page);
  // 1) 만든 QR 이 qrcode 패키지(바이트 모드 · M)와 같은 버전·마스크에서 칸까지 똑같은지 — 짧은 주소 · 한글 주소 · 버전 7 이상(버전 정보) · 10 이상(길이 16비트·블록 여러 개)
  const texts = ['https://a.kr', 'https://www.example-hospital.org/xray-practice/', 'https://병원.kr/흉부-엑스레이/연습?from=qr',
    'https://hospital.example.org/social-story/chest-xray/index.html?utm_source=poster&utm_medium=qr&utm_campaign=2026-11&lang=ko&v=1.0.0',
    'https://hospital.example.org/' + 'x'.repeat(260)];
  const mine = await page.evaluate((texts) => texts.map((t) => Array.from({ length: 8 }, (_, k) => {
    const q = OUR_QR.make(t, { mask: k });
    return { version: q.version, bits: q.modules.map((r) => r.map((c) => (c ? 1 : 0)).join('')).join('') };
  })), texts);
  const versions = [];
  texts.forEach((t, i) => {
    for (let k = 0; k < 8; k++) {
      const ref = QRCode.create([{ data: t, mode: 'byte' }], { errorCorrectionLevel: 'M', maskPattern: k });
      expect(mine[i][k].version, `${t} 버전`).toBe(ref.version);
      expect(mine[i][k].bits, `${t} 마스크 ${k}`).toBe(Array.from(ref.modules.data).join(''));
    }
    versions.push(mine[i][0].version);
  });
  expect(Math.max(...versions)).toBeGreaterThanOrEqual(10);
  expect(versions.some((v) => v >= 7 && v < 10)).toBe(true);
  // 2) 편집기 "메인 화면 구성" 맨 아래 칸
  await page.evaluate(() => { UI.route = 'site'; UI.sitePage = 'home'; render(); });
  const url = page.locator('[data-our-qr-url]'), img = page.locator('.our-qr-img'), save = page.locator('[data-our-qr-save]'), msg = page.locator('.our-qr-msg');
  await expect(url).toHaveValue('');
  await expect(save).toBeDisabled();
  await expect(img).toBeHidden();
  await url.fill('www.example-hospital.org');
  await expect(msg).toHaveText(/https:\/\/ 로 시작하는 전체 주소/);
  await expect(save).toBeDisabled();
  await url.fill('http://192.168.0.5/xray/');
  await expect(msg).toHaveText(/병원 안 네트워크/);
  await expect(save).toBeEnabled();
  const good = 'https://www.example.org/xray-practice/';
  await url.fill(good);
  await expect(msg).toHaveText(/휴대폰 카메라로 비추면/);
  await expect(img).toBeVisible();
  expect(await page.evaluate(() => store.site.brand.publicUrl)).toBe(good);
  // 화면의 QR 그림 = 만든 QR (칸 가운데 색을 읽어 비교)
  const drawn = await page.evaluate(async (good) => {
    const im = document.querySelector('.our-qr-img'); await im.decode();
    const q = OUR_QR.make(good), cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
    const g = cv.getContext('2d'); g.drawImage(im, 0, 0); const s = cv.width / (q.size + 8), px = g.getImageData(0, 0, cv.width, cv.height).data;
    let bad = 0; for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) { const i = (Math.floor((y + 4.5) * s) * cv.width + Math.floor((x + 4.5) * s)) * 4; if ((px[i] < 128) !== q.modules[y][x]) bad++; }
    return { bad, w: cv.width, size: q.size };
  }, good);
  expect(drawn.bad).toBe(0);
  expect(drawn.w).toBeGreaterThanOrEqual(900);
  // 내려받기 → PNG 파일
  const [dl] = await Promise.all([page.waitForEvent('download'), save.click()]);
  expect(dl.suggestedFilename()).toBe('child-screen-qr.png');
  const png = await readFile(await dl.path());
  expect(png.subarray(1, 4).toString()).toBe('PNG');
  // 저장 왕복 (.ssproj 에 남음) · 예전 파일(주소 없음)은 빈 칸
  expect(await page.evaluate(() => normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 }).site.brand.publicUrl)).toBe(good);
  expect(await page.evaluate(() => { const raw = JSON.parse(JSON.stringify(store)); delete raw.site.brand.publicUrl; return normalizeProject({ ...raw, format: FORMAT, schemaVersion: 2 }).site.brand.publicUrl; })).toBe('');
  // 3) 병원용 잠금에서도 주소를 넣고 QR 을 받음 (주소는 병원이 만드는 것)
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { UI.route = 'site'; UI.sitePage = 'home'; render(); });
  await expect(url).toHaveJSProperty('readOnly', false);
  await url.fill('https://hospital.example.org/xray/');
  await expect(save).toBeEnabled();
  expect(await page.evaluate(() => store.site.brand.publicUrl)).toBe('https://hospital.example.org/xray/');
  expect(problems).toEqual([]);
});

// 개발용 편집기에서 찍은 것처럼 넣는 길 표시 (11-13 기본 내용에선 뺌, 예전 기본값과 조금 다르게)
const TEST_PATH_MARKS = [{ sign: { x: 24, y: 14.5, w: 58, h: 14.5 }, arrow: { x: 50, y: 64, dir: 'up' } }, { sign: { x: 45, y: 15, w: 33, h: 10 }, arrow: { x: 63, y: 62, dir: 'down' } }];
test('사진 여러 장 (스토리보드 XR 03): 검사실로 가요는 병원 사진 2장 — 한 장씩 + 사진 설명 + 이전·다음, 저절로 안 넘어감, 다른 단계에 갔다 오면 첫 장, 사진 위 길 표시(표지 네모 → 화살표). 편집기는 사진 더하기(3장까지)·교체·앞으로·화면 설명·사진 위 표시(끌기·누르기·방향·지우기, 교체하면 안 씀, 개발용만), 저장 왕복, 병원용 잠금에서도 사진 더하기·교체', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const media = () => page.evaluate(() => store.contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media.map((m) => [m.assetId, m.desc || '']));
  // 11-25 기본 내용 첫 장은 움직이는 안내 영상(대표 그림 = 입구 사진) → 아래 사진 기능은 병원이 입구 사진으로 바꿔 넣은 것처럼
  expect(await media()).toEqual([['hospital_xray_step3_final', ''], ['hospital_xray_radiology_reception', '접수하는 곳이에요.']]);
  await motionToPhotos(page);
  expect(await media()).toEqual([['hospital_xray_radiology_entrance', '소아영상의학과로 들어가요.'], ['hospital_xray_radiology_reception', '접수하는 곳이에요.']]);
  expect(await page.evaluate(() => store.contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media.map((m) => m.marks || null))).toEqual([null, null]);
  // 11-13 본인 "사진 표시해 놓은 것도 일단 빼 놓자 … 만들어 놨으니 우리 쪽에서 쓰는 느낌": 기본 내용엔 표시 없음 → 개발용 편집기에서 찍은 것처럼 넣고 확인
  // (예전 기본 표시와 똑같은 좌표는 정리할 때 지워지므로 조금 다른 좌표)
  await page.evaluate((mk) => { const s = store.contents.find((x) => fixedXrayStep(x)).steps.find((x) => x.scenarioRole === 'xray-1'); s.media.forEach((m, i) => { if (mk[i]) m.marks = { asset: m.assetId, ...mk[i] }; }); commit(); }, TEST_PATH_MARKS);
  // 아이 화면
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('.our-gal-wrap').count()) > 0);
  const count = child.locator('.our-gal-count'), desc = child.locator('.our-gal-desc'), prev = child.locator('[data-our-gal="-1"]'), next = child.locator('[data-our-gal="1"]');
  await expect(count).toHaveText('사진 1 / 2');
  await expect(desc).toHaveText('소아영상의학과로 들어가요.');
  await expect(prev).toBeDisabled();
  const src1 = await child.locator('.our-gal-wrap .ux-frame img').getAttribute('src');
  // 11-12 사진 위 길 표시 (XR 03 「사진 위 고정형 화살표와 검사실 표지 강조」 · 반응 「주요 랜드마크를 순서대로 강조」): 표지 네모 → 화살표(뒤에 나옴)
  const cm = child.locator('.our-gal-wrap .our-marks.on');
  await expect(cm).toHaveCount(1);
  await expect(cm.locator('.our-mark-sign')).toHaveCount(1);
  await expect(cm.locator('.our-mark-arrow.our-mark-later')).toHaveCount(1);
  // 사진이 실제로 그려진 칸(맞춤 반영)과 같은 비율 · 틀 안 · 누를 수 없음 · 읽지 않음
  const markBox = () => child.evaluate(() => { const l = document.querySelector('.our-gal-wrap .our-marks'), f = l.parentElement.getBoundingClientRect(), r = l.getBoundingClientRect(), img = l.parentElement.querySelector('img'); return { pe: getComputedStyle(l).pointerEvents, hidden: l.getAttribute('aria-hidden'), inFrame: r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1 && r.bottom <= f.bottom + 1, ratio: Math.abs(r.width / r.height - img.naturalWidth / img.naturalHeight) < 0.02, sign: l.querySelector('.our-mark-sign')?.style.left || '' }; });
  expect(await markBox()).toEqual({ pe: 'none', hidden: 'true', inFrame: true, ratio: true, sign: '24%' });
  await child.waitForTimeout(800); // 연타 막기 0.7초 뒤
  await next.click();
  await expect(count).toHaveText('사진 2 / 2');
  await expect(desc).toHaveText('접수하는 곳이에요.');
  expect(await child.locator('.our-gal-wrap .ux-frame img').getAttribute('src')).not.toBe(src1);
  await expect(cm.locator('.our-mark-sign')).toHaveCount(1);
  expect(await markBox()).toEqual({ pe: 'none', hidden: 'true', inFrame: true, ratio: true, sign: '45%' });
  await expect(next).toBeDisabled();
  // 가만히 두면 그대로 (시간 25배속)
  await child.waitForTimeout(1500);
  await expect(count).toHaveText('사진 2 / 2');
  await child.waitForTimeout(800);
  await prev.click();
  await expect(count).toHaveText('사진 1 / 2');
  // 다음 단계에 갔다 오면 첫 장부터
  await child.waitForTimeout(800);
  await next.click();
  await expect(count).toHaveText('사진 2 / 2');
  await child.waitForTimeout(800);
  await child.locator('#pNext').click();
  await expect(child.locator('.our-gal-wrap')).toHaveCount(0);
  await child.waitForTimeout(800);
  await child.locator('[data-p="prev"]:visible').first().click();
  await expect(count).toHaveText('사진 1 / 2');
  await ctx.close();
  // 편집기: 검사실로 가요 단계
  const pick = () => page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); UI.route = 'editor'; UI.activeId = c.id; v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-1').id); });
  await pick();
  await expect(page.locator('.our-gal-add')).toContainText('사진 더하기 (2/3)');
  await expect(page.locator('[data-our-gal-replace]')).toHaveCount(2);
  await expect(page.locator('[data-our-gal-up]')).toHaveCount(1);
  const descs = page.locator('input[data-media-prop="desc"]');
  await expect(descs).toHaveCount(2);
  await descs.nth(1).fill('여기서 접수해요.');
  await expect.poll(async () => (await media())[1][1]).toBe('여기서 접수해요.');
  // 사진 위 표시: 사진마다 칸 — 위에서 넣은 표지 네모 + 화살표
  const marks = () => page.evaluate(() => store.contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media.map((m) => m.marks || null));
  const round = (o) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v) : v]));
  expect(await marks()).toEqual([
    { asset: 'hospital_xray_radiology_entrance', ...TEST_PATH_MARKS[0] },
    { asset: 'hospital_xray_radiology_reception', ...TEST_PATH_MARKS[1] }]);
  await expect(page.locator('.our-mark-edit')).toHaveCount(2);
  await expect(page.locator('.our-mark-sum')).toHaveText(['표지 네모 + 화살표', '표지 네모 + 화살표']);
  // 첫 사진: 표지 네모를 끌어 다시 그림 (손을 뗄 때 저장)
  const pic1 = page.locator('[data-our-mark-pic]').first();
  await pic1.scrollIntoViewIfNeeded();
  const b1 = await pic1.boundingBox();
  await page.mouse.move(b1.x + b1.width * 0.1, b1.y + b1.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(b1.x + b1.width * 0.6, b1.y + b1.height * 0.3, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => round((await marks())[0].sign)).toEqual({ x: 10, y: 10, w: 50, h: 20 });
  // 11-12 본인 "위치 설정할 때마다 페이지 스크롤이 위에서 다시 내려옴" → 표시 칸만 다시 그려 스크롤 그대로
  const sy = await page.evaluate(() => { const m = document.querySelector('main') || document.scrollingElement; return [document.scrollingElement.scrollTop, ...[...document.querySelectorAll('*')].filter((e) => e.scrollTop > 0).map((e) => e.scrollTop)]; });
  await page.locator('[data-our-mark-mode="sign"]').first().click();
  expect(await page.evaluate(() => [document.scrollingElement.scrollTop, ...[...document.querySelectorAll('*')].filter((e) => e.scrollTop > 0).map((e) => e.scrollTop)]), '표시 칸을 눌러도 스크롤 그대로').toEqual(sy);
  // 둘째 사진: [화살표] → 누른 자리가 화살표 끝, 방향 오른쪽
  await page.locator('[data-our-mark-mode="arrow"]').first().click();
  const pic2 = page.locator('[data-our-mark-pic]').nth(1);
  await pic2.scrollIntoViewIfNeeded();
  const b2 = await pic2.boundingBox();
  await page.mouse.click(b2.x + b2.width * 0.3, b2.y + b2.height * 0.7);
  await expect.poll(async () => round((await marks())[1].arrow)).toEqual({ x: 30, y: 70, dir: 'down' });
  await page.locator('[data-our-mark-dir="right"]').nth(1).click();
  await expect.poll(async () => (await marks())[1].arrow.dir).toBe('right');
  // 지우기
  await page.locator('[data-our-mark-clear="sign"]').nth(1).click();
  await expect.poll(async () => (await marks())[1].sign).toBeUndefined();
  await expect(page.locator('.our-mark-sum').nth(1)).toHaveText('화살표');
  // [사진 더하기] → 파일 고르기 → 세 번째 사진 (첫 장을 바꾸지 않음)
  const png = Buffer.from(await page.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 1800; cv.height = 1200; cv.getContext('2d').fillRect(0, 0, 1800, 1200); return cv.toDataURL('image/png').split(',')[1]; }), 'base64');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.our-gal-add').click()]);
  await fc.setFiles({ name: 'third.png', mimeType: 'image/png', buffer: png });
  await expect.poll(async () => (await media()).length, { timeout: 20_000 }).toBe(3); // 사진 읽기·규격 확인에 몇 초 걸림
  const third = (await media())[2][0];
  expect((await media())[0][0]).toBe('hospital_xray_radiology_entrance');
  await expect(page.locator('.our-gal-full')).toBeVisible();
  await expect(page.locator('.our-gal-add')).toHaveCount(0);
  // [앞으로]: 세 번째를 두 번째로
  await page.locator('[data-our-gal-up]').nth(1).click();
  expect((await media()).map((m) => m[0])).toEqual(['hospital_xray_radiology_entrance', third, 'hospital_xray_radiology_reception']);
  // 저장 왕복 — 화면 설명이 남음
  expect(await page.evaluate(() => normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 }).contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media.map((m) => m.desc || ''))).toEqual(['소아영상의학과로 들어가요.', '', '여기서 접수해요.']);
  const kept = await page.evaluate(() => normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 }).contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media.map((m) => m.marks ? Object.keys(m.marks).sort().join(',') : ''));
  expect(kept, '저장 왕복: 표시는 사진을 따라감 ([앞으로] 뒤에도)').toEqual(['arrow,asset,sign', '', 'arrow,asset']);
  // [교체]하면 그 사진 표시는 안 씀 (사진 id 가 달라짐) → 「표시 없음」, 저장 왕복에서 빠짐
  const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-our-gal-replace]').nth(2).click()]);
  await fc2.setFiles({ name: 'new-reception.png', mimeType: 'image/png', buffer: png });
  await expect.poll(async () => (await media())[2][0], { timeout: 20_000 }).not.toBe('hospital_xray_radiology_reception');
  // 11-12: 표시를 쓰던 사진을 바꾸면 「사진 위 표시 쓰기」는 켠 채 「표시 없음」 (세 번째로 더한 사진은 꺼짐 → 요약 없음)
  await expect(page.locator('[data-our-mark-box]').nth(2).locator('[data-our-mark-on]')).toBeChecked();
  await expect(page.locator('[data-our-mark-box]').nth(2).locator('.our-mark-sum')).toHaveText('표시 없음');
  await expect(page.locator('[data-our-mark-box]').nth(1).locator('[data-our-mark-on]')).not.toBeChecked();
  expect(await page.evaluate(() => normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 }).contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media[2].marks)).toBeUndefined();
  // 11-12 본인 "전체적으로 사진 다 똑같이 3장까진 공통화": 다른 단계 · 검사 목적 사진 칸도 사진 더하기 (1/3) · 화면 설명
  await page.evaluate(() => v15Selection('purpose'));
  await expect(page.locator('.our-gal-add')).toContainText('사진 더하기 (1/3)');
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-prepare').id); });
  await expect(page.locator('.our-gal-add')).toContainText('사진 더하기 (1/3)');
  await expect(page.locator('input[data-media-prop="desc"]')).toHaveCount(1);
  // 11-12 본인 "모든 사진에 사진 위 표시를 쓸지 말지 체크박스로": 다른 단계 사진도 칸은 있고 처음엔 꺼짐(찍는 칸 없음)
  await expect(page.locator('.our-mark-edit')).toHaveCount(1);
  await expect(page.locator('[data-our-mark-on]')).not.toBeChecked();
  await expect(page.locator('[data-our-mark-pic]')).toHaveCount(0);
  // 다른 단계 사진: 켜면 찍는 칸 → 누르면 표지 네모
  await page.locator('[data-our-mark-on]').check();
  await page.locator('[data-our-mark-mode="sign"]').first().click(); // 위에서 고른 [화살표]가 남아 있음 → [표지 네모]
  const pp = page.locator('[data-our-mark-pic]');
  await pp.scrollIntoViewIfNeeded();
  const bp = await pp.boundingBox();
  await page.mouse.click(bp.x + bp.width * 0.5, bp.y + Math.min(bp.height * 0.3, 200));
  await expect.poll(() => page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); const m = c.steps.find((s) => s.scenarioRole === 'xray-prepare').media[0]; return !!(m.marks && m.marks.sign && m.marks.asset === m.assetId); })).toBe(true);
  // 체크 끄기 → 찍어 둔 표시는 off 로 남고(아이 화면엔 안 그림) 찍는 칸 닫힘, 다시 켜면 그대로 · 저장 왕복에도 off 남음
  await pick();
  await page.locator('[data-our-mark-on]').first().uncheck();
  await expect.poll(async () => (await marks())[0] && (await marks())[0].off).toBe(true);
  await expect(page.locator('[data-our-mark-box]').first().locator('[data-our-mark-pic]')).toHaveCount(0);
  expect(await page.evaluate(() => normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 }).contents.find((c) => fixedXrayStep(c)).steps.find((s) => s.scenarioRole === 'xray-1').media[0].marks.off)).toBe(true);
  await page.locator('[data-our-mark-on]').first().check();
  await expect.poll(async () => (await marks())[0] && 'off' in (await marks())[0]).toBe(false);
  await expect(page.locator('[data-our-mark-box]').first().locator('.our-mark-sum')).toHaveText('표지 네모 + 화살표');
  // 병원용 잠금: 사진 더하기 · 교체는 되고, 화면 설명 · 사진 위 표시 칸은 없음
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  await pick();
  await expect(page.locator('.our-gal-add')).toBeVisible();
  // 11-12 본인 "화면 설명은 또 편집 가능하게 … 일관성이 없지 않니": 아이 화면 글이라 병원용에선 칸 없음
  await expect(descs).toHaveCount(0);
  // 11-13 본인 "네모랑 화살표 표시하게 하는 수정 창 관련은 다 개발용 에디터에": 병원용엔 사진 위 표시 칸 없음, 찍어 둔 표시는 그대로
  await expect(page.locator('.our-mark-edit')).toHaveCount(0);
  await expect(page.locator('[data-our-mark-on]')).toHaveCount(0);
  // 11-13 기본 표시를 빼서(위) 다시 연 병원용엔 표시가 없음 → 개발용에서 찍어 둔 것처럼 넣고, 병원용에서 다시 그려도 그대로인지
  await page.evaluate((mk) => { const c = store.contents.find((x) => fixedXrayStep(x)), m = c.steps.find((s) => s.scenarioRole === 'xray-1').media[0]; m.marks = ourMarksClean({ asset: m.assetId, ...mk }); commit(); }, TEST_PATH_MARKS[0]);
  await pick();
  await expect(page.locator('.our-mark-edit')).toHaveCount(0);
  expect(!!((await marks())[0] && (await marks())[0].sign)).toBe(true);
  expect(problems).toEqual([]);
});

test('사진 3장 공통화 (11-12 본인 "전체적으로 사진 다 똑같이 3장까진 올릴 수 있게, 다른 것도 다 일관성 있게"): 연습 단계 · 검사 목적 사진도 3장 · 화면 설명, 아이 화면 연습 단계 작은 사진 · 엑스레이 [실제 사진 보기]도 넘겨 봄, 끌어 놓기는 첫 장을 바꾸지 않고 더함', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await motionToPhotos(page); // 11-25 사진 칸이 움직이는 안내 영상이 됨 → 병원이 원래 사진으로 바꾼 것처럼
  // 연습 단계(기계 앞에 서요)에 2장 · 검사 목적에 1장 더 (기본 내용의 다른 병원 사진)
  await page.evaluate(() => {
    const c = store.contents.find((x) => fixedXrayStep(x)), st = c.steps.find((s) => s.scenarioRole === 'xray-3');
    st.media[0].desc = '발판 위에 서요.';
    st.media.push({ assetId: 'hospital_xray_gown', alt: '검사복' }, { assetId: 'hospital_xray_leaving', alt: '나가는 길', desc: '세 번째 사진이에요.' });
    c.sections.purpose.media.push({ assetId: 'hospital_xray_name_board', alt: '이름판', desc: '두 번째 소개 사진이에요.' });
    commit();
  });
  // 편집기: 3장이면 더하기 대신 안내, 검사 목적은 (2/3)
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); UI.route = 'editor'; UI.activeId = c.id; v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-3').id); });
  await expect(page.locator('.our-gal-full')).toBeVisible();
  await expect(page.locator('[data-our-gal-replace]')).toHaveCount(3);
  await expect(page.locator('input[data-media-prop="desc"]')).toHaveCount(3);
  await page.evaluate(() => v15Selection('purpose'));
  await expect(page.locator('.our-gal-add')).toContainText('사진 더하기 (2/3)');
  // 저장 왕복
  expect(await page.evaluate(() => { const p = normalizeProject({ ...JSON.parse(JSON.stringify(store)), format: FORMAT, schemaVersion: 2 }), c = p.contents.find((x) => fixedXrayStep(x)); return [c.steps.find((s) => s.scenarioRole === 'xray-3').media.length, c.sections.purpose.media.length]; })).toEqual([3, 2]);
  // 아이 화면: 연습 단계 작은 사진 넘기기 (연습 칸은 그대로)
  const html = await xrayHTML(page);
  let { ctx, child } = await openXray(browser, html, problems, async (c) => (await c.locator('.our-kgal').count()) > 0);
  const kc = child.locator('.our-kgal-count'), kd = child.locator('.our-kgal-desc'), kn = child.locator('[data-our-kgal="1"]');
  await expect(kc).toHaveText('1 / 3');
  await expect(kd).toHaveText('발판 위에 서요.');
  await expect(child.locator('[data-our-kgal="-1"]')).toBeDisabled();
  const state = await child.locator('.kind-layout').getAttribute('data-practice-state');
  await child.waitForTimeout(800);
  await kn.click();
  await expect(kc).toHaveText('2 / 3');
  await expect(kd).toHaveCount(0); // 설명 안 쓴 사진은 설명 없음
  await child.waitForTimeout(800);
  await kn.click();
  await expect(kc).toHaveText('3 / 3');
  await expect(kd).toHaveText('세 번째 사진이에요.');
  await expect(kn).toBeDisabled();
  expect(await child.locator('.kind-layout').getAttribute('data-practice-state'), '넘겨도 연습은 그대로').toBe(state);
  await ctx.close();
  // 아이 화면: 엑스레이 검사 소개 — 그림일 땐 넘기기 없음, [실제 사진 보기]면 넘겨 봄
  ({ ctx, child } = await openXray(browser, html, problems, async (c) => (await c.locator('[data-our-xr-real]').count()) > 0));
  await expect(child.locator('.our-gal')).toHaveCount(0);
  await child.waitForTimeout(800);
  await child.locator('[data-our-xr-real]').click();
  await expect(child.locator('.our-gal-count')).toHaveText('사진 1 / 2');
  const s1 = await child.locator('img.our-xr-img').getAttribute('src');
  await child.waitForTimeout(800);
  await child.locator('[data-our-gal="1"]').click();
  await expect(child.locator('.our-gal-count')).toHaveText('사진 2 / 2');
  await expect(child.locator('.our-gal-desc')).toHaveText('두 번째 소개 사진이에요.');
  expect(await child.locator('img.our-xr-img').getAttribute('src')).not.toBe(s1);
  await child.waitForTimeout(800);
  await child.locator('[data-our-xr-back]').click();
  await expect(child.locator('.our-gal')).toHaveCount(0);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('화면 맞춤 (11-12 본인 "모바일이나 패드처럼 이용 중일 때 검사 도중 스크롤이 안 생기게 한눈에"): 폰(390×664)에서 사진 · 연습 단계가 한 화면에 — 넘친 만큼 사진 칸 · 연습 그림만 줄이고(사진 틀도 같이, 잘리지 않음) 글 · 버튼은 그대로, PC 는 안 건드림', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const html = await xrayHTML(page);
  const enter = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 900, hasTouch: w < 900 });
    const child = await ctx.newPage();
    child.on('pageerror', (e) => problems.push('child: ' + e.message));
    await child.setContent(html, { waitUntil: 'load' });
    await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click();
    await child.locator('.our-mission-intro').first().waitFor({ timeout: 8000 }).catch(() => {});
    for (let k = 0; k < 6 && (await child.locator('.our-mission-intro').count()); k++) { await child.waitForTimeout(600); await child.locator('[data-our="mission-start"]').click().catch(() => {}); }
    await expect(child.locator('#story.active')).toHaveCount(1);
    return { ctx, child };
  };
  const jump = async (child, name) => { await child.locator('#story [data-p="schedule"]').first().click(); const b = child.locator('#pSheet button[data-our-jump]', { hasText: name }).first(); await b.evaluate((el) => { const d = el.closest('details'); if (d) d.open = true; }); await b.click(); await child.waitForTimeout(600); };
  const over = (child) => child.evaluate(() => document.scrollingElement.scrollHeight - innerHeight);
  const { ctx, child } = await enter(390, 664);
  for (const name of ['검사실로 가요', '검사 준비를 해요', '기계 앞에 서요', '가슴을 판에 대요', '옷을 정리하고 나가요']) {
    await jump(child, name);
    await expect.poll(() => over(child), { message: name + ' 한 화면' }).toBeLessThanOrEqual(1);
  }
  // 사진 칸을 줄이면 사진 틀도 칸 안 (잘리지 않음), 글 · 버튼 크기는 그대로. 11-25 검사 준비를 해요는 움직이는 안내 영상 → 영상 칸(.our-mo-scene)
  await jump(child, '검사 준비를 해요');
  expect(await child.evaluate(() => { const s = document.querySelector('#story .visual-stage').getBoundingClientRect(), f = document.querySelector('#story .visual-stage>.ux-frame, #story .visual-stage>.our-mo-scene').getBoundingClientRect(); return f.top >= s.top - 1 && f.bottom <= s.bottom + 1 && f.left >= s.left - 1 && f.right <= s.right + 1; })).toBe(true);
  expect(await child.evaluate(() => Math.round(document.querySelector('#story #pNext').getBoundingClientRect().height))).toBeGreaterThanOrEqual(56);
  await ctx.close();
  // PC 는 그대로 (맞춤 없음)
  const pc = await enter(1440, 900);
  await jump(pc.child, '검사 준비를 해요');
  await expect(pc.child.locator('[data-our-fit]')).toHaveCount(0);
  await pc.ctx.close();
  // 11-13 본인 고름 "가로 폰은 세로로 돌려 달라는 안내": 손가락 화면이 가로이고 높이 500 아래면 안내, 세로 폰 · PC 낮은 창은 없음
  for (const [w, h, touch, show] of [[844, 390, true, true], [390, 844, true, false], [1280, 480, false, false]]) {
    const ctx2 = await browser.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch });
    const c2 = await ctx2.newPage();
    await c2.setContent(html, { waitUntil: 'load' });
    if (show) await expect(c2.locator('.our-rotate'), `${w}×${h} 안내`).toBeVisible();
    else await expect(c2.locator('.our-rotate'), `${w}×${h} 안내 없음`).toBeHidden();
    await ctx2.close();
  }
  expect(problems).toEqual([]);
});

test('[크게 보기] 창에도 사진 위 표시 (11-12 본인 "크게 보기에도 표시 나오게"): 검사 준비를 해요 사진에 찍은 표지 네모 · 화살표가 크게 본 사진에도 같은 자리 · 비율, 누를 수 없음', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await motionToPhotos(page); // 11-25 사진 칸이 움직이는 안내 영상이 됨 → 병원이 원래 사진으로 바꾼 것처럼
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)), m = c.steps.find((s) => s.scenarioRole === 'xray-prepare').media[0]; m.marks = ourMarksClean({ asset: m.assetId, sign: { x: 30, y: 20, w: 40, h: 15 }, arrow: { x: 50, y: 75, dir: 'up' } }); commit(); });
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story h1', { hasText: '검사 준비를 해요' }).count()) > 0 && (await c.locator('#story [data-our-step="zoom"]').count()) > 0);
  await child.waitForTimeout(800);
  await child.locator('#story [data-our-step="zoom"]').click();
  const l = child.locator('.our-zoom-layer .our-marks.on');
  await expect(l).toHaveCount(1);
  await expect(l.locator('.our-mark-sign')).toHaveCount(1);
  await expect(l.locator('.our-mark-arrow')).toHaveCount(1);
  expect(await child.evaluate(() => { const e = document.querySelector('.our-zoom-layer .our-marks'), f = e.parentElement.getBoundingClientRect(), a = e.getBoundingClientRect(), img = e.parentElement.querySelector('img'); return { pe: getComputedStyle(e).pointerEvents, inFrame: a.left >= f.left - 1 && a.right <= f.right + 1 && a.top >= f.top - 1 && a.bottom <= f.bottom + 1, ratio: Math.abs(a.width / a.height - img.naturalWidth / img.naturalHeight) < 0.02 }; })).toEqual({ pe: 'none', inFrame: true, ratio: true });
  await ctx.close();
  expect(problems).toEqual([]);
});

test('읽는 중 누르기 · 날짜 · 그림 칸 배경 (11-13 본인 "검사 날짜를 알고 있나요 파란색 폰트로 바뀌고 있을 때 터치하면 재생되다가 마는 거" · "2월엔 28일밖에 없고" · "1단계나 7단계 같은 배경에 아무것도 없어서 심심한 거"): 읽는 동안 [내일]을 눌러 아래 안내 줄이 새로 써져도 파란 칠이 끝까지 (반만 칠한 글 없음), 달마다 날 수, 1단계 그림 칸 · 연습 칸 배경이 같음, 넓은 PC 에서 읽는 동안 일정 카드 가로 스크롤 없음 (11-16)', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story .schedule-card').count()) > 0);
  await child.waitForTimeout(800);
  const rd = () => child.evaluate(() => { const s = [...document.querySelectorAll('#story .our-rd')]; return { all: s.length, on: s.filter((x) => x.classList.contains('on')).length }; });
  await child.locator('#story .ux-replay').click();
  await expect.poll(async () => { const r = await rd(); return r.all > 0 && r.on < r.all; }, { message: '읽기 시작 (칠하는 중)' }).toBe(true);
  await child.locator('#story [data-our-sched="tomorrow"]').click();
  await expect.poll(async () => { const r = await rd(); return r.all > 0 && r.on === r.all; }, { message: '누른 뒤에도 끝까지 칠함', timeout: 15_000 }).toBe(true);
  // 달마다 날 수 (2월 28 · 29일), 31일을 고른 뒤 2월로 바꾸면 날이 빔
  await child.locator('#story [data-our-sched="pick"]').click();
  const sel = (k) => child.locator(`#story select[data-appointment="${k}"]`);
  const days = async (y, m) => { await sel('year').selectOption(y); await sel('month').selectOption(m); return (await sel('day').locator('option').count()) - 1; };
  expect([await days('2027', '2'), await days('2028', '2'), await days('2027', '4'), await days('2027', '12')]).toEqual([28, 29, 30, 31]);
  await sel('month').selectOption('1'); await sel('day').selectOption('31'); await sel('month').selectOption('2');
  await expect(sel('day')).toHaveValue('');
  // 그림 칸 배경: 1단계 그림 칸과 연습 칸(7단계)이 같은 배경 (하늘 · 구름 · 언덕 그림)
  const jump = async (i) => { await child.locator('#story [data-p="schedule"]').first().click(); const b = child.locator('#pSheet button[data-our-jump]').nth(i); await b.evaluate((el) => { const d = el.closest('details'); if (d) d.open = true; }); await b.click(); await child.waitForTimeout(600); };
  const bg = (s) => child.evaluate((q) => { const e = document.querySelector(q); return e ? getComputedStyle(e).backgroundImage : ''; }, s);
  await jump(0);
  const first = await bg('#story .visual-wrap.our-xr-wrap>.visual-stage');
  expect(first).toContain('svg');
  await jump(6);
  expect(await bg('#story .kind-layout>.kind-card')).toBe(first);
  // 11-16 본인 "나의 검사 일정 pc기준 가로 스크롤 왜 생기는거야": 넓은 PC(1920×1080)에서 읽는 동안(글 103%)에도 일정 카드에 가로 스크롤 없음
  await child.setViewportSize({ width: 1920, height: 1080 });
  await jump(1);
  await child.locator('#story .ux-replay').click();
  await expect(child.locator('#story .schedule-card .our-reading').first()).toBeVisible();
  await child.waitForTimeout(450);
  const wide = await child.evaluate(() => { const c = document.querySelector('#story .instruction-card'); return { w: c.clientWidth, x: c.scrollWidth - c.clientWidth }; });
  expect(wide.w, '넓은 카드').toBeGreaterThan(1300);
  expect(wide.x, '카드 가로 스크롤 없음').toBe(0);
  await ctx.close();
  expect(problems).toEqual([]);
});

test('[크게 보기] 공통 (11-13 본인 "크게 보기 다 넣어 놓자 · 사진 있는 검사 다 기본적으로 공통 사항으로"): 사진을 띄운 단계는 다 (단계 역할 상관없이), 연습 단계 작은 사진은 돋보기 — 넘겨 본 사진을 크게, 문을 연 뒤엔 검사실 안 사진, 영상 · 1단계 그림 칸엔 없음', async ({ page, browser }) => {
  const problems = await openStudio(page);
  await motionToPhotos(page); // 11-25 사진 칸이 움직이는 안내 영상이 됨 → 병원이 원래 사진으로 바꾼 것처럼
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story h1', { hasText: '검사실로 가요' }).count()) > 0);
  await child.waitForTimeout(600);
  const jump = async (i) => { await child.locator('#story [data-p="schedule"]').first().click(); const b = child.locator('#pSheet button[data-our-jump]').nth(i); await b.evaluate((el) => { const d = el.closest('details'); if (d) d.open = true; }); await b.click(); await child.waitForTimeout(700); };
  const big = async () => { await child.locator('#story .our-zoom').first().click(); const s = await child.locator('.our-zoom-layer .our-zoom-img').getAttribute('src'); await child.locator('.our-zoom-layer [data-our="close"]').click(); return s; };
  // 3 검사실로 가요 (사진 2장): 2번째로 넘긴 뒤 크게 보면 2번째 사진
  await expect(child.locator('#story .visual-stage .our-zoom')).toHaveCount(1);
  await child.locator('#story .our-gal-btn[data-our-gal="1"]').click();
  await expect.poll(big).toBe(await child.locator('#story .visual-stage img[data-image-framing]:not(.ux-fill)').first().getAttribute('src'));
  // 5 · 14 (기다리기 · 나가기)도 — 전엔 XR 04 검사 준비 단계만
  for (const i of [4, 13]) { await jump(i); await expect(child.locator('#story .visual-stage .our-zoom'), `${i + 1}단계`).toHaveCount(1); }
  // 11-13 본인 "크게 보기 누르면 TTS 나오는 버그": 눌러도 읽지 않음
  await child.waitForTimeout(800);
  const n0 = await child.evaluate(() => window.__hvSaid.length);
  await big(); await child.waitForTimeout(500);
  expect(await child.evaluate(() => window.__hvSaid.length), '크게 보기는 읽지 않음').toBe(n0);
  // 6 이름을 불렀어요: 문을 연 뒤엔 검사실 안 사진 (다음 단계 사진)
  await jump(5);
  await child.locator('#story .our-called').click();
  await expect(child.locator('#story .our-door.open')).toHaveCount(1, { timeout: 8000 });
  // 문을 연 뒤에도 [크게 보기]는 같은 자리(오른쪽 아래), 「검사실 안이에요」는 위 가운데라 안 겹침
  expect(await child.evaluate(() => { const z = document.querySelector('#story .our-zoom').getBoundingClientRect(), s = document.querySelector('#story .visual-stage').getBoundingClientRect(), c = document.querySelector('#story .our-door-chip').getBoundingClientRect(); return [Math.round(s.right - z.right), Math.round(s.bottom - z.bottom), c.bottom <= z.top]; })).toEqual([10, 10, true]);
  expect(await big()).toBe(await child.locator('#story .our-door .our-door-room-img').getAttribute('src'));
  // 7 연습 단계 작은 사진: 돋보기, 크게 보면 그 사진
  await jump(6);
  await expect(child.locator('#story .kind-photo .our-zoom.our-zoom-sm')).toHaveCount(1);
  expect(await big()).toBe(await child.locator('#story .kind-photo img').getAttribute('src'));
  // 1단계 그림 칸 · 13단계 영상엔 없음
  for (const i of [0, 12]) { await jump(i); await expect(child.locator('#story .our-zoom'), `${i + 1}단계 없음`).toHaveCount(0); }
  // 11-13 본인 "PC 에선 크게 보기를 해 봤자 더 작아지는데요": PC(1440×900)에서 크게 본 사진이 사진 칸보다 크고, 창 안에 스크롤 없이 화면 안
  await child.setViewportSize({ width: 1440, height: 900 });
  for (const i of [3, 6]) {
    await jump(i);
    // 11-13 본인 "위치를 전부 같은 위치에": 사진 칸 · 연습 작은 사진 모두 사진 오른쪽 아래 10px
    expect(await child.evaluate(() => { const z = document.querySelector('#story .our-zoom'), r = z.getBoundingClientRect(), b = (z.closest('.our-kph') || z.parentElement).getBoundingClientRect(); return [Math.round(b.right - r.right), Math.round(b.bottom - r.bottom)]; }), `${i + 1}단계 [크게 보기] 자리`).toEqual([10, 10]);
    const small = await child.evaluate(() => { const im = document.querySelector('#story .kind-photo img') || document.querySelector('#story .visual-stage img[data-image-framing]:not(.ux-fill)'), r = im.getBoundingClientRect(); return Math.min(r.width / im.naturalWidth, r.height / im.naturalHeight) * im.naturalHeight; });
    await child.locator('#story .our-zoom').first().click();
    await child.waitForTimeout(400);
    const z = await child.evaluate(() => { const c = document.querySelector('.our-zoom-layer .our-card'), r = c.getBoundingClientRect(); return { h: document.querySelector('.our-zoom-layer .our-zoom-img').getBoundingClientRect().height, inView: r.top >= 0 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth + 1, scroll: c.scrollHeight > c.clientHeight + 1 }; });
    expect(z.h, `${i + 1}단계 크게 본 사진이 더 큼`).toBeGreaterThan(small * 1.1);
    expect([z.inView, z.scroll], `${i + 1}단계 화면 안 · 스크롤 없음`).toEqual([true, false]);
    await child.locator('.our-zoom-layer [data-our="close"]').click();
  }
  await ctx.close();
  expect(problems).toEqual([]);
});

test('전체 검사 순서 구간 접기는 다른 검사도 (스토리보드 CM 03 "공통"): 심전도는 진행 막대 구간(준비·검사 전·검사 중·검사 후), 지금 구간만 펼침, "지금은 ○○ 단계예요." AI 음성 문장', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  child.on('pageerror', (e) => problems.push('child: ' + e.message));
  await child.setContent(await xrayHTML(page), { waitUntil: 'load' });
  await child.locator('[data-p="choose"]', { hasText: '심전도' }).first().click();
  for (let i = 0; i < 3; i++) { await child.locator('#pNext:enabled, [data-p="next"]:visible:enabled').first().click(); await child.waitForTimeout(60); }
  await child.locator('#story [data-p="schedule"]').first().click();
  const sheet = child.locator('#pSheet');
  await expect(sheet.locator('.our-sec summary b')).toHaveText(['준비', '검사 전', '검사 중', '검사 후']);
  await expect(sheet.locator('.our-sec[open] summary b')).toHaveText(['검사 전']);
  await expect(sheet.locator('.our-sec-now')).toHaveText('지금은 검사 전 단계예요.');
  await expect(sheet.locator('.our-sec').nth(0).locator('summary small')).toHaveText('완료 · 2 / 2');
  await expect(sheet.locator('[data-our-jump]:not(ol)'), '단계 바로 가기 10줄').toHaveCount(10);
  await expect.poll(async () => (await child.evaluate(() => window.__hvSaid.slice())).includes('지금은 검사 전 단계예요.')).toBe(true);
  await ctx.close();
  // 편집기 AI 음성 문장 모으기: 그 검사에 있는 구간만
  const said = await page.evaluate(async () => v24CollectExam(store.contents.find((c) => fixedEcgStep(c))));
  expect(said).toEqual(expect.arrayContaining(['지금은 준비 단계예요.', '지금은 검사 전 단계예요.', '지금은 검사 중 단계예요.', '지금은 검사 후 단계예요.']));
  expect(said).not.toContain('지금은 자세 잡기 단계예요.');
  expect(problems).toEqual([]);
});

/* ==== 11-09 나머지 4종 오늘의 미션 (본인 "표대로, 주 목표는 정적 → 동적") ====
   11-10 초음파·채혈은 같은 동작(배·팔 누르기)이 두 번이던 것을 바꿈: 초음파 젤(4)·숨 참기(고정 7)·가만히 누워 있기(10), 채혈 볼 곳 고르기(6) */
const MISSIONS_4 = {
  초음파: { practices: ['ultrasound-4:tapArea', 'ultrasound-7:breathHold', 'ultrasound-10:hold'], labels: ['젤 느낌 알기', '숨 참기', '가만히 누워 있기'], extra: ['이름을 불렀어요'] },
  심전도: { practices: ['ecg-electrodes:tapArea', 'ecg-4:hold', 'ecg-5:placePads'], labels: ['패드 붙일 곳 알기', '가만히 누워 있기', '패드 붙이기'], extra: ['이름을 불렀어요'] },
  채혈: { practices: ['blood-2:tapArea', 'blood-7:hold', 'blood-6:lookAway'], labels: ['팔을 받침대에 올리기', '팔을 가만히 두기', '볼 곳 고르기'], extra: ['조용히 기다리기/좋아하는 것 갖고 기다리기'] },
  정맥주사: { practices: ['iv-sleeve:tapArea', 'iv-8:sequence', 'iv-6:hold'], labels: ['손이나 팔 보여 주기', '순서 알아보기', '손이나 팔을 가만히 두기'], extra: ['조용히 기다리기/좋아하는 것 갖고 기다리기'] },
};

/** 지금 화면의 연습을 해냄 (부위 고르기 · 숨 참기 · 가만히 있기 · 패드 붙이기 · 순서 고르기 · 볼 곳 고르기) */
async function solvePractice(child) {
  const lay = child.locator('.kind-layout[data-practice-state="ready"]');
  if (!(await lay.count())) return null;
  const k = await lay.getAttribute('data-kind');
  if (k === 'tapArea') {
    const t = await child.locator('[data-kind-target]').getAttribute('data-kind-target');
    for (const pt of t === 'waist' ? ['waist-left', 'waist-right'] : [t]) await child.locator(`[data-kind-part="${pt}"]`).dispatchEvent('click');
  }
  if (k === 'breathHold') await child.click('[data-kind-act="start"]');
  if (k === 'hold') {
    const b = await child.locator('[data-kind-hold]').boundingBox();
    await child.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await child.mouse.down();
    await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
    await child.mouse.up();
  }
  if (k === 'placePads') for (const key of await child.locator('[data-kind-spot]').evaluateAll((g) => g.map((x) => x.dataset.kindSpot))) await child.locator(`[data-kind-spot="${key}"]`).dispatchEvent('click');
  if (k === 'lookAway') await child.locator('[data-kind-look="0"]').click();
  if (k === 'sequence') for (let j = 0; j < 8 && !(await child.locator('.kind-layout[data-practice-state="success"]').count()); j++) await child.locator('[data-kind-card][data-next="true"]').click();
  await expect(child.locator('.kind-layout')).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
  return k;
}

test('움직이는 안내 영상 (11-25 기획 「흉부엑스레이_모션안내_v1」): 사진 칸 · 연습 작은 칸에 영상 + 시간 맞춘 표시 · 설명, 3단계는 첫 장만(둘째 장 사진 넘기기), 6단계 이름판 → 영상(문 열기 없음), 부르는 이름(비우면 우리 친구), 읽기가 영상을 안 멈춤, 움직임 줄이기면 저절로 안 틂, 병원이 바꾸면 그냥 영상', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const problems = await openStudio(page);
  // 기본 내용: 영상 8개, 대표 그림 = 원래 병원 사진. 3단계는 영상 + 접수 사진 (사진 단계로 둠)
  const media = await page.evaluate(() => store.contents.find((c) => fixedXrayStep(c)).steps.filter((s) => (s.media || []).some((m) => /^hospital_xray_step\d+_final$/.test(m.assetId))).map((s) => [s.scenarioRole, s.visualKind, s.media.map((m) => m.assetId.replace('hospital_xray_', '') + '<' + String(m.posterId).replace('hospital_xray_', '')).join(' ')]));
  expect(media).toEqual([
    ['xray-1', 'image', 'step3_final<radiology_entrance radiology_reception<null'], ['xray-prepare', 'video', 'step4_final<gown'], ['xray-wait', 'video', 'step5_final<waiting_chairs'],
    ['xray-2', 'video', 'step6_final<name_board'], ['xray-3', 'video', 'step7_final<footstool'], ['xray-4', 'video', 'step8_final<chest_posture'], ['xray-6', 'video', 'step10_final<chest_posture'], ['xray-9', 'video', 'step14_final<leaving']]);
  // 편집기 사진 칸: 사진 단계라 기획 칸엔 사진만 → 첫 장 영상을 미리 보기 + [삭제]로 따로 보여 줌 (병원용에서도 보이고 뺄 수 있게)
  expect(await page.evaluate(() => { const s = store.contents.find((c) => fixedXrayStep(c)).steps.find((x) => x.scenarioRole === 'xray-1'); const h = v15Media(s, 'step'); return [(h.match(/registered-media our-mo-ed/g) || []).length, (h.match(/<div class="registered-media">/g) || []).length, /data-v15-action="media-remove" data-scope="step" data-index="0"/.test(h)]; })).toEqual([1, 1, true]);
  const html = await xrayHTML(page);
  const { ctx, child } = await openXray(browser, html, problems, async (c) => (await c.locator('#story .our-mo').count()) > 0);
  const vid = () => child.locator('#story .our-mo video.our-mo-video').evaluate((v) => ({ t: v.currentTime, paused: v.paused, muted: v.muted }));
  // 3 검사실로 가요: 영상이 소리 없이 저절로, 시간에 맞춰 화살표, [크게 보기] 대신 [원본 사진], 사진 넘기기 줄 그대로
  await expect(child.locator('#story .our-mo-label')).toHaveText('오른쪽으로 들어가요');
  await expect(child.locator('#story .our-gal-count')).toHaveText('사진 1 / 2');
  await expect(child.locator('#story .our-zoom')).toHaveCount(0);
  // (이 걸음은 시간 25배속 · 영상 play() 를 막아 둠 → 실제 재생은 아래 따로) 저절로 틀기 시작 · 0초부터 나오는 화살표
  await expect(child.locator('#story .our-mo-toggle')).toHaveText('Ⅱ 잠깐 멈추기');
  await expect(child.locator('#story .our-mo-cue.on')).toHaveCount(1);
  expect((await vid()).muted).toBe(true);
  // [원본 사진]: 멈추고 원래 사진, 다시 누르면 영상으로
  await child.locator('#story .our-mo-cmp').click();
  await expect(child.locator('#story .our-mo-orig')).toBeVisible();
  expect((await vid()).paused).toBe(true);
  await child.locator('#story .our-mo-cmp').click();
  await expect(child.locator('#story .our-mo-orig')).toBeHidden();
  // 둘째 장 = 원래 접수 사진 (사진 위 표시 · [크게 보기]), 돌아오면 다시 영상
  await child.waitForTimeout(800);
  await child.locator('#story [data-our-gal="1"]').click();
  await expect(child.locator('#story .our-mo')).toHaveCount(0);
  await expect(child.locator('#story .visual-stage .our-zoom')).toHaveCount(1);
  await child.waitForTimeout(800);
  await child.locator('#story [data-our-gal="-1"]').click();
  await expect(child.locator('#story .our-mo')).toHaveCount(1);
  // 4 검사 준비를 해요: 설명이 영상 시간에 맞춰 바뀜 (4.7초 전 「목걸이를 빼요」)
  await child.waitForTimeout(800);
  await child.click('#pNext');
  await expect(child.locator('#story .our-mo-label')).toHaveText('목걸이를 빼요');
  // 보호자 설정 「부르는 이름」 (움직이는 안내의 부르는 장면이 있는 검사만)
  await child.locator('[data-our-long]', { hasText: '보호자' }).focus();
  await child.keyboard.press('Enter');
  await expect(child.locator('.our-name-in')).toHaveAttribute('placeholder', '우리 친구');
  await child.locator('.our-name-in').fill('김하늘');
  await child.keyboard.press('Escape');
  // 5 내 차례를 기다려요: 부르는 말 자막 (영상 속 예시 이름 소리는 늘 끔)
  await child.waitForTimeout(800);
  await child.click('#pNext');
  await expect(child.locator('#story .our-mo-call')).toHaveText('“김하늘 님, 들어오세요.”', { timeout: 5000 });
  expect((await vid()).muted).toBe(true);
  // 6 검사실로 들어가요: 이름판에 그 이름 → 1.8초 뒤 영상, [이름을 불렀어요] · 문 열기 없음
  await child.waitForTimeout(800);
  await child.click('#pNext');
  await expect(child.locator('#story .our-mo-pre')).toBeVisible();
  await expect(child.locator('#story .our-mo-board text')).toHaveText('김하늘');
  await expect(child.locator('#story .our-mo-card')).toHaveText('1번 김하늘');
  await expect(child.locator('.our-called')).toHaveCount(0);
  await expect(child.locator('#story .our-mo-pre')).toBeHidden({ timeout: 6000 });
  // 7 기계 앞에 서요(연습): 누르는 연습 그대로, 작은 사진 칸에 작은 영상 + [멈추기] 하나
  await child.waitForTimeout(800);
  await child.click('#pNext');
  await expect(child.locator('#story .kind-layout')).toHaveCount(1);
  await expect(child.locator('#story .kind-photo.our-mo-kph .our-mo-small')).toHaveCount(1);
  await expect(child.locator('#story .our-mo-small .our-mo-label')).toHaveText('기계 앞에 서요');
  await expect(child.locator('#story .our-mo-small .our-mo-replay')).toHaveCount(0);
  // 11-25 본인 "7 · 8 · 10단계 세로로 비율 늘려도": 작은 칸은 영상 비율(세로 3:4), 화면 맞춤이 다시 재도 그대로
  const small = await child.locator('#story .our-mo-small .our-mo-stage').evaluate((e) => { const r = e.getBoundingClientRect(); return { ar: getComputedStyle(e).aspectRatio, w: Math.round(r.width), h: Math.round(r.height), over: document.scrollingElement.scrollHeight - innerHeight }; });
  console.log('7단계 작은 영상 칸', JSON.stringify(small));
  expect(small.ar).toBe('768 / 1024');
  await ctx.close();
  // 실제 재생 (걸음 장치에서 영상 play() 막는 줄만 뺌): 소리 없이 저절로 → 영상 시간에 맞춰 화살표, 읽기([다시 듣기])가 영상을 멈추지 않음 (가이드 snuStopNarration)
  const playStub = 'try{window.HTMLMediaElement.prototype.play=function(){return Promise.resolve();};}catch(e){}';
  expect(html.includes(playStub)).toBe(true);
  const htmlPlay = html.replace(playStub, '');
  const toMotion = async (c) => {
    await c.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().click();
    for (let k = 0; k < 6 && (await c.locator('.our-mission-intro').count()); k++) { await c.waitForTimeout(600); await c.locator('[data-our="mission-start"]').click().catch(() => {}); }
    for (let k = 0; k < 4 && !(await c.locator('#story .our-mo').count()); k++) {
      await c.waitForTimeout(800); await c.click('#pNext'); await c.waitForTimeout(300);
      if (await c.locator('.our-layer [data-our="sched-ok"]').count()) await c.locator('.our-layer [data-our="sched-ok"]').click();
    }
  };
  {
    const ctx1 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const c1 = await ctx1.newPage();
    c1.on('pageerror', (e) => problems.push('child: ' + e.message));
    await c1.setContent(htmlPlay, { waitUntil: 'load' });
    await toMotion(c1);
    const v1 = () => c1.locator('#story .our-mo video').evaluate((v) => ({ t: v.currentTime, paused: v.paused, muted: v.muted }));
    await expect.poll(async () => { const v = await v1(); return v.t > 0.3 && !v.paused && v.muted; }, { message: '소리 없이 저절로', timeout: 10_000 }).toBe(true);
    await c1.locator('#story .ux-replay').first().click();
    await c1.waitForTimeout(400);
    expect((await v1()).paused, '읽어도 영상은 그대로').toBe(false);
    await ctx1.close();
  }
  // 움직임 줄이기(기기 설정): 저절로 안 틂 → [▶ 보기]
  {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const c2 = await ctx2.newPage();
    c2.on('pageerror', (e) => problems.push('child: ' + e.message));
    await c2.setContent(htmlPlay, { waitUntil: 'load' });
    await toMotion(c2);
    await c2.waitForTimeout(800);
    await expect(c2.locator('#story .our-mo-toggle')).toHaveText('▶ 보기');
    expect(await c2.locator('#story .our-mo video').evaluate((v) => v.paused)).toBe(true);
    await ctx2.close();
  }
  // 병원이 다른 영상으로 바꾸면 표시 · 설명 없이 그냥 영상 (화살표는 그 영상 자료에 묶임)
  await page.evaluate(() => { const s = store.contents.find((c) => fixedXrayStep(c)).steps.find((x) => x.scenarioRole === 'xray-prepare'); s.media = [{ assetId: 'hospital_xray_video_standing', posterId: 'hospital_xray_video_standing_poster', alt: '병원 영상', fit: 'contain', align: 'center' }]; commit(); });
  const r = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('#story h1', { hasText: '검사 준비를 해요' }).count()) > 0);
  await expect(r.child.locator('#story .our-mo')).toHaveCount(0);
  await expect(r.child.locator('#story .visual-wrap video')).toHaveCount(1);
  await r.ctx.close();
  expect(problems).toEqual([]);
});

test('오늘의 미션 4종 (11-09): 초음파·심전도·채혈·정맥주사 기본 내용은 안내 단계 2개씩 연습 → 미션 3개, 연습 먼저 하기 켠 채로 끝까지 가면 미션마다 한 번 완료 → 끝 화면 미션 완료, 차례 기다리는 단계 활동(문 · 기다리는 동안), AI 음성 문장', async ({ page, browser }) => {
  const problems = await openStudio(page);
  // 데이터: 검사마다 연습 3개 (고정 연습 + 미션 연습 2개), 미션 문장은 글자 수 안
  const prac = await page.evaluate(() => Object.fromEntries(store.contents.filter((c) => v15Kind(c) !== 'xray').map((c) => [c.exam, c.steps.filter((s) => ourIsPractice(c, s)).map((s) => s.scenarioRole + ':' + s.practiceKind)])));
  expect(Object.values(prac)).toEqual(Object.values(MISSIONS_4).map((m) => m.practices));
  const html = await xrayHTML(page);
  for (const [exam, m] of Object.entries(MISSIONS_4)) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const child = await ctx.newPage();
    child.on('pageerror', (e) => problems.push(exam + ': ' + e.message));
    await child.setContent(html, { waitUntil: 'load' });
    await child.evaluate(() => {
      window.__missionToasts = [];
      new MutationObserver((list) => { for (const r of list) for (const n of r.addedNodes) if (n.classList && n.classList.contains('our-mission-toast')) window.__missionToasts.push(n.querySelector('span').textContent); }).observe(document.body, { childList: true });
    });
    await child.locator('[data-p="choose"]', { hasText: exam }).first().click();
    const solved = [], extras = [];
    for (let i = 0; i < 40 && !(await child.locator('#complete').count()); i++) {
      const ex = await child.locator('.our-step-extra button').allInnerTexts();
      if (ex.length) extras.push(ex.map((t) => t.trim()).join('/'));
      const k = await solvePractice(child);
      if (k) solved.push(k);
      await child.locator('#pNext:enabled').click();
      await child.waitForTimeout(60);
    }
    expect(solved, exam + ' 연습 먼저 하기를 켠 채로 연습 3개를 단계 순서대로 해내고 끝까지').toEqual(m.practices.map((x) => x.split(':')[1]));
    expect(extras, exam + ' 단계 활동').toEqual(m.extra);
    expect(await child.evaluate(() => window.__missionToasts), exam + ' 미션마다 한 번, 단계 순서대로').toEqual(m.labels.map((l, i) => '미션 ' + (i + 1) + ' 완료!' + l));
    const board = child.locator('.our-mission-done');
    await expect(board.locator('h2')).toHaveText('미션 완료');
    await expect(board.locator('.our-mission')).toHaveText(m.labels.map((l, i) => new RegExp('미션 ' + (i + 1) + '\s*' + l)));
    await expect(board.locator('.our-mission-mark')).toHaveText(['✓ 완료', '✓ 완료', '✓ 완료']);
    // 11-16 본인 "연습만 다시 하기 해봐": 4종 끝 화면도 연습장 — 미션 3개와 같은 이름 버튼(단계 순서) → 누르면 그 연습, [연습 고르기로]로 스티커 화면에 돌아옴
    await child.locator('#complete .our-done-next').click();
    const room = child.locator('#complete .our-room-btn');
    await expect(room.locator('.our-room-name'), exam + ' 연습장 버튼').toHaveText(m.labels);
    await room.last().click();
    await expect(child.locator('#story .kind-layout'), exam + ' 마지막 연습으로').toHaveAttribute('data-kind', m.practices[2].split(':')[1]);
    await expect(child.locator('#pNext')).toHaveText('연습 고르기로 →');
    await expect(child.locator('#story .nav-prev')).toBeHidden();
    await solvePractice(child);
    await child.locator('#pNext:enabled').click();
    await expect(child.locator('#complete.active .our-room'), exam + ' 연습 고르기로 돌아옴').toBeVisible();
    await expect(child.locator('#complete')).toHaveAttribute('data-our-done', 'b');
    await ctx.close();
  }
  // 미션 창 (걸음 없이): 채혈을 처음부터 시작하면 미션 3개
  const plain = await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const child = await ctx.newPage();
  await child.setContent(plain, { waitUntil: 'load' });
  const intro = child.locator('.our-mission-intro');
  for (let k = 0; k < 6 && !(await intro.count()); k++) { await child.locator('[data-p="choose"]', { hasText: '채혈' }).first().click(); await child.waitForTimeout(900); }
  await expect(intro.locator('.our-mission')).toHaveText(MISSIONS_4.채혈.labels.map((l, i) => new RegExp('미션 ' + (i + 1) + '\s*' + l)));
  await ctx.close();
  // AI 음성 문장: 미션 이름 + 새 연습 문장
  const all = await page.evaluate(async () => { const out = []; for (const c of store.contents) if (v15Kind(c) !== 'xray') out.push(await v24CollectExam(c)); return out; });
  Object.values(MISSIONS_4).forEach((m, i) => expect(all[i]).toEqual(expect.arrayContaining([...m.labels, '오늘은 세 가지를 연습해요.', '별 스티커를 골랐어요.', '하트 스티커를 골랐어요.', '꽃 스티커를 골랐어요.'])));
  expect(all[2]).toEqual(expect.arrayContaining(['피를 뽑는 동안 볼 것을 골라 봐요.', '다른 곳을 보며 잘 기다렸어요!', '의자에 앉아 조용히 기다려요. 천천히 숨을 쉬어요.', '좋아하는 장난감이나 책을 가지고 기다려요. 마음이 편해져요.'])); // 11-10 채혈 미션 3 = 볼 곳 고르기 (솜 단계는 안내만)
  expect(problems).toEqual([]);
});

/* ==== 11-10 병원용 잠금 빈틈 · 식별정보 안내 (D 05 관리자 매뉴얼을 쓰며 찾음) ==== */
test('병원용 잠금: [불러오기]는 프로젝트 파일(.ssproj)을 전체 교체로만 — JSON 은 안 받고, 「검사만 사본으로 추가」는 없음', async ({ page }) => {
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  await page.goto(STUDIO + '?lock=1');
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const raw = { format: FORMAT, schemaVersion: SCHEMA, site: clone(store.site), contents: clone(store.contents), assets: clone(store.assets) };
    raw.site.brand.hospital = '바꾼 병원';
    const file = (name) => new File([JSON.stringify(raw)], name, { type: 'application/json' });
    const toasts = () => [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).join(' | ');
    // 1) JSON: 창도 안 뜨고 그대로
    await importProject(file('edited.json'));
    await new Promise((res) => setTimeout(res, 300));
    const json = { modal: !!document.querySelector('#modal-root input[name="import-mode"]'), toasts: toasts(), hospital: store.site.brand.hospital, n: store.contents.length };
    // 2) .ssproj: 전체 교체만 (사본 추가 칸 없음)
    await importProject(file('project.ssproj'));
    await new Promise((res) => setTimeout(res, 300));
    const modal = { copy: !!document.querySelector('#modal-root input[name="import-mode"][value="copy"]'), replace: document.querySelector('#modal-root input[name="import-mode"][value="replace"]')?.checked, note: document.querySelector('#modal-root .ss-import-note')?.textContent };
    acceptImport();
    await new Promise((res) => setTimeout(res, 800));
    return { json, modal, after: { n: store.contents.length, hospital: store.site.brand.hospital } };
  });
  expect(r.json).toMatchObject({ modal: false, n: 5 });
  expect(r.json.toasts).toContain('병원용 편집기에서는 프로젝트 파일(.ssproj)만 불러올 수 있어요.');
  expect(r.json.hospital).not.toBe('바꾼 병원');
  expect(r.modal).toEqual({ copy: false, replace: true, note: '병원용 편집기는 프로젝트 파일 전체를 바꿔 여는 것만 돼요.' });
  expect(r.after.n, '사본으로 늘지 않고 그 파일 내용 그대로').toBe(5);
  expect(problems).toEqual([]);
});

test('식별정보 안내 (과업지시서 3.3): 사진·영상 올리는 칸에 "환자 얼굴·이름표·차트·진료번호" 안내, 올린 바로 뒤 확인 문구', async ({ page }) => {
  const problems = await openStudio(page);
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); UI.route = 'editor'; UI.activeId = c.id; render(); v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-7').id); });
  await page.waitForTimeout(600);
  // 사진이 없는 단계(잠깐 숨을 참아요)의 [이미지 등록] 칸 · 사진 여러 장 단계의 [사진 더하기]
  await expect(page.locator('.v15-step-editor .media-upload-zone .our-id-note').first()).toHaveText('환자 얼굴·이름표·차트·진료번호가 보이면 올리지 마세요');
  await page.evaluate(() => { const c = store.contents.find((x) => fixedXrayStep(x)); v15Selection(c.steps.find((s) => s.scenarioRole === 'xray-1').id); });
  await page.waitForTimeout(600);
  await expect(page.locator('.our-gal-add .our-id-note')).toHaveText('환자 얼굴·이름표·차트·진료번호가 보이면 올리지 마세요');
  const toasts = await page.evaluate(async () => {
    const c = store.contents.find((x) => fixedXrayStep(x)), s = c.steps.find((x) => x.scenarioRole === 'xray-7');
    v15Selection(s.id);
    const cv = document.createElement('canvas'); cv.width = 1800; cv.height = 1350; cv.getContext('2d').fillRect(0, 0, 1800, 1350);
    const f = new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'room.png', { type: 'image/png' });
    await receiveFiles([f], { type: 'visual', scope: 'step', replace: null, c, node: 'process', sid: s.id, wbKind: 'image' });
    return [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).join(' | ');
  });
  expect(toasts).toContain('올린 사진·영상에 환자 얼굴, 이름표, 차트, 진료번호가 보이지 않는지 확인해 주세요.');
  expect(problems).toEqual([]);
});

test('단계 바로 가기 풀고 생길 일 (11-11 본인 "바로 가기 풀면 생길 버그 다 감안해서 보완"): 안 한 연습 뒤로도 가고, 해낸 연습에 돌아오면 [다음] 열림, 안 한 연습은 그대로 잠김 / 글 줄 정리: 한 글자 낱말은 다음 낱말과 한 줄 / 좁은 폰(320)에서도 검사 이름 안 잘림', async ({ page, browser }) => {
  const problems = await openStudio(page);
  const { ctx, child } = await openXray(browser, await xrayHTML(page), problems, async (c) => (await c.locator('.kind-layout[data-kind="tapArea"][data-practice-state="ready"]').count()) > 0);
  const next = () => child.evaluate(() => { const n = document.getElementById('pNext'); return { dis: n.disabled, text: n.textContent.trim() }; });
  const jump = async (re) => {
    await child.locator('#story [data-p="schedule"]').first().click();
    const b = child.locator('#pSheet button[data-our-jump]', { hasText: re }).first();
    await expect(b).not.toHaveClass(/is-locked/);
    await b.evaluate((el) => { const d = el.closest('details'); if (d) d.open = true; });
    await b.click();
    await expect(child.locator('#pSheet')).toHaveCount(0);
  };
  // 첫 누르기 연습(서는 곳): 해내기 전 잠김 → 해냄 → [다음]
  await expect(child.locator('#storyTitle')).toContainText('기계 앞에 서요');
  // 11-12 본인 고름 "문장 사이에서만": 두 문장 제목은 문장마다 한 덩어리 → 폰에서 「검사 기계 앞에 서요. 서는 / 곳을 …」이 아니라 문장 사이에서 줄이 바뀜
  await expect(child.locator('#storyTitle .our-sent')).toHaveText(['검사 기계 앞에 서요.', '서는 곳을 눌러 봐요.']);
  const tops = await child.locator('#storyTitle .our-sent').evaluateAll((s) => s.map((e) => e.getBoundingClientRect().top));
  expect(tops[1], '둘째 문장은 다음 줄').toBeGreaterThan(tops[0] + 5);
  expect(await next()).toEqual({ dis: true, text: '먼저 연습해 봐요' });
  await child.locator('[data-kind-part="stand"]').dispatchEvent('click');
  await expect.poll(async () => (await next()).dis).toBe(false);
  // 연습 코드가 제목 글을 바꿔도(해낸 뒤) 다시 문장마다 묶음
  await expect(child.locator('#storyTitle .our-sent')).toHaveText(['잘했어요!', '여기에 서요.']);
  await child.locator('#pNext').click();
  // 안 한 연습 뒤 단계(숨 참기)로 바로 감 — 거기 [다음]은 잠김 (기획 "연습을 마쳐야 다음 단계로")
  await jump(/숨 참기/);
  await expect(child.locator('#storyTitle')).toContainText('숨 참기');
  expect((await next()).text).toBe('먼저 연습해 봐요');
  // 글 줄 정리: "시작을 누르고 숨 / 참기를 해 봐요."처럼 갈라지지 않게 "숨 참기를"을 한 칸으로 (글자는 그대로)
  await expect(child.locator('#storyTitle .our-nb').first()).toHaveText('숨 참기를');
  expect(await child.locator('#storyTitle').evaluate((h) => h.textContent.includes('숨 참기를'))).toBe(true);
  // 해낸 서는 곳 연습으로 다시 오면 [다음]이 열려 있음 (또 하지 않아도 됨)
  await jump(/기계 앞에 서요/);
  expect(await next()).toEqual({ dis: false, text: '다음 단계 →' });
  // 좁은 폰(320): 위 막대 검사 이름이 버튼에 밀려 잘리지 않음 (11-16: 버튼 옆에서 두 줄로 들어가면 두 줄, 아니면 한 줄 따로)
  await child.setViewportSize({ width: 320, height: 640 });
  await expect.poll(() => child.evaluate(() => { const t = document.querySelector('#story .story-title-text'); return t.scrollWidth <= t.clientWidth + 1 && t.getBoundingClientRect().width > 60; })).toBe(true);
  await expect(child.locator('#story .story-bar-inner')).toHaveClass(/our-title-(wrap|two)/);
  expect(await child.evaluate(() => { const t = document.querySelector('#story .story-title-text'), fs = parseFloat(getComputedStyle(t).fontSize); return t.getBoundingClientRect().height <= fs * 2.6; }), '이름은 두 줄까지').toBe(true);
  await child.setViewportSize({ width: 390, height: 844 });
  // 11-12 본인 고름 "가리면 사진 위로": 폰에서 「여기까지 확인했어요!」가 5단계 「조용히 기다리기 · 보호자와 보기」를 1.4초 가렸음 → 사진 칸 위쪽
  await jump(/검사 준비를 해요/);
  await child.locator('#pNext').click();
  await expect(child.locator('.v14-moment')).toHaveAttribute('data-our-at', 'photo');
  expect(await child.evaluate(() => { const t = document.querySelector('.v14-moment').getBoundingClientRect(); return [...document.querySelectorAll('[data-our-wait]')].filter((b) => { const q = b.getBoundingClientRect(); return q.width && !(q.right <= t.left || q.left >= t.right || q.bottom <= t.top || q.top >= t.bottom); }).length; }), '확인 표시가 고르기 버튼을 가림').toBe(0);
  await ctx.close();
  expect(problems).toEqual([]);
});
test('터치 · 기기 호환 (11-12 본인 "터치 반응 관련 버그나 호환 다 생각해서"): 아이폰(사파리 엔진)·안드로이드(크롬)에서 손가락으로 엑스레이 처음부터 끝까지 — 미션 · 누르기 연습 · 숨 참기 · 문 · 스티커 / 빨리 두 번 눌러도 한 단계 · 보호자 길게 누르기 · [가+] 없음 · 앞사람 기록 지우기 기본 켬', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const problems = await openStudio(page);
  // 11-13 본인 "사진 표시해 놓은 것도 일단 빼 놓자 … 만들어 놨으니 우리 쪽에서 쓰는 느낌": 기본 내용엔 표시 없음 → 개발용 편집기에서 찍은 것처럼 넣고 확인
  // (예전 기본 표시와 똑같은 좌표는 정리할 때 지워지므로 조금 다른 좌표)
  await page.evaluate((mk) => { const s = store.contents.find((x) => fixedXrayStep(x)).steps.find((x) => x.scenarioRole === 'xray-1'); s.media.forEach((m, i) => { if (mk[i]) m.marks = { asset: m.assetId, ...mk[i] }; }); commit(); }, TEST_PATH_MARKS);
  const fast = await xrayHTML(page);
  const real = await page.evaluate(() => buildPlayerHTML(clone(previewContents()), clone(store.assets), { site: clone(store.site) }));
  const wk = await webkit.launch({ channel: undefined }); // 설정의 msedge 채널은 사파리 엔진에 없음
  try {
    for (const [name, br, dev] of [['아이폰', wk, devices['iPhone 13']], ['안드로이드', browser, devices['Pixel 7']]]) {
      // ① 처음부터 끝까지 손가락으로 (시간 25배속 화면)
      let ctx = await br.newContext({ ...dev });
      let child = await ctx.newPage();
      child.on('pageerror', (e) => problems.push(name + ': ' + e.message));
      await child.setContent(fast, { waitUntil: 'load' });
      await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().tap();
      await expect(child.locator('#story [data-p="font"]'), name + ' [가+] 없음').toHaveCount(0);
      const seen = new Set();
      let kara = false, helpChecked = false, galChecked = false;
      for (let i = 0; i < 60 && !(await child.locator('#complete.active').count()); i++) {
        const start = child.locator('.our-mission-intro [data-our="mission-start"]');
        if (await start.count()) {
          // 11-12 본인 "읽어지는 것처럼 색깔 차례대로, 다 공통화": 미션 줄도 읽는 글자에 색 (읽지 않는 「미션 1」은 빼고)
          if (!kara) { kara = true; await expect.poll(() => child.locator('.our-mission-intro [data-our-mission] .our-rd').count(), { message: name + ' 미션 줄 글자 색' }).toBeGreaterThan(0); }
          await start.tap().catch(() => {}); await child.waitForTimeout(120); continue;
        }
        // 11-12 본인 "미리 알아두어요 누르면 … 자동 재생": 열면 안내 글을 읽고 글자 색이 차례로
        const help = child.locator('#story [data-p="step-help"]:visible');
        if (!helpChecked && await help.count()) {
          helpChecked = true;
          await help.first().tap();
          await expect.poll(() => child.evaluate(() => { const s = (window.__hvSaid[window.__hvSaid.length - 1] || '').replace(/\s+/g, ''); const c = (document.querySelector('#pSheet .v15-help-copy')?.textContent || '').replace(/\s+/g, ''); return s.length > 3 && c.includes(s); }), { message: name + ' 미리 알아두어요 자동 읽기' }).toBe(true);
          await expect(child.locator('#pSheet .v15-help-copy .our-rd').first(), name + ' 미리 알아두어요 글자 색').toBeAttached();
          await help.first().tap();
        }
        // 11-12 XR 03 사진 위 길 표시: 사진이 그려진 칸 안에 표지 네모 · 화살표, 손가락 누름을 막지 않음 → [다음 사진]이 됨
        // 11-25 첫 장은 기획 움직이는 안내 영상(표시 없음) → 넘긴 둘째 장 접수 사진의 노란 표시를 봄
        if (!galChecked && await child.locator('#story .our-gal-wrap').count()) {
          galChecked = true;
          await expect(child.locator('#story .our-gal-wrap .our-mo'), name + ' 첫 장 영상').toHaveCount(1);
          await child.waitForTimeout(800);
          await child.locator('#story [data-our-gal="1"]').tap();
          await expect(child.locator('#story .our-gal-count'), name + ' 다음 사진').toHaveText('사진 2 / 2');
          await expect(child.locator('#story .our-gal-wrap .our-marks.on .our-mark-sign'), name + ' 길 표시').toHaveCount(1);
          await expect.poll(() => child.evaluate(() => { const l = document.querySelector('#story .our-marks'), f = l.parentElement.getBoundingClientRect(), r = l.getBoundingClientRect(); return getComputedStyle(l).pointerEvents === 'none' && r.width > 50 && r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1 && r.bottom <= f.bottom + 1; }), { message: name + ' 길 표시가 사진 칸 안 (넘긴 사진이 그려진 뒤)' }).toBe(true);
        }
        const lay = child.locator('.kind-layout');
        if (await lay.count()) seen.add(await lay.getAttribute('data-kind'));
        if (await child.locator('#story .our-mo').count()) seen.add('motion');
        if (await child.locator('.kind-layout[data-kind="tapArea"][data-practice-state="ready"]').count()) {
          const t = await child.locator('[data-kind-target]').getAttribute('data-kind-target');
          // 손가락이 닿는 자리(가운데)에 다른 그림이 덮여 있으면 tap 이 막힘 → 실제 터치 버그
          for (const pt of t === 'waist' ? ['waist-left', 'waist-right'] : [t]) await child.locator(`[data-kind-part="${pt}"]`).tap({ timeout: 5000 });
          await expect(lay, name + ' 누르기 연습 ' + t).toHaveAttribute('data-practice-state', 'success', { timeout: 5000 });
        }
        if (await child.locator('.kind-layout[data-kind="breathHold"][data-practice-state="ready"]').count()) {
          await child.locator('[data-kind-act="start"]').tap();
          await expect(lay).toHaveAttribute('data-practice-state', 'success', { timeout: 10_000 });
        }
        const wait = child.locator('[data-our-wait="favorite"]:not(.is-on):not([aria-pressed="true"])');
        if (await wait.count()) await wait.first().tap();
        const called = child.locator('.our-called:visible');
        if (await called.count()) { await called.tap(); seen.add('door'); }
        const next = child.locator('#pNext:enabled');
        if (await next.count()) await next.tap();
        await child.waitForTimeout(120);
      }
      await expect(child.locator('#complete.active'), name + ' 끝 화면까지').toHaveCount(1);
      // 11-12: 폰 끝 화면 아래 버튼은 한 줄에 하나씩 — 「↻ 이 검사 다시 연습하기」가 두 줄로 접히거나 넘치지 않음
      const oneLine = () => child.evaluate(() => [...document.querySelectorAll('#complete .complete-actions button')].filter((b) => b.offsetParent).map((b) => { const r = document.createRange(); r.selectNodeContents(b); const tops = [...r.getClientRects()].filter((x) => x.width > 0).map((x) => x.top); return Math.max(...tops) - Math.min(...tops) < 12 && b.scrollWidth <= b.clientWidth + 1; }));
      // 11-13 끝 화면 차례로 (시안 ③): 첫 화면은 [칭찬 스티커 고르러 가기] 하나 → 손가락으로 누르면 스티커 화면, 아래 버튼 원래 둘
      expect(await oneLine(), name + ' 끝 첫 화면 버튼 한 줄').toEqual([true]);
      await child.locator('#complete .our-done-next').tap();
      await expect(child.locator('#complete')).toHaveAttribute('data-our-done', 'b');
      expect(await oneLine(), name + ' 끝 화면 버튼 한 줄').toEqual([true, true]);
      // 11-25 6단계는 이름판 → 움직이는 안내 영상 (문 열기 없음) → 문 대신 영상을 봤는지
      expect([...seen].sort(), name + ' 지나온 연습·영상').toEqual(expect.arrayContaining(['breathHold', 'motion', 'tapArea']));
      expect(helpChecked, name + ' 미리 알아두어요를 지나옴').toBe(true);
      expect(galChecked, name + ' 검사실 가는 길 사진을 지나옴').toBe(true);
      await child.locator('[data-our-pick="star"]').tap();
      await expect(child.locator('.our-pick-said')).toHaveText('별 스티커를 골랐어요.');
      // 11-12 본인 "스티커 음원이랑 파란색 싱크": 읽는 말과 똑같은 안내 글만 칠함 (스티커 버튼 「별 스티커」는 안 칠함)
      await expect(child.locator('.our-pick-said .our-rd').first()).toBeAttached();
      await expect(child.locator('[data-our-pick] .our-rd'), name + ' 스티커 버튼 글은 안 칠함').toHaveCount(0);
      // 11-12 본인 그림 「연습만 다시 해 볼까요?」 "여기서 진입했을 땐 이전 단계가 안 보이게"
      await child.locator('[data-our-room]').first().tap();
      await expect(child.locator('#story .story-nav.our-room-nav'), name + ' 연습만 다시 하기').toHaveCount(1);
      await expect(child.locator('#story .nav-prev')).toBeHidden();
      await expect(child.locator('#pNext')).toHaveText('연습 고르기로 →');
      await ctx.close();
      // ② 원래 속도: 빨리 두 번 눌러도 한 단계만 · [보호자] 길게 누르기 → 메뉴 (글자 크기 칸 없음, 앞사람 기록 지우기 있음)
      ctx = await br.newContext({ ...dev });
      child = await ctx.newPage();
      child.on('pageerror', (e) => problems.push(name + ' (원래 속도): ' + e.message));
      await child.setContent(real, { waitUntil: 'load' });
      // 화면이 막 뜬 뒤 잠깐은 누름을 받지 않음(실수로 두 번 누름 막기) → 들어갈 때까지 다시 누름
      await expect.poll(async () => { await child.locator('[data-p="choose"]', { hasText: '엑스레이' }).first().tap({ timeout: 2000 }).catch(() => {}); return child.locator('#story.active').count(); }, { timeout: 15_000, intervals: [900] }).toBe(1);
      await child.locator('.our-mission-intro').waitFor({ timeout: 8000 });
      await expect.poll(async () => { await child.locator('.our-mission-intro [data-our="mission-start"]').tap({ timeout: 2000 }).catch(() => {}); return child.locator('.our-mission-intro').count(); }, { timeout: 15_000, intervals: [700] }).toBe(0);
      const step = () => child.evaluate(() => Number((document.body.innerText.match(/(\d+)\s*\/\s*14\s*단계/) || [])[1]));
      await child.waitForTimeout(1500);
      expect(await step()).toBe(1);
      const r = await child.locator('#pNext').boundingBox();
      await child.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
      await child.waitForTimeout(70);
      await child.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
      await expect.poll(step, { timeout: 3000 }).toBe(2);
      await child.waitForTimeout(800);
      expect(await step(), name + ' 빨리 두 번 → 한 단계만').toBe(2);
      const g = child.locator('[data-our-long="guardian"]');
      await g.dispatchEvent('pointerdown', { pointerId: 9, button: 0, pointerType: 'touch', isPrimary: true });
      await child.waitForTimeout(1000);
      await g.dispatchEvent('pointerup', { pointerId: 9, button: 0, pointerType: 'touch', isPrimary: true });
      await expect(child.locator('.our-menu'), name + ' 길게 누르면 보호자 메뉴').toHaveCount(1);
      await expect(child.locator('.our-menu')).not.toContainText('글자 크기');
      await expect(child.locator('.our-menu [data-our="reset"]'), '앞사람 기록 지우기 기본 켬').toHaveCount(1);
      await ctx.close();
    }
  } finally {
    await wk.close();
  }
  expect(problems).toEqual([]);
});
