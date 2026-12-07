// 새 병원 팩 만들기: hospitals/<병원id>/hospital.json (기관 정보: 병원명 · 하단 정보)
//   yarn new-hospital <병원id> "<병원 이름>" [--from SampleHospital]
// 만든 뒤 hospital.json 의 하단 정보(footnote, 대표 연락처)를 병원에서 받아 고치고 → yarn hospital-zip <병원id>
// 사진·영상·소리는 병원이 편집기에서 바꿈 (11-10 예전 React 편집기를 지우며 원고·사진 복사는 뺌)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_HOSPITAL, hospitalDir, resolveHospital } from './hospital-pack.mjs';

const args = process.argv.slice(2);
const fromAt = args.indexOf('--from');
const from = fromAt >= 0 ? args.splice(fromAt, 2)[1] : DEFAULT_HOSPITAL;
const [id, name] = args;

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!id || !name) fail('사용법: yarn new-hospital <병원id> "<병원 이름>" [--from SampleHospital]');
// 폴더 이름은 영어로 (CLAUDE.md 0장). 파일 이름·저장 키에도 들어감. 대문자도 됨 (SampleHospital, 2026-10-07)
if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(id)) fail(`병원 id는 영어·숫자·- 만 써 주세요: ${id}`);
const dir = hospitalDir(id);
if (existsSync(dir)) fail(`이미 있어요: hospitals/${id}/`);
try {
  resolveHospital(from);
} catch (err) {
  fail(err.message);
}

const config = JSON.parse(readFileSync(join(hospitalDir(from), 'hospital.json'), 'utf8'));
mkdirSync(dir, { recursive: true });
// 하단 정보(footnote)는 복사한 병원 것이 아니라 새 병원 이름으로 (대표 연락처는 병원에서 받아 고침)
writeFileSync(join(dir, 'hospital.json'), `${JSON.stringify({ ...config, id, name, footnote: `© ${name} · 병원 방문 지원 콘텐츠` }, null, 2)}\n`);

console.log(`✓ hospitals/${id}/hospital.json 만듦`);
console.log(`  다음: hospital.json 의 하단 정보(footnote, 대표 연락처) 확인 → yarn hospital-zip ${id}`);
