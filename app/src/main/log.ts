// 로그 파일: %APPDATA%\병원 검사 연습\logs\app.log
// 문제가 생기면 이 파일을 보면 됨 (인터넷·같은 와이파이 필요 없음). 편집기 창(index.ts)과 콘텐츠 편집기 창(studio.ts)이 같이 씀
import { app } from 'electron';
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function logFolder(): string {
  return join(app.getPath('userData'), 'logs');
}

export function writeLog(level: string, message: string): void {
  const dir = logFolder();
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'app.log');
  // 1MB 가 넘으면 예전 것은 app.old.log 로
  if (existsSync(file) && statSync(file).size > 1024 * 1024) {
    renameSync(file, join(dir, 'app.old.log'));
  }
  appendFileSync(file, `${new Date().toISOString()} [${level}] ${message}\n`);
}
