// 앱 설치 파일 만들기
//   yarn build:app            → 예시병원(SampleHospital), release/SampleHospital/
//   yarn build:app <병원id>   → 그 병원
//   --update-url=<주소>      → 자동 업데이트 켬 (src/main/updater.ts). 없으면 app/update-url.txt (한 줄), 그것도 없으면 꺼짐
//                               → 출력 폴더에 latest.yml · .blockmap 도 생김 (업데이트 서버에 설치 파일과 같이 올림)
//   --version=<x.y.z>         → package.json 을 안 바꾸고 이 버전으로 (업데이트 시험용)
//   --locked                  → 병원용 잠금 설치본 (편집기는 사진·영상·소리만) → release/<병원id>-locked/
//   --portable                → 설치 파일(nsis) 대신 설치 없이 켜는 exe 하나 (11-10 본인: 병원에는 포터블 exe 를 zip 으로, tools/hospital-zip.mjs)
//                               → social-story-<병원id>[-locked]-<버전>-portable.exe. 자동 업데이트는 안 됨(주소를 무시), .ssproj 더블클릭 연결도 없음
// 순서: 타입 검사 → electron-vite build (창·프리로드 → out/) → electron-builder 로 설치 파일 (편집기 화면 app/studio 는 그대로 넣음)
// electron-builder 설정은 electron-builder.yml
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolveHospital } from './hospital-pack.mjs';
import { engineProblems } from './voice-engine.mjs';

const args = process.argv.slice(2);
let id;
try {
  id = resolveHospital(args.find((a) => !a.startsWith('--')));
} catch (err) {
  console.error(`✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}
const env = { ...process.env, HOSPITAL: id };
// --locked: 병원용 잠금 설치본 (편집기는 사진·영상·소리만, 11-09 본인 결정 — 스토리보드 6장). 병원은 끌 수 없음, 우리 설치본은 이 옵션 없이.
//   헷갈리지 않게 폴더·파일 이름에 -locked (release/<병원id>-locked/social-story-<병원id>-locked-<버전>-setup.exe)
const locked = args.includes('--locked');
const portable = args.includes('--portable');
const outDir = `release/${id}${locked ? '-locked' : ''}`;
// 음성 엔진 (electron-builder.yml SS_ENGINE_DIR): 배포용 잠금은 뺌 (11-10 본인 "엔진 빼고") — 병원은 글을 못 고쳐서 음성은 미리 만든 파일만 씀.
//   설치본이 약 400MB 작아지고 포터블이 켜질 때 덜 풂. 음성이 없는 문장은 아이 화면이 기기 음성으로 읽음 (편집기는 인터넷에서 엔진을 받지 않음, app-bridge.js 3)
env.SS_ENGINE_DIR = locked ? 'build/no-voice-engine' : 'voice-engine';
// 자동 업데이트 주소 (없으면 업데이트 꺼진 설치본). 포터블은 electron-updater 가 바꿔 끼우지 못하므로 주소가 있어도 끔
const urlArg = args.find((a) => a.startsWith('--update-url='));
const updateUrl = portable ? '' : urlArg ? urlArg.slice('--update-url='.length).trim() : existsSync('update-url.txt') ? readFileSync('update-url.txt', 'utf8').trim() : '';
const versionArg = args.find((a) => a.startsWith('--version='));
const extra =
  (updateUrl ? ` -c.publish.provider=generic -c.publish.url=${JSON.stringify(updateUrl)}` : '') +
  (versionArg ? ` -c.extraMetadata.version=${versionArg.slice('--version='.length)}` : '') +
  (locked ? ' -c.extraMetadata.editLock=true' : '');
console.log(`[build:app] 병원용 잠금: ${locked ? '켬 (사진·영상·소리·로고·보호자 설정만)' : '끔 (전부 편집)'}`);
console.log(`[build:app] 만들 것: ${portable ? '포터블 exe (설치 없음)' : '설치 파일 (nsis)'}`);
console.log(`[build:app] 자동 업데이트: ${updateUrl ? updateUrl : portable ? '꺼짐 (포터블)' : '꺼짐 (주소 없음)'}`);
console.log(`[build:app] AI 음성 엔진: ${locked ? '뺌 (배포용, 미리 만든 음성만)' : '넣음'}`);

// 0. 음성 엔진이 다 있는지 (설치본에 넣음, electron-builder.yml). 빠지면 병원에서야 음성이 안 만들어지는 걸 알게 되므로 여기서 멈춤
const engine = locked ? [] : engineProblems();
if (engine.length) {
  console.error(`✗ 음성 엔진 파일이 없거나 달라요 → 먼저 yarn fetch-engine\n  ${engine.join('\n  ')}`);
  process.exit(1);
}

// 1. 타입 검사
execSync('yarn typecheck', { stdio: 'inherit' });

// 2. 창·프리로드 빌드 → out/main · out/preload (기관 정보 hospital.json 은 새 프로젝트의 기본 틀로 resources/template 에)
execSync('yarn electron-vite build', { stdio: 'inherit', env });

// 3. 설치 파일 만들기
// 앞 버전 설치 파일은 지움 (버전마다 이름이 달라 하나에 약 500MB씩 쌓였음). 전달할 것은 전달 폴더 도구(tools-internal/release.mjs)가 따로 복사해 둠
if (existsSync(outDir)) {
  for (const f of readdirSync(outDir)) {
    if (f.startsWith(`social-story-${id}-`) && /-(setup\.exe(\.blockmap)?|portable\.exe)$/.test(f)) rmSync(`${outDir}/${f}`, { force: true, maxRetries: 10, retryDelay: 500 });
  }
}
// 가끔 처음 한 번 실패하고 바로 다시 하면 되는 일이 있었음 (2026-10-08, 원인 미확인 — 앞서 만든 release 파일을 백신 등이 잡고 있는 것으로 보임)
// → 실패하면 3초 뒤 한 번 더. 두 번째도 실패하면 멈춤 (위에 electron-builder 오류가 그대로 보임)
// --publish never: 업데이트 주소가 있어도 어디에 올리지는 않음 (올리는 건 사람이 <폴더>/update 를 서버에)
const base = `social-story-${id}${locked ? '-locked' : ''}-\${version}`;
const builder = portable
  ? `yarn electron-builder --win portable --publish never -c.directories.output=${outDir} -c.portable.artifactName=${base}-portable.\${ext}${extra}`
  : `yarn electron-builder --win --publish never -c.directories.output=${outDir} -c.nsis.artifactName=${base}-setup.\${ext}${extra}`;
try {
  execSync(builder, { stdio: 'inherit', env });
} catch {
  console.warn('\n[build:app] 설치 파일 만들기가 한 번 실패했어요. 3초 뒤 다시 해 볼게요 (위 오류 내용을 확인하세요).\n');
  // Windows timeout 명령은 입력 창이 없으면(전달 폴더 도구 안 등) 바로 실패해서 다시 해 보지도 못했음 → node 에서 3초 기다림
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
  execSync(builder, { stdio: 'inherit', env });
}

console.log(`\n완료: ${outDir} 폴더의 ${portable ? '포터블 exe' : '설치 파일'}(social-story-${id}${locked ? '-locked' : ''}-...-${portable ? 'portable' : 'setup'}.exe)`);
