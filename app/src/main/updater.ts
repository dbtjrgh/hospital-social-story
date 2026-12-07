// 자동 업데이트 — 편집기를 켜면 업데이트 서버에 새 버전이 있는지 보고, 있으면 물어보고 받고, 끌 때(또는 바로) 설치
//
// 켜지는 조건: 설치한 앱(app.isPackaged)이고 resources/app-update.yml 이 있을 때.
//   app-update.yml 은 빌드할 때 업데이트 주소를 주면 electron-builder 가 만듦 (yarn build:app <id> --hospital --update-url=<주소>,
//   또는 app/update-url.txt). 주소 없이 빌드했거나 설치하지 않고 띄우면(yarn app) 꺼져 있음 → 메뉴 "업데이트 확인"이 이유를 알려 줌
// 서버: yarn release 가 만든 <폴더>/update 의 파일 3개(latest.yml · 설치 파일 · .blockmap)를 그 주소에 그대로 올림.
//   받을 때는 바뀐 부분만 받음 (.blockmap, 설치 파일 전체 약 475MB 를 매번 받지 않음)
// 병원 PC 에 인터넷이 없거나(망분리) 서버가 안 닿으면: 켤 때 확인은 조용히 넘어가고 로그만 남김
// [지금 다시 켜기]: 저장 안 한 내용이 있으면 먼저 묻고(studio.ts readyToRestart), 계속할 때만 설치 프로그램을 띄움.
//   (설치 프로그램은 앱이 꺼지기 전에 돌기 시작해서, 끄는 길에서 취소해도 편집기를 끔 → 먼저 물어야 함)
//   [나중에]·취소 → 다음에 끌 때 설치됨 (autoInstallOnAppQuit: 끄는 길에서 저장 확인을 지난 뒤에 설치)
// 한계: 업데이트되는 건 편집기뿐. 병원이 이미 서버에 올린 아이 화면 웹은 새 편집기로 다시 내보내 다시 올려야 함
import { app, BrowserWindow, dialog } from 'electron';
import electronUpdater from 'electron-updater';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { writeLog } from './log';

// electron-updater 는 CommonJS → 기본 내보내기에서 꺼냄 (이 앱의 창 코드는 ESM)
const { autoUpdater } = electronUpdater;

const APP_NAME = '병원 검사 연습 편집기';
/** 켠 뒤 이만큼 있다가 확인 (켜자마자 묻는 창이 뜨지 않게) */
const FIRST_CHECK_MS = 10_000;

let checking = false;
/** 새 버전을 다 받아 둠 (끌 때 설치됨) */
let downloaded = '';
/** 지금 다시 켜도 되나 (저장 안 한 내용 확인). setupUpdater 가 받음 */
let canRestart: () => Promise<boolean> = async () => true;

/** 시험용: 설치하지 않은 앱(yarn app 처럼 공식 Electron 으로 띄움)에서 업데이트 길을 확인할 때 app-update.yml 자리를 줌.
 *  서명 없는 설치본 exe 는 스마트 앱 컨트롤이 켜진 PC 에서 막혀서, 그런 PC 에서는 이 길로 시험함 (CLAUDE.md 6장) */
const TEST_CONFIG = process.env.SS_UPDATE_CONFIG ?? '';

/** 자동 업데이트가 켜져 있는지 */
export function updaterOn(): boolean {
  if (TEST_CONFIG) return existsSync(TEST_CONFIG);
  return app.isPackaged && existsSync(join(process.resourcesPath, 'app-update.yml'));
}

