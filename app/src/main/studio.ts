// 기획 편집기 창 (A안 ①, CLAUDE.md 1-b "진행 방향") — 기획에서 받은 편집기(app/studio/index.html)를 앱 창에 띄움
//
// 주소: studio://app/index.html = app/studio 폴더 (설치한 앱은 app.asar 안 studio/)
// 저장: 화면의 [검사 저장]·[저장하기] → window.ssStudio.saveWorkspace(json) (src/preload) → 여기서 .ssproj 에 씀.
//   새 프로젝트면 처음 저장할 때 저장 위치를 물음. 브라우저 저장(IndexedDB)은 안 씀 → .ssproj 가 정본.
//   .ssproj 안 = workspace.json (화면이 준 내용 그대로) + manifest.json. 암호화·직전본 .bak 은 ssproj.ts
// 열기: .ssproj 를 풀어 workspace.json 을 index.html 에 <script id="initial-workspace"> 로 넣어 줌 (편집 원본 HTML 을 열 때와 같은 길)
// 다른 이름으로 저장 (메뉴): 지금 화면 내용 전체를 새 파일에 → 전부 저장한 것으로
// 복구본: 고친 것이 남아 있으면 2분마다 userData/recovery/ 에 따로 씀 (프로젝트 파일은 안 건드림). 꺼졌다 켜면 열지 물어봄
// 내보내기: 화면이 내려받기를 하면 (사용자용 HTML·서버 배포용 ZIP) 저장 창을 띄움
// 음성 엔진: studio://app/voice-engine/… 로 설치본에 든 파일을 줌 (app/studio/app-bridge.js 3, 목록은 tools/voice-engine.mjs)
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell, type MenuItemConstructorOptions } from 'electron';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { logFolder, writeLog } from './log';
import { readSsproj, SsprojError, withSsprojExt, writeSsproj } from './ssproj';
import { checkForUpdates } from './updater';

export const STUDIO_SCHEME = 'studio';
const STUDIO_URL = `${STUDIO_SCHEME}://app/index.html`;

/** 병원용 잠금 설치본인가 (yarn build:app --locked → 설치본 package.json 의 editLock, 11-09 스토리보드 6장 "병원은 사진·영상·소리만").
 *  묶어 넣은(import) package.json 은 빌드 때 덧붙인 extraMetadata 를 못 보므로, 실행할 때 앱 폴더의 package.json 을 읽음 */
let editLockCache: boolean | null = null;
function editLocked(): boolean {
  if (editLockCache === null) {
    try {
      editLockCache = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).editLock === true;
    } catch {
      editLockCache = false;
    }
  }
  return editLockCache;
}
const STUDIO_DIR = join(import.meta.dirname, '..', '..', 'studio');
/** 기관 정보 (과업지시서 E03, 11-10 정함): 병원명·하단 정보(저작권·대표 연락처)는 우리가 병원별 설치본에 넣고 병원은 못 고침, 로고는 병원이 넣음.
 *  병원 팩의 hospital.json 을 읽어 화면에 window.__hvHospital 로 넘김 → 새 프로젝트를 열 때만 화면이 채움 (index.html ourHospitalInfo).
 *  설치한 앱 = resources/template (yarn build:app <병원id> 가 그 병원 팩을 넣음, electron-builder.yml), 개발 때 = hospitals/<HOSPITAL 또는 SampleHospital> */
const TEMPLATE_DIR = app.isPackaged
  ? join(process.resourcesPath, 'template')
  : join(import.meta.dirname, '..', '..', '..', 'hospitals', process.env.HOSPITAL || 'SampleHospital');
