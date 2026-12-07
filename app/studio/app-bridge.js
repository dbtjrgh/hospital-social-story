// 앱(Electron)에서만 도는 코드 — 기획 편집기(index.html) 맨 끝에서 불림. CLAUDE.md 1-b "진행 방향 A안"
// 브라우저로 index.html 을 그냥 열면 window.ssStudio 가 없어서 아무것도 안 함 → 기획 파일 그대로 동작
//
// 저장 자체는 index.html 의 [앱] 표시 네 곳 (persistCache · v24Write · bootstrapService 두 곳) 에서 window.ssStudio 를 부름.
// 여기서는 그 밖에 앱에서 다르게 해야 하는 것만:
//   1. 문구: "브라우저에 저장" → "파일에 저장"
//   2. 편집 원본 HTML 내보내기 버튼 숨김 (.ssproj 가 원본. 불러오기는 그대로)
//   3. 음성 엔진: 인터넷 대신 설치본에 든 파일 (voice-engine). 엔진을 뺀 배포용 설치본은 인터넷에서도 안 받음
//   4. 불러오기 "전체 교체": 열려 있던 .ssproj 를 덮지 않고 새 파일로
//   5. 앱(src/main/studio.ts)이 부르는 함수: 고친 것이 있나 / 지금 화면 내용 전체 / 저장한 것으로 표시
//   6. 불러오기: 프로젝트 파일(.ssproj)도 고름. 내보낸 아이 화면 파일은 왜 안 되는지 알림
//   7. 왼쪽 아래 안내 칸에 저장 위치(파일 이름 · 폴더 열기), 저장했다는 알림에도 파일 이름
(function () {
  if (!window.ssStudio) return;

  document.documentElement.classList.add('in-app');
  /** 지금 열린 .ssproj 위치 (7). 새 프로젝트면 null */
  let appFile = null;

  // ---- 1. 문구 ----
  // [기획 문구, 앱 문구]. 기획 문구가 들어 있으면 앱 문구로 바꿈
  const APP_WORDS = [
    ['이 환경에서는 브라우저 저장을 사용할 수 없습니다. 편집 원본 HTML로 저장해 주세요.', '파일에 저장하지 못했어요. 다시 저장해 주세요.'],
    ['브라우저에 저장하지 못했습니다. 사용 안내에서 편집 원본 백업을 이용해 주세요.', '파일에 저장하지 못했어요. 다시 저장해 주세요.'],
    ['브라우저 저장 불가 · 편집본 파일을 저장하세요', '파일에 저장하지 못했어요'],
    ['브라우저 저장 불가 · 편집본 파일로 저장하세요', '파일에 저장하지 못했어요'],
    ['현재 검사 내용이 브라우저에 저장되었습니다. 전체 백업은 ‘전체 파일 내보내기’를 이용하세요.', '검사 내용을 파일에 저장했어요.'],
    ['메인 화면 구성을 이 브라우저에 저장했습니다.', '메인 화면 구성을 파일에 저장했어요.'],
    ['현재 작업을 브라우저에 저장했습니다.', '파일에 저장했어요.'],
    ['이 브라우저의 편집 작업을 비웠습니다.', '편집 작업을 비웠어요.'],
    ['이 브라우저에 저장됨', '파일에 저장됨'],
    // 불러오기에서 편집 원본이 아닌 HTML (앱에는 편집 원본 HTML 내보내기가 없음 → 아래 6)
    ['편집 원본 HTML 파일이 아니에요. ‘전체 파일 내보내기 → 편집 원본 HTML’로 만든 파일을 골라 주세요.', '불러올 수 있는 파일이 아니에요. 프로젝트 파일(.ssproj)을 골라 주세요.'],
    // 왼쪽 목록 아래 안내
    // (저장 위치는 7 에서 채움)
    ['검사 저장은 이 브라우저에 보관합니다.<br>전체 파일을 별도로 백업해 주세요.', '<span data-app-file></span>'],
    // 사용 안내 창 (위 오른쪽 ?)
    [
      '저장하기와 검사 저장은 현재 브라우저에 작업을 보관합니다. 전체 파일 내보내기는 사용자용 HTML을 만듭니다.',
      '저장하기와 검사 저장은 프로젝트 파일(.ssproj)에 저장해요. 전체 파일 내보내기는 사용자용 HTML이나 서버 배포용 ZIP을 만들어요.',
    ],
    [
      '현재 내용과 등록한 파일을 다시 편집할 수 있도록 보관하려면 편집 원본 백업을 이용하세요.',
      '따로 보관하려면 메뉴 파일 → 다른 이름으로 저장 (전체)를 쓰세요. 앱이 갑자기 꺼질 때를 위해 복구본도 따로 남겨요.',
    ],
    // 음성 엔진은 브라우저 보관본이 아니라 설치 폴더에 있음 (아래 3)
    [
      '이 브라우저에 보관된 음성 엔진이 손상되어 지웠어요. 아직 음성이 없는 문장은 다음 ‘검사 저장’ 때 엔진을 새로 받아 만들어요.',
      '설치된 음성 엔진 파일을 읽지 못했어요. 프로그램을 다시 설치해 주세요.',
    ],
  ];
  function appWords(text) {
    let out = String(text);
    for (const [plan, app] of APP_WORDS) out = out.split(plan).join(app);
    return out;
  }
  const planCacheStatus = cacheStatus;
  cacheStatus = function (text, good) {
    return planCacheStatus(appWords(text), good);
  };
  const planToast = toast;
  toast = function (msg, error) {
    let text = appWords(msg);
    // 저장했다는 알림에 어느 파일인지 붙임 (7)
    if (!error && appFile && /저장했어요\./.test(text)) text += ' 저장 위치: ' + fileName();
    return planToast(text, error);
  };
  const planSideHTML = sideHTML;
  sideHTML = function (...args) {
    return appWords(planSideHTML(...args)).split('<span data-app-file></span>').join('<span data-app-file>' + fileNote() + '</span>');
  };
  // AI 음성 만들기 알림 칸 (오류 문구가 여기에 나옴)
  const planVoicePanel = v24Panel;
  v24Panel = function (o) {
    return planVoicePanel(o && o.text ? { ...o, text: appWords(o.text) } : o);
  };
  const planHelp = showHelp;
  showHelp = function (...args) {
    const result = planHelp(...args);
    const body = document.querySelector('#modal-root .modal-body');
    if (body) body.innerHTML = appWords(body.innerHTML);
    return result;
  };

  // ---- 2. 편집 원본 HTML 내보내기 숨김 ----
  const style = document.createElement('style');
  style.id = 'app-style';
  style.textContent =
    'html.in-app [data-action="save-editor-copy"]{display:none!important}' +
    // 전체 파일 내보내기 창의 세 번째 고르기
    'html.in-app .v17-kind-opt:has(input[value="edit"]){display:none!important}' +
    // 왼쪽 아래 저장 위치 (7)
    '.app-file-name{word-break:break-all}.app-show-file{margin-top:6px;padding:3px 10px;border:1px solid #cfd8e3;border-radius:999px;background:#fff;color:#315fd5;font:inherit;font-size:12px;font-weight:700;cursor:pointer}';
  document.head.append(style);

  // ---- 3. 음성 엔진: 설치본에 든 파일을 씀 (인터넷 안 씀) ----
  // 기획 코드(v32Connect)는 브라우저에 보관해 둔 엔진(v32Get)이 다 있으면 그것을 씀.
  // → 보관본 대신 앱 폴더 studio://app/voice-engine/supertonic3/ 에서 읽어 줌 (src/main/studio.ts, 받기는 yarn fetch-engine).
  // 앱 폴더에 없거나 크기가 다르면 오류 → 기획 코드가 원래대로 인터넷에서 받음 (yarn fetch-engine 전의 개발 PC)
  function engineFile(url) {
    if (url.startsWith(V32_HF)) return 'voice-engine/supertonic3/' + url.slice(V32_HF.length);
    if (url.startsWith(V32_ORT)) return 'voice-engine/supertonic3/ort/' + url.slice(V32_ORT.length);
    return null;
  }
  v32Get = async function (url) {
    const path = engineFile(url);
    const item = V32_FILES.find((f) => f[1] === url);
    if (!path || !item) throw new Error('음성 엔진 목록에 없는 파일: ' + url);
    const res = await fetch(path);
    if (!res.ok) throw new Error('앱에 음성 엔진 파일이 없어요: ' + path);
    const blob = await res.blob();
    if (blob.size !== item[2]) throw new Error('음성 엔진 파일 크기가 달라요: ' + path);
    return blob;
  };
  // 인터넷에서 받은 경우에도 브라우저에 보관하지 않음 (약 391MB, 앱은 위 v32Get 으로만 읽음)
  v32Put = async function () {};
  v32Clear = async function () {};
  // 배포용 잠금 설치본은 엔진을 뺌 (11-10, yarn build:app --locked). 병원은 글을 못 고쳐서 음성은 미리 만든 파일만 씀.
  // 혹시 음성이 없는 문장이 있어도 엔진(약 391MB)을 인터넷에서 받지 않음 → 그 문장은 아이 화면에서 기기 음성으로 읽음
  if (typeof window.ssStudio.hasVoiceEngine === 'function' && !window.ssStudio.hasVoiceEngine()) {
    v32Fetch = async function () {
      throw new Error('배포용 편집기에는 AI 음성 엔진이 없어요. 이 문장은 아이 화면에서 기기 음성으로 읽어요.');
    };
  }

  // ---- 4. 불러오기 "전체 교체" ----
  // 브라우저에서는 저장소를 바꿀 뿐이지만, 앱에서는 열려 있던 .ssproj 를 바로 덮게 됨.
  // .ssproj 를 불러왔으면 그 파일을 연 것과 같게 → 저장할 곳을 묻지 않고 그 파일에 저장 (6 에서 표시)
  // 그 밖의 파일(편집 원본 HTML·JSON)은 열려 있던 파일과 끊고 새 파일로 저장하게 함.
  // 저장할 곳 고르기를 취소하면 "저장 안 한 것이 있음"으로 둠 (닫을 때 물어봄)
  let importUnsaved = false;
  let importFromProject = false;
  const planAfterImport = v33AfterImport;
  v33AfterImport = async function (mode, ...rest) {
    if (mode === 'replace') {
      await (importFromProject ? window.ssStudio.adoptReadFile() : window.ssStudio.forgetFile());
      await refreshFile();
    }
    importFromProject = false;
    const result = await planAfterImport(mode, ...rest);
    if (storageMode === 'unavailable') importUnsaved = true;
    return result;
  };
  const planWrite = v24Write;
  v24Write = async function (...args) {
    const rec = await planWrite(...args);
    importUnsaved = false;
    await refreshFile(); // 새 프로젝트면 방금 저장할 곳을 골랐음
    return rec;
  };
  window.addEventListener('beforeunload', (e) => {
    if (importUnsaved) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ---- 5. 앱이 부르는 함수 ----
  /** 저장 안 한 것이 있나 (검사·메인 화면·저장 못 한 불러오기), AI 음성을 만드는 중인가 */
  window.appIsDirty = function () {
    return !!(v24AnyDirty() || V24.running || importUnsaved);
  };
  /** "다른 이름으로 저장" 때 뜬 내용의 기준 (쓰는 동안 고친 것은 저장 안 한 것으로 남게) */
  let pendingBase = null;
  /** 지금 화면 내용 전체 (저장 안 한 것까지) → 메뉴 "다른 이름으로 저장"(forSave)·복구본 */
  window.appWorkspaceJson = function (forSave) {
    if (forSave) {
      // v24Snapshot 과 같은 기준을 지금 내용으로
      v24Defaults(store.contents);
      pendingBase = {
        contents: new Map(store.contents.map((c) => [c.id, v24Key(c)])),
        site: JSON.stringify(v24SiteOnly(store.site)),
        assets: { ...store.assets },
      };
    }
    const data = { ...store, format: FORMAT, schemaVersion: SCHEMA, savedAt: now() };
    data.assets = contentAssets(store.contents, store.assets, store.site);
    return JSON.stringify(data);
  };
  /** 위 내용을 파일에 쓴 뒤: 그때 내용까지 저장한 것으로 */
  window.appMarkSaved = function () {
    if (pendingBase) V24.base = pendingBase;
    else v24Snapshot();
    pendingBase = null;
    importUnsaved = false;
    dirtyIds.clear();
    fileDirty = false;
    lastCache = now();
    cacheStatus('파일에 저장됨 · ' + dateNowLabel(), true);
    try {
      v15SaveLabel();
    } catch (e) {}
    void refreshFile();
  };
  /** 닫기 창의 [저장하고 닫기]: 고친 것 전부 저장 → AI 음성까지 다 만들면 true. 못 저장했으면 false (화면에 알림이 뜸) */
  window.appSaveAllForClose = async function () {
    if ((v24AnyDirty() || importUnsaved) && !(await ourSaveAll())) return false;
    while (V24.running || V24.queue.length) await new Promise((done) => setTimeout(done, 300));
    return !(v24AnyDirty() || importUnsaved);
  };

  // ---- 6. 불러오기: 프로젝트 파일(.ssproj) ----
  // 앱이 저장하는 파일은 .ssproj 인데 기획 불러오기는 .html·.json 만 고를 수 있어서, 앱에서 저장한 파일은 다시 불러올 수 없었음.
  // → .ssproj 도 고르게 하고, 고르면 앱이 파일을 풀어 안의 내용을 기획 불러오기에 넘김 (전체 교체 / 검사만 사본으로 추가 창이 그대로 뜸)
  const CHILD_FILE = '아이 화면용으로 내보낸 파일은 다시 불러와 고칠 수 없어요. 프로젝트 파일(.ssproj)을 골라 주세요.';
  // 고르기 창이 열리기 직전(click)에 고를 수 있는 파일 종류를 더함. 불러오기 고르기 창만 .json 을 받음
  document.addEventListener(
    'click',
    (e) => {
      const input = e.target;
      if (!input || input.id !== 'file-picker' || !/\.json/.test(input.accept) || /\.ssproj/.test(input.accept)) return;
      input.accept = '.ssproj,' + input.accept;
    },
    true,
  );
  const planImport = importProject;
  importProject = async function (file) {
    const name = String((file && file.name) || '');
    importFromProject = /\.ssproj$/i.test(name);
    if (importFromProject) {
      let json = '';
      try {
        json = await window.ssStudio.readProjectFile(file);
      } catch (err) {
        toast('불러오기 실패: ' + (err && err.message ? err.message : err) + ' 지금 작업은 그대로예요.', true);
        return;
      }
      return planImport(new File([json], name, { type: 'application/json' }));
    }
    // 내보낸 아이 화면(HTML 한 장 · 서버 ZIP)은 편집 내용이 아니라 화면용으로 바꾼 것이라 되살릴 수 없음
    if (/\.zip$/i.test(name)) {
      toast(CHILD_FILE, true);
      return;
    }
    if (/\.html?$/i.test(name)) {
      let text = '';
      try {
        text = await file.text();
      } catch (e) {}
      if (!text.includes('id="initial-workspace"') && text.includes('id="story-data"')) {
        toast(CHILD_FILE, true);
        return;
      }
    }
    return planImport(file);
  };

  // ---- 7. 저장 위치 (왼쪽 아래 안내 칸) ----
  // "검사 저장을 누르면 어디에 저장돼요?" → 지금 열린 파일 이름 + [폴더 열기]. 새 프로젝트면 처음 저장할 때 물어본다고 알림
  function fileName() {
    return String(appFile).split(/[\\/]/).pop();
  }
  function fileNote() {
    if (!appFile) return '아직 저장하지 않은 새 프로젝트예요.<br>[검사 저장]을 누르면 저장할 곳을 물어요.';
    return '저장 위치<br><b class="app-file-name" title="' + esc(appFile) + '">' + esc(fileName()) + '</b><br><button type="button" class="app-show-file" data-app-show-file>폴더 열기</button>';
  }
  async function refreshFile() {
    try {
      appFile = await window.ssStudio.filePath();
    } catch (e) {}
    document.querySelectorAll('[data-app-file]').forEach((el) => {
      el.innerHTML = fileNote();
    });
  }
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('[data-app-show-file]')) window.ssStudio.showFile();
  });
  void refreshFile();
})();
