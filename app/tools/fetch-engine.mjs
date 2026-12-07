// 음성 엔진 받기 — yarn fetch-engine → app/voice-engine/ (약 391MiB, PC 마다 한 번. git 에는 안 올림)
// 받을 파일 목록은 tools/voice-engine.mjs. 이미 받은 파일은 확인만 하고 건너뜀.
//
// 받은 파일이 맞는지 (콘텐츠 편집기는 크기만 봤음 → 여기서는 해시도 봄)
//   huggingface: 저장소 파일 목록 API 의 해시 (큰 파일 = sha256, 작은 파일 = git blob sha1)
//   jsdelivr: 패키지 파일 목록 API 의 sha256
//   GitHub 라이선스 2개: 해시 없음 (글 파일)
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { ENGINE_DIR, ENGINE_FILES, HF, HF_COMMIT, HF_REPO, LICENSE_FILES, ORT, ORT_VERSION } from './voice-engine.mjs';

const MB = (n) => `${(n / 1048576).toFixed(1)}MB`;

/** 주소 → 맞는 해시 { kind: 'sha256' | 'git-sha1', hex } */
async function expectedHashes() {
  const out = new Map();
  for (const dir of ['onnx', 'voice_styles', '']) {
    const url = `https://huggingface.co/api/models/${HF_REPO}/tree/${HF_COMMIT}${dir ? `/${dir}` : ''}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`huggingface 파일 목록을 못 받았어요 (${res.status})`);
    for (const e of await res.json()) {
      if (e.type !== 'file') continue;
      out.set(HF + e.path, e.lfs ? { kind: 'sha256', hex: e.lfs.oid } : { kind: 'git-sha1', hex: e.oid });
    }
  }
  const res = await fetch(`https://data.jsdelivr.com/v1/packages/npm/onnxruntime-web@${ORT_VERSION}?structure=flat`);
  if (!res.ok) throw new Error(`jsdelivr 파일 목록을 못 받았어요 (${res.status})`);
  for (const f of (await res.json()).files) {
    if (f.name.startsWith('/dist/')) out.set(ORT + f.name.slice('/dist/'.length), { kind: 'sha256', hex: Buffer.from(f.hash, 'base64').toString('hex') });
  }
  return out;
}

/** 파일 해시 (git-sha1 = git 이 파일을 담을 때 쓰는 값: "blob <크기>\0" + 내용) */
async function fileHash(file, kind) {
  if (kind === 'git-sha1') {
    const data = readFileSync(file);
    return createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function isGood(file, size, expect) {
  if (!existsSync(file)) return false;
  if (size !== undefined && statSync(file).size !== size) return false;
  return !expect || (await fileHash(file, expect.kind)) === expect.hex;
}

async function download(url, file, size) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.part`;
  const out = createWriteStream(part);
  let got = 0;
  let shown = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await once(out, 'drain');
    // 큰 파일은 10%마다 진행 표시
    if (size && size > 20 * 1048576 && got - shown >= size / 10) {
      shown = got;
      console.log(`    ${Math.round((got / size) * 100)}% (${MB(got)} / ${MB(size)})`);
    }
  }
  out.end();
  await once(out, 'finish');
  if (size !== undefined && got !== size) {
    rmSync(part, { force: true });
    throw new Error(`크기가 달라요: ${url} (${got} / ${size})`);
  }
  renameSync(part, file);
}

console.log(`음성 엔진 받기 → ${ENGINE_DIR}`);
const hashes = await expectedHashes();
const all = [...ENGINE_FILES, ...LICENSE_FILES.map(([url, path]) => [url, path, undefined])];
for (const [url, path, size] of all) {
  const file = join(ENGINE_DIR, path);
  const expect = hashes.get(url);
  if (url.startsWith(HF) || url.startsWith(ORT)) {
    if (!expect) throw new Error(`맞춰 볼 해시가 없어요: ${url}`);
  }
  if (await isGood(file, size, expect)) {
    console.log(`  있음  ${path}`);
    continue;
  }
  console.log(`  받는 중  ${path}${size ? ` (${MB(size)})` : ''}`);
  await download(url, file, size);
  if (expect && (await fileHash(file, expect.kind)) !== expect.hex) {
    rmSync(file, { force: true });
    throw new Error(`해시가 달라요 (받은 파일을 지웠어요): ${path}`);
  }
}
console.log('완료: 음성 엔진 파일이 다 있고 해시도 맞아요.');
