const PUBLIC_SPREADSHEET_ID = 'PASTE_PUBLIC_SPREADSHEET_ID';
const MANAGEMENT_TAB = '영상 관리';
const PUBLIC_TAB = '사이트 공개목록';
const REPORT_TAB = '공개 검수';
const PUBLIC_STATUS = '공개';
const PRIVATE_STATUS = '비공개';
const MANAGEMENT_HEADERS = ['공개 상태', ...CATALOG_HEADERS];
const MAX_REPORT_ISSUES = 200;

/**
 * Run once in the Apps Script project bound to the private management workbook.
 * Re-running replaces only the triggers created by this installer.
 */
function installCatalogSync() {
  const source = SpreadsheetApp.getActiveSpreadsheet();
  copyPublishedCatalog_(source);
  PropertiesService.getScriptProperties().setProperty('MANAGEMENT_SPREADSHEET_ID', source.getId());

  const handlers = ['syncCatalogAfterEdit', 'syncCatalogOnSchedule'];
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (handlers.includes(trigger.getHandlerFunction())) ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger('syncCatalogAfterEdit').forSpreadsheet(source).onEdit().create();
  ScriptApp.newTrigger('syncCatalogOnSchedule').timeBased().everyMinutes(5).create();
}

function syncCatalogAfterEdit(event) {
  if (event.range.getSheet().getName() === MANAGEMENT_TAB && event.range.getColumn() <= MANAGEMENT_HEADERS.length) {
    copyPublishedCatalog_(event.source);
  }
}

function managedSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('MANAGEMENT_SPREADSHEET_ID');
  if (!id) throw new Error('installCatalogSync를 먼저 실행하세요.');
  return SpreadsheetApp.openById(id);
}

function syncCatalogOnSchedule() {
  copyPublishedCatalog_(managedSpreadsheet_());
}

function catalogSheets_(source) {
  if (!source) throw new Error('비공개 관리 시트에 연결된 Apps Script에서 실행하세요.');
  if (!/^[\w-]{25,}$/.test(PUBLIC_SPREADSHEET_ID) || source.getId() === PUBLIC_SPREADSHEET_ID) {
    throw new Error('별도 사이트 공개목록 스프레드시트 ID를 설정하세요.');
  }
  const input = source.getSheetByName(MANAGEMENT_TAB);
  if (!input) throw new Error('영상 관리 탭을 찾을 수 없습니다.');

  const destination = SpreadsheetApp.openById(PUBLIC_SPREADSHEET_ID);
  const output = destination.getSheetByName(PUBLIC_TAB);
  if (!output || destination.getSheets().length !== 1) {
    throw new Error('사이트 공개목록 탭 하나만 있는 별도 스프레드시트를 사용하세요.');
  }
  return { input, output };
}

function sheetRows_(sheet, width) {
  const count = sheet.getLastRow();
  return count ? sheet.getRange(1, 1, count, width).getDisplayValues() : [];
}

function checkCatalogSheets_({ input, output }) {
  const previous = sheetRows_(output, CATALOG_HEADERS.length);
  const current = sheetRows_(input, MANAGEMENT_HEADERS.length);
  return { previous, ...validateCatalogSync_(current, previous) };
}

function copyPublishedCatalog_(source) {
  if (!source) throw new Error('비공개 관리 시트에 연결된 Apps Script에서 실행하세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheets = catalogSheets_(source);
    const result = checkCatalogSheets_(sheets);
    if (result.issues.length) {
      writeCatalogSyncReport_(source, '게시 보류', result);
      return false;
    }

    const { output } = sheets;
    const { previous, published } = result;
    const changed = JSON.stringify(previous) !== JSON.stringify(published);
    if (changed) {
      const count = Math.max(previous.length, published.length);
      const maxRows = output.getMaxRows();
      if (count > maxRows) output.insertRowsAfter(maxRows, count - maxRows);

      const blank = Array(CATALOG_HEADERS.length).fill('');
      const next = Array.from({ length: count }, (_, index) => (published[index] || blank).map(literalCell_));
      output.getRange(1, 1, count, CATALOG_HEADERS.length).setValues(next);
      SpreadsheetApp.flush();
    }
    writeCatalogSyncReport_(source, changed ? '게시 반영' : '변경 없음', result);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function literalCell_(value) {
  return /^[=']/.test(value) ? "'" + value : value;
}

function writeCatalogSyncReport_(source, status, { issues, published, previous, bytes }) {
  let report = source.getSheetByName(REPORT_TAB);
  if (!report) report = source.insertSheet(REPORT_TAB);
  const current = sheetRows_(report, 4);
  if (current.length && current[0][0] !== REPORT_TAB) {
    throw new Error('비공개 관리 문서의 ‘공개 검수’ 탭 이름이 이미 사용 중입니다.');
  }
  const over = Math.max(0, issues.length - MAX_REPORT_ISSUES);
  const message = issues.length
    ? '오류 ' + issues.length + '건' + (over ? ' (처음 ' + MAX_REPORT_ISSUES + '건 표시)' : '')
    : '오류 없음' + (bytes >= CATALOG_SIZE_WARNING_BYTES ? ' · 사이트 CSV 용량 한도의 80% 도달' : '');
  const rows = [
    [REPORT_TAB, status, '', message],
    ['이전 공개 편수', String(Math.max(0, previous.length - 1)), '공개 후보 편수', String(published.length - 1)],
    ['예상 CSV 바이트', String(bytes), '사이트 한도 바이트', String(MAX_CATALOG_BYTES)],
    ['대상 탭', '행', '항목', '확인 내용'],
    ...issues.slice(0, MAX_REPORT_ISSUES).map(({ tab, row, field, message }) => [tab, String(row || ''), field, message]),
  ];

  const before = current.map((row) => [...row]);
  if (before.length) before[0][2] = '';
  if (status === '변경 없음' && current[0]?.[1] === '게시 반영'
      && current[1]?.[3] === rows[1][3] && current[2]?.[1] === rows[2][1]) return;
  if (JSON.stringify(before) === JSON.stringify(rows)) return;
  rows[0][2] = new Date().toISOString();
  const blank = Array(4).fill('');
  const count = Math.max(current.length, rows.length);
  const next = Array.from({ length: count }, (_, index) => (rows[index] || blank).map(literalCell_));
  report.getRange(1, 1, count, 4).setValues(next);
}

/**
 * Read-only deployment verification. Reports totals and synthetic guard checks in the execution log.
 */
function verifyCatalogSyncGuard() {
  const result = checkCatalogSheets_(catalogSheets_(managedSpreadsheet_()));
  const verified = catalogSyncSelfChecks_();
  console.log('현재 공개 %d편, 공개 후보 %d편, 운영 검수 오류 %d건, 자체 검증 %d건 통과',
    Math.max(0, result.previous.length - 1), result.published.length - 1, result.issues.length, verified);
  if (result.issues.length) throw new Error('운영 데이터 검수 오류가 있습니다. 정기 동기화 후 비공개 검수 탭을 확인하세요.');
}
