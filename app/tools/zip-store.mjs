// ZIP 묶기 (압축 없이 저장만) — tools/deliver.mjs · tools/hospital-zip.mjs 가 같이 씀
//   설치 파일·포터블 exe 는 이미 압축돼 있어 줄지 않으므로 묶기만 함. 파일 이름은 UTF-8 표시를 켜서 어느 PC에서도 한글이 안 깨짐
//   한계: 파일 하나·전체가 4GB 아래 (ZIP64 안 씀). 지금 편집기 exe 는 약 500MB
import { closeSync, openSync, writeSync } from 'node:fs';
import { crc32 } from 'node:zlib';

function dosTime(d) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** entries = [{ name, data: Buffer }] → target 에 ZIP 으로 씀 */
export function writeZip(target, entries) {
  const fd = openSync(target, 'w');
  const central = [];
  let offset = 0;
  try {
    for (const e of entries) {
      const name = Buffer.from(e.name, 'utf8');
      const { time, date } = dosTime(new Date());
      const crc = crc32(e.data);
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0);
      head.writeUInt16LE(20, 4); // 필요한 버전 2.0
      head.writeUInt16LE(0x0800, 6); // 이름이 UTF-8
      head.writeUInt16LE(0, 8); // 압축 안 함
      head.writeUInt16LE(time, 10);
      head.writeUInt16LE(date, 12);
      head.writeUInt32LE(crc, 14);
      head.writeUInt32LE(e.data.length, 18);
      head.writeUInt32LE(e.data.length, 22);
      head.writeUInt16LE(name.length, 26);
      writeSync(fd, head);
      writeSync(fd, name);
      writeSync(fd, e.data);
      central.push({ name, crc, size: e.data.length, time, date, offset });
      offset += 30 + name.length + e.data.length;
    }
    const start = offset;
    for (const c of central) {
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50, 0);
      head.writeUInt16LE(20, 4);
      head.writeUInt16LE(20, 6);
      head.writeUInt16LE(0x0800, 8);
      head.writeUInt16LE(0, 10);
      head.writeUInt16LE(c.time, 12);
      head.writeUInt16LE(c.date, 14);
      head.writeUInt32LE(c.crc, 16);
      head.writeUInt32LE(c.size, 20);
      head.writeUInt32LE(c.size, 24);
      head.writeUInt16LE(c.name.length, 28);
      head.writeUInt32LE(c.offset, 42);
      writeSync(fd, head);
      writeSync(fd, c.name);
      offset += 46 + c.name.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - start, 12);
    end.writeUInt32LE(start, 16);
    writeSync(fd, end);
  } finally {
    closeSync(fd);
  }
}
