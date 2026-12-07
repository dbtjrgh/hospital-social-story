// 기본 AI 음성의 튀는 소리 누르기 — node tools/voice-peaks.mjs [--apply]
//   11-12 본인 "「흉부 엑스레이는 가슴 안쪽을 …」 여기서 TTS 「는」 소리가 커져": AI 음성(Supertonic)이 가끔 한 음절을 크게 냄
//   (엑스레이 1단계 「는」 = 0.05초 최고 크기가 보통 말소리의 3.8배, 평균도 5dB 큼). 226개를 재 보니 3배를 넘는 건 3개뿐(나머지는 2.9배 이하 = 보통 말소리)
//   → 3배를 넘는 음성만 그 음성의 보통 크기 × 2.5 로 리미터(ffmpeg alimiter, 자동 레벨 끔 = 전체 크기는 그대로)를 걸고 다시 m4a 로
//   재기: 16kHz 모노로 풀어 0.05초 칸마다 최고 크기, 말소리 칸(-35dB 넘음)의 가운데 값이 「보통」
//   --apply 가 없으면 보고만. yarn studio-voices 도 새로 만든 음성에 같은 함수(tamePeaks)를 씀. ffmpeg 필요
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PEAK_RATIO_MAX = 3; // 이보다 크면 튐
export const PEAK_LIMIT_X = 2.5; // 누를 때 보통 크기의 몇 배까지

