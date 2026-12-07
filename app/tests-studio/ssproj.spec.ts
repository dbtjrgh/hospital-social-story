// 프로젝트 파일(.ssproj) 자체 포맷 점검 — src/main/ssproj.ts (편집기 [검사 저장]·[저장하기]·열기가 씀, src/main/studio.ts)
// Electron·브라우저 없이 Node 만으로 돎. 11-10 예전 React 시험(tests/ssproj.spec.ts)에서 포맷 시험만 옮겨 옴
//   안 = workspace.json (화면이 준 내용 그대로) + manifest.json — 편집기가 쓰는 모양 그대로 만들어 시험
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { readSsproj, SsprojError, writeSsproj } from '../src/main/ssproj';

let tmp = '';
test.beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ssproj-test-'));
});
test.afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = '';
});

/** 편집기가 저장하는 모양: workspace.json (문장·사진 data URL 이 든 큰 JSON) + manifest.json */
function sampleFolder(): string {
  const dir = join(tmp, 'src');
  mkdirSync(dir, { recursive: true });
  const photo = randomBytes(50_000).toString('base64');
  writeFileSync(join(dir, 'workspace.json'), JSON.stringify({ format: 'test', site: { name: '비밀 문장 병원' }, assets: { a1: { data: `data:image/jpeg;base64,${photo}` } } }));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ app: 'test', savedAt: '2026-11-10T00:00:00Z' }));
  return dir;
}

async function readError(file: string): Promise<SsprojError> {
  try {
    await readSsproj(file, join(tmp, `out-${Math.random()}`));
  } catch (err) {
    expect(err).toBeInstanceOf(SsprojError);
    return err as SsprojError;
  }
  throw new Error('열리면 안 되는데 열렸어요');
}

test('.ssproj: 저장한 그대로 다시 풀림 (내용 바이트 같음)', async () => {
  const src = sampleFolder();
  const file = join(tmp, 'a.ssproj');
  await writeSsproj(src, file);
  const out = join(tmp, 'out');
  await readSsproj(file, out);
  for (const p of ['workspace.json', 'manifest.json']) {
    expect(readFileSync(join(out, p)).equals(readFileSync(join(src, p))), p).toBe(true);
  }
});

test('.ssproj: zip 이 아니고, 안의 글자가 그대로 보이지 않음 (일반 압축 프로그램으로 안 열림)', async () => {
  const src = sampleFolder();
  const file = join(tmp, 'a.ssproj');
  await writeSsproj(src, file);
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 4).toString('ascii')).toBe('SSPJ');
  expect(bytes.includes(Buffer.from('PK\x03\x04', 'binary'))).toBe(false); // zip 표식 없음
  expect(bytes.includes(Buffer.from('비밀 문장 병원'))).toBe(false); // 암호화
  expect(bytes.includes(Buffer.from('workspace.json'))).toBe(false); // 파일 목록도 암호화
});

test('.ssproj: 한 바이트만 고쳐도 "망가졌어요", 다른 파일은 "프로젝트 파일이 아니에요"', async () => {
  const src = sampleFolder();
  const file = join(tmp, 'a.ssproj');
  await writeSsproj(src, file);
  const bytes = readFileSync(file);
  bytes[200] ^= 0xff; // 첫 파일 내용 한가운데
  writeFileSync(file, bytes);
  expect((await readError(file)).kind).toBe('damaged');

  const zip = join(tmp, 'b.ssproj');
  writeFileSync(zip, Buffer.concat([Buffer.from('PK\x03\x04', 'binary'), randomBytes(100)]));
  expect((await readError(zip)).kind).toBe('not-ssproj');
});

test('.ssproj: 다시 저장하면 직전 파일을 .bak 으로 남기고, 임시 파일은 안 남음', async () => {
  const src = sampleFolder();
  const file = join(tmp, 'a.ssproj');
  await writeSsproj(src, file);
  const first = readFileSync(file);
  writeFileSync(join(src, 'manifest.json'), JSON.stringify({ app: 'test', savedAt: '2026-11-10T01:00:00Z' }));
  await writeSsproj(src, file);
  expect(readFileSync(`${file}.bak`).equals(first)).toBe(true);
  expect(existsSync(`${file}.tmp`)).toBe(false);
});