let hospitalTag: string | null = null;
function hospitalInfoTag(): string {
  if (hospitalTag === null) {
    try {
      const h = JSON.parse(readFileSync(join(TEMPLATE_DIR, 'hospital.json'), 'utf8')) as { id?: unknown; name?: unknown; footnote?: unknown };
      const info = {
        id: typeof h.id === 'string' ? h.id : '',
        name: typeof h.name === 'string' ? h.name.trim() : '',
        footnote: typeof h.footnote === 'string' ? h.footnote.trim() : '',
      };
      hospitalTag = info.name ? `<script>window.__hvHospital=${JSON.stringify(info).replace(/</g, '\\u003c')};</script>` : '';
    } catch (err) {
      // 없거나 못 읽으면 기획 기본 내용(예시병원) 그대로
      writeLog('warning', `기관 정보(hospital.json)를 읽지 못함: ${err instanceof Error ? err.message : err}`);
      hospitalTag = '';
    }
  }
  return hospitalTag;
}
/** 음성 엔진 (yarn fetch-engine → app/voice-engine, 설치한 앱은 resources/voice-engine) → studio://app/voice-engine/… */
const ENGINE_DIR = app.isPackaged ? join(process.resourcesPath, 'voice-engine') : join(import.meta.dirname, '..', '..', 'voice-engine');
const APP_NAME = '병원 검사 연습 편집기';
const RECOVERY_MS = 2 * 60 * 1000;

let win: BrowserWindow | null = null;
/** 지금 열린 .ssproj (새 프로젝트·복구본이면 null) */
let filePath: string | null = null;
/** 창에 넣어 줄 내용 = 마지막으로 열거나 저장한 workspace.json. null 이면 기획 기본 내용 */
let workspaceJson: string | null = null;
/** 복구본을 열고 아직 파일로 저장 안 함 */
let fromRecovery = false;
/** 화면의 [불러오기]로 마지막에 읽은 .ssproj ("전체 교체"를 고르면 열린 파일이 됨) */
let lastRead: string | null = null;
/** 이미 물어보고 창을 다시 띄우거나 닫는 중 → 화면의 "나가기 전 확인"을 건너뜀 */
let leaving = false;
/** 열기·새 프로젝트로 바꿀 때마다 1씩 늘림 → 바꾸기 전 화면이 보낸 저장이 새 프로젝트에 들어가지 않게 */
let loadSeq = 0;
/** 화면 프로세스가 죽었거나, 켤 때 복구본을 열지 못함 → 이번 실행에서는 복구본을 지우지 않음 (다음에 켤 때 다시 물어봄) */
let keepRecovery = false;
/** 창이 뜨기 전에 난 오류 [제목, 내용] (창이 뜬 뒤 보여 줌) */
const startErrors: Array<[string, string]> = [];

// 파일 쓰기는 한 번에 하나씩 (같은 파일을 두 저장이 같이 쓰면 .tmp 가 섞여 깨짐 — 음성 중간 저장 + 다른 이름으로 저장 등)
let writing: Promise<unknown> = Promise.resolve();
function queueWrite(json: string, target: string): Promise<void> {
  const run = writing.then(
    () => writeWorkspace(json, target),
    () => writeWorkspace(json, target),
  );
  writing = run.catch(() => undefined);
  return run;
}

function recoveryDir(): string {
  return join(app.getPath('userData'), 'recovery');
}

function showError(title: string, err: unknown): void {
  const detail = err instanceof Error ? err.message : String(err);
  writeLog('error', `${title}: ${detail}`);
  if (win) void dialog.showMessageBox(win, { type: 'warning', title: APP_NAME, message: title, detail });
  else startErrors.push([title, detail]);
}

function updateTitle(): void {
  const name = filePath ? basename(filePath, extname(filePath)) : fromRecovery ? '복구본' : '새 프로젝트';
  win?.setTitle(`${name} - ${APP_NAME}`);
}