/** m4a·webm 등 소리 → { ratio, med, peak } (0.05초 칸 최고 크기 기준) */
export function peakStats(buf) {
  const dir = mkdtempSync(join(tmpdir(), 'voice-peaks-'));
  try {
    const src = join(dir, 'in');
    writeFileSync(src, buf);
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', src, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
    const n = pcm.length >> 1, W = 800, pk = [];
    for (let i = 0; i + W <= n; i += W) {
      let s = 0, p = 0;
      for (let k = 0; k < W; k++) { const v = pcm.readInt16LE((i + k) * 2) / 32768; s += v * v; p = Math.max(p, Math.abs(v)); }
      if (10 * Math.log10(s / W + 1e-12) > -35) pk.push(p);
    }
    if (pk.length < 4) return { ratio: 1, med: 0, peak: 0 };
    const sorted = [...pk].sort((a, b) => a - b), med = sorted[sorted.length >> 1], peak = sorted[sorted.length - 1];
    return { ratio: med ? peak / med : 1, med, peak };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** 끝 끊김 (dB): 말 끝 두 10ms 칸이 끝 판정선(최고의 5%)보다 몇 dB 위인가 — 편집기 v30EndCut 과 같은 셈 (44.1kHz 로 풀어서).
    11-12 잰 값: 226개 중 208개는 3~9dB(잦아듦), 하트 스티커 20.8 · 옛 「보호자와 보기」 12.1 처럼 10dB 넘으면 끊겨 들림.
    주의: 판정선이 「최고」 기준이라 큰 음절 낮추기(levelLoud) 뒤엔 최고가 내려가 이 값만 2~4dB 오름 — 말 끝 소리 크기는 같음(11-12 전후 비교: 끝 0.1초 1dB 안) */
export const END_CUT_MAX = 10;
export function endCut(buf) {
  const dir = mkdtempSync(join(tmpdir(), 'voice-ends-'));
  try {
    const src = join(dir, 'in');
    writeFileSync(src, buf);
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', src, '-ac', '1', '-ar', '44100', '-f', 's16le', '-'], { maxBuffer: 1 << 27 });
    const w = 441, fr = [];
    for (let i = 0; i + w <= pcm.length >> 1; i += w) { let s = 0; for (let k = 0; k < w; k++) { const v = pcm.readInt16LE((i + k) * 2) / 32768; s += v * v; } fr.push(Math.sqrt(s / w)); }
    let peak = 0; for (const v of fr) if (v > peak) peak = v;
    const th = Math.max(peak * 0.05, 1e-4); let z = fr.length - 1; while (z > 0 && fr[z] < th) z--;
    const db = (v) => 20 * Math.log10(v + 1e-9);
    return z > 0 ? (db(fr[z]) + db(fr[z - 1])) / 2 - db(th) : 0;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** 튀면 리미터를 걸어 m4a(AAC 44.1kHz 모노 48kbps — studio-voices 와 같은 형식)로. 안 튀면 그대로 */
export function tamePeaks(buf) {
  const st = peakStats(buf);
  if (st.ratio <= PEAK_RATIO_MAX) return { buf, changed: false, ...st };
  const limit = Math.min(1, Math.max(0.0625, st.med * PEAK_LIMIT_X));
  const dir = mkdtempSync(join(tmpdir(), 'voice-peaks-'));
  try {
    const src = join(dir, 'in'), dst = join(dir, 'out.m4a');
    writeFileSync(src, buf);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-af', `alimiter=limit=${limit.toFixed(4)}:attack=2:release=60:level=disabled`, '-c:a', 'aac', '-b:a', '48k', '-ar', '44100', '-ac', '1', '-movflags', '+faststart', dst]);
    const out = readFileSync(dst);
    return { buf: out, changed: true, limit, after: peakStats(out), ...st };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** 큰 음절 (11-12 본인 "「흉부 엑스레이는 …」 「는」 소리가 커진다니까" — 위 tamePeaks 는 순간 꼭대기만 눌러 음절 전체가 큰 건 남았음):
    0.03초 칸 크기(RMS dB)를 말소리 칸(-35dB 넘음) 가운데 값과 비교. run = 세 칸(0.09초) 이어서 큰 덩어리의 가장 작은 값 = 한 음절이 통째로 큰 정도.
    11-12 잰 값: 228개 중 19개가 6dB 넘음, 「흉부 엑스레이는」의 「는」은 약 5dB(본인이 들어서 큼) → 6dB 넘는 것 + 본인이 짚은 문장을 낮춤 */
export const LOUD_RUN_MAX = 6;   // 이 이상이면 낮춤
export const LOUD_CEIL_DB = 2.5; // 낮출 때: 가운데보다 이만큼 위까지만
// 본인이 들어서 짚은 문장 (run 이 6 아래라도 낮춤)
export const LOUD_ALWAYS = ['흉부 엑스레이는 가슴 안쪽을 사진으로 찍는 검사예요.\n사진을 찍을 때는 아프지 않아요.'];
const FR = 1323; // 44.1kHz 의 0.03초
function decode44(buf) {
  const dir = mkdtempSync(join(tmpdir(), 'voice-loud-'));
  try {
    const src = join(dir, 'in');
    writeFileSync(src, buf);
    return execFileSync('ffmpeg', ['-v', 'error', '-i', src, '-ac', '1', '-ar', '44100', '-f', 's16le', '-'], { maxBuffer: 1 << 27 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
function loudFrames(pcm) {
  const n = pcm.length >> 1, db = [];
  for (let i = 0; i + FR <= n; i += FR) { let s = 0; for (let k = 0; k < FR; k++) { const v = pcm.readInt16LE((i + k) * 2) / 32768; s += v * v; } db.push(10 * Math.log10(s / FR + 1e-12)); }
  const sp = db.filter((d) => d > -35).sort((a, b) => a - b);
  return { db, med: sp.length >= 6 ? sp[sp.length >> 1] : null };
}
/** m4a → { run, mx, med } (dB, 가운데보다 큰 정도) */
export function loudStats(buf) {
  const { db, med } = loudFrames(decode44(buf));
  if (med == null) return { run: 0, mx: 0, med: 0 };
  let mx = -99, run = -99;
  for (let i = 0; i < db.length; i++) { mx = Math.max(mx, db[i] - med); if (i >= 2) run = Math.max(run, Math.min(db[i], db[i - 1], db[i - 2]) - med); }
  return { run, mx, med };
}
/** 큰 음절만 부드럽게 낮춤: 가운데 + LOUD_CEIL_DB 를 넘는 칸을 그만큼 낮추고(앞뒤 한 칸까지 같이), 칸 사이는 dB 로 이어 붙여 툭 끊기지 않게.
    전체 크기 · 말투 · 길이는 그대로. 결과는 m4a(AAC 44.1kHz 모노 48kbps — studio-voices 와 같은 형식) */
export function levelLoud(buf, ceil = LOUD_CEIL_DB) {
  const pcm = decode44(buf), { db, med } = loudFrames(pcm);
  if (med == null) return { buf, changed: false };
  const g = db.map((d) => (d > -35 ? Math.min(0, med + ceil - d) : 0));
  const w = g.map((_, i) => Math.min(g[i], g[i - 1] ?? 0, g[i + 1] ?? 0));
  if (!w.some((x) => x < -0.05)) return { buf, changed: false };
  const n = pcm.length >> 1, out = Buffer.alloc(n * 2);
  for (let s = 0; s < n; s++) {
    const f = s / FR - 0.5, i = Math.max(0, Math.min(w.length - 1, Math.floor(f))), j = Math.min(w.length - 1, i + 1), t = Math.max(0, Math.min(1, f - i));
    const gd = (w[i] ?? 0) * (1 - t) + (w[j] ?? 0) * t;
    const v = Math.round(pcm.readInt16LE(s * 2) * Math.pow(10, gd / 20));
    out.writeInt16LE(Math.max(-32768, Math.min(32767, v)), s * 2);
  }
  const dir = mkdtempSync(join(tmpdir(), 'voice-loud-'));
  try {
    const raw = join(dir, 'in.raw'), dst = join(dir, 'out.m4a');
    writeFileSync(raw, out);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', '44100', '-ac', '1', '-i', raw, '-c:a', 'aac', '-b:a', '48k', '-ar', '44100', '-ac', '1', '-movflags', '+faststart', dst]);
    const res = readFileSync(dst);
    return { buf: res, changed: true, before: loudStats(buf), after: loudStats(res) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// ---- 명령줄: 편집기 기본 음성 목록(#v32-voices)을 재고 --apply 면 고쳐 씀 ----
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const STUDIO = join(process.cwd(), 'studio', 'index.html');
  const apply = process.argv.includes('--apply');
  const html = readFileSync(STUDIO, 'utf8');
  const open = '<script id="v32-voices" type="application/json">';
  const a = html.indexOf(open), b = html.indexOf('</script>', a);
  if (a < 0 || b < 0) throw new Error('편집기에서 기본 음성 목록(#v32-voices)을 못 찾음');
  const seed = JSON.parse(html.slice(a + open.length, b));
  if (process.argv.includes('--ends')) { // 끝 끊김만 보고 (고치기는 yarn studio-voices --redo-ends — 엔진으로 다시 만듦)
    const rows = seed.list.map((x) => ({ x, cut: endCut(Buffer.from(String(x.data).slice(String(x.data).indexOf(',') + 1), 'base64')) })).filter((r) => r.cut >= END_CUT_MAX).sort((p, q) => q.cut - p.cut);
    for (const r of rows) console.log(`${r.cut.toFixed(1).padStart(5)}dB  ${String(r.x.text).replace(/\n/g, ' / ').slice(0, 50)}`);
    console.log(rows.length ? `\n끝이 끊기는 음성 ${rows.length}개 (${END_CUT_MAX}dB 기준) — 고치려면 yarn studio-voices --redo-ends` : `✓ 끝이 끊기는 음성 없음 (${seed.list.length}개)`);
    process.exit(0);
  }
  if (process.argv.includes('--loud')) { // 큰 음절: 보고만 / --loud --apply 면 낮춰 고쳐 씀
    let n = 0;
    for (const x of seed.list) {
      const buf = Buffer.from(String(x.data).slice(String(x.data).indexOf(',') + 1), 'base64');
      const st = loudStats(buf), always = LOUD_ALWAYS.includes(x.text);
      if (st.run < LOUD_RUN_MAX && !(always && st.run >= 3)) continue; // 짚은 문장도 이미 낮췄으면(3dB 아래) 그대로
      n++;
      const line = `${st.run.toFixed(1).padStart(4)}dB (가장 큰 칸 ${st.mx.toFixed(1)})${always ? ' [본인이 짚음]' : ''}  ${String(x.text).replace(/\n/g, ' / ').slice(0, 46)}`;
      if (!apply) { console.log('큼  ' + line); continue; }
      const r = levelLoud(buf);
      if (!r.changed) { console.log('그대로 ' + line); continue; }
      x.data = 'data:audio/mp4;base64,' + r.buf.toString('base64');
      x.size = r.buf.length;
      x.mime = 'audio/mp4';
      console.log(`고침 ${line}  → ${r.after.run.toFixed(1)}dB (가장 큰 칸 ${r.after.mx.toFixed(1)})`);
    }
    if (!n) { console.log(`✓ 큰 음절 없음 (${seed.list.length}개, ${LOUD_RUN_MAX}dB 기준)`); process.exit(0); }
    if (!apply) { console.log(`\n${n}개 — 고치려면 --loud --apply`); process.exit(0); }
    const json = JSON.stringify(seed);
    if (json.includes('</')) throw new Error('목록에 </ 가 들어 있어 스크립트가 끊김');
    writeFileSync(STUDIO, html.slice(0, a + open.length) + json + html.slice(b));
    console.log(`\n✓ ${n}개 고침 → studio/index.html (다음: yarn studio-golden check · yarn test:studio)`);
    process.exit(0);
  }
  let hit = 0;
  for (const x of seed.list) {
    const buf = Buffer.from(String(x.data).slice(String(x.data).indexOf(',') + 1), 'base64');
    const st = peakStats(buf);
    if (st.ratio <= PEAK_RATIO_MAX) continue;
    hit++;
    const line = `${st.ratio.toFixed(2)}배 (최고 ${st.peak.toFixed(2)} / 보통 ${st.med.toFixed(2)})  ${String(x.text).replace(/\n/g, ' / ').slice(0, 50)}`;
    if (!apply) { console.log('튐  ' + line); continue; }
    const r = tamePeaks(buf);
    x.data = 'data:audio/mp4;base64,' + r.buf.toString('base64');
    x.size = r.buf.length;
    x.mime = 'audio/mp4';
    console.log(`고침 ${line}  → ${r.after.ratio.toFixed(2)}배`);
  }
  if (!hit) { console.log(`✓ 튀는 음성 없음 (${seed.list.length}개, ${PEAK_RATIO_MAX}배 기준)`); process.exit(0); }
  if (!apply) { console.log(`\n${hit}개 — 고치려면 --apply`); process.exit(0); }
  const json = JSON.stringify(seed);
  if (json.includes('</')) throw new Error('목록에 </ 가 들어 있어 스크립트가 끊김');
  writeFileSync(STUDIO, html.slice(0, a + open.length) + json + html.slice(b));
  console.log(`\n✓ ${hit}개 고침 → studio/index.html (다음: yarn studio-golden check · yarn test:studio)`);
}
