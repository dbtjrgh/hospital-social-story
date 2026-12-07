// 병원 배포 zip — yarn hospital-zip <병원id> [--out=<폴더>] [--no-build]
//   11-10 본인 결정: 편집기는 설치 파일 대신 포터블 exe, 병원에는 zip 으로 줌. 병원마다 그 병원 기관 정보(hospitals/<id>/hospital.json)가 든 배포용(잠금) 편집기
//   → <폴더>(기본 release/<병원id>-locked)/병원 검사 연습 편집기 <병원 이름> <버전>.zip
//       병원 검사 연습 편집기 <버전>.exe   (yarn build:app <id> --locked --portable)
//       읽어 보기.txt                       (켜기 · 고칠 수 있는 것 · 저장과 내보내기)
//   주의: 서명 없는 exe 라 포터블·zip 이어도 스마트 앱 컨트롤은 막고, 인터넷으로 받으면 SmartScreen 경고 (CLAUDE.md 6장). 근본 해결은 코드 서명
//   11-10 이 PC: 처음 켤 때 회사 보안 프로그램(엑소스피어)이 막음 → 허용하니 켜짐. 켜질 때마다 약 23초 (포터블이 임시 폴더에 약 470MB 를 풂)
//   만들기 전에 빌드한 앱 안을 확인: 잠금(editLock) 켜짐 · 기관 정보(template/hospital.json)가 그 병원 · 음성 엔진 뺌 · 자동 업데이트 꺼짐
//   + 기본 내용에서 아이 화면이 읽는 문장이 모두 미리 만든 AI 음성을 가졌나 (11-10 엔진을 빼서 병원 편집기는 새로 못 만듦 → 없으면 기기 음성)
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hospitalDir, resolveHospital } from './hospital-pack.mjs';
import { writeZip } from './zip-store.mjs';

const APP = join(import.meta.dirname, '..');
const args = process.argv.slice(2);
let id;
try {
  id = resolveHospital(args.find((a) => !a.startsWith('--')));
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
const hospital = JSON.parse(readFileSync(join(hospitalDir(id), 'hospital.json'), 'utf8'));
const version = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).version;
const BUILT = join(APP, 'release', `${id}-locked`);
const outArg = args.find((a) => a.startsWith('--out='));
const OUT = outArg ? resolve(outArg.slice('--out='.length)) : BUILT;

// ---- 1. 배포용(잠금) 포터블 편집기 ----
//   --no-build: 이미 만든 같은 버전 exe 로 zip 만 다시 (읽어 보기.txt 만 고쳤을 때)
const exe = join(BUILT, `social-story-${id}-locked-${version}-portable.exe`);
if (!(args.includes('--no-build') && existsSync(exe))) execSync(`node tools/build-app.mjs ${id} --locked --portable`, { stdio: 'inherit', cwd: APP });

