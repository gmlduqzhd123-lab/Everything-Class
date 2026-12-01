import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { catalogHeaders, maxCatalogBytes, parseCatalog } from '../site/catalog.js';
import { prepareCatalogSync } from './prepare.mjs';

const publicId = 'fake-public-spreadsheet-test-id';
const privateId = 'fake-private-management-test-id';
const managementHeaders = ['공개 상태', ...catalogHeaders];
const first = [
  'https://www.youtube.com/watch?v=CatalogA001', '글자 만들기', '채널', '60', '1학년:국어',
  '글자', '수업 활용', '2026-01-01', '1', '1. 글자를 만들어요', '', '', '',
];
const second = first.with(0, 'https://youtu.be/CatalogB002');
const bundle = (await prepareCatalogSync()).replace('PASTE_PUBLIC_SPREADSHEET_ID', publicId);
const published = (...rows) => [catalogHeaders, ...rows];
const managed = (...rows) => [managementHeaders, ...rows];
const publicRow = (row) => ['공개', ...row];
const csv = (rows) => rows.map((row) => row.map((cell) => '"' + cell.replaceAll('"', '""') + '"').join(',')).join('\r\n');

function sheet(name, rows = []) {
  let capacity = Math.max(1, rows.length);
  return {
    rows: structuredClone(rows),
    writes: 0,
    inserts: 0,
    getName: () => name,
    getLastRow() {
      return this.rows.findLastIndex((row) => row.some(Boolean)) + 1;
    },
    getMaxRows: () => capacity,
    insertRowsAfter(after, count) {
      assert.equal(after, capacity);
      capacity += count;
      this.inserts++;
    },
    getRange(firstRow, firstColumn, count, width) {
      assert.equal(firstRow, 1);
      assert.equal(firstColumn, 1);
      assert(count > 0);
      return {
        getDisplayValues: () => this.rows.slice(0, count).map((row) =>
          Array.from({ length: width }, (_, column) => row[column] || '')),
        setValues: (cells) => {
          assert.equal(cells.length, count);
          this.rows = Array.from(cells, (row) => {
            assert.equal(row.length, width);
            assert(!row.some((cell) => cell.startsWith('=')));
            return Array.from(row, (cell) => cell.replace(/^'/, ''));
          });
          this.writes++;
        },
      };
    },
  };
}

function workbook(id, ...sheets) {
  const byName = new Map(sheets.map((tab) => [tab.getName(), tab]));
  return {
    getId: () => id,
    getSheetByName: (name) => byName.get(name),
    getSheets: () => [...byName.values()],
    insertSheet(name) {
      const tab = sheet(name);
      byName.set(name, tab);
      return tab;
    },
  };
}

function runtime(current, previous, { script = bundle } = {}) {
  const input = sheet('영상 관리', current);
  const output = sheet('사이트 공개목록', previous);
  const owner = workbook(privateId, input);
  const mirror = workbook(publicId, output);
  const logs = [];
  let locking = false;
  const scope = vm.createContext({
    source: owner,
    console: { log: (...message) => logs.push(message) },
    SpreadsheetApp: {
      openById: (id) => id === publicId ? mirror : owner,
      flush: () => assert(locking),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: () => privateId }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {
          assert(!locking);
          locking = true;
        },
        releaseLock: () => {
          assert(locking);
          locking = false;
        },
      }),
    },
  });
  vm.runInContext(script, scope);
  return { input, owner, mirror, output, logs, scope, run: (command) => vm.runInContext(command, scope) };
}

test('reports the management row for a normalized duplicate and preserves the prior public mirror', () => {
  const duplicate = first.with(0, 'https://www.youtube.com/live/CatalogA001?feature=shared');
  const app = runtime(managed(publicRow(first), publicRow(second), publicRow(duplicate)), published(first));
  assert.equal(app.run('copyPublishedCatalog_(source)'), false);
  assert.equal(app.output.writes, 0);
  assert.equal(app.output.inserts, 0);
  assert.deepEqual(app.output.rows, published(first));
  assert.equal(app.mirror.getSheets().length, 1);
  const report = app.owner.getSheetByName('공개 검수');
  assert.equal(report.rows[0][1], '게시 보류');
  assert.deepEqual(report.rows[4], ['영상 관리', '4', '유튜브 링크', '2행의 공개 영상과 같은 영상입니다.']);
  app.run('syncCatalogOnSchedule()');
  assert.equal(report.writes, 1);
});

