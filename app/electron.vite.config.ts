// Electron 앱 설정 (electron-vite): src/main(창) · src/preload → out/
//   편집기 화면은 빌드하지 않음: 콘텐츠 편집기(app/studio)를 그대로 앱에 넣음 (electron-builder.yml files)
//   yarn app       → 빌드 + 설치 없이 띄움
//   yarn build:app → tools/build-app.mjs 가 electron-vite build 뒤 electron-builder 로 설치 파일
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {},
  preload: {
    // 창의 기본 보안(sandbox)을 켠 채로 쓰려면 프리로드는 CommonJS 여야 함 (package.json 이 "type": "module" 이라 .cjs)
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
});
