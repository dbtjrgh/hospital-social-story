// 프리로드 (화면이 열리기 전에 도는 코드, electron-vite 가 out/preload/index.cjs 로 빌드)
// 콘텐츠 편집기(app/studio, src/main/studio.ts)에 편집기 기능을 필요한 만큼만 내보냄 → window.ssStudio
// 브라우저로 연 편집기에는 이 파일이 없어서 window.ssStudio 도 없음 (그때는 브라우저 저장)
import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('ssStudio', {
  /** 병원용 잠금 설치본인가 (yarn build:app --locked): 편집기는 사진·영상·소리만 바꿀 수 있음.
   *  함수로 둠 — 프리로드를 같이 쓰는 다른 창이 열릴 때 묻지 않게 (콘텐츠 편집기 창만 대답하는 곳이 있음) */
  isEditLocked: (): boolean => ipcRenderer.sendSync('studio:edit-lock') === true,
  /** 설치본에 AI 음성 엔진이 들었나 (11-10: 배포용 잠금 설치본은 엔진을 뺌 — 글을 못 고치니 음성은 미리 만든 파일만 씀).
   *  없으면 app-bridge.js 가 엔진을 인터넷에서 받지 않게 막음 */
  hasVoiceEngine: (): boolean => ipcRenderer.sendSync('studio:has-engine') === true,
  /** [검사 저장]·[저장하기] 내용(JSON 글자)을 .ssproj 에 씀. 새 프로젝트면 앱이 저장 위치를 물음. 못 쓰면 오류 */
  saveWorkspace: async (json: string) => {
    const res = await ipcRenderer.invoke('studio:save', json);
    if (!res?.ok) throw new Error(res?.message || '저장하지 못했어요');
  },
  /** 앱이 넣어 준 .ssproj 내용을 화면이 못 읽음 → 앱이 그 파일과 끊음 (다음 저장은 새 파일로) */
  loadFailed: (why: string) => ipcRenderer.invoke('studio:load-failed', why),
  /** [불러오기]에서 고른 .ssproj 파일 → 그 안의 내용(JSON 글자). 못 읽으면 오류 (파일 위치는 webUtils 로만 알 수 있음) */
  readProjectFile: async (file: File) => {
    const res = await ipcRenderer.invoke('studio:read-project', webUtils.getPathForFile(file));
    if (!res?.ok) throw new Error(res?.message || '프로젝트 파일을 읽지 못했어요');
    return String(res.json);
  },
  /** 불러오기 "전체 교체" 전 → 열려 있던 .ssproj 를 덮지 않게 새 파일로 저장하게 함 */
  forgetFile: () => ipcRenderer.invoke('studio:forget-file'),
  /** 불러오기 "전체 교체"로 고른 .ssproj 를 열린 파일로 → 다음 저장은 묻지 않고 그 파일에 */
  adoptReadFile: () => ipcRenderer.invoke('studio:adopt-read'),
  /** 지금 열린 .ssproj 위치 (새 프로젝트면 null) · 그 폴더를 탐색기로 열기 */
  filePath: (): Promise<string | null> => ipcRenderer.invoke('studio:file-path'),
  showFile: () => ipcRenderer.invoke('studio:show-file'),
});
