// 콘텐츠 편집기(app/studio) 자동 점검 — yarn test:studio
//   서버 없이 편집기 파일을 Edge 로 바로 엶 (브라우저 모드 = 기획 기본 내용)
//   프로젝트 파일(.ssproj) 포맷은 tests-studio/ssproj.spec.ts, 실제 앱(Electron) 한 바퀴는 yarn studio-app-check
//   시험 결과 폴더는 test-results/studio (Playwright 가 돌 때마다 비움)
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests-studio',
  outputDir: 'test-results/studio',
  timeout: 120_000,
  workers: 2,
  reporter: [['list']],
  use: {
    channel: 'msedge',
    locale: 'ko-KR',
    viewport: { width: 1440, height: 1500 },
    trace: 'retain-on-failure',
  },
});
