function validateCatalogSync_(current, previous) {
  const published = [CATALOG_HEADERS];
  const issues = [];
  let bytes = catalogCsvRowBytes_(CATALOG_HEADERS);
  const issue = (code, tab, row, field, message) => issues.push({ code, tab, row, field, message });
  const report = () => ({ published, issues, bytes });

  if (JSON.stringify(current[0]) !== JSON.stringify(MANAGEMENT_HEADERS)) {
    issue('header', MANAGEMENT_TAB, 1, '열 제목', '공개 상태부터 종료(초)까지 열 제목과 순서를 확인하세요.');
  }
  if (previous.length && JSON.stringify(previous[0]) !== JSON.stringify(CATALOG_HEADERS)) {
    issue('header', PUBLIC_TAB, 1, '열 제목', '기존 사이트 공개목록의 열 제목과 순서를 확인하세요.');
  }
  if (issues.length) return report();

  const baseline = new Map();
  for (let index = 1; index < previous.length; index++) {
    const cells = previous[index];
    if (cells.every((cell) => !cell.trim())) continue;
    const id = catalogYoutubeId_(cells[0].trim());
    if (!id || baseline.has(id)) {
      issue('baseline', PUBLIC_TAB, index + 1, '유튜브 링크', '기존 공개목록에서 주소가 잘못됐거나 중복됐습니다.');
    } else {
      baseline.set(id, { row: index + 1, cells });
    }
  }
  if (issues.length) return report();

  const selected = new Map();
  const excluded = new Map();
  const canonical = new Map(CATALOG_UNIT_REFERENCE.map(([key, units]) => [key, new Set(units)]));
  for (let index = 1; index < current.length; index++) {
    const [status, ...raw] = current[index];
    const row = index + 1;
    const cells = raw.map((cell) => cell.trim());
    const id = catalogYoutubeId_(cells[0]);
    if (status !== PUBLIC_STATUS) {
      if (id && baseline.has(id)) {
        const matching = excluded.get(id) || [];
        matching.push({ row, status });
        excluded.set(id, matching);
      }
      continue;
    }

    published.push(raw);
    bytes += catalogCsvRowBytes_(raw);
    if (id) {
      if (selected.has(id)) {
        issue('duplicate', MANAGEMENT_TAB, row, '유튜브 링크', selected.get(id) + '행의 공개 영상과 같은 영상입니다.');
      } else {
        selected.set(id, row);
      }
    }
    try {
      const mapping = catalogRowMapping_(cells, id);
      const old = baseline.get(id)?.cells;
      if (catalogMappingChanged_(cells, mapping, old)) {
        for (const course of mapping.classes) {
          const key = course.grade + '|' + course.subject;
          const reference = canonical.get(key);
          if (!reference) continue;
          const assigned = mapping.units.filter((unit) => unit.grade === course.grade && unit.subject === course.subject);
          if (!assigned.length || assigned.some((unit) => !reference.has(unitKey(unit)))) {
            issue('unit', MANAGEMENT_TAB, row, '학년·교과 / 학기 / 단원',
              course.grade + '학년 ' + course.subject + '의 단원 연결을 사이트 단원별 자료 현황의 아이스크림 교과서 기준과 맞춰 주세요.');
          }
        }
      }
    } catch (error) {
      if (!error.field) throw error;
      issue('row', MANAGEMENT_TAB, row, error.field, error.message);
    }
  }

  for (const [id, entry] of baseline) {
    if (selected.has(id)) continue;
    const matching = excluded.get(id) || [];
    if (matching.length === 1 && matching[0].status === PRIVATE_STATUS) continue;
    if (matching.length === 1) {
      issue('removal', MANAGEMENT_TAB, matching[0].row, '공개 상태', '기존 공개 영상입니다. 게시를 내리려면 비공개로 바꿔 주세요.');
    } else if (matching.length > 1) {
      for (const match of matching) {
        issue('removal', MANAGEMENT_TAB, match.row, '공개 상태', '같은 기존 영상이 여러 행에 있습니다. 게시를 내릴 행 하나를 비공개로 남겨 주세요.');
      }
    } else {
      issue('removal', PUBLIC_TAB, entry.row, '누락된 기존 영상',
        '영상 관리에 기존 영상(' + id + ') 행을 복원하세요. 게시를 내릴 영상이면 복원 후 비공개로 바꿔 주세요.');
    }
  }
  if (bytes > MAX_CATALOG_BYTES) {
    issue('size', MANAGEMENT_TAB, 0, 'CSV 용량', '공개 후보가 사이트의 CSV 용량 한도를 초과했습니다.');
  }
  return report();
}

function catalogMappingChanged_(cells, mapping, old) {
  if (!old) return true;
  if ([4, 8, 9].every((index) => cells[index] === old[index].trim())) return false;
  try {
    return JSON.stringify(mapping) !== JSON.stringify(catalogLessonMapping_(old.map((cell) => cell.trim())));
  } catch (error) {
    if (!error.field) throw error;
    return true;
  }
}

function catalogInputError_(field, message) {
  const error = new Error(message);
  error.field = field;
  throw error;
}