/** "1.2.10" > "1.2.9" 처럼 숫자로 비교 (앞이 크면 양수) */
function compareVersion(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

function window(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
}

async function tell(message: string, detail = ''): Promise<void> {
  const win = window();
  const options = { type: 'info' as const, title: APP_NAME, message, detail, buttons: ['확인'], noLink: true };
  if (win) await dialog.showMessageBox(win, options);
  else await dialog.showMessageBox(options);
}

async function ask(message: string, detail: string, buttons: string[]): Promise<number> {
  const win = window();
  const options = { type: 'question' as const, title: APP_NAME, message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true };
  const result = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return result.response;
}

/** 다 받은 뒤: 지금 다시 켜서 설치할지 */
async function askRestart(): Promise<void> {
  const choice = await ask(
    `새 버전 ${downloaded}을(를) 다 받았어요.`,
    '지금 다시 켜면 새 버전이 돼요. [나중에]를 누르면 편집기를 끌 때 설치돼요.\n저장하지 않은 내용이 있으면 끄기 전에 물어봐요.',
    ['지금 다시 켜기', '나중에'],
  );
  if (choice !== 0) return;
  if (!(await canRestart())) {
    writeLog('info', `[업데이트] 저장 안 한 내용이 있어 다시 켜기 취소 (${downloaded}은 끌 때 설치)`);
    return;
  }
  writeLog('info', `[업데이트] 지금 다시 켜서 ${downloaded} 설치`);
  // 조용히 설치하고 다시 켬
  autoUpdater.quitAndInstall(true, true);
}

/** 새 버전 확인. manual = 메뉴로 누름 (모든 결과를 창으로 알림). 켤 때 확인은 새 버전이 있을 때만 물어봄 */
export async function checkForUpdates(manual: boolean): Promise<void> {
  if (!updaterOn()) {
    if (manual) {
      await tell(
        '자동 업데이트가 꺼져 있어요.',
        app.isPackaged ? '업데이트 서버 주소 없이 만든 설치본이에요. 새 버전은 설치 파일로 받아 주세요.' : '설치하지 않고 띄운 편집기예요 (개발용).',
      );
    }
    return;
  }
  if (downloaded) {
    await askRestart();
    return;
  }
  if (checking) return;
  checking = true;
  try {
    const result = await autoUpdater.checkForUpdates();
    const next = result?.updateInfo?.version ?? '';
    const now = app.getVersion();
    if (!next || compareVersion(next, now) <= 0) {
      writeLog('info', `[업데이트] 최신 (지금 ${now}, 서버 ${next || '없음'})`);
      if (manual) await tell(`지금이 최신 버전이에요 (${now}).`);
      return;
    }
    writeLog('info', `[업데이트] 새 버전 ${next} 있음 (지금 ${now})`);
    const choice = await ask(
      `새 버전 ${next}이(가) 있어요. 받을까요?`,
      `지금 버전 ${now}. 받는 동안에도 편집할 수 있어요.\n바뀐 부분만 받아요. 다 받으면 다시 물어봐요.`,
      ['받기', '나중에'],
    );
    if (choice !== 0) return;
    await autoUpdater.downloadUpdate();
    downloaded = next;
    window()?.setProgressBar(-1);
    writeLog('info', `[업데이트] ${next} 받음`);
    await askRestart();
  } catch (err) {
    // 망분리·서버 꺼짐 등: 켤 때는 조용히, 메뉴로 눌렀을 때만 알림
    window()?.setProgressBar(-1);
    writeLog('warn', `[업데이트] 확인·받기 실패: ${err instanceof Error ? err.message : String(err)}`);
    if (manual) await tell('업데이트 서버에 닿지 않아요.', `인터넷 연결을 확인해 주세요. 새 버전은 설치 파일로도 받을 수 있어요.\n\n${err instanceof Error ? err.message : String(err)}`);
  } finally {
    checking = false;
  }
}

/** 앱 시작 때 한 번 (src/main/index.ts). beforeRestart = [지금 다시 켜기] 전에 저장 안 한 내용 확인 */
export function setupUpdater(beforeRestart?: () => Promise<boolean>): void {
  if (beforeRestart) canRestart = beforeRestart;
  if (!updaterOn()) {
    writeLog('info', `[업데이트] 꺼짐 (${app.isPackaged ? '업데이트 주소 없이 빌드한 설치본' : '설치하지 않고 띄움'})`);
    return;
  }
  if (TEST_CONFIG) {
    autoUpdater.forceDevUpdateConfig = true;
    autoUpdater.updateConfigPath = TEST_CONFIG;
  }
  autoUpdater.disableWebInstaller = true; // 설치 파일을 통째로 받는 방식만 씀 (웹 설치 방식은 안 씀)
  autoUpdater.autoDownload = false; // 묻고 받음
  autoUpdater.autoInstallOnAppQuit = true; // 다 받았으면 끌 때 설치
  autoUpdater.logger = {
    info: (m: unknown) => writeLog('info', `[업데이트] ${String(m)}`),
    warn: (m: unknown) => writeLog('warn', `[업데이트] ${String(m)}`),
    error: (m: unknown) => writeLog('error', `[업데이트] ${String(m)}`),
    debug: () => undefined,
  };
  // 받는 동안 작업 표시줄 아이콘에 진행 막대
  autoUpdater.on('download-progress', (p) => window()?.setProgressBar(p.percent / 100));
  setTimeout(() => void checkForUpdates(false), FIRST_CHECK_MS);
}
