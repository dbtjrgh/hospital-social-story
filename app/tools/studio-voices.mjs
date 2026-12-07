// 기본 문장 AI 음성 다시 만들기 — yarn studio-voices (11-09)
//   편집기 파일(studio/index.html) 안 기본 음성 목록 <script id="v32-voices"> 에 아직 없는 기본 문장의 AI 음성을 더함
//   → 새 프로젝트·샘플 웹이 처음부터 AI 음성 (없으면 병원이 [검사 저장]을 누르기 전까지 기기 음성)
//   방법: 실제 앱(Electron)으로 새 프로젝트를 열고 검사마다 AI 음성 만들기(v24QueueVoice, [검사 저장] 때와 같은 문장 모으기·엔진)
//         → 기본 목록에 없던 것만 목록 끝에 더하고 목록 버전(rev)을 올림. 버전이 바뀌면 이미 만든 프로젝트도 열 때 한 번,
//           그 검사가 아직 읽는 문장만 더해짐 (v32AddVoices). 검사 글에 없는 고정 문장(쉬기 카드·미션·숫자 등)은 ui 표시
//   형식: 기본 음성은 m4a(AAC 44.1kHz — 문서 7장 "MP3 또는 AAC", 아이폰도 틂). 앱이 만든 webm(Opus)을 ffmpeg 로 바꿔 넣음
//         (11-09 본인 결정 "기본 음성만 AAC"). 편집기에서 새로 만드는 음성은 webm 그대로. ffmpeg 필요 (병원 사진 넣기 도구 tools-internal/hospital-photos.mjs 와 같음)
//   필요한 것: 음성 엔진(yarn fetch-engine). 앱 데이터·저장 파일은 임시 폴더라 사용자 복구본은 그대로. 약 2~6분
//   기본 문장을 고친 뒤(병원 원고 등) 다시 돌림. 안 쓰게 된 옛 음성은 지우지 않고 개수만 알려 줌 (예전 프로젝트가 아직 쓸 수 있음)
//   yarn studio-voices --convert-only → 새로 만들지 않고 목록의 webm 만 m4a 로 (엔진·앱 안 씀)
//   yarn studio-voices --redo-ends → 끝이 뚝 끊기는 기본 음성(tools/voice-peaks.mjs endCut ≥ 10dB)을 다시 만들어 같은 자리에 바꿔 넣음
//     (11-12 본인 "하트 스티커를 골랐어요 TTS 끊긴다" — 편집기 v30Make 가 끝이 잦아드는 판을 최대 5번 골라 만듦)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineProblems } from './voice-engine.mjs';
import { END_CUT_MAX, LOUD_RUN_MAX, endCut, levelLoud, loudStats, tamePeaks } from './voice-peaks.mjs';

const APP = join(import.meta.dirname, '..');
const STUDIO = join(APP, 'studio', 'index.html');
const step = (m) => console.log('·', new Date().toLocaleTimeString(), m);
const convertOnly = process.argv.includes('--convert-only');
const redoEnds = process.argv.includes('--redo-ends');
// 다시 만들 것: 지금 기본 목록에서 끝이 끊기는 음성 (새 프로젝트에서 빼 두면 앱이 다시 만듦)
const redo = new Map();
if (redoEnds) {
  const h0 = readFileSync(STUDIO, 'utf8'), o0 = '<script id="v32-voices" type="application/json">', a0 = h0.indexOf(o0);
  for (const x of JSON.parse(h0.slice(a0 + o0.length, h0.indexOf('</script>', a0))).list) {
    const cut = endCut(Buffer.from(String(x.data).slice(String(x.data).indexOf(',') + 1), 'base64'));
    if (cut >= END_CUT_MAX) redo.set(x.hash, cut);
  }
  step(`끝이 끊기는 기본 음성 ${redo.size}개 → 다시 만듦`);
}