function catalogYoutubeId_(input) {
  const match = /^https:\/\/(youtu\.be|(?:www\.|m\.)?youtube\.com)(?::443)?(?=\/|\?|#|$)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/i
    .exec((input || '').replace(/[\t\r\n]/g, ''));
  if (!match) return '';
  const [, host, path, query = ''] = match;
  const segments = path.split('/').filter(Boolean);
  let id;
  if (host.toLowerCase() === 'youtu.be' && segments.length === 1) {
    id = segments[0];
  } else if (host.toLowerCase() !== 'youtu.be') {
    if (path === '/watch') {
      for (const pair of query.split('&')) {
        const [key, ...value] = pair.split('=');
        if (catalogQueryPart_(key) !== 'v') continue;
        id = catalogQueryPart_(value.join('='));
        break;
      }
    } else if (segments.length === 2 && ['shorts', 'embed', 'live'].includes(segments[0])) {
      id = segments[1];
    }
  }
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}

function catalogQueryPart_(value) {
  try { return decodeURIComponent(value.replace(/\+/g, ' ')); }
  catch { return ''; }
}

function catalogSeconds_(value, field, optional = false) {
  if (optional && !value) return null;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    catalogInputError_(field, '초 단위 정수로 입력하세요.');
  }
  return Number(value);
}

function catalogRowMapping_(cells, id) {
  for (const [index, field] of CATALOG_HEADERS.slice(0, 8).entries()) {
    if (!cells[index]) catalogInputError_(field, '필수 항목을 입력하세요.');
  }
  if (!id) catalogInputError_('유튜브 링크', 'HTTPS 유튜브 영상 주소를 확인하세요.');
  const duration = catalogSeconds_(cells[3], '영상 길이(초)');
  const start = catalogSeconds_(cells[11], '시작(초)', true);
  const end = catalogSeconds_(cells[12], '종료(초)', true);
  if (!duration || (start !== null && start >= duration)
      || (end !== null && (start === null || end <= start || end > duration))) {
    catalogInputError_('영상 길이 및 구간', '영상 길이와 시작·종료 시간을 확인하세요.');
  }
  const date = cells[7];
  const timestamp = Date.parse(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(timestamp)
      || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    catalogInputError_('마지막 확인일', '실제 날짜를 YYYY-MM-DD 형식으로 입력하세요.');
  }
  return catalogLessonMapping_(cells);
}

function catalogLessonMapping_(cells) {
  const [pairs, semester, unit] = [cells[4], cells[8], cells[9]];
  const labels = pairs.split('|').map((part) => part.trim());
  const classes = labels.map((label) => {
    const pair = /^([1-6])\s*학년\s*:\s*(.+)$/.exec(label);
    if (!pair || !CATALOG_CURRICULUM[pair[1]].includes(pair[2])) {
      catalogInputError_('학년·교과', '등록할 수 있는 학년·교과를 입력하세요. 예: 4학년:과학');
    }
    return { grade: pair[1], subject: pair[2] };
  });
  if (new Set(classes.map(({ grade, subject }) => grade + '|' + subject)).size !== classes.length) {
    catalogInputError_('학년·교과', '중복된 학년·교과 조합을 한 번만 입력하세요.');
  }
  if (!['', '1', '2'].includes(semester)) catalogInputError_('학기', '비우거나 1 또는 2를 입력하세요.');
  if (!unit) return { classes, units: [] };
  if (!/^[1-6]학년\s*:\s*[^=]+\s*=/.test(unit)) {
    return { classes, units: classes.map((course) => ({ ...course, term: semester, label: unit })) };
  }
  const units = unit.split('|').map((part) => {
    const match = /^([1-6])학년\s*:\s*([^=]+?)\s*=\s*([12])?\s*\/\s*(.+)$/.exec(part.trim());
    if (!match) catalogInputError_('단원', '학년·교과별 단원 형식을 확인하세요. 예: 4학년:과학=1/2. 물의 상태 변화');
    const [, grade, subject, term = '', label] = match;
    if (!classes.some((course) => course.grade === grade && course.subject === subject)
        || (semester && term && semester !== term)) {
      catalogInputError_('단원', '단원에 적은 학년·교과 또는 학기가 영상 분류와 일치해야 합니다.');
    }
    return { grade, subject, term: term || semester, label: label.trim() };
  });
  return { classes, units };
}

function catalogCsvRowBytes_(cells) {
  let bytes = cells.length + 1; // Field separators and CRLF.
  for (const cell of cells) {
    if (/[",\r\n]/.test(cell)) bytes += 2;
    for (const char of cell) {
      const point = char.codePointAt(0);
      bytes += point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4;
      if (char === '"') bytes++;
    }
  }
  return bytes;
}

function catalogSyncSelfChecks_() {
  const sample = ['https://www.youtube.com/watch?v=CatalogA001', '제목', '채널', '60', '1학년:국어',
    '주제', '활용 팁', '2026-01-01', '1', '1. 글자를 만들어요', '', '', ''];
  const baseline = [CATALOG_HEADERS, sample];
  const active = [PUBLIC_STATUS, ...sample];
  const duplicate = [...active];
  duplicate[1] = 'https://youtu.be/CatalogA001?si=example';
  const badUnit = [...active];
  badUnit[10] = '다른 학년의 단원';
  const badDate = [...active];
  badDate[8] = '2026-02-30';
  const privateRow = [PRIVATE_STATUS, ...sample];

  const checks = [
    [[[MANAGEMENT_HEADERS, active], baseline], ''],
    [[[MANAGEMENT_HEADERS, active, duplicate], baseline], 'duplicate'],
    [[[MANAGEMENT_HEADERS, badUnit], baseline], 'unit'],
    [[[MANAGEMENT_HEADERS, badDate], baseline], 'row'],
    [[[MANAGEMENT_HEADERS], baseline], 'removal'],
    [[[MANAGEMENT_HEADERS, privateRow], baseline], ''],
  ];
  for (const [[current, previous], expected] of checks) {
    if (validateCatalogSync_(current, previous).issues.map(({ code }) => code).join(',') !== expected) {
      throw new Error('공개 검수 자체 검증에 실패했습니다. 검사 유형: ' + (expected || '허용'));
    }
  }
  return checks.length;
}