// ---- .ssproj 쓰기·읽기 ----
async function writeWorkspace(json: string, target: string): Promise<void> {
  const dir = await mkdtemp(join(app.getPath('temp'), 'studio-save-'));
  try {
    await writeFile(join(dir, 'workspace.json'), json, 'utf8');
    const manifest = { kind: 'studio', format: 'hospital-story-editor', appVersion: app.getVersion(), savedAt: new Date().toISOString() };
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    await writeSsproj(dir, target);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function readWorkspace(file: string): Promise<string> {
  const dir = await mkdtemp(join(app.getPath('temp'), 'studio-open-'));
  try {
    await readSsproj(file, dir);
    if (!existsSync(join(dir, 'workspace.json'))) {
      if (existsSync(join(dir, 'hospital.json'))) {
        throw new SsprojError('not-ssproj', '예전 편집기(1차본)에서 만든 프로젝트예요. 지금 편집기에서는 아직 열 수 없어요');
      }
      throw new SsprojError('damaged', '프로젝트 내용(workspace.json)이 없어요');
    }
    const json = await readFile(join(dir, 'workspace.json'), 'utf8');
    let data: { format?: unknown; contents?: unknown } | null = null;
    try {
      data = JSON.parse(json);
    } catch {
      // 아래에서 같이 알림
    }
    if (!data || !Array.isArray(data.contents)) throw new SsprojError('damaged', '프로젝트 내용을 읽지 못했어요');
    // 화면이 저장할 때 넣는 형식 이름 (index.html FORMAT). 그 밖의 버전 확인은 화면이 함 → 못 읽으면 studio:load-failed
    if (data.format !== 'hospital-story-editor') throw new SsprojError('not-ssproj', '이 편집기의 프로젝트가 아니에요');
    return json;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function askSavePath(title: string): Promise<string | null> {
  if (!win) return null;
  const res = await dialog.showSaveDialog(win, {
    title,
    defaultPath: filePath ?? join(app.getPath('documents'), '새 프로젝트.ssproj'),
    filters: [{ name: '병원 검사 연습 프로젝트', extensions: ['ssproj'] }],
  });
  return res.canceled || !res.filePath ? null : withSsprojExt(res.filePath);
}

// ---- 화면에 묻기 (app/studio/app-bridge.js 의 함수) ----
/** 저장 안 한 것이 있나. 화면이 죽었거나 3초 안에 답을 안 하면 null (모름 → 있다고 보고 다룸) */
async function pageDirty(): Promise<boolean | null> {
  if (!win) return false;
  try {
    const answer = await Promise.race([
      win.webContents.executeJavaScript('window.appIsDirty ? window.appIsDirty() : false', true),
      new Promise((done) => setTimeout(() => done(null), 3000)),
    ]);
    return typeof answer === 'boolean' ? answer : null;
  } catch {
    return null;
  }
}

/** 저장 안 한 것이 있으면 (또는 알 수 없으면) 물어봄. 계속해도 되면 true */
async function confirmLeave(what: string): Promise<boolean> {
  if (!win) return true;
  if (!fromRecovery && (await pageDirty()) === false) return true;
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    title: APP_NAME,
    message: '저장하지 않은 내용이 있어요.',
    detail: `${what} [검사 저장]·[저장하기]를 누르지 않은 내용은 사라져요.`,
    buttons: ['저장 안 하고 계속', '취소'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}

/** 업데이트로 지금 다시 켜기 전 (src/main/updater.ts): 저장 안 한 것이 있으면 먼저 물어봄. 계속해도 되면 true.
 *  설치 프로그램은 끄기 전에 이미 돌기 시작해서, 끄는 길(will-prevent-unload)에서 취소해도 편집기가 꺼짐 → 그 전에 물어야 함 */
export async function readyToRestart(): Promise<boolean> {
  if (!(await confirmLeave('지금 다시 켜면'))) return false;
  leaving = true; // 끄는 길에서 또 묻지 않게
  fromRecovery = false;
  return true;
}

/** 이 내용으로 창을 다시 띄움 (열기·새 프로젝트·복구본). 바꾸기 전 화면의 저장이 끝나기를 기다렸다가 바꿈 */
async function showWorkspace(json: string | null, path: string | null, recovered = false): Promise<void> {
  loadSeq++;
  leaving = true;
  try {
    await writing;
    workspaceJson = json;
    filePath = path;
    fromRecovery = recovered;
    updateTitle();
    if (win) await win.loadURL(STUDIO_URL);
  } catch {
    // 띄우다 멈춘 것은 render-process-gone·로그로 봄
  } finally {
    leaving = false;
  }
}

// ---- 파일 메뉴 ----
async function newProject(): Promise<void> {
  if (!(await confirmLeave('새 프로젝트를 열면'))) return;
  await showWorkspace(null, null);
}

async function openProject(file?: string): Promise<void> {
  if (!win || !(await confirmLeave('다른 프로젝트를 열면'))) return;
  let target = file;
  if (!target) {
    const res = await dialog.showOpenDialog(win, {
      title: '프로젝트 열기',
      defaultPath: filePath ? dirname(filePath) : app.getPath('documents'),
      properties: ['openFile'],
      filters: [{ name: '병원 검사 연습 프로젝트', extensions: ['ssproj'] }],
    });
    if (res.canceled || !res.filePaths[0]) return;
    target = res.filePaths[0];
  }
  try {
    const json = await readWorkspace(target);
    await showWorkspace(json, target);
    writeLog('info', `기획 편집기 열기: ${target}`);
  } catch (err) {
    showError('프로젝트를 열지 못했어요', err);
  }
}

/** 지금 화면 내용 전체를 새 파일에 (저장 안 한 검사까지) → 그때 내용까지 저장한 것으로 */
async function saveAs(): Promise<void> {
  if (!win || leaving) return;
  const target = await askSavePath('다른 이름으로 저장');
  if (!target) return;
  const seq = loadSeq;
  try {
    const json = await win.webContents.executeJavaScript('window.appWorkspaceJson(true)', true);
    if (typeof json !== 'string') throw new Error('화면에서 내용을 받지 못했어요');
    await queueWrite(json, target);
    if (seq !== loadSeq) return; // 쓰는 동안 다른 프로젝트로 바뀜 → 새 파일은 남지만 지금 창과는 상관없음
    filePath = target;
    workspaceJson = json;
    fromRecovery = false;
    updateTitle();
    await win.webContents.executeJavaScript('window.appMarkSaved()', true);
    writeLog('info', `기획 편집기 다른 이름으로 저장: ${target}`);
  } catch (err) {
    showError('저장하지 못했어요', err);
  }
}

// ---- 복구본 ----
let recoverySaving = false;

async function saveRecovery(force = false): Promise<void> {
  if (!win || recoverySaving || (leaving && !force)) return;
  recoverySaving = true;
  try {
    const dirty = await pageDirty();
    // 모름(화면이 죽었거나 답이 없음) → 있는 복구본을 그대로 둠
    if (dirty === null) return;
    if (!dirty) {
      // 고친 것이 없으면 복구본도 필요 없음 (복구본을 열고 아직 저장 안 했거나, 남겨 둘 이유가 있으면 둠)
      if (!fromRecovery && !keepRecovery) rmSync(recoveryDir(), { recursive: true, force: true });
      return;
    }
    const json = await win.webContents.executeJavaScript('window.appWorkspaceJson ? window.appWorkspaceJson() : null', true);
    if (typeof json !== 'string') return;
    mkdirSync(recoveryDir(), { recursive: true });
    await queueWrite(json, join(recoveryDir(), 'recovery.ssproj'));
    await writeFile(join(recoveryDir(), 'recovery.json'), JSON.stringify({ filePath, savedAt: new Date().toISOString() }, null, 2), 'utf8');
  } catch (err) {
    writeLog('error', `복구본 저장 실패: ${err instanceof Error ? err.message : err}`);
  } finally {
    recoverySaving = false;
  }
}

// ---- 닫을 때 저장 안 한 것이 있으면 (will-prevent-unload) ----
/** [저장하고 닫기] 누른 뒤 저장·AI 음성을 만드는 중 (그동안 닫기를 또 누르면 그냥 기다림) */
let savingToClose = false;

/** 고친 것 전부 저장 → AI 음성까지 다 만들면 닫음. 못 저장했거나 저장할 곳을 고르지 않으면 창은 그대로 (화면에 알림) */
async function saveAndClose(): Promise<void> {
  if (!win) return;
  savingToClose = true;
  try {
    const ok = await win.webContents.executeJavaScript('window.appSaveAllForClose ? window.appSaveAllForClose() : false', true);
    if (ok !== true) return;
  } catch (err) {
    showError('저장하지 못했어요', err);
    return;
  } finally {
    savingToClose = false;
  }
  leaving = true;
  win?.close();
}

/** [저장 안 하고 닫기]: 잘못 눌렀을 때를 위해 지금 내용을 복구본으로 남김 → 다음에 켤 때 "복구본 열까요?" */
async function closeWithoutSaving(): Promise<void> {
  await saveRecovery(true);
  await writing;
  keepRecovery = existsSync(join(recoveryDir(), 'recovery.ssproj'));
  leaving = true;
  win?.close();
}

/** 복구본이 있으면 물어봄 (켤 때, 화면이 죽었을 때). 복구본 내용 / 없거나 버리면 null */
async function askRecovery(message: string): Promise<string | null> {
  const file = join(recoveryDir(), 'recovery.ssproj');
  if (!existsSync(file)) return null;
  let info: { filePath?: string | null; savedAt?: string } = {};
  try {
    info = JSON.parse(await readFile(join(recoveryDir(), 'recovery.json'), 'utf8'));
  } catch {
    // 시각·파일 이름 없이 물어봄
  }
  const when = info.savedAt ? new Date(info.savedAt).toLocaleString('ko-KR') : '';
  const from = info.filePath ? basename(info.filePath) : '새 프로젝트';
  const options = {
    type: 'question' as const,
    title: APP_NAME,
    message,
    detail: `${from}${when ? ` · ${when}` : ''}\n복구본은 아직 프로젝트 파일에 없는 내용이에요. 열면 파일 → 다른 이름으로 저장으로 보관해 주세요.`,
    buttons: ['복구본 열기', '버리기'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  if (response !== 0) {
    rmSync(recoveryDir(), { recursive: true, force: true });
    keepRecovery = false;
    writeLog('info', '복구본 버림');
    return null;
  }
  try {
    const json = await readWorkspace(file);
    writeLog('info', `복구본 열기 (${from} ${info.savedAt ?? ''})`);
    return json;
  } catch (err) {
    // 못 열었으면 지우지 않고 남겨 둠 (다음에 켤 때 다시 물어봄)
    keepRecovery = true;
    showError('복구본을 열지 못했어요', err);
    return null;
  }
}

/** 화면 프로세스가 죽음 → 복구본은 지우지 않고, 복구본(있으면)이나 마지막 저장본으로 다시 띄움 */
async function afterCrash(reason: string): Promise<void> {
  keepRecovery = true;
  writeLog('error', `기획 편집기 화면 프로세스 종료: ${reason}`);
  if (!win) return;
  const recovered = await askRecovery('편집기 화면이 멈췄어요. 마지막 복구본(최대 2분 전)으로 다시 띄울까요?');
  if (recovered) await showWorkspace(recovered, null, true);
  else await showWorkspace(workspaceJson, filePath, fromRecovery);
}

// ---- 주소·내려받기·저장 요청 ----
function serveStudio(): void {
  protocol.handle(STUDIO_SCHEME, async (request) => {
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response('잘못된 주소', { status: 400 });
    }
    if (path === '/' || path === '/index.html') {
      // 고친 index.html 이 바로 보이게 띄울 때마다 읽음 (약 11MB)
      let html = await readFile(join(STUDIO_DIR, 'index.html'), 'utf8');
      // 기관 정보 (위 hospitalInfoTag) + 연 프로젝트. 화면이 편집 원본 HTML 을 만들 때와 같은 모양: 첫 <script 앞에, '<' 는 \u003c 로 (</script> 로 끊기지 않게)
      const tag =
        hospitalInfoTag() +
        (workspaceJson ? `<script id="initial-workspace" type="application/json">${workspaceJson.replace(/</g, '\\u003c')}</script>` : '');
      if (tag) {
        const at = html.indexOf('<script');
        html = html.slice(0, at) + tag + html.slice(at);
      }
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    // /voice-engine/… = 음성 엔진 폴더, 그 밖 = studio 폴더 안 파일 (app-bridge.js 등). 폴더 밖은 주지 않음
    const engine = path.startsWith('/voice-engine/');
    const root = engine ? ENGINE_DIR : STUDIO_DIR;
    const file = resolve(root, `.${engine ? path.slice('/voice-engine'.length) : path}`);
    if (!file.startsWith(root + sep)) return new Response('', { status: 403 });
    if (!existsSync(file)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function handleDownloads(): void {
  session.defaultSession.on('will-download', (_event, item, contents) => {
    if (!win || contents !== win.webContents) return;
    item.setSaveDialogOptions({
      title: '내보내기',
      defaultPath: join(filePath ? dirname(filePath) : app.getPath('documents'), item.getFilename()),
    });
    item.once('done', (_e, state) => {
      writeLog(state === 'completed' ? 'info' : 'warning', `내보내기 ${state}: ${item.getSavePath() || item.getFilename()}`);
      // 어디에 저장됐는지 알려 주고 폴더를 열 수 있게
      if (state !== 'completed' || !win) return;
      const saved = item.getSavePath();
      void dialog
        .showMessageBox(win, {
          type: 'info',
          title: APP_NAME,
          message: '내보냈어요.',
          detail: saved,
          buttons: ['폴더 열기', '닫기'],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        })
        .then(({ response }) => {
          if (response === 0) shell.showItemInFolder(saved);
        });
    });
  });
}

function registerIpc(): void {
  // [검사 저장]·[저장하기]·AI 음성 중간 저장·불러오기 (app/studio/index.html 의 [앱] 표시). 기획 편집기 창에서 온 것만
  ipcMain.handle('studio:save', async (event, json: unknown) => {
    if (!win || event.sender !== win.webContents) return { ok: false, message: '편집기 창이 아니에요' };
    if (typeof json !== 'string') return { ok: false, message: '저장할 내용이 없어요' };
    // 다른 프로젝트로 바꾸는 중이면 바꾸기 전 화면의 저장은 받지 않음 (새 파일에 옛 내용이 들어가지 않게)
    if (leaving) return { ok: false, message: '다른 프로젝트로 바꾸는 중이라 저장하지 않았어요' };
    const seq = loadSeq;
    let target = filePath;
    if (!target) {
      target = await askSavePath('저장할 곳 고르기');
      if (!target) return { ok: false, message: '저장할 곳을 고르지 않아서 저장하지 않았어요' };
      if (seq !== loadSeq) return { ok: false, message: '다른 프로젝트로 바꿔서 저장하지 않았어요' };
      filePath = target;
      updateTitle();
    }
    try {
      await queueWrite(json, target);
      if (seq === loadSeq) {
        workspaceJson = json;
        fromRecovery = false;
        updateTitle();
      }
      writeLog('info', `기획 편집기 저장: ${target}`);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      writeLog('error', `기획 편집기 저장 실패: ${message}`);
      return { ok: false, message };
    }
  });
  // 앱이 넣어 준 내용을 화면이 못 읽음 → 화면은 기본 예시로 떠 있음. 원래 파일을 덮지 않게 끊음 (다음 저장은 새 파일로)
  ipcMain.handle('studio:load-failed', (event, why: unknown) => {
    if (!win || event.sender !== win.webContents || !filePath) return;
    const from = filePath;
    filePath = null;
    keepRecovery = keepRecovery || fromRecovery;
    fromRecovery = false;
    updateTitle();
    writeLog('error', `기획 편집기가 프로젝트를 읽지 못함: ${from} — ${String(why)}`);
    void dialog.showMessageBox(win, {
      type: 'warning',
      title: APP_NAME,
      message: '프로젝트 내용을 편집기에서 읽지 못했어요.',
      detail: `${basename(from)}\n${String(why)}\n\n원래 파일은 그대로 두었어요. 지금 화면은 기본 내용이고, 저장하면 새 파일로 저장돼요.`,
    });
  });
  // 화면의 [불러오기]에서 고른 .ssproj → 그 안의 내용(JSON 글자)을 돌려줌. 화면이 기획 불러오기 창(전체 교체 / 검사만 사본으로)으로 넘김
  ipcMain.handle('studio:read-project', async (event, file: unknown) => {
    if (!win || event.sender !== win.webContents) return { ok: false, message: '편집기 창이 아니에요' };
    if (typeof file !== 'string' || !file) return { ok: false, message: '파일 위치를 알 수 없어요' };
    if (extname(file).toLowerCase() !== '.ssproj') return { ok: false, message: '프로젝트 파일(.ssproj)이 아니에요' };
    try {
      const json = await readWorkspace(file);
      writeLog('info', `불러오기: ${file}`);
      lastRead = file;
      return { ok: true, json };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      writeLog('error', `불러오기 실패: ${file} — ${message}`);
      return { ok: false, message };
    }
  });
  // [불러오기]로 고른 .ssproj 를 "전체 교체" → 그 파일을 연 것과 같음: 다음 저장은 묻지 않고 그 파일에
  ipcMain.handle('studio:adopt-read', (event) => {
    if (!win || event.sender !== win.webContents || !lastRead) return;
    filePath = lastRead;
    lastRead = null;
    fromRecovery = false;
    updateTitle();
    writeLog('info', `불러오기(전체 교체): ${filePath} 를 열린 파일로`);
  });
  // 왼쪽 아래 "저장 위치" (app-bridge.js 7): 지금 열린 파일 · 그 폴더 열기
  ipcMain.handle('studio:file-path', (event) => (win && event.sender === win.webContents ? filePath : null));
  // 병원용 잠금 (프리로드가 화면이 열리기 전에 한 번 물음 → window.ssStudio.editLock)
  ipcMain.on('studio:edit-lock', (event) => {
    event.returnValue = editLocked();
  });
  // AI 음성 엔진이 설치본에 들었나 (배포용 잠금 설치본은 뺌, yarn build:app --locked → resources/voice-engine 에 안내 글만)
  ipcMain.on('studio:has-engine', (event) => {
    event.returnValue = existsSync(join(ENGINE_DIR, 'supertonic3'));
  });
  ipcMain.handle('studio:show-file', (event) => {
    if (win && event.sender === win.webContents && filePath) shell.showItemInFolder(filePath);
  });
  // 불러오기 "전체 교체"(.ssproj 가 아닌 파일) → 열려 있던 파일을 덮지 않게 끊음 (불러온 내용은 새 파일로)
  ipcMain.handle('studio:forget-file', (event) => {
    if (!win || event.sender !== win.webContents) return;
    if (filePath) writeLog('info', `불러오기(전체 교체): ${filePath} 와 끊음`);
    filePath = null;
    fromRecovery = false;
    updateTitle();
  });
}

function buildStudioMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '파일',
      submenu: [
        { label: '새 프로젝트', accelerator: 'CmdOrCtrl+N', click: () => void newProject() },
        { label: '열기…', accelerator: 'CmdOrCtrl+O', click: () => void openProject() },
        { type: 'separator' },
        // 저장(Ctrl+S)은 화면의 [검사 저장]·[저장하기] → 화면이 Ctrl+S 를 직접 받으므로 여기에 단축키를 걸지 않음
        { label: '다른 이름으로 저장 (전체)…', accelerator: 'CmdOrCtrl+Shift+S', click: () => void saveAs() },
        { type: 'separator' },
        { label: '끝내기', role: 'quit' },
      ],
    },
    {
      label: '보기',
      submenu: [
        { label: '새로고침', accelerator: 'CmdOrCtrl+R', click: () => win?.webContents.reload() },
        { label: '개발자 도구', accelerator: 'F12', click: () => win?.webContents.toggleDevTools() },
        {
          label: '로그 폴더 열기',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => {
            mkdirSync(logFolder(), { recursive: true });
            void shell.openPath(logFolder());
          },
        },
      ],
    },
    {
      label: '도움말',
      submenu: [
        { label: `버전 ${app.getVersion()}`, enabled: false },
        // 자동 업데이트 (src/main/updater.ts). 꺼져 있으면 이유를 알려 줌
        { label: '업데이트 확인…', click: () => void checkForUpdates(true) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(icon: string): void {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    backgroundColor: '#f4f6f8',
    icon,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      // 창을 내려도 AI 음성 문장 모으기(숨은 화면에서 빨리 돌림)가 느려지지 않게. 끄면 숫자 세기 문장이 빠졌음
      backgroundThrottling: false,
    },
  });
  updateTitle();
  // 화면의 <title> 대신 프로젝트 이름을 제목으로
  win.on('page-title-updated', (event) => event.preventDefault());
  win.maximize();
  void win.loadURL(STUDIO_URL);

  // Ctrl+Shift+S = 다른 이름으로 저장. 화면은 Shift 를 보지 않고 Ctrl+S(검사 저장)로 받으므로 화면보다 먼저 가로챔
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || !input.shift || input.key.toLowerCase() !== 's') return;
    event.preventDefault();
    if (!input.isAutoRepeat) void saveAs();
  });

  // 화면이 "나가기 전 확인"을 걸면 (저장 안 한 것이 있거나 AI 음성을 만드는 중) 앱이 물어봄.
  // event.preventDefault() = 그대로 나감. 안 부르면 나가기를 멈춤 (저장하고 닫기·저장 안 하고 닫기는 할 일을 마친 뒤 다시 닫음)
  win.webContents.on('will-prevent-unload', (event) => {
    if (leaving || !win) {
      event.preventDefault();
      return;
    }
    if (savingToClose) return;
    // 음성 엔진을 뺀 병원 배포용(--locked)은 AI 음성을 새로 만들지 않으므로 그 말은 뺌 (11-10)
    const saveLine = existsSync(join(ENGINE_DIR, 'supertonic3'))
      ? '저장하고 닫기: 고친 내용을 모두 저장하고, AI 음성까지 만든 뒤 닫아요.'
      : '저장하고 닫기: 고친 내용을 모두 저장한 뒤 닫아요.';
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      title: APP_NAME,
      message: '저장하지 않은 내용이 있어요.',
      detail:
        saveLine + '\n' +
        '저장 안 하고 닫기: 프로젝트 파일에는 저장하지 않아요. 다음에 켤 때 복구본으로 다시 열 수 있어요.',
      buttons: ['저장하고 닫기', '저장 안 하고 닫기', '취소'],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (choice === 0) void saveAndClose();
    else if (choice === 1) void closeWithoutSaving();
  });
  // 복구본을 열고 아직 파일로 저장 안 했으면 닫기 전에 물어봄 (화면은 고친 것이 없다고 보므로)
  let closeOk = false;
  win.on('close', (event) => {
    if (!fromRecovery || closeOk) return;
    event.preventDefault();
    void confirmLeave('지금 닫으면').then((ok) => {
      if (!ok) return;
      closeOk = true;
      leaving = true;
      win?.close();
    });
  });
  // 정상으로 닫힘 = 저장했거나 버리기로 함 → 복구본도 지움 (남겨 둘 이유가 있으면 둠). 다른 창도 닫아 앱이 끝나게
  win.on('closed', () => {
    win = null;
    if (!keepRecovery) rmSync(recoveryDir(), { recursive: true, force: true });
    for (const other of BrowserWindow.getAllWindows()) other.close();
  });

  // 새 창으로 여는 링크는 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // 화면 쪽 console.warn / console.error 를 로그 파일에 남김
  win.webContents.on('console-message', (details) => {
    if (details.level === 'warning' || details.level === 'error') writeLog(details.level, details.message);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    void afterCrash(details.reason);
  });
}

/** 앱 시작 (src/main/index.ts). file = 탐색기에서 더블클릭한 .ssproj */
export async function startStudio(options: { file?: string; icon: string }): Promise<void> {
  serveStudio();
  handleDownloads();
  registerIpc();
  buildStudioMenu();
  // 복구본이 있으면 먼저 물어봄 (.ssproj 를 더블클릭해 켰어도 — 안 물으면 2분 뒤 지워짐)
  const recovered = await askRecovery('지난번에 저장하지 않고 꺼진 작업이 있어요. 복구본을 열까요?');
  if (recovered) {
    workspaceJson = recovered;
    fromRecovery = true;
  } else if (options.file) {
    try {
      workspaceJson = await readWorkspace(options.file);
      filePath = options.file;
    } catch (err) {
      showError('프로젝트를 열지 못했어요', err);
    }
  }
  createWindow(options.icon);
  for (const [title, detail] of startErrors.splice(0)) {
    if (win) void dialog.showMessageBox(win, { type: 'warning', title: APP_NAME, message: title, detail });
  }
  setInterval(() => void saveRecovery(), RECOVERY_MS);
}

/** 앱이 이미 켜져 있는데 또 실행됨 (.ssproj 더블클릭) → 그 창에서 엶 */
export function focusStudio(file?: string): void {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
  if (file) void openProject(file);
}