test('adds vetted rows, preserves multiline and formula-like display strings and recovers from a stale report', () => {
  const newVideo = second.with(1, '=글자 활동').with(6, '수업에 활용\n그림으로 "글자" 읽기').with(10, "'문자");
  const badDate = newVideo.with(7, '2026-02-30');
  const app = runtime(managed(publicRow(first), publicRow(badDate)), published(first));
  assert.equal(app.run('copyPublishedCatalog_(source)'), false);
  assert.equal(app.owner.getSheetByName('공개 검수').rows[4][2], '마지막 확인일');
  app.input.rows = managed(publicRow(first), publicRow(newVideo));
  app.run('syncCatalogOnSchedule()');
  assert.equal(app.output.inserts, 1);
  assert.equal(app.output.writes, 1);
  assert.deepEqual(app.output.rows, published(first, newVideo));
  assert.equal(parseCatalog(csv(app.output.rows)).length, 2);
  const report = app.owner.getSheetByName('공개 검수');
  assert.equal(report.rows[0][1], '게시 반영');
  assert(report.rows[4].every((cell) => !cell));
  app.run('syncCatalogOnSchedule()');
  assert.equal(app.output.writes, 1);
  assert.equal(report.writes, 2);
});

test('requires canonical linkage on new or reclassified rows while accepting unchanged legacy mappings', () => {
  const legacy = first.with(9, '이전 교과서 단원');
  const review = runtime(managed(publicRow(legacy.with(1, '수정한 제목'))), published(legacy));
  assert.equal(review.run('copyPublishedCatalog_(source)'), true);
  review.input.rows = managed(publicRow(legacy.with(8, '2')));
  assert.equal(review.run('copyPublishedCatalog_(source)'), false);
  assert.equal(review.owner.getSheetByName('공개 검수').rows[4][2], '학년·교과 / 학기 / 단원');
  review.input.rows = managed(publicRow(legacy), publicRow(second.with(9, '')));
  assert.equal(review.run('copyPublishedCatalog_(source)'), false);
  assert.equal(review.output.writes, 1);
  const equivalent = first.with(8, '').with(9, '1학년:국어=1/1. 글자를 만들어요');
  const app = runtime(managed(publicRow(equivalent)), published(first));
  assert.equal(app.run('copyPublishedCatalog_(source)'), true);
});

test('blocks a missing or staged published row and accepts explicit private status by the same video ID', () => {
  const app = runtime(managed(publicRow(second)), published(first, second));
  assert.equal(app.run('copyPublishedCatalog_(source)'), false);
  const report = app.owner.getSheetByName('공개 검수');
  assert.equal(report.rows[4][0], '사이트 공개목록');
  assert.match(report.rows[4][3], /CatalogA001/);
  app.input.rows = managed(['검수중', ...first], publicRow(second));
  assert.equal(app.run('copyPublishedCatalog_(source)'), false);
  assert.deepEqual(report.rows[4].slice(0, 3), ['영상 관리', '2', '공개 상태']);
  app.input.rows = managed(['비공개', ...first.with(0, 'https://youtu.be/CatalogA001')], publicRow(second));
  assert.equal(app.run('copyPublishedCatalog_(source)'), true);
  assert.equal(app.output.writes, 1);
  assert.equal(app.output.getLastRow(), 2);
  assert.deepEqual(app.output.rows.slice(0, 2), published(second));
});

test('counts UTF-8 CSV escaping and blocks a public candidate over the site limit', () => {
  const row = ['가😀', '"ad"\n', 'a,bc'];
  const app = runtime(managed(publicRow(first), publicRow(second)), published(first), {
    script: bundle.replace('const MAX_CATALOG_BYTES = ' + maxCatalogBytes + ';', 'const MAX_CATALOG_BYTES = 400;'),
  });
  app.scope.example = row;
  const expected = Buffer.byteLength('가😀,"""ad""\n","a,bc"\r\n');
  assert.equal(app.run('catalogCsvRowBytes_(example)'), expected);
  assert.equal(app.run('copyPublishedCatalog_(source)'), false);
  assert.equal(app.owner.getSheetByName('공개 검수').rows[4][2], 'CSV 용량');
  assert.equal(app.output.writes, 0);
});

test('the Apps Script verification entry point reads without touching either workbook', () => {
  const app = runtime(managed(publicRow(first)), published(first));
  app.run('verifyCatalogSyncGuard()');
  assert.deepEqual(app.logs[0].slice(1), [1, 1, 0, 6]);
  assert.equal(app.owner.getSheets().length, 1);
  assert.equal(app.output.writes, 0);
  assert.equal(app.output.inserts, 0);
});
