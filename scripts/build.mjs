import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { curriculum, grades } from '../site/curriculum.js';
import { catalogSizeWarningBytes, maxCatalogBytes, parseCatalog, publishedCatalogUrl } from '../site/catalog.js';
import { encodeCatalogIndex } from '../site/catalog-index.js';

const input = process.env.CATALOG_FILE || new URL('../catalog/videos.csv', import.meta.url);
const staging = new URL('../dist/', import.meta.url);
const csv = await readFile(input);
const records = parseCatalog(csv.toString('utf8'));
const publicUrl = process.env.PUBLIC_CATALOG_CSV_URL;
const catalogSource = publicUrl ? publishedCatalogUrl(publicUrl).href : undefined;

const covered = new Set(records.flatMap((video) => video.classes.map(({ grade, subject }) => grade + ':' + subject)));
const expected = grades.flatMap((grade) => curriculum[grade].map((subject) => grade + ':' + subject));
const missing = expected.filter((pair) => !covered.has(pair));

await mkdir(staging, { recursive: true });
const catalog = JSON.stringify({ videos: records, source: catalogSource }) + '\n';
const catalogRevision = createHash('sha256').update(catalog).digest('hex').slice(0, 16);
const { index, tips } = encodeCatalogIndex(records, catalogRevision, catalogSource);
const catalogIndex = JSON.stringify(index) + '\n';
const revision = createHash('sha256');
const scripts = ['app.js', 'curriculum.js', 'catalog.js', 'catalog-index.js', 'collections.js', 'lesson-tools.js', 'ys-install.js', 'ys-qr.js'];
const modules = new Map(await Promise.all(scripts.map(async (name) => [
  name, await readFile(new URL('../site/' + name, import.meta.url), 'utf8'),
])));
const moduleVersion = createHash('sha256').update(JSON.stringify([...modules])).digest('hex').slice(0, 12);
const style = await readFile(new URL('../site/style.css', import.meta.url));
const styleVersion = createHash('sha256').update(style).digest('hex').slice(0, 12);
for (const name of ['index.html', 'style.css', ...scripts]) {
  let asset = name === 'style.css' ? style : modules.get(name) ?? await readFile(new URL('../site/' + name, import.meta.url));
  if (name === 'index.html') {
    asset = asset.toString('utf8').replace(/src="\.\/(app|ys-install|ys-qr)\.js"/g, 'src="./$1.js?v=' + moduleVersion + '"')
      .replace('href="./style.css"', 'href="./style.css?v=' + styleVersion + '"');
    if (catalogSource) {
      const escaped = catalogSource.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      asset = asset.replace('<meta name="lesson-catalog-source" content="">',
        '<meta name="lesson-catalog-source" content="' + escaped + '">');
    }
  } else if (modules.has(name)) {
    asset = asset.replace(/(from '\.\/(?:curriculum|catalog|catalog-index|collections|lesson-tools)\.js)'/g, '$1?v=' + moduleVersion + "'");
  }
  await writeFile(new URL(name, staging), asset);
  revision.update(name + '\0').update(asset).update('\0');
}
// 엽쌤 앱 공통 파일(앱 설치·QR·공유 그림·아이콘·서비스 워커)
const sharedFiles = ['qr.svg', 'og-image.jpg', 'classroom-studio.webp', 'manifest.webmanifest', 'sw.js', 'textbook-units.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
await mkdir(new URL('icons/', staging), { recursive: true });
for (const name of sharedFiles) {
  let asset = await readFile(new URL('../site/' + name, import.meta.url));
  if (name === 'sw.js') {
    const offlineAssets = ['./classroom-studio.webp', './style.css?v=' + styleVersion,
      ...scripts.map((script) => './' + script + '?v=' + moduleVersion)];
    asset = asset.toString('utf8').replace('const ASSETS = [];', 'const ASSETS = ' + JSON.stringify(offlineAssets) + ';');
  }
  await writeFile(new URL(name, staging), asset);
  revision.update(name + '\0').update(asset).update('\0');
}
await writeFile(new URL('videos.json', staging), catalog);
await writeFile(new URL('catalog-index.json', staging), catalogIndex);
const tipsFolder = new URL('catalog-tips/' + catalogRevision + '/', staging);
await mkdir(tipsFolder, { recursive: true });
await Promise.all(tips.map((entries, shard) => writeFile(new URL(shard + '.json', tipsFolder),
  JSON.stringify({ revision: catalogRevision, entries }) + '\n')));
const builtAt = new Date().toISOString();
await writeFile(new URL('catalog-status.csv', staging), 'count,builtAt\n' + records.length + ',' + builtAt + '\n');
await writeFile(new URL('revision.txt', staging), revision.update(catalog).update(catalogIndex).digest('hex') + '\n');
console.log('영상 ' + records.length + '건 · 학년–분류 ' + covered.size + '/' + expected.length + '개 조합');
if (missing.length) console.warn('자료가 없는 학년–분류 ' + missing.join(', '));
if (csv.byteLength >= catalogSizeWarningBytes) {
  console.warn('공개 CSV 크기 ' + csv.byteLength + '바이트 / 제한 ' + maxCatalogBytes + '바이트');
}
