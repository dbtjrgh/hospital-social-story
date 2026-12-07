// 앱 창 = 편집기 (Electron 메인 프로세스, electron-vite 가 out/main/index.js 로 빌드)
// 편집기 화면은 기획 편집기(app/studio/index.html)를 띄움 → ./studio.ts (CLAUDE.md 1-b "진행 방향")
// 예전 React 편집기는 11-10 에 지움 (git 기록에 남음)
import { app, protocol } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeLog } from './log';
import { SSPROJ_EXT } from './ssproj';
import { focusStudio, readyToRestart, startStudio, STUDIO_SCHEME } from './studio';
import { setupUpdater } from './updater';

// 자동 점검(tools/studio-app-check.mjs)은 따로 만든 폴더를 씀 → 사용자 복구본·로그를 건드리지 않음. 설치한 앱에서는 안 씀
if (!app.isPackaged && process.env.SS_USER_DATA) app.setPath('userData', process.env.SS_USER_DATA);

// 기획 편집기 주소 (./studio.ts). 같은 주소에서 app-bridge.js·음성 엔진을 받음
protocol.registerSchemesAsPrivileged([{ scheme: STUDIO_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

// 로그 파일은 ./log.ts (%APPDATA%\hospital-social-story\logs)

/** 실행할 때 받은 인자 중 .ssproj 파일 (탐색기에서 더블클릭했을 때) */
function ssprojArg(argv: string[]): string | undefined {
  return argv.slice(1).find((a) => a.toLowerCase().endsWith(SSPROJ_EXT) && existsSync(a));
}

// 앱은 하나만: 이미 켜져 있으면 그 창에서 파일을 엶 (복구본 폴더를 같이 쓰므로 둘이 동시에 돌면 안 됨)
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => focusStudio(ssprojArg(argv)));

  void app.whenReady().then(async () => {
    writeLog('info', `앱 시작 (버전 ${app.getVersion()})`);
    await startStudio({ file: ssprojArg(process.argv), icon: join(import.meta.dirname, '../../resources/icon.png') });
    setupUpdater(readyToRestart); // 자동 업데이트 (업데이트 주소로 빌드한 설치본에서만 켜짐)
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