// ---- 2. 빌드한 앱 안 확인 (포터블 exe 와 같이 생기는 win-unpacked 로) ----
const unpacked = join(BUILT, 'win-unpacked');
const require = createRequire(join(APP, 'package.json'));
const asar = require('@electron/asar');
const appPkg = JSON.parse(asar.extractFile(join(unpacked, 'resources', 'app.asar'), 'package.json').toString('utf8'));
const tplFile = join(unpacked, 'resources', 'template', 'hospital.json');
const tpl = existsSync(tplFile) ? JSON.parse(readFileSync(tplFile, 'utf8')) : {};
const engineDir = join(unpacked, 'resources', 'voice-engine');
// 기본 내용(새 프로젝트, 이 병원 기관 정보)에서 아이 화면이 읽는 문장 → 미리 만든 음성이 없는 것 (v24CollectExam = 편집기가 음성을 만들 때 모으는 것과 같음)
console.log('\n[hospital-zip] 미리 만든 AI 음성 확인 중… (1분쯤)');
const { chromium } = require('@playwright/test');
const browser = await chromium.launch({ channel: 'msedge' });
let voice;
try {
  const page = await browser.newPage();
  await page.addInitScript((h) => { window.__hvHospital = h; }, { id, name: hospital.name, footnote: hospital.footnote || '' });
  await page.goto(pathToFileURL(join(APP, 'studio', 'index.html')).toString());
  await page.waitForFunction(() => typeof storageMode !== 'undefined' && storageMode !== 'loading' && store.contents.length > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(1500);
  voice = await page.evaluate(async () => {
    const have = new Set((store.site.ttsClips?.list || []).map((x) => x.hash)), said = new Set();
    for (const c of store.contents) for (const t of await v24CollectExam(c)) said.add(t);
    return { said: said.size, miss: [...said].filter((t) => !have.has(v22Hash(t))) };
  });
} finally {
  await browser.close();
}
const size = (p) => (existsSync(p) ? statSync(p).size : 0);
const mb = (n) => `${(n / 1048576).toFixed(0)}MB`;
const checks = [
  // 엔진을 뺀 뒤 약 113MB (11-10). 너무 작으면 빌드가 덜 된 것 (서명 설정을 켰을 때 222KB 껍데기로 남은 적 있음)
  ['포터블 exe', size(exe) > 60 * 1048576, mb(size(exe))],
  ['배포용 잠금 (사진·영상·소리·로고·보호자 설정만)', appPkg.editLock === true, 'app.asar package.json editLock'],
  ['기관 정보 = 이 병원', tpl.id === id && tpl.name === hospital.name, `${tpl.name ?? '없음'} · ${tpl.footnote ?? '하단 정보 없음 → 기본 문구'}`],
  ['AI 음성 엔진 뺌 (배포용)', !existsSync(join(engineDir, 'supertonic3')), 'resources\\voice-engine 에 안내 글만'],
  ['미리 만든 AI 음성', voice.miss.length === 0, `아이 화면이 읽는 문장 ${voice.said}개 중 음성 없음 ${voice.miss.length}개${voice.miss.length ? ': ' + voice.miss.slice(0, 5).join(' / ') : ''}`],
  ['자동 업데이트 꺼짐', !existsSync(join(unpacked, 'resources', 'app-update.yml')), 'app-update.yml 없음'],
];
console.log('\n[hospital-zip] 확인');
for (const [name, ok, note] of checks) console.log(`  ${ok ? '✓' : '✗'} ${name} — ${note}`);
if (checks.some(([, ok]) => !ok)) {
  console.log('\n✗ 빠진 것이 있어 zip 을 만들지 않음');
  process.exit(1);
}

// ---- 3. zip ----
const now = new Date();
const two = (n) => String(n).padStart(2, '0');
const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
const exeName = `병원 검사 연습 편집기 ${version}.exe`;
// 11-13 본인: README 형태로, 해요체·화살표·괄호 없이 평범한 합니다체
const readme = [
  `병원 검사 연습 편집기 ${hospital.name}`,
  `버전 ${version}`,
  `만든 날 ${day}`,
  '',
  '아이 화면에 나오는 사진, 영상, 병원 소리, 로고를 병원에서 직접 바꾸는 프로그램입니다.',
  '',
  '',
  '1. 실행 방법',
  '',
  '   1) zip 파일을 원하는 폴더에 풉니다.',
  `   2) ${exeName} 파일을 두 번 눌러 실행합니다. 따로 설치할 것은 없습니다.`,
  '   3) 켤 때마다 6~7초 정도 걸립니다. PC에 따라 더 걸릴 수 있으니 창이 뜰 때까지 기다려 주세요.',
  '',
  '   Windows의 PC 보호 창이 뜨면 추가 정보를 누른 뒤 실행을 누르면 됩니다.',
  '   코드 서명이 없는 프로그램이라 나오는 창입니다.',
  '   병원 보안 프로그램이나 스마트 앱 컨트롤이 실행을 막으면 전산 담당자에게 허용을 요청해 주세요.',
  '',
  '',
  '2. 바꿀 수 있는 것',
  '',
  '   사진, 영상, 병원 소리, 로고를 바꿀 수 있습니다.',
  // 11-13: 사진 칸 3장 공통(11-12) · 버튼 이름 잠깐만요(11-12) · 처음 설정 창은 바늘·피 사진만(11-13 함께 가는 사람 뺌)
  '   사진은 단계마다 3장까지 넣을 수 있습니다. 더 넣을 때는 사진 더하기를, 바꿀 때는 사진마다 있는 교체를 누릅니다.',
  '   보호자 설정도 켜고 끌 수 있습니다. 잠깐만요 말 카드, 보호자 메뉴, 처음 설정 창, 앞사람 기록 지우기,',
  '   검사 날짜 기억, 바늘과 피 사진 가리기가 있습니다.',
  '',
  '   글, 연습, 단계 순서, 병원명과 연락처는 바꿀 수 없습니다.',
  '',
  '',
  '3. 저장과 내보내기',
  '',
  '   저장하면 작업이 .ssproj 파일로 남습니다. 이어서 할 때는 편집기를 켜고 파일 메뉴에서 열기를 누릅니다.',
  '   아이 화면은 전체 파일 내보내기로 웹 파일을 만든 뒤 병원 서버에 올립니다.',
  '   올린 주소를 편집기에 넣으면 QR 이미지를 내려받을 수 있습니다.',
  '',
  '',
  '4. 주의할 점',
  '',
  '   사진과 영상에 환자 얼굴, 이름표, 차트, 진료번호가 보이지 않게 해 주세요.',
  '',
].join('\r\n');
const zipName = `병원 검사 연습 편집기 ${hospital.name} ${version}.zip`;
mkdirSync(OUT, { recursive: true });
// 이 도구가 만든 앞 버전 zip 만 지움 (같은 병원)
for (const f of readdirSync(OUT)) if (f.startsWith(`병원 검사 연습 편집기 ${hospital.name} `) && f.endsWith('.zip')) rmSync(join(OUT, f), { force: true, maxRetries: 10, retryDelay: 500 });
writeZip(join(OUT, zipName), [
  { name: exeName, data: readFileSync(exe) },
  { name: '읽어 보기.txt', data: Buffer.from('﻿' + readme, 'utf8') },
]);
console.log(`\n✓ ${join(OUT, zipName)} (${mb(size(join(OUT, zipName)))})`);
console.log(`    · ${exeName}\n    · 읽어 보기.txt`);
