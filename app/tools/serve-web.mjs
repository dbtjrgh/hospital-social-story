// 내보낸 아이 화면(서버 배포용 ZIP)을 이 PC 에서 시험용 웹서버로 띄움 — yarn serve-web <ZIP 또는 푼 폴더> [--port=8790]
//   검수 "게시 결과"(과업지시서 8장)를 병원 서버 없이 미리 보는 용도. 병원 서버 설정(HTTPS·MIME·Range)은 D 06 5장
//   - 같은 와이파이의 휴대폰·태블릿에서 열 주소와 QR 그림(PNG)을 만듦 → 휴대폰 카메라로 비추면 열림
//   - 일반 웹서버처럼: 파일 형식(Content-Type) · 영상·소리 일부만 받기(Range → 206) · index.html 기본 · 폴더 밖 경로 막음
//   - 요청마다 한 줄 기록 (영상이 206 으로 나가는지 보기 좋게)
//   처음 켤 때 Windows 방화벽이 "Node.js 허용" 을 물으면 개인 네트워크만 허용 (휴대폰에서 열려면 필요). 끝낼 때는 Ctrl+C
import { createReadStream, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { readZip } from './zip-read.mjs';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith('--'));
const port = Number((args.find((a) => a.startsWith('--port=')) || '--port=8790').slice(7));
if (!src || !existsSync(src)) {
  console.log('쓰는 법: yarn serve-web <서버 배포용 ZIP 또는 그 ZIP 을 푼 폴더> [--port=8790]');
  process.exit(1);
}
// ZIP 이면 임시 폴더에 풂. QR 그림은 ZIP(또는 폴더) 옆에 만듦
let root = resolve(src);
const qrDir = dirname(root);
if (statSync(root).isFile()) {
  const dir = mkdtempSync(join(tmpdir(), 'serve-web-'));
  for (const f of readZip(readFileSync(root))) {
    const to = join(dir, ...f.name.split('/'));
    if (!to.startsWith(dir + sep)) continue;
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, f.data);
  }
  root = dir;
  // 끝낼 때 푼 임시 폴더를 지움
  const clean = () => { try { rmSync(dir, { recursive: true, force: true }); } catch {} process.exit(0); };
  process.on('SIGINT', clean);
  process.on('SIGTERM', clean);
}
if (!existsSync(join(root, 'index.html'))) {
  console.error(`✗ ${root} 맨 위에 index.html 이 없어요 (서버 배포용 ZIP 을 푼 폴더인지 확인)`);
  process.exit(1);
}
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
};
const server = createServer((req, res) => {
  const t0 = Date.now();
  const log = (code, extra = '') => console.log(`${new Date().toLocaleTimeString()} ${req.method} ${code} ${decodeURIComponent(req.url)}${extra} (${Date.now() - t0}ms) ← ${req.socket.remoteAddress}`);
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(root, p));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return log(403); }
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return log(404); }
    const size = statSync(file).size;
    const head = { 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-store' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : size - 1;
      start = Math.max(0, start); end = Math.min(size - 1, end);
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return log(416); }
      res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
      if (req.method === 'HEAD') { res.end(); return log(206); }
      createReadStream(file, { start, end }).pipe(res).on('finish', () => log(206, ` [${start}-${end}/${size}]`));
      return;
    }
    res.writeHead(200, { ...head, 'content-length': size });
    if (req.method === 'HEAD') { res.end(); return log(200); }
    createReadStream(file).pipe(res).on('finish', () => log(200));
  } catch (err) {
    res.writeHead(500).end();
    log(500, ' ' + (err instanceof Error ? err.message : err));
  }
});
server.listen(port, '0.0.0.0', async () => {
  const ips = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const urls = ips.map((ip) => `http://${ip}:${port}/`);
  console.log(`\n시험 서버: ${root}`);
  console.log(`  이 PC     http://localhost:${port}/`);
  for (const u of urls) console.log(`  휴대폰    ${u}   (같은 와이파이)`);
  if (urls.length) {
    const qr = join(qrDir, `serve-web-qr-${port}.png`);
    try {
      await require('qrcode').toFile(qr, urls[0], { margin: 2, scale: 8 });
      console.log(`  QR 그림   ${qr}  (${urls[0]})`);
    } catch (err) {
      console.log(`  QR 그림을 만들지 못했어요: ${err instanceof Error ? err.message : err}`);
    }
  }
  console.log('끝내기: Ctrl+C\n');
});
