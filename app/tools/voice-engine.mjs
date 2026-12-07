// 음성 엔진 = Supertone 의 공개 모델 Supertonic 3 + onnxruntime-web — 설치본에 넣는 파일 목록 (CLAUDE.md 1-b "진행 방향" 3)
// 받기: yarn fetch-engine (tools/fetch-engine.mjs) → app/voice-engine/ (git 에는 안 올림, 약 391MiB)
// 설치본: electron-builder.yml extraResources → 설치 폴더 resources/voice-engine. 기획 편집기가 인터넷 대신 여기서 읽음 (app/studio/app-bridge.js)
//
// 주소·크기는 기획 편집기(app/studio/index.html V32_FILES)와 같음.
// 폴더 모양은 기획 편집기의 "엔진 폴더 고르기"와 같음 → voice-engine/supertonic3 폴더를 USB 로 주면 브라우저에서도 쓸 수 있음
//   supertonic3/onnx/…  supertonic3/voice_styles/F1.json  supertonic3/ort/…  + 라이선스 4개
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const ENGINE_DIR = join(import.meta.dirname, '..', 'voice-engine');
export const HF_REPO = 'Supertone/supertonic-3';
export const HF_COMMIT = '3cadd1ee6394adea1bd021217a0e650ede09a323';
export const HF = `https://huggingface.co/${HF_REPO}/resolve/${HF_COMMIT}/`;
export const ORT_VERSION = '1.22.0';
export const ORT = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;

/** [받을 주소, voice-engine 안 저장 위치, 크기(바이트)] */
export const ENGINE_FILES = [
  [HF + 'onnx/duration_predictor.onnx', 'supertonic3/onnx/duration_predictor.onnx', 3700147],
  [HF + 'onnx/text_encoder.onnx', 'supertonic3/onnx/text_encoder.onnx', 36416150],
  [HF + 'onnx/vector_estimator.onnx', 'supertonic3/onnx/vector_estimator.onnx', 256534781],
  [HF + 'onnx/vocoder.onnx', 'supertonic3/onnx/vocoder.onnx', 101424195],
  [HF + 'onnx/tts.json', 'supertonic3/onnx/tts.json', 8253],
  [HF + 'onnx/unicode_indexer.json', 'supertonic3/onnx/unicode_indexer.json', 277676],
  [HF + 'voice_styles/F1.json', 'supertonic3/voice_styles/F1.json', 292046],
  [ORT + 'ort.wasm.min.js', 'supertonic3/ort/ort.wasm.min.js', 48327],
  [ORT + 'ort-wasm-simd-threaded.mjs', 'supertonic3/ort/ort-wasm-simd-threaded.mjs', 20856],
  [ORT + 'ort-wasm-simd-threaded.wasm', 'supertonic3/ort/ort-wasm-simd-threaded.wasm', 11210254],
];

/**
 * 라이선스 파일 — 설치본에 같이 넣음.
 * onnxruntime-web npm 패키지에는 라이선스 파일이 없어서 같은 버전의 GitHub 저장소에서 받음
 */
export const LICENSE_FILES = [
  [HF + 'LICENSE', 'supertonic3/LICENSE'],
  [HF + 'README.md', 'supertonic3/README.md'],
  [`https://raw.githubusercontent.com/microsoft/onnxruntime/v${ORT_VERSION}/LICENSE`, 'supertonic3/ort/LICENSE'],
  [`https://raw.githubusercontent.com/microsoft/onnxruntime/v${ORT_VERSION}/ThirdPartyNotices.txt`, 'supertonic3/ort/ThirdPartyNotices.txt'],
];

/** 빠졌거나 크기가 다른 파일 목록 (설치 파일을 만들기 전에 확인, tools/build-app.mjs). 다 있으면 빈 배열 */
export function engineProblems(dir = ENGINE_DIR) {
  const problems = [];
  for (const [, path, size] of ENGINE_FILES) {
    const file = join(dir, path);
    if (!existsSync(file)) problems.push(`없음: ${path}`);
    else if (statSync(file).size !== size) problems.push(`크기가 다름: ${path}`);
  }
  for (const [, path] of LICENSE_FILES) {
    if (!existsSync(join(dir, path))) problems.push(`없음: ${path}`);
  }
  return problems;
}
