import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { catalogHeaders, catalogSizeWarningBytes, lessonUnits, maxCatalogBytes, parseCatalog,
  parseCatalogCsvRows } from '../site/catalog.js';
import { unitKey } from '../site/lesson-tools.js';

const usage = '사용법: npm run audit:catalog -- <후보.csv> [기준.csv|videos.json] [--approve 시작행-끝행] [--allow-removals]';
const count = (value) => value.toLocaleString('ko');
const classKey = ({ grade, subject }) => grade + '학년:' + subject;

function csvRows(rows) {
  return rows.map((row) => row.map((cell) => /[",\r\n]/.test(cell) ? '"' + cell.replaceAll('"', '""') + '"' : cell).join(','))
    .join('\r\n') + '\r\n';
}

function readCandidate(input, selection) {
  const [header] = parseCatalogCsvRows(input.split(/\r\n|[\r\n]/, 1)[0]);
  if (header?.[0] !== '공개 상태') {
    if (selection) throw new Error('--approve 옵션은 영상 관리 탭 CSV에만 적용할 수 있습니다.');
    return { input, bytes: Buffer.byteLength(input) };
  }
  const [, ...rows] = parseCatalogCsvRows(input);
  if (!isDeepStrictEqual(header.slice(1), catalogHeaders)) throw new Error('영상 관리 탭의 열 제목과 순서를 확인하세요.');
  let first = Infinity;
  let last = -Infinity;
  if (selection) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(selection);
    first = Number(match?.[1]);
    last = Number(match?.[2] ?? first);
    if (!Number.isInteger(first) || first < 2 || last < first || last > rows.length + 1) {
      throw new Error('--approve에는 영상 관리 탭의 유효한 행 번호나 범위를 지정하세요.');
    }
  }
  const selected = [];
  const output = rows.map((row, index) => {
    const rowNumber = index + 2;
    const staged = rowNumber >= first && rowNumber <= last;
    if (staged && row[0] !== '검수중') throw new Error('영상 관리 ' + rowNumber + '행이 검수중 상태가 아닙니다.');
    if (!staged && row[0] !== '공개') return [];
    const fields = row.slice(1);
    if (fields.every((cell) => !cell)) throw new Error('영상 관리 ' + rowNumber + '행에 영상 정보가 없습니다.');
    selected.push(fields);
    return fields;
  });
  // 빈 줄을 남겨 파서의 레코드 번호가 관리 시트의 행 번호와 일치하도록 한다.
  return { input: csvRows([catalogHeaders, ...output]), bytes: Buffer.byteLength(csvRows([catalogHeaders, ...selected])) };
}

async function readBaseline(path) {
  if (!path) return [];
  const input = await readFile(path, 'utf8');
  if (!path.toLowerCase().endsWith('.json')) return parseCatalog(input);
  const { videos } = JSON.parse(input.replace(/^\uFEFF/, ''));
  if (!Array.isArray(videos) || videos.some((video) => !/^[\w-]{11}$/.test(video?.id ?? '') || !Array.isArray(video.classes))) {
    throw new Error('비교 기준은 공개목록 CSV 또는 배포된 videos.json이어야 합니다.');
  }
  if (new Set(videos.map(({ id }) => id)).size !== videos.length) throw new Error('비교 기준에 중복 영상이 있습니다.');
  return videos;
}

function validateUnits(records, previous, rowById, reference) {
  const unitsByClass = new Map();
  for (const [grade, subject, term, label] of reference) {
    const key = classKey({ grade, subject });
    if (!unitsByClass.has(key)) unitsByClass.set(key, new Set());
    const units = unitsByClass.get(key);
    units.add(unitKey({ grade, subject, term, label }));
    units.add(unitKey({ grade, subject, term: '', label }));
  }
  const errors = [];
  for (const video of records) {
    const units = lessonUnits(video);
    const old = previous.get(video.id);
    if (old && isDeepStrictEqual(video.classes, old.classes) && isDeepStrictEqual(units, lessonUnits(old))) continue;
    for (const course of video.classes) {
      const key = classKey(course);
      if (!unitsByClass.has(key)) continue;
      const selected = units.filter((entry) => classKey(entry) === key);
      const invalid = selected.filter((entry) => !unitsByClass.get(key).has(unitKey(entry)));
      if (!selected.length || invalid.length) {
        errors.push('CSV ' + rowById.get(video.id) + '번째 레코드 · ' + key + ' · '
          + (invalid.map(({ term, label }) => [term && term + '학기', label].filter(Boolean).join(' ')).join(', ') || '단원 연결 없음'));
      }
    }
  }
  return errors;
}

async function run() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    approve: { type: 'string' }, 'allow-removals': { type: 'boolean' }, help: { type: 'boolean' },
  } });
  const [candidate, baseline] = positionals;
  if (values.help) return console.log(usage);
  if (!candidate || positionals.length > 2) throw new Error(usage);
  const [raw, before, textbook] = await Promise.all([
    readFile(candidate, 'utf8'),
    readBaseline(baseline),
    readFile(new URL('../site/textbook-units.json', import.meta.url), 'utf8').then(JSON.parse),
  ]);
  const { input, bytes } = readCandidate(raw, values.approve);
  const rowById = new Map();
  const records = parseCatalog(input, ({ id }, rowNumber) => rowById.set(id, rowNumber));
  const previous = new Map(before.map((video) => [video.id, video]));
  const added = records.filter(({ id }) => !previous.has(id));
  const changed = records.filter((video) => previous.has(video.id) && !isDeepStrictEqual(video, previous.get(video.id)));
  const removed = before.filter(({ id }) => !rowById.has(id));
  console.log('공개 후보 ' + count(records.length) + '편 · CSV ' + count(bytes) + ' / ' + count(maxCatalogBytes) + '바이트');
  if (baseline) {
    console.log('기준 ' + count(before.length) + '편 · 추가 ' + count(added.length) + ' · 변경 ' + count(changed.length)
      + ' · 삭제 ' + count(removed.length));
    for (const video of removed.slice(0, 10)) console.log('  삭제 · ' + video.id + ' · ' + video.title);
  }
  const errors = validateUnits([...added, ...changed], previous, rowById, textbook);
  if (errors.length) {
    console.error('교과서의 학년·교과·학기·단원과 맞지 않는 연결 ' + count(errors.length) + '건');
    console.error(errors.join('\n'));
  }
  if (removed.length && !values['allow-removals']) {
    errors.push('삭제 검토 필요');
    console.error('삭제한 영상이 맞는지 확인하세요. 의도한 삭제라면 --allow-removals로 다시 확인할 수 있습니다.');
  }
  if (bytes > maxCatalogBytes) {
    errors.push('크기 초과');
    console.error('공개 CSV가 사이트의 8MB 한도를 초과합니다.');
  } else if (bytes >= catalogSizeWarningBytes) {
    console.warn('공개 CSV가 사이트 용량 한도의 80%에 도달했습니다.');
  }
  if (errors.length) {
    process.exitCode = 1;
    return;
  }
  console.log(baseline ? '공개 전 검수 완료' : '공개 전 형식 검수 완료 · 비교 기준을 지정하면 추가·변경·삭제를 확인할 수 있습니다.');
}

try {
  await run();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
