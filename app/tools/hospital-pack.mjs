// 병원 팩: hospitals/<id>/hospital.json = 기관 정보 (병원명 · 하단 정보 = 저작권·대표 연락처)
//   yarn build:app <id> · yarn hospital-zip <id> 가 그 병원 팩을 설치본 resources/template 에 넣음 (electron-builder.yml)
//   편집기는 새 프로젝트를 열 때 이 값으로 병원명·탭 제목·하단 정보를 채움 (src/main/studio.ts, 과업지시서 E03)
//   11-10 예전 React 편집기를 지우며 원고(exams/)·사진(media/)은 뺌 — 지금 기본 내용은 app/studio/index.html 안에 있음
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 앱 폴더 (app/ = 코드·설정·node_modules 가 다 여기) */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** 프로젝트 맨 위 (app/ 의 부모): 병원 팩 hospitals/ 가 여기 */
export const PROJECT_ROOT = dirname(ROOT);
export const HOSPITALS_DIR = join(PROJECT_ROOT, 'hospitals');
export const DEFAULT_HOSPITAL = 'SampleHospital';

/** hospitals/ 아래 병원 id 목록 (_template 같은 밑줄·점 폴더 제외) */
export function listHospitals() {
  if (!existsSync(HOSPITALS_DIR)) return [];
  return readdirSync(HOSPITALS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort();
}

export function hospitalDir(id) {
  return join(HOSPITALS_DIR, id);
}

/** 쓸 병원 id. 인자 > 환경 변수 HOSPITAL > 기본값. 없는 병원이면 알아보기 쉬운 오류 */
export function resolveHospital(id = process.env.HOSPITAL || DEFAULT_HOSPITAL) {
  if (!existsSync(join(hospitalDir(id), 'hospital.json'))) {
    throw new Error(`병원 팩이 없어요: hospitals/${id}/hospital.json (있는 병원: ${listHospitals().join(', ') || '없음'})`);
  }
  return id;
}