let made = [], unused = 0;
if (!convertOnly) {
  const engine = engineProblems();
  if (engine.length) {
    console.error(`✗ 음성 엔진 파일이 없거나 달라요 → 먼저 yarn fetch-engine\n  ${engine.join('\n  ')}`);
    process.exit(1);
  }
  const require = (await import('node:module')).createRequire(join(APP, 'package.json'));
  const { _electron: electron } = require('@playwright/test');
  const OUT = mkdtempSync(join(tmpdir(), 'studio-voices-'));
  const PROJ = join(OUT, 'voices.ssproj');
  const app = await electron.launch({ args: [APP], cwd: APP, env: { ...process.env, SS_USER_DATA: join(OUT, 'user-data') } });
  try {
    // 새 프로젝트 첫 저장에서 묻는 저장 위치는 임시 폴더로
    await app.evaluate(({ dialog }, p) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: p });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
      dialog.showMessageBox = async () => ({ response: 0 });
    }, PROJ);
    const page = await app.firstWindow();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
    await page.waitForTimeout(2000);
    const seedHashes = await page.evaluate(() => (v32Seed()?.list || []).map((s) => s.hash));
    step(`기본 음성 ${seedHashes.length}개 · 검사 ${await page.evaluate(() => store.contents.map((c) => c.exam).join(', '))}`);
    if (redo.size) step(`새 프로젝트에서 뺀 끊기는 음성 ${await page.evaluate((h) => { const t = store.site.ttsClips; if (!t || !Array.isArray(t.list)) return 0; const n = t.list.length; t.list = t.list.filter((it) => !h.includes(it.hash)); return n - t.list.length; }, [...redo.keys()])}개`);
    const t0 = Date.now();
    await page.evaluate(() => { for (const c of store.contents) if (c.enabled && !c.template) v24QueueVoice(c.id); });
    for (let i = 0; i < 600; i++) {
      await page.waitForTimeout(3000);
      const st = await page.evaluate(() => ({ running: V24.running, queue: V24.queue.length, n: (store.site.ttsClips?.list || []).length }));
      if (i % 10 === 0) step(`음성 ${st.n}개 · 남은 검사 ${st.queue}`);
      if (!st.running && !st.queue && i > 2) break;
    }
    step(`만들기 ${Math.round((Date.now() - t0) / 1000)}초`);
    ({ made, unused } = await page.evaluate(([seedHashes, redo]) => {
      const have = new Set(seedHashes), t = store.site.ttsClips?.list || [];
      const flat = new Map(store.contents.map((c) => [c.id, v32Flat(c)]));
      const used = new Set(t.map((it) => it.hash));
      const made = t.filter((it) => (!have.has(it.hash) || redo.includes(it.hash)) && store.assets[it.audio]).map((it) => {
        const exams = (it.exams || []).filter((id) => flat.has(id));
        // 검사 글에 그 문장이 다 있으면 보통 음성, 아니면(코드 안 고정 문장) ui → 검사 글과 상관없이 더함
        const reads = exams.length && exams.every((id) => v32Reads(flat.get(id), it.text));
        const a = store.assets[it.audio];
        return { hash: it.hash, text: it.text, style: it.style, exams, ...(reads ? {} : { ui: true }), size: a.size, data: a.data, current: v30Current(it) };
      });
      return { made, unused: seedHashes.filter((h) => !used.has(h)).length };
    }, [seedHashes, [...redo.keys()]]));
    if (errs.length) throw new Error('편집기 오류: ' + errs.join(' / '));
    const old = made.filter((x) => !x.current);
    if (old.length) throw new Error(`품질이 옛 것인 음성 ${old.length}개 — 엔진을 확인하세요`);
  } finally {
    await app.close().catch(() => {});
    rmSync(OUT, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
}

const html = readFileSync(STUDIO, 'utf8');
const open = '<script id="v32-voices" type="application/json">';
const a = html.indexOf(open), b = html.indexOf('</script>', a);
if (a < 0 || b < 0) throw new Error('편집기에서 기본 음성 목록(#v32-voices)을 못 찾음');
const seed = JSON.parse(html.slice(a + open.length, b));
const have = new Set(seed.list.map((x) => x.hash));
let n = 0;
let r = 0;
for (const { current, ...x } of made) {
  if (!have.has(x.hash)) { seed.list.push(x); n++; }
  else if (redo.has(x.hash)) { const i = seed.list.findIndex((y) => y.hash === x.hash); seed.list[i] = { ...seed.list[i], ...x }; r++; } // --redo-ends: 같은 자리에 새 음성
}

// webm(Opus) → m4a(AAC 44.1kHz 모노 48kbps). 앱이 방금 만든 것도, 예전 목록도
const conv = mkdtempSync(join(tmpdir(), 'studio-voices-m4a-'));
let m = 0;
try {
  for (const x of seed.list) {
    if (!String(x.data).startsWith('data:audio/webm')) continue;
    const src = join(conv, 'in.webm'), dst = join(conv, 'out.m4a');
    writeFileSync(src, Buffer.from(x.data.slice(x.data.indexOf(',') + 1), 'base64'));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-c:a', 'aac', '-b:a', '48k', '-ar', '44100', '-ac', '1', '-movflags', '+faststart', dst]);
    // 11-12: AI 음성이 가끔 한 음절을 크게 냄(엑스레이 1단계 「는」) → 튀면 그 음성의 보통 크기 × 2.5 로 누름 (tools/voice-peaks.mjs)
    let out = tamePeaks(readFileSync(dst)).buf;
    // 11-12 본인 "「는」 소리가 커진다니까": 꼭대기만 누르면 음절 전체가 큰 건 남음 → 한 음절이 통째로 6dB 넘게 크면 그 음절만 부드럽게 낮춤
    if (loudStats(out).run >= LOUD_RUN_MAX) out = levelLoud(out).buf;
    x.data = 'data:audio/mp4;base64,' + out.toString('base64');
    x.size = out.length;
    x.mime = 'audio/mp4';
    m++;
  }
} finally {
  rmSync(conv, { recursive: true, force: true });
}

if (!n && !m) {
  console.log(`\n✓ 더할 음성 없음 (기본 문장 음성이 다 있고 모두 m4a)${unused ? ` · 새 프로젝트가 안 쓰는 옛 기본 음성 ${unused}개` : ''}`);
  process.exit(0);
}
seed.rev = 'our-' + new Date().toISOString().slice(0, 10) + '-' + seed.list.length + '-aac';
const json = JSON.stringify(seed);
if (json.includes('</')) throw new Error('목록에 </ 가 들어 있어 스크립트가 끊김');
writeFileSync(STUDIO, html.slice(0, a + open.length) + json + html.slice(b));
if (r) for (const x of seed.list) if (redo.has(x.hash)) console.log(`  끝 끊김 ${redo.get(x.hash).toFixed(1)} → ${endCut(Buffer.from(x.data.slice(x.data.indexOf(',') + 1), 'base64')).toFixed(1)}dB  ${x.text.replace(/\n/g, ' / ').slice(0, 40)}`);
console.log(`\n✓ 기본 음성 ${n}개 더함${r ? ` · ${r}개 다시 만듦` : ''} · m4a 로 바꿈 ${m}개 →${seed.list.length}개 (rev ${seed.rev})${unused ? ` · 새 프로젝트가 안 쓰는 옛 기본 음성 ${unused}개` : ''}`);
for (const { current, ...x } of made) console.log(`  ${x.ui ? '[고정] ' : ''}${x.text.replace(/\n/g, ' / ')}`);
console.log('\n다음: yarn test:studio · yarn studio-golden check');
