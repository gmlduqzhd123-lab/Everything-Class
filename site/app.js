import { grades, curriculum, integrated, occasionSubject, subjectOptions } from './curriculum.js';
import { isCatalogResponseUrl, lessonStageNames, lessonStages, lessonUnits, occasionMonths, parseCatalog, playbackGuide,
  publishedCatalogRequestUrl, readCatalogCsv, recommendationStages, videoTypeNames, videoTypes } from './catalog.js';
import { catalogTipShard, decodeCatalogIndex } from './catalog-index.js';
import { backupSizeLimit, cleanVideoIds, collectionVideoLimit, exportLibrary, lessonPromptLimit, mergeLibrary, moveCollectionVideo,
  plannedClip, readCollections, readLibraryBackup, readSharedCollection, setSharedCollection } from './collections.js';
import { alternativeVideos, catalogClassification, compareClassifications, designatedAlternative, unitCoverage } from './lesson-tools.js';

const $ = (selector) => document.querySelector(selector);
const search = $('.search');
const query = $('#query');
const filters = $('#filters');
const subject = $('#subject');
const semester = $('#semester');
const occasionMonth = $('#occasion-month');
const unit = $('#unit');
const length = $('#length');
const lessonStage = $('#lesson-stage');
const videoType = $('#video-type');
const order = $('#order');
const activeFilters = $('#active-filters');
const quickFilters = $('#quick-filters');
const recommendations = $('#unit-recommendations');
const advancedFilters = $('#advanced-filters');
const toggleAdvanced = $('#toggle-advanced');
const compactFilters = matchMedia('(max-width: 560px)');
const results = $('#results');
const count = $('#results-count');
const libraryTitle = $('#library-title');
const moreRow = $('#more-row');
const detail = $('#detail');
const detailBody = $('#detail-body');
const toast = $('#toast');
const pageSize = 12;
const storageKey = 'everything-class-personal-v1';
const catalogSource = $('meta[name="lesson-catalog-source"]')?.content;
const savedPublicCache = 'everything-class-public-v1';
const catalogTipRequests = new Map();
let backupTipRequest;
const reportForm = 'https://docs.google.com/forms/d/e/1FAIpQLSdeZclUf1FV89rzR_OWGSq9zlNqvpNO8ICBQNZ5TrgkiyeB7A/viewform';
const unavailableVideos = new Set();
const playbackCheckDialog = $('#playback-check');
const playbackChecksKey = 'everything-class-playback-checks-v1';
const classroomPositionsKey = 'everything-class-classroom-positions-v1';
let currentPlaybackCheck;
const opsMatch = /^#ops=(\d{1,7}),(\d{1,7})$/.exec(location.hash);
const managementCounts = opsMatch ? opsMatch.slice(1).map(Number) : null;
const lengthLabels = { short: '3분 이하', medium: '3분 초과~10분', long: '10분 초과' };
const filterLabels = { q: '검색어', grade: '학년', subject: '교과·활동', semester: '학기',
  month: '활용 월', unit: '단원', length: '영상 길이', stage: '수업 단계', type: '영상 유형' };
const subjectPattern = [...subjectOptions].sort((a, b) => b.length - a.length)
  .map((name) => name.replace(/ /g, '\\s*')).join('|');
const searchFacets = new RegExp('(^|[\\s,])(?:([1-6])\\s*학년|([12])\\s*학기|('
  + subjectPattern + '))(?=$|[\\s,])', 'g');

let videos = [];
let videosById = new Map();
let loadState = 'loading';
let catalogLoading = false;
let catalogState = {};
let displayedRecords;
let textbookReference;
let textbookRequest;
let coverageRows;
let visible = pageSize;
let searchText = '';
let selectedUnit = '';
let currentMonth;
const personal = readPersonal();
let sharedCollection = readSharedCollection(new URLSearchParams(location.search), new URLSearchParams(location.hash.slice(1)));
let view = sharedCollection ? 'shelf' : 'browse';
let shelf = sharedCollection ? 'collections' : 'favorites';
let selectedCollectionId = personal.quickCollectionId || personal.collections[0]?.id;
let pickingVideo;
let player;
let playerApi;
let playerTimer;
let toastTimer;
let renderedVideo;
let updateOpenTip;
let detailReturn;
let classroom;
let shelfNeedsRender = false;

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function button(label, action, className = 'quiet') {
  const node = element('button', label, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function pageUrl() {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  return url;
}

function videoUrl(id) {
  const url = pageUrl();
  url.searchParams.set('video', id);
  return url;
}

function listUrl() {
  const url = pageUrl();
  for (const [key, value] of Object.entries(getFilters())) {
    if (value) url.searchParams.set(key, value);
  }
  return url;
}

function updateUrl(update, method = 'replaceState', newState = history.state) {
  const url = new URL(location.href);
  update(url.searchParams);
  if (!url.searchParams.has('bundle') || !url.hash.startsWith('#plan=')) url.hash = '';
  history[method](newState, '', url);
}

function subjectsFor(grade) {
  if (!curriculum[grade]) return subjectOptions;
  return subjectOptions.filter((name) => name === '통합교과'
    ? integrated.some((item) => curriculum[grade].includes(item))
    : curriculum[grade].includes(name));
}

function updateSubjectOptions(grade, desired) {
  const available = subjectsFor(grade);
  subject.replaceChildren(new Option('전체 교과·활동', ''), ...available.map((name) => new Option(name, name)));
  subject.value = available.includes(desired) ? desired : '';
}

function renderOccasionMonths() {
  currentMonth = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', month: 'numeric' }).format(new Date());
  for (let month = 1; month <= 12; month++) {
    const label = month + '월' + (String(month) === currentMonth ? ' · 이번 달' : '');
    occasionMonth.add(new Option(label, String(month)));
  }
  const shortcut = $('#current-occasion');
  const link = pageUrl();
  link.searchParams.set('subject', occasionSubject);
  link.searchParams.set('month', currentMonth);
  shortcut.href = link;
  shortcut.textContent = '이번 달 계기교육 · ' + currentMonth + '월';
  shortcut.hidden = false;
}

function updateMonthFilter(value) {
  const applicable = subject.value === occasionSubject;
  $('#occasion-month-field').hidden = !applicable;
  occasionMonth.disabled = !applicable;
  occasionMonth.value = applicable && /^(1[0-2]|[1-9])$/.test(value) ? value : '';
}

function renderGrades() {
  const nodes = ['', ...grades].map((grade) => {
    const label = element('label');
    const input = element('input');
    input.type = 'radio';
    input.name = 'grade';
    input.value = grade;
    input.checked = !grade;
    label.append(input, element('span', grade ? grade + '학년' : '전체'));
    return label;
  });
  $('#grades').replaceChildren(...nodes);
}

function getFilters() {
  return { q: searchText, grade: filters.elements.grade.value, subject: subject.value,
    semester: semester.value, month: occasionMonth.value, unit: selectedUnit, length: length.value,
    stage: lessonStage.value, type: videoType.value, order: order.value };
}

function restoreFilters(params) {
  applyFilters(Object.fromEntries(params));
}

function applyFilters(state) {
  const grade = grades.includes(state.grade) ? state.grade : '';
  searchText = query.value = (state.q || '').slice(0, 120);
  const gradeControl = [...filters.elements.grade].find((item) => item.value === grade);
  gradeControl.checked = true;
  updateSubjectOptions(grade, state.subject);
  semester.value = ['1', '2'].includes(state.semester) ? state.semester : '';
  length.value = Object.hasOwn(lengthLabels, state.length) ? state.length : '';
  lessonStage.value = lessonStageNames.includes(state.stage) ? state.stage : '';
  videoType.value = videoTypeNames.includes(state.type) ? state.type : '';
  order.value = state.order === 'short' ? 'short' : '';
  updateMonthFilter(state.month);
  updateUnitFilter(state.unit);
}

function saveFilters() {
  const state = getFilters();
  updateUrl((params) => {
    for (const [key, value] of Object.entries(state)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
  });
}

function changeFilters() {
  saveFilters();
  visible = pageSize;
  $('#list-actions .manual-link')?.remove();
  renderList();
}

function clearFilters() {
  applyFilters({});
  changeFilters();
  query.focus({ preventScroll: true });
}

function interpretSearch(value, state) {
  const input = value.normalize('NFKC').trim();
  const matches = [...input.matchAll(searchFacets)];
  const terms = matches.map(([, , grade, semester, subject]) => ({
    grade, semester, subject: subjectOptions.find((name) => subject && normalize(name) === normalize(subject)),
  }));
  const facets = {};
  for (const key of ['grade', 'semester', 'subject']) {
    const options = [...new Set(terms.map((term) => term[key]).filter(Boolean))];
    if (options.length === 1) facets[key] = options[0];
  }
  const available = subjectsFor(facets.grade || state.grade);
  if (facets.subject && !available.includes(facets.subject)) delete facets.subject;
  let index = 0;
  const q = input.replace(searchFacets, (match, prefix) => {
    const term = terms[index++];
    return Object.keys(facets).some((key) => facets[key] === term[key]) ? prefix : match;
  }).replace(/[\s,]+/g, ' ').trim();
  const next = { ...state, ...facets, q };
  if (next.grade !== state.grade || next.subject !== state.subject || next.semester !== state.semester) next.unit = '';
  return next;
}

function normalize(value) {
  return value.normalize('NFKC').toLocaleLowerCase('ko').replace(/\s+/g, '');
}

function inClass(item, state) {
  const inSubject = !state.subject || item.subject === state.subject
    || (state.subject === '통합교과' && integrated.includes(item.subject));
  return inSubject && (!state.grade || item.grade === state.grade);
}

function unitLabel({ term, label }) {
  return term ? term + '학기 · ' + label : label;
}

function matchingUnits(video, state) {
  return video.units.filter((entry) => inClass(entry, state)
    && (!state.semester || !entry.term || entry.term === state.semester));
}

function updateUnitFilter(desired) {
  const state = getFilters();
  const applicable = Boolean(state.grade && state.subject && state.subject !== occasionSubject);
  const terms = new Map([['1', new Set()], ['2', new Set()], ['', new Set()]]);
  if (applicable) {
    for (const video of videos) {
      for (const { term, label } of matchingUnits(video, state)) terms.get(term).add(label);
    }
  }
  const groups = [];
  for (const [term, labels] of terms) {
    if (!labels.size) continue;
    const group = element('optgroup');
    group.label = term ? term + '학기' : '학기 공통';
    const sorted = [...labels].sort((left, right) => left.localeCompare(right, 'ko', { numeric: true }));
    group.append(...sorted.map((label) => new Option(label, unitLabel({ term, label }))));
    groups.push(group);
  }
  const placeholder = loadState === 'loading' ? '단원을 불러오는 중' : groups.length ? '전체 단원' : '선택할 단원 없음';
  unit.replaceChildren(new Option(placeholder, ''), ...groups);
  $('#unit-field').hidden = !applicable;
  unit.disabled = !groups.length;
  unit.value = [...unit.options].some((option) => option.value === desired) ? desired : '';
  selectedUnit = applicable && loadState === 'loading' ? (desired || '') : unit.value;
}

function matches(video, state, words) {
  if (state.semester && video.semester && state.semester !== video.semester) return false;
  if (state.month && !video.months.includes(state.month)) return false;
  if (state.stage && !video.stages.includes(state.stage)) return false;
  if (state.type && !video.types.includes(state.type)) return false;
  if (state.length && (video.duration <= 180 ? 'short' : video.duration <= 600 ? 'medium' : 'long') !== state.length) return false;
  const eligible = video.classes.some((item) => {
    if (!inClass(item, state)) return false;
    if (!state.semester) return true;
    const units = video.units.filter((entry) => entry.grade === item.grade && entry.subject === item.subject);
    return !units.length || units.some((entry) => !entry.term || entry.term === state.semester);
  });
  if (state.unit && !matchingUnits(video, state).some((entry) => unitLabel(entry) === state.unit)) return false;
  return eligible && words.every((word) => video.search.includes(word));
}

function matchingVideos(state, sort = false) {
  const words = state.q.split(/\s+/).map(normalize).filter(Boolean);
  const matching = videos.filter((video) => matches(video, state, words));
  if (!sort) return matching;
  if (state.order === 'short') return matching.sort((a, b) => a.duration - b.duration);
  if (!words.length) return matching;
  const phrase = words.join('');
  const rank = (item) => 4 * Number(item.searchTitle.includes(phrase))
    + 2 * Number(item.searchUnit.includes(phrase))
    + words.filter((word) => item.searchTitle.includes(word)).length;
  return matching.map((item) => ({ item, score: rank(item) }))
    .sort((a, b) => b.score - a.score).map(({ item }) => item);
}

function stamp(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = String(seconds % 60).padStart(2, '0');
  return hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + remainder : minutes + ':' + remainder;
}

function fillThumbnail(img, id) {
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
}

function displayClasses(video, grade = '') {
  const chosen = grade ? video.classes.filter((item) => item.grade === grade) : video.classes;
  const bySubject = new Map();
  for (const item of chosen) {
    const group = bySubject.get(item.subject) || [];
    group.push(item.grade);
    bySubject.set(item.subject, group);
  }
  return [...bySubject].map(([name, group]) => group.sort().join('·') + '학년 ' + name);
}

function displayMonths(video) {
  return video.months.map((month) => month + '월').join('·');
}

function readPersonal() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    const collections = readCollections(data?.collections);
    const recentUnits = Array.isArray(data?.recentUnits) ? data.recentUnits
      .filter((entry) => grades.includes(entry?.grade) && subjectOptions.includes(entry.subject)
        && typeof entry.unit === 'string' && entry.unit && entry.unit.length <= 200)
      .map(({ grade, subject, unit }) => ({ grade, subject, unit })).slice(0, 3) : [];
    return { favorites: cleanVideoIds(data?.favorites), recent: cleanVideoIds(data?.recent).slice(0, 24),
      collections, recentUnits, quickCollectionId: collections.find(({ id }) => id === data?.quickCollectionId)?.id };
  } catch {
    return { favorites: [], recent: [], collections: [], recentUnits: [] };
  }
}

function storePersonal(data = personal) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(data));
    return true;
  } catch {
    $('#shelf-storage-status').textContent = '브라우저 저장을 사용할 수 없어 이 탭을 닫으면 변경 사항이 사라질 수 있습니다.';
    return false;
  }
}

function downloadLibrary() {
  const data = new Blob([exportLibrary(personal)], { type: 'application/json' });
  const url = URL.createObjectURL(data);
  const link = element('a');
  link.href = url;
  link.download = '초등-수업-대백과-영상함-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function restoreLibrary(file) {
  const status = $('#library-backup-status');
  status.hidden = false;
  status.textContent = '백업 파일을 확인하는 중입니다.';
  try {
    if (file.size > backupSizeLimit) throw new Error('large file');
    const backup = readLibraryBackup(await file.text());
    const merged = mergeLibrary(personal, backup);
    const added = [merged.favorites.length - personal.favorites.length, merged.collections.length - personal.collections.length];
    if ((added[0] || added[1]) && !storePersonal(merged)) {
      status.textContent = '브라우저에 저장할 수 없습니다. 파일을 보관한 뒤 다른 브라우저에서 다시 시도해 주세요.';
      return;
    }
    Object.assign(personal, merged);
    selectedCollectionId ??= personal.collections[0]?.id;
    renderList();
    status.textContent = added[0] || added[1] ? '즐겨찾기 ' + added[0] + '편과 꾸러미 ' + added[1] + '개를 추가했습니다.'
      : '백업의 즐겨찾기와 꾸러미가 이미 있습니다.';
  } catch {
    status.textContent = '초등 수업 대백과에서 내보낸 JSON 백업 파일을 선택해 주세요.';
  }
}

function updateSaveButton(node, video) {
  const saved = personal.favorites.includes(video.id);
  node.textContent = saved ? '저장됨' : '저장';
  node.setAttribute('aria-pressed', String(saved));
  node.setAttribute('aria-label', video.title + (saved ? ' 즐겨찾기에서 제거' : ' 즐겨찾기에 저장'));
}

function bindSaveButton(node, video) {
  node.dataset.saveId = video.id;
  updateSaveButton(node, video);
  node.addEventListener('click', () => {
    const index = personal.favorites.indexOf(video.id);
    if (index === -1) personal.favorites.unshift(video.id);
    else personal.favorites.splice(index, 1);
    storePersonal();
    for (const control of document.querySelectorAll('[data-save-id="' + video.id + '"]')) {
      updateSaveButton(control, video);
    }
    if (view === 'shelf' && shelf === 'favorites') {
      if (detail.open) shelfNeedsRender = true;
      else {
        renderList();
        libraryTitle.focus({ preventScroll: true });
      }
    }
  });
}

function rememberRecent(id) {
  if (personal.recent[0] === id) return;
  personal.recent = [id, ...personal.recent.filter((item) => item !== id)].slice(0, 24);
  storePersonal();
  if (view === 'shelf' && shelf === 'recent') shelfNeedsRender = true;
}

function openFromCard(event, video, link, autoplay) {
  if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  detailReturn = { link, x: window.scrollX, y: window.scrollY };
  updateUrl((params) => params.set('video', video.id), 'pushState', { fromList: true });
  syncDetail(autoplay);
}

function collectionView() {
  return view === 'shelf' && shelf === 'collections';
}

function activeCollection() {
  return sharedCollection || personal.collections.find(({ id }) => id === selectedCollectionId);
}

function leaveSharedCollection() {
  if (!sharedCollection) return;
  sharedCollection = null;
  updateUrl((params) => {
    params.delete('bundle');
    params.delete('name');
  });
}

function addCollection(name, ids = [], plans) {
  const collection = { id: crypto.randomUUID(), name, videos: [...ids], ...(plans && { plans: structuredClone(plans) }) };
  personal.collections.push(collection);
  selectedCollectionId = collection.id;
  storePersonal();
  return collection;
}

function classroomPositionKey(collection) {
  return collection.id ?? setSharedCollection(pageUrl(), collection).href;
}

function readClassroomPositions() {
  try {
    return new Map(JSON.parse(localStorage.getItem(classroomPositionsKey) ?? '[]'));
  } catch {
    return new Map();
  }
}

function classroomPosition(collection) {
  const position = readClassroomPositions().get(classroomPositionKey(collection));
  if (!position || !collection.videos.includes(position.slot) || !videosById.has(position.slot)
    || !videosById.has(position.id) || !Number.isFinite(position.time)) return undefined;
  return position;
}

function saveClassroomPosition(time) {
  if (!classroom || !Number.isFinite(time)) return;
  const { collection, index, videos: sequence, planVideos } = classroom;
  const key = classroomPositionKey(collection);
  const positions = readClassroomPositions();
  positions.delete(key);
  positions.set(key, { id: sequence[index], slot: planVideos[index], time: Math.floor(time) });
  try {
    localStorage.setItem(classroomPositionsKey, JSON.stringify([...positions].slice(-40)));
  } catch {}
}

function captureClassroomPosition() {
  if (classroom?.videos[classroom.index] !== renderedVideo || !player) return;
  try {
    const time = player.getCurrentTime();
    if (time > 0) saveClassroomPosition(time);
  } catch {}
}

function beginClassroom(collection, trigger, { replacements = new Map(), resume } = {}) {
  const playable = collection.videos.filter((id) => videosById.has(id));
  if (!playable.length) return false;
  classroom = { name: collection.name, videos: playable.slice(), planVideos: playable, collection, index: 0, resume };
  for (const [from, to] of replacements) {
    const index = classroom.planVideos.indexOf(from);
    if (index >= 0 && videosById.has(to) && !classroom.videos.includes(to)) {
      classroom.videos[index] = to;
    }
  }
  if (resume) {
    classroom.index = playable.indexOf(resume.slot);
    if (resume.id !== resume.slot) replaceClassroomVideo(resume.id);
  }
  detailReturn = { link: trigger, x: window.scrollX, y: window.scrollY };
  updateUrl((params) => params.set('video', classroom.videos[classroom.index]), 'pushState', { fromList: true });
  syncDetail(false, detail.open);
  return true;
}

function replaceClassroomVideo(id) {
  classroom.videos[classroom.index] = id;
  const remaining = classroom.videos.indexOf(id, classroom.index + 1);
  if (remaining !== -1) {
    classroom.videos.splice(remaining, 1);
    classroom.planVideos.splice(remaining, 1);
  }
}

function lessonBundleClip(video, position = classroom?.index) {
  const collection = classroom ? (classroom.planVideos[position] === video.id ? classroom.collection : undefined)
    : collectionView() ? activeCollection() : undefined;
  return plannedClip(collection, video);
}

function removeCollectionVideo(collection, id) {
  collection.videos = collection.videos.filter((item) => item !== id);
  if (collection.plans) delete collection.plans[id];
}

function openCollectionPicker(video) {
  pickingVideo = video;
  const select = $('#collection-destination');
  select.replaceChildren(new Option('새 꾸러미 만들기', ''),
    ...personal.collections.map(({ name, id }) => new Option(name, id)));
  select.value = personal.collections.some(({ id }) => id === selectedCollectionId) ? selectedCollectionId : '';
  $('#collection-destination-field').hidden = !personal.collections.length;
  $('#new-collection-name').value = '';
  $('#collection-picker-message').hidden = true;
  $('#collection-video-title').textContent = video.title;
  syncCollectionPicker();
  $('#collection-picker').showModal();
  (select.value ? select : $('#new-collection-name')).focus();
}

function syncCollectionPicker() {
  const existing = Boolean($('#collection-destination').value);
  $('#collection-name-field').hidden = existing;
  $('#new-collection-name').required = !existing;
}

function quickCollection() {
  return personal.collections.find(({ id }) => id === personal.quickCollectionId);
}

function bundleActions(video) {
  const actions = element('div', '', 'bundle-actions');
  actions.dataset.bundleVideo = video.id;
  const add = button('꾸러미에 넣기', () => {
    const current = quickCollection();
    if (!current || current.videos.length >= collectionVideoLimit && !current.videos.includes(video.id)) {
      openCollectionPicker(video);
      return;
    }
    if (!current.videos.includes(video.id)) addToBundle(current, video, add);
  }, 'quiet add-to-bundle');
  const other = button('다른 꾸러미', () => openCollectionPicker(video));
  other.setAttribute('aria-label', video.title + ' 다른 꾸러미 선택');
  actions.append(add, other);
  updateBundleActions(actions, video);
  return actions;
}

function updateBundleActions(actions, video) {
  const current = quickCollection();
  const [add, other] = actions.children;
  const saved = current?.videos.includes(video.id);
  const full = current?.videos.length >= collectionVideoLimit;
  const label = !current ? '꾸러미에 넣기' : saved ? '담음 · ' + current.name
    : full ? '꾸러미 선택' : current.name + '에 담기';
  add.textContent = label;
  add.setAttribute('aria-label', video.title + ' · ' + label);
  add.setAttribute('aria-disabled', String(Boolean(saved)));
  other.hidden = !current || full && !saved;
}

function addToBundle(current, video, trigger) {
  current.videos.push(video.id);
  personal.quickCollectionId = selectedCollectionId = current.id;
  const refresh = () => {
    storePersonal();
    for (const actions of document.querySelectorAll('[data-bundle-video]')) {
      const item = videosById.get(actions.dataset.bundleVideo);
      if (item) updateBundleActions(actions, item);
    }
    if (collectionView() && !sharedCollection) {
      if (detail.open) shelfNeedsRender = true;
      else renderList();
    }
  };
  refresh();
  showToast('‘' + current.name + '’에 담았습니다.', {
    label: '실행 취소', trigger, action: () => {
      removeCollectionVideo(current, video.id);
      refresh();
      showToast('영상 담기를 취소했습니다.');
    },
  });
}

function collectionNameForm(label, initial, submit) {
  const form = element('form', '', 'collection-editor');
  const input = element('input');
  input.type = 'text';
  input.required = true;
  input.maxLength = 50;
  input.value = initial;
  input.placeholder = '예: 4학년 과학 3차시';
  input.setAttribute('aria-label', '꾸러미 이름');
  const action = element('button', label, 'quiet');
  form.append(input, action);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (name) submit(name);
    else input.focus();
  });
  return form;
}

function openCollectionLessonEditor(collection, video, trigger) {
  const dialog = $('#lesson-bundle-editor');
  const plan = collection.plans?.[video.id];
  const content = element('div', '', 'detail-content');
  const header = element('div', '', 'detail-top');
  const heading = element('h2', '재생 구간·발문 편집');
  heading.id = 'lesson-bundle-title';
  header.append(heading, button('닫기', () => dialog.close()));
  const form = element('form', '', 'lesson-bundle-form');
  const times = element('div', '', 'lesson-bundle-times');
  function timeField(label, max, value) {
    const field = element('label', label);
    const input = element('input');
    input.type = 'number';
    input.min = '0';
    input.max = String(max);
    input.value = value ?? '';
    field.append(input);
    times.append(field);
    return input;
  }
  const startInput = timeField('시작 시간(초)', video.duration - 1, plan?.start);
  const endInput = timeField('종료 시간(초)', video.duration, plan?.end);
  const hint = element('p', '두 칸을 비우면 영상의 기본 재생 구간을 사용합니다. 전체 영상은 ' + stamp(video.duration) + '입니다.', 'detail-meta');
  const promptField = element('label', '수업 발문');
  const promptInput = element('textarea');
  promptInput.maxLength = lessonPromptLimit;
  promptInput.rows = 2;
  promptInput.value = plan?.prompt ?? '';
  promptField.append(promptInput);
  const error = element('p', '', 'lesson-bundle-error');
  error.setAttribute('role', 'alert');
  const save = element('button', '수업안 저장', 'primary');
  form.append(times, hint, promptField, error, save);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const start = startInput.value ? startInput.valueAsNumber : null;
    const end = endInput.value ? endInput.valueAsNumber : null;
    if (end !== null && end <= (start ?? 0)) {
      error.textContent = '종료 시간은 시작 시간보다 뒤여야 합니다.';
      endInput.focus();
      return;
    }
    const prompt = promptInput.value.trim();
    if (start !== null || end !== null || prompt) (collection.plans ??= {})[video.id] = { start, end, prompt };
    else if (collection.plans) delete collection.plans[video.id];
    const saved = storePersonal();
    dialog.close();
    renderList();
    document.getElementById(trigger.id)?.focus({ preventScroll: true });
    showToast(saved ? '수업안을 저장했습니다.' : '이 탭에 수업안을 적용했습니다. 브라우저에 저장할 수 없습니다.');
  });
  content.append(header, element('p', video.title, 'detail-meta'), form);
  dialog.replaceChildren(content);
  dialog.showModal();
  startInput.focus();
}

function renderCollections() {
  const current = activeCollection();
  const panel = element('section', '', 'collection-panel');
  libraryTitle.textContent = sharedCollection ? current.name : '수업 꾸러미';
  count.textContent = current ? current.videos.length + '편' : '';
  if (sharedCollection) {
    panel.append(button('이 꾸러미를 내 영상함에 복사', () => {
      addCollection(current.name, current.videos, current.plans);
      leaveSharedCollection();
      renderList();
      libraryTitle.focus({ preventScroll: true });
    }, 'primary'));
  } else {
    const actions = element('div', '', 'collection-bar collection-setup');
    if (personal.collections.length) {
      const select = element('select');
      select.setAttribute('aria-label', '내 꾸러미 선택');
      select.append(...personal.collections.map(({ name, id }) => new Option(name, id)));
      select.value = selectedCollectionId;
      select.addEventListener('change', () => {
        selectedCollectionId = select.value;
        renderList();
        results.querySelector('select')?.focus();
      });
      const field = element('label', '내 꾸러미', 'collection-select');
      field.append(select);
      actions.append(field);
    }
    actions.append(collectionNameForm('새 꾸러미', '', (name) => { addCollection(name); renderList(); libraryTitle.focus(); }));
    panel.append(actions);
  }
  if (!current) {
    panel.append(element('p', '새 꾸러미를 만든 뒤 영상 카드의 ‘꾸러미에 넣기’를 눌러 보세요.', 'detail-meta'));
    results.replaceChildren(panel);
    return;
  }
  if (!sharedCollection) {
    const actions = element('div', '', 'collection-bar collection-manage');
    actions.append(collectionNameForm('이름 바꾸기', current.name, (name) => {
      current.name = name;
      storePersonal();
      renderList();
      libraryTitle.focus();
    }));
    if (current.videos.length) {
      actions.append(button('꾸러미 링크 복사', () => copyLink(setSharedCollection(pageUrl(), current), actions)));
      if (Object.keys(current.plans ?? {}).length) {
        actions.append(element('p', '복사한 링크로 재생 구간과 수업 발문도 공유됩니다.', 'detail-meta'));
      }
    }
    panel.append(actions);
  }
  const playable = current.videos.filter((id) => videosById.has(id));
  if (playable.length) {
    const controls = element('div', '', 'collection-bar collection-stage-controls');
    const total = playable.reduce((sum, id) => sum + plannedClip(current, videosById.get(id)).duration, 0);
    const missing = current.videos.length - playable.length;
    const timing = '총 재생 ' + stamp(total) + (missing ? ' · 확인할 수 없는 영상 ' + missing + '편 제외' : '');
    const show = button('교실 화면 열기', () => beginClassroom(current, show), 'primary');
    const check = button('재생 점검', () => openPlaybackCheck(current, check));
    controls.append(element('strong', timing), show);
    const position = classroomPosition(current);
    if (position) {
      const resume = button('수업 이어 열기', () => beginClassroom(current, resume, { resume: position }));
      resume.title = videosById.get(position.id).title + ' · ' + stamp(position.time);
      controls.append(resume);
    }
    controls.append(check);
    panel.append(controls);
  }
  const list = element('ol', '', 'collection-list');
  current.videos.forEach((id, index) => {
    const video = videosById.get(id);
    const item = element('li');
    const row = element('div', '', 'collection-item');
    const identity = element('div', '', 'collection-video');
    if (video) {
      const clip = plannedClip(current, video);
      const link = element('a', video.title, 'card-title');
      link.href = videoUrl(id);
      link.addEventListener('click', (event) => openFromCard(event, video, link, true));
      const range = clip.start === null ? '' : stamp(clip.start) + '–' + stamp(clip.end ?? video.duration);
      identity.append(link, element('small', [video.stages.join(' · '), range, '재생 ' + stamp(clip.duration)].filter(Boolean).join(' · ')));
      if (clip.prompt) identity.append(element('p', '발문 · ' + clip.prompt, 'lesson-bundle-prompt'));
    } else identity.append(element('p', '공개 목록에서 찾을 수 없는 영상'));
    row.append(identity);
    if (!sharedCollection) {
      const tools = element('div', '', 'collection-order');
      const move = (label, delta) => {
        const control = button(label, () => {
          current.videos = moveCollectionVideo(current.videos, index, delta);
          storePersonal();
          renderList();
          results.querySelectorAll('.collection-list li')[index + delta]?.querySelector('a,button:not(:disabled)')?.focus();
        });
        control.disabled = index + delta < 0 || index + delta >= current.videos.length;
        control.setAttribute('aria-label', (video?.title || (index + 1) + '번째 영상') + ' ' + label);
        return control;
      };
      tools.append(move('위로', -1), move('아래로', 1), button('빼기', () => {
        removeCollectionVideo(current, id);
        storePersonal();
        renderList();
        libraryTitle.focus({ preventScroll: true });
      }));
      if (video) {
        const edit = button('재생 구간·발문 편집', () => openCollectionLessonEditor(current, video, edit));
        edit.id = 'lesson-plan-' + id;
        edit.setAttribute('aria-label', video.title + ' 재생 구간·발문 편집');
        tools.append(edit);
      }
      row.append(tools);
    }
    item.append(row);
    list.append(item);
  });
  panel.append(current.videos.length ? list : element('p', '영상 카드의 ‘꾸러미에 넣기’로 첫 영상을 추가하세요.', 'detail-meta'));
  results.replaceChildren(panel);
}

function createCard(video, state) {
  const card = $('#card-template').content.firstElementChild.cloneNode(true);
  const title = card.querySelector('.card-title');
  const image = card.querySelector('.card-image');
  title.textContent = video.title;
  for (const link of [title, image]) {
    link.href = videoUrl(video.id);
    link.addEventListener('click', (event) => openFromCard(event, video, link, link === image));
  }
  image.setAttribute('aria-label', video.title + ' 바로 재생');
  card.querySelector('.duration').textContent = stamp(video.duration);
  fillThumbnail(image.querySelector('img'), video.id);
  const badges = card.querySelector('.badges');
  const classes = displayClasses(video, state.grade).filter((label) => label !== state.grade + '학년 ' + state.subject);
  badges.append(...classes.map((label) => element('span', label, 'badge')),
    ...video.stages.map((label) => element('span', label, 'badge stage-badge')),
    ...video.types.map((label) => element('span', label, 'badge type-badge')));
  badges.hidden = !badges.childElementCount;
  const units = [...new Set(matchingUnits(video, state).map(unitLabel))];
  const topic = video.searchTitle.includes(normalize(video.topic || '')) ? '' : video.topic;
  const context = card.querySelector('.card-topic');
  context.textContent = [...(units.length ? units : [topic]), displayMonths(video)].filter(Boolean).join(' / ');
  context.hidden = !context.textContent;
  card.querySelector('.card-channel').textContent = video.channel;
  card.querySelector('.card-buttons').prepend(bundleActions(video));
  bindSaveButton(card.querySelector('.save-video'), video);
  return card;
}

function withoutFilter(state, key) {
  const next = { ...state, [key]: '' };
  if (key === 'subject') next.month = '';
  if (key === 'grade' || key === 'subject') next.unit = '';
  return next;
}

function removeFilter(state, key) {
  applyFilters(withoutFilter(state, key));
  changeFilters();
  (activeFilters.querySelector('button') || query).focus({ preventScroll: true });
}

function renderActiveFilters(state) {
  const labels = { q: state.q, grade: state.grade && state.grade + '학년', subject: state.subject,
    semester: state.semester && state.semester + '학기', month: state.month && state.month + '월',
    unit: state.unit, length: lengthLabels[state.length], stage: state.stage, type: state.type };
  const chips = Object.entries(labels).filter(([, name]) => name).map(([key, name]) => {
    const chip = button('', () => removeFilter(state, key), 'filter-chip');
    const cross = element('span', '×');
    cross.setAttribute('aria-hidden', 'true');
    chip.append(element('span', name), cross);
    chip.setAttribute('aria-label', name + ' ' + filterLabels[key] + ' 조건 지우기');
    return chip;
  });
  if (chips.length > 1) chips.push(button('모두 지우기', clearFilters, 'clear-filters'));
  activeFilters.hidden = !chips.length;
  activeFilters.replaceChildren(...chips);
}

function renderQuickFilters(state, matching, browsing) {
  quickFilters.replaceChildren();
  quickFilters.hidden = true;
  if (!browsing || loadState !== 'ready' || !state.unit) return;
  const options = [];
  const short = state.length === 'short';
  const shortCount = (state.length ? matchingVideos({ ...state, length: '' }) : matching)
    .filter((video) => video.duration <= 180).length;
  if (shortCount || short) options.push(['length', 'short', lengthLabels.short, shortCount]);
  const stageScope = state.stage ? matchingVideos({ ...state, stage: '' }) : matching;
  const stages = new Map();
  for (const video of stageScope) {
    for (const stage of video.stages) stages.set(stage, (stages.get(stage) ?? 0) + 1);
  }
  for (const stage of lessonStageNames) {
    const total = stages.get(stage) ?? 0;
    if (total || state.stage === stage) options.push(['stage', stage, stage, total]);
  }
  for (const [field, value, label, total] of options) {
    const active = state[field] === value;
    const control = button(label + ' ' + total.toLocaleString('ko') + '편', () => {
      applyFilters({ ...state, [field]: active ? '' : value });
      changeFilters();
      const next = [...quickFilters.children].find((item) => item.dataset.filter === field + value);
      (next || libraryTitle).focus({ preventScroll: true });
    }, 'quiet');
    control.dataset.filter = field + value;
    control.setAttribute('aria-pressed', String(active));
    quickFilters.append(control);
  }
  quickFilters.hidden = !options.length;
}

function renderRecentUnits(state, browsing) {
  const panel = $('#recent-units');
  panel.hidden = true;
  if (!browsing || loadState !== 'ready') return;
  if (state.unit) {
    const key = ({ grade, subject, unit }) => [grade, subject, unit].join('|');
    const recent = { grade: state.grade, subject: state.subject, unit: state.unit };
    if (personal.recentUnits[0] && key(personal.recentUnits[0]) === key(recent)) return;
    personal.recentUnits = [recent, ...personal.recentUnits.filter((item) => key(item) !== key(recent))].slice(0, 3);
    storePersonal();
    return;
  }
  const links = personal.recentUnits.filter((entry) => videos.some((video) =>
    matchingUnits(video, entry).some((item) => unitLabel(item) === entry.unit))).map((entry) => {
    const label = entry.grade + '학년 ' + entry.subject + ' · ' + entry.unit;
    const link = element('a', label, 'quiet');
    const url = pageUrl();
    url.search = new URLSearchParams(entry);
    link.href = url;
    link.addEventListener('click', (event) => {
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      applyFilters(entry);
      changeFilters();
      libraryTitle.focus({ preventScroll: true });
    });
    return link;
  });
  $('#recent-unit-links').replaceChildren(...links);
  panel.hidden = !links.length;
}

function renderEmpty(state) {
  const notice = element('div', '', 'empty');
  if (view === 'shelf') {
    notice.append(element('p', shelf === 'favorites'
      ? '영상의 저장 버튼을 누르면 여기에 모입니다.' : '재생한 영상이 여기에 표시됩니다.'),
    button('수업 영상 찾기', () => { showView('browse'); query.focus(); }));
  } else {
    notice.append(element('p', videos.length ? '조건에 맞는 영상이 없습니다.' : '공개된 영상이 아직 없습니다.'));
    const actions = element('div', '', 'empty-actions');
    const activeCount = Object.keys(filterLabels).filter((key) => state[key]).length;
    for (const key of ['unit', 'type', 'stage', 'length', 'semester', 'month', 'q', 'subject', 'grade']) {
      if (!state[key]) continue;
      const relaxed = withoutFilter(state, key);
      if (Object.keys(filterLabels).filter((field) => relaxed[field]).length !== activeCount - 1) continue;
      const alternatives = matchingVideos(relaxed).length;
      if (alternatives) actions.append(button(filterLabels[key] + ' 조건 풀기 (' + alternatives.toLocaleString('ko')
        + '편)', () => removeFilter(state, key)));
    }
    if (!actions.childElementCount && videos.length) {
      actions.append(button('검색어 바꾸기', () => { query.focus(); query.select(); }), button('조건 모두 지우기', clearFilters));
    }
    notice.append(actions);
  }
  results.replaceChildren(notice);
}

function showView(next) {
  const hadShared = Boolean(sharedCollection);
  if (next === 'browse') leaveSharedCollection();
  if (next !== view || hadShared && !sharedCollection) {
    view = next;
    visible = pageSize;
    renderList();
  }
}

function renderUnitRecommendations(matching, state) {
  const items = [];
  const selected = [];
  if (state.unit) {
    const seen = new Set();
    for (const stages of [['도입'], ['개념 설명', '활동'], ['정리']]) {
      const isEligible = (item) => !seen.has(item.id) && item.playback.status !== 'replace'
        && !unavailableVideos.has(item.id) && stages.some((stage) => item.recommendations.includes(stage));
      const video = matching.find((item) => isEligible(item) && item.tags.includes('우선추천')) ?? matching.find(isEligible);
      if (!video) continue;
      seen.add(video.id);
      selected.push(video);
      const stage = stages.find((name) => video.recommendations.includes(name));
      const item = element('li');
      const link = element('a', video.title, 'card-title');
      link.href = videoUrl(video.id);
      link.addEventListener('click', (event) => openFromCard(event, video, link, false));
      const play = button('재생', (event) => openFromCard(event, video, play, true), 'primary');
      play.setAttribute('aria-label', video.title + ' 재생');
      const actions = element('div', '', 'recommendation-actions');
      actions.append(play, bundleActions(video));
      const clipDuration = (video.end ?? video.duration) - (video.start ?? 0);
      const tipLines = video.tip.split(/\r?\n/);
      item.append(element('span', stage, 'badge stage-badge'), link,
        element('span', [...video.types, stamp(clipDuration)].join(' · '), 'recommendation-meta'),
        element('p', tipLines[0], 'recommendation-tip'));
      const question = tipLines.find((line) => /^수업 질문\s*·\s*\S/.test(line));
      if (question) item.append(element('p', question, 'recommendation-question'));
      item.append(actions);
      items.push(item);
    }
  }
  $('#unit-recommendation-items').replaceChildren(...items);
  const saveLesson = $('#save-unit-lesson');
  saveLesson.hidden = selected.length !== 3;
  saveLesson.onclick = selected.length === 3 ? () => saveUnitLesson(selected, state) : null;
  recommendations.hidden = !items.length;
}

function saveUnitLesson(selected, state) {
  const plans = Object.fromEntries(selected.map((video) => [video.id, {
    start: video.start,
    end: video.end,
    prompt: video.tip.split(/\r?\n/).find((line) => /^수업 질문\s*·\s*\S/.test(line))
      ?.replace(/^수업 질문\s*·\s*/, '').slice(0, lessonPromptLimit) ?? '',
  }]));
  const name = [state.grade && state.grade + '학년', state.subject, state.unit].filter(Boolean).join(' ').slice(0, 50);
  addCollection(name, selected.map(({ id }) => id), plans);
  leaveSharedCollection();
  shelf = 'collections';
  showView('shelf');
  libraryTitle.focus();
  showToast('도입·전개·정리 영상 3편을 수업 꾸러미에 담았습니다.');
}

function renderList() {
  const state = getFilters();
  const browsing = view === 'browse';
  filters.hidden = !browsing;
  $('#list-actions').hidden = !browsing;
  $('#share-list').hidden = !Object.values(state).some(Boolean);
  $('#shelf-controls').hidden = browsing;
  $('#browse').setAttribute('aria-pressed', String(browsing));
  $('#video-shelf').setAttribute('aria-pressed', String(!browsing));
  for (const control of document.querySelectorAll('[data-shelf]')) {
    control.setAttribute('aria-pressed', String(control.dataset.shelf === shelf));
  }
  order.options[0].textContent = state.q ? '관련도 순' : '기본순';
  if (browsing) renderActiveFilters(state);
  else activeFilters.hidden = true;
  libraryTitle.textContent = browsing ? (state.subject === occasionSubject
    ? (state.month ? state.month + '월 계기교육' : occasionSubject)
    : Object.keys(filterLabels).some((key) => state[key]) ? '검색 결과' : '전체 영상')
    : shelf === 'favorites' ? '즐겨찾기' : '최근 재생';
  moreRow.hidden = true;
  recommendations.hidden = true;
  quickFilters.hidden = true;
  renderRecentUnits(state, browsing);
  if (loadState === 'loading') return;
  if (loadState === 'error') {
    count.textContent = '영상 목록을 불러오지 못했습니다.';
    const notice = element('div', '', 'empty');
    notice.append(element('p', '연결을 확인하고 다시 시도해 주세요.'), button('다시 시도', loadCatalog));
    results.replaceChildren(notice);
    return;
  }
  if (collectionView()) {
    renderCollections();
    return;
  }

  const matching = browsing ? matchingVideos(state, true)
    : personal[shelf].map((id) => videosById.get(id)).filter(Boolean);
  renderQuickFilters(state, matching, browsing);
  if (browsing) renderUnitRecommendations(matching, state);
  count.textContent = matching.length.toLocaleString('ko') + '개의 영상';
  if (!matching.length) {
    renderEmpty(state);
    return;
  }
  results.replaceChildren(...matching.slice(0, visible).map((video) => createCard(video, browsing ? state : {})));
  moreRow.hidden = matching.length <= visible;
}

function stopPlayer() {
  captureClassroomPosition();
  clearTimeout(playerTimer);
  player?.destroy();
  player = undefined;
}

function closeDetail() {
  if (history.state?.fromList) {
    history.back();
  } else {
    updateUrl((params) => params.delete('video'));
    syncDetail();
  }
}

function syncDetail(autoplay = false, force = false) {
  const id = new URLSearchParams(location.search).get('video');
  if (!id || loadState !== 'ready') {
    if (detail.open) {
      stopPlayer();
      detail.close();
      document.body.append(toast);
      detail.classList.remove('classroom-mode');
      classroom = undefined;
      detailBody.replaceChildren();
      renderedVideo = undefined;
      updateOpenTip = undefined;
      if (shelfNeedsRender) renderList();
      shelfNeedsRender = false;
      const trigger = detailReturn?.link;
      (trigger?.isConnected ? trigger : libraryTitle).focus({ preventScroll: true });
      if (detailReturn && (scrollX !== detailReturn.x || scrollY !== detailReturn.y)) {
        window.scrollTo(detailReturn.x, detailReturn.y);
      }
      detailReturn = undefined;
    }
    return;
  }
  const video = videosById.get(id);
  const detailState = video ? 'ready' : catalogLoading ? 'pending' : 'missing';
  if (detail.open && renderedVideo === id && detailBody.dataset.catalogDetail === detailState && !force) return;
  stopPlayer();
  renderedVideo = id;
  updateOpenTip = undefined;
  detailBody.dataset.catalogDetail = detailState;
  const content = element('section', '', 'detail-content');
  const top = element('div', '', 'detail-top');
  const heading = element('h2', video?.title || (detailState === 'pending' ? '영상 정보 확인 중' : '영상을 찾을 수 없습니다'));
  heading.id = 'video-title';
  const close = button(classroom ? '꾸러미로 돌아가기' : '닫기', closeDetail);
  if (classroom) {
    const title = element('div', '', 'classroom-heading');
    title.append(element('p', classroom.name, 'detail-meta'), heading);
    top.append(title, close);
  } else top.append(heading, close);
  content.append(top);

  let start;
  if (detailState === 'pending') {
    const pending = element('p', '최신 공개 목록에서 이 영상을 확인하고 있습니다.', 'detail-meta');
    pending.setAttribute('role', 'status');
    content.append(pending);
  } else if (!video) {
    content.append(element('p', '공개 목록에서 영상이 내려갔거나 주소가 바뀌었습니다.', 'detail-meta'));
    const actions = element('div', '', 'detail-actions');
    actions.append(button('영상 목록으로', closeDetail, 'primary'));
    content.append(actions);
  } else {
    start = renderVideoDetail(content, video);
  }

  detailBody.replaceChildren(content);
  detail.classList.toggle('classroom-mode', Boolean(classroom));
  if (!detail.open) detail.showModal();
  if (autoplay && start && video.playback.status !== 'replace') start();
  else close.focus({ preventScroll: true });
  detail.scrollTop = 0;
}

function renderVideoDetail(content, video) {
  const clip = lessonBundleClip(video);
  const badges = element('div', '', 'badges');
  badges.append(...displayClasses(video).map((label) => element('span', label, 'badge')));
  badges.append(...video.stages.map((label) => element('span', label, 'badge stage-badge')));
  badges.append(...video.types.map((label) => element('span', label, 'badge type-badge')));
  content.append(badges, element('p', [video.channel, stamp(video.duration), video.topic, displayMonths(video)].filter(Boolean).join(' · '), 'detail-meta'));
  if (video.units.length) {
    const entries = video.units.map((entry) => entry.grade + '학년 ' + entry.subject + ' · ' + unitLabel(entry));
    content.append(element('p', [...new Set(entries)].join(' / '), 'detail-meta'));
  }
  const series = classroom?.videos ?? (collectionView() ? activeCollection()?.videos.filter((id) => videosById.has(id)) : []);
  const position = classroom?.index ?? series?.indexOf(video.id) ?? -1;
  if (position >= 0) {
    const controls = element('div', '', 'collection-playback');
    const jump = (offset, label) => {
      const destination = series[position + offset];
      const control = button(label, () => {
        if (classroom) {
          captureClassroomPosition();
          classroom.index += offset;
          classroom.resume = undefined;
          shelfNeedsRender = true;
        }
        updateUrl((params) => params.set('video', destination));
        syncDetail(true, Boolean(classroom));
      });
      control.disabled = !destination;
      return control;
    };
    controls.append(jump(-1, '이전 영상'), element('span', (position + 1) + ' / ' + series.length),
      jump(1, '다음 영상'));
    const next = classroom && videosById.get(series[position + 1]);
    if (next) {
      const preview = element('p', '', 'classroom-next');
      preview.append(element('strong', '다음 영상'), document.createTextNode(' ' + next.title + ' · ' + stamp(lessonBundleClip(next, position + 1).duration)));
      controls.append(preview);
    }
    content.append(controls);
  }

  const resume = classroom?.resume;
  const resumeTime = resume?.id === video.id && resume.time > (clip.start ?? 0)
    && resume.time < (clip.end ?? video.duration) - 1 ? resume.time : null;
  if (classroom) {
    saveClassroomPosition(resumeTime ?? clip.start ?? 0);
    shelfNeedsRender = true;
  }
  const stage = element('div', '', 'player-stage');
  const start = () => playVideo({ ...video, start: resumeTime ?? clip.start, end: clip.end }, stage, message, alternatives, play);
  const poster = button('', start, 'player-poster');
  poster.setAttribute('aria-label', resumeTime === null ? '영상 재생' : stamp(resumeTime) + '부터 이어 재생');
  const thumbnail = element('img');
  thumbnail.alt = '';
  fillThumbnail(thumbnail, video.id);
  poster.append(thumbnail, element('span', '', 'play'));
  stage.append(poster);
  const message = element('p', '', 'player-message');
  message.setAttribute('role', 'status');
  message.hidden = true;
  const alternatives = element('aside', '', 'playback-alternatives');
  alternatives.hidden = true;
  if (video.playback.status === 'replace') {
    message.textContent = '재생 점검에서 교체가 필요한 영상입니다.' + (video.playback.checkedOn ? ' · ' + video.playback.checkedOn : '');
    message.hidden = false;
    showAlternatives(video, alternatives);
  } else if (video.playback.status === 'checked' && video.playback.checkedOn) {
    content.append(element('p', '최근 재생 점검 · ' + video.playback.checkedOn, 'detail-meta playback-checked'));
  }

  const tip = element('div', '', 'detail-tip');
  const tipCopy = element('div');
  tip.append(element('strong', '수업 활용 팁'), tipCopy);
  if (clip.start !== null || clip.end !== null) {
    tip.append(element('p', (clip.custom ? '꾸러미 구간 ' : '추천 구간 ')
      + stamp(clip.start ?? 0) + (clip.end === null ? '부터' : '–' + stamp(clip.end))));
  }

  const actions = element('div', '', 'detail-actions');
  const play = button(resumeTime !== null ? stamp(resumeTime) + '부터 이어 재생'
    : video.playback.status === 'replace' ? '원본 재생 시도'
    : clip.custom && (clip.start !== null || clip.end !== null) ? '꾸러미 구간 재생'
    : clip.start !== null ? '추천 구간 재생' : '영상 재생', start, 'primary');
  const source = element('a', 'YouTube에서 열기 ↗', 'quiet');
  source.href = 'https://www.youtube.com/watch?v=' + video.id;
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  const report = element('a', '재생 오류 신고 ↗', 'quiet');
  const reportUrl = new URL(reportForm);
  reportUrl.searchParams.set('usp', 'pp_url');
  reportUrl.searchParams.set('entry.571694938', video.id);
  report.href = reportUrl;
  report.target = '_blank';
  report.rel = 'noopener noreferrer';
  const save = element('button', '', 'quiet save-video');
  save.type = 'button';
  bindSaveButton(save, video);
  actions.append(play, save, bundleActions(video), button('영상 링크 복사', () => copyLink(videoUrl(video.id), actions)));
  const links = element('div', '', 'detail-links');
  links.append(source, report);
  if (classroom && choicesForVideo(video).choices.length) {
    actions.append(button('같은 단원 대체 영상', () => {
      showAlternatives(video, alternatives);
      alternatives.querySelector('a')?.focus();
    }));
  }
  content.append(stage, message, alternatives, actions);
  const prompt = element('p', '', 'lesson-bundle-prompt');
  const updateTip = (text) => {
    const lines = text.split(/\r?\n/).filter(Boolean);
    tipCopy.replaceChildren(...lines.map((line) => element('p', line)));
    prompt.textContent = clip.prompt ? '수업 발문 · ' + clip.prompt
      : classroom ? lines.find((line) => /^수업 질문\s*·\s*\S/.test(line)) ?? '' : '';
    prompt.hidden = !prompt.textContent;
  };
  updateTip(video.tip ?? '');
  if (video.tipRevision) updateOpenTip = updateTip;
  if (video.tip === null) {
    const loadTip = async () => {
      const loading = element('p', '활용 팁을 불러오는 중입니다.');
      loading.setAttribute('role', 'status');
      tipCopy.replaceChildren(loading);
      const text = await fetchCatalogTip(video);
      if (!content.isConnected) return;
      if (typeof text === 'string') updateTip(text);
      else tipCopy.replaceChildren(button('활용 팁 다시 불러오기', loadTip));
    };
    void loadTip();
  }
  content.append(prompt);
  content.append(tip, links);
  return start;
}

function choicesForVideo(video) {
  const state = getFilters();
  const units = matchingUnits(video, state).filter((entry) => !state.unit || state.unit === unitLabel(entry));
  const assigned = designatedAlternative(video, videosById, units, unavailableVideos);
  const candidates = alternativeVideos(video, videos, units, unavailableVideos);
  if (assigned) candidates.unshift(assigned);
  return { assigned, choices: [...new Set(candidates)].slice(0, 3) };
}

function showAlternatives(video, panel) {
  if (!panel.hidden) return;
  const { assigned, choices } = choicesForVideo(video);
  if (!choices.length) return;
  const list = element('ul');
  for (const item of choices) {
    const entry = element('li');
    const link = element('a', item.title + ' · ' + stamp(item.duration), 'card-title');
    link.href = videoUrl(item.id);
    link.addEventListener('click', (event) => {
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (classroom) {
        captureClassroomPosition();
        replaceClassroomVideo(item.id);
        classroom.resume = undefined;
      }
      updateUrl((params) => params.set('video', item.id));
      syncDetail(true);
    });
    if (item === assigned) entry.append(element('strong', '지정 대체 · '));
    entry.append(link);
    list.append(entry);
  }
  panel.replaceChildren(element('strong', '같은 단원 대체 영상'), list);
  panel.hidden = false;
}

function readPlaybackChecks() {
  try {
    return new Map(JSON.parse(localStorage.getItem(playbackChecksKey) ?? '[]').filter(([id, ms]) => /^[-\w]{11}$/.test(id)
      && Number.isFinite(ms) && ms > 0));
  } catch {
    return new Map();
  }
}

function rememberPlaybackCheck(videoId) {
  const checks = readPlaybackChecks();
  checks.delete(videoId);
  checks.set(videoId, Date.now());
  try {
    localStorage.setItem(playbackChecksKey, JSON.stringify([...checks].slice(-60)));
  } catch {}
}

function openPlaybackCheck(collection, trigger) {
  if (playbackCheckDialog.open) return;
  const list = $('#playback-check-items');
  const stage = $('#playback-check-stage');
  const status = $('#playback-check-status');
  const actions = $('#playback-check-actions');
  const labels = readPlaybackChecks();
  const replacements = new Map();
  const originalIds = new Set(collection.videos);
  list.replaceChildren();
  const rows = collection.videos.map((id, index) => {
    const video = videosById.get(id);
    const clip = video && plannedClip(collection, video);
    const item = element('li');
    const title = element('div');
    title.append(element('strong', (index + 1) + '. ' + (video?.title ?? '공개 목록에서 찾을 수 없는 영상')));
    if (clip) title.append(element('small', '점검 구간 ' + stamp(clip.start ?? 0) + '–' + stamp(clip.end ?? video.duration)));
    const last = labels.get(id);
    if (last) title.append(element('small', '이 브라우저에서 확인 · ' + new Date(last).toLocaleDateString('ko-KR')));
    const result = element('span', video ? '대기' : '목록에 없음', 'badge');
    const alternative = element('div', '', 'playback-check-alternative');
    item.append(title, result, alternative);
    list.append(item);
    return { video, clip, result, alternative };
  });

  status.textContent = '';
  stage.hidden = true;
  const session = { trigger, controller: new AbortController() };
  const { signal } = session.controller;
  currentPlaybackCheck = session;
  const outcomeLabel = { ok: '재생 확인', error: '재생 불가', skipped: '점검 건너뜀',
    connection: '플레이어 연결 지연' };
  const begin = button('음소거 점검 시작', run, 'primary');
  actions.replaceChildren(begin);
  playbackCheckDialog.showModal();
  begin.focus({ preventScroll: true });

  async function test(video, clip) {
    stage.hidden = false;
    const result = await probeMutedPlayback({ ...video, start: clip.start, end: clip.end }, stage, signal);
    if (!signal.aborted) {
      stage.hidden = true;
      if (result === 'ok') rememberPlaybackCheck(video.id);
    }
    return result;
  }

  function renderAlternatives() {
    rows.forEach(({ video, alternative, outcome }, index) => {
      alternative.replaceChildren();
      if (!video || index && outcome === 'ok') return;
      const chosen = replacements.get(video.id);
      if (chosen) {
        alternative.append(element('small', '대체 적용 · ' + videosById.get(chosen).title),
          button('대체 취소', () => { replacements.delete(video.id); renderAlternatives(); }));
        return;
      }
      const used = new Set(replacements.values());
      const candidate = choicesForVideo(video).choices.find(({ id }) => !originalIds.has(id) && !used.has(id));
      if (!candidate) return;
      const check = button('같은 단원 대체 영상 점검', async () => {
        setControlsDisabled(true);
        status.textContent = '대체 영상 확인 중 · ' + candidate.title;
        const result = await test(candidate, plannedClip(undefined, candidate));
        if (signal.aborted) return;
        setControlsDisabled(false);
        status.textContent = '대체 영상 · ' + outcomeLabel[result];
        if (result === 'ok') {
          const apply = button('이 영상으로 대체', () => {
            replacements.set(video.id, candidate.id);
            renderAlternatives();
            launch.focus({ preventScroll: true });
          });
          alternative.replaceChildren(element('small', candidate.title), apply);
          apply.focus({ preventScroll: true });
        }
      });
      alternative.append(check);
    });
  }

  function setControlsDisabled(disabled) {
    for (const control of [...list.querySelectorAll('button'), ...actions.querySelectorAll('button')]) {
      control.disabled = disabled;
    }
  }

  const launch = button('교실 화면 열기', () => {
    playbackCheckDialog.close();
    beginClassroom(collection, trigger, { replacements });
  }, 'primary');

  async function run() {
    replacements.clear();
    setControlsDisabled(true);
    for (const row of rows) {
      row.alternative.replaceChildren();
      if (row.video) row.result.textContent = '대기';
    }
    for (const [index, row] of rows.entries()) {
      if (!row.video) continue;
      row.result.textContent = '점검 중';
      status.textContent = (index + 1) + ' / ' + rows.length + '편 재생 확인 중';
      row.outcome = await test(row.video, row.clip);
      if (signal.aborted) return;
      row.result.textContent = outcomeLabel[row.outcome];
    }
    status.textContent = rows.filter((row) => row.outcome === 'ok').length + ' / ' + rows.length + '편 재생 확인';
    begin.textContent = '다시 점검';
    actions.replaceChildren(launch, begin);
    setControlsDisabled(false);
    renderAlternatives();
    launch.focus({ preventScroll: true });
  }
}

function makePlayerFrame(video, preview = false) {
  const frame = element('iframe');
  frame.title = video.title + (preview ? ' 음소거 점검' : ' YouTube 동영상');
  frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  frame.allowFullscreen = !preview;
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  const url = new URL('https://www.youtube-nocookie.com/embed/' + video.id);
  const params = { enablejsapi: '1', origin: location.origin, autoplay: preview ? '0' : '1', playsinline: '1', rel: '0' };
  if (preview) Object.assign(params, { mute: '1', controls: '0', disablekb: '1' });
  if (video.start !== null) params.start = String(video.start);
  if (video.end !== null) params.end = String(video.end);
  url.search = new URLSearchParams(params);
  frame.src = url;
  return frame;
}

function probeMutedPlayback(video, stage, signal) {
  if (signal.aborted) return Promise.resolve('skipped');
  return new Promise((resolve) => {
    const hint = $('#playback-check-hint');
    const resume = $('#playback-check-continue');
    const skip = $('#playback-check-skip');
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= 0.51;
      updateVisibility();
    }, { threshold: 0.51 });
    let preview;
    let target;
    let inView = false;
    let active = false;
    let done = false;
    let blocked = false;
    let requested = false;
    let firstTime;
    let lastTick = performance.now();
    let remaining = 30_000;
    const timer = setInterval(sample, 250);
    function finish(outcome) {
      if (done) return;
      done = true;
      clearInterval(timer);
      observer.disconnect();
      document.removeEventListener('visibilitychange', updateVisibility);
      signal.removeEventListener('abort', cancel);
      resume.removeEventListener('click', continuePlayback);
      skip.removeEventListener('click', cancel);
      skip.hidden = true;
      resume.hidden = true;
      hint.hidden = true;
      preview?.destroy?.();
      stage.replaceChildren();
      resolve(outcome);
    }

    function updateVisibility() {
      if (done) return;
      const visible = !document.hidden && inView;
      if (active && !visible) {
        if (requested) target?.pauseVideo();
        firstTime = undefined;
        requested = false;
      }
      if (active !== visible) lastTick = performance.now();
      active = visible;
      const message = document.hidden ? '점검을 이어가려면 이 탭을 열어 주세요.'
        : !inView ? '점검 플레이어가 화면에 보이면 계속합니다.'
        : blocked ? '브라우저에서 자동재생을 차단했습니다. 버튼을 눌러 음소거로 계속하세요.'
        : target && remaining <= 0 ? '아직 본 영상의 재생을 확인하지 못했습니다. 계속 기다리거나 현재 영상 점검을 건너뛸 수 있습니다.'
        : target ? '본 영상의 무음 재생을 기다립니다. 광고에 건너뛰기 버튼이 보이면 누를 수 있습니다.'
        : 'YouTube 플레이어에 연결하고 있습니다.';
      if (hint.textContent !== message) hint.textContent = message;
      hint.hidden = false;
      resume.hidden = !blocked;
    }

    function continuePlayback() {
      if (done || !active || !target) return;
      target.mute();
      if (!target.isMuted()) return;
      blocked = false;
      remaining = 90_000;
      requested = true;
      target.playVideo();
      updateVisibility();
    }

    function sample() {
      if (done || !active) return;
      const now = performance.now();
      const previousRemaining = remaining;
      remaining = Math.max(0, remaining - (now - lastTick));
      lastTick = now;
      if (previousRemaining > 0 && remaining === 0) {
        if (!target) return finish('connection');
        // The API does not expose preroll length. Keep the same player alive until
        // the lesson advances, YouTube reports an error or the teacher skips it.
        updateVisibility();
      }
      if (!target || blocked) return;
      if (!target.isMuted()) {
        if (requested) target.pauseVideo();
        target.mute();
        requested = false;
        firstTime = undefined;
        return;
      }
      if (!requested) {
        requested = true;
        target.playVideo();
        return;
      }
      const url = new URL(target.getVideoUrl() || location.href, location.href);
      const time = target.getCurrentTime();
      const playingTarget = target.getPlayerState() === window.YT.PlayerState.PLAYING
        && (url.searchParams.get('v') ?? url.pathname.slice(1)) === video.id;
      const duration = target.getDuration();
      const durationMismatch = Math.abs(duration - video.duration) > Math.max(4, video.duration * 0.025);
      if (!playingTarget || !Number.isFinite(duration) || duration <= 0 || durationMismatch || !Number.isFinite(time)
        || time < (video.start ?? 0) - 1 || video.end !== null && time > video.end) {
        firstTime = undefined;
        return;
      }
      if (firstTime === undefined || time < firstTime) firstTime = time;
      if (time - firstTime >= 0.45) finish('ok');
    }

    const cancel = () => finish('skipped');
    signal.addEventListener('abort', cancel, { once: true });
    document.addEventListener('visibilitychange', updateVisibility);
    resume.addEventListener('click', continuePlayback);
    skip.addEventListener('click', cancel);
    skip.hidden = false;
    updateVisibility();
    observer.observe(stage);
    stage.scrollIntoView({ block: 'center', behavior: 'instant' });
    loadPlayerApi().then((YT) => {
      if (done) return;
      const frame = makePlayerFrame(video, true);
      frame.tabIndex = -1;
      stage.replaceChildren(frame);
      preview = new YT.Player(frame, {
        events: {
          onReady: (event) => {
            if (done) return;
            target = event.target;
            target.mute();
            remaining = 90_000;
            lastTick = performance.now();
            updateVisibility();
          },
          onError: () => finish('error'),
          onAutoplayBlocked: () => {
            if (done) return;
            blocked = true;
            requested = false;
            updateVisibility();
          },
        },
      });
    }).catch(() => finish('connection'));
  });
}

function loadPlayerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (playerApi) return playerApi;

  playerApi = new Promise((resolve, reject) => {
    const script = element('script');
    const failed = () => {
      clearTimeout(timer);
      script.remove();
      playerApi = undefined;
      reject(new Error('YouTube player unavailable'));
    };
    const timer = setTimeout(failed, 12000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      resolve(window.YT);
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = failed;
    document.head.append(script);
  });
  return playerApi;
}

async function playVideo(video, stage, message, alternatives, play) {
  stopPlayer();
  message.hidden = true;
  alternatives.hidden = true;
  play.hidden = true;
  stage.textContent = '';
  const frame = makePlayerFrame(video);
  stage.append(frame);
  frame.focus();

  const notify = (text, suggest = false) => {
    message.textContent = text;
    message.hidden = false;
    if (suggest) showAlternatives(video, alternatives);
  };
  const connected = () => detail.open && frame.isConnected;
  playerTimer = setTimeout(() => {
    if (connected()) notify('플레이어 연결이 지연되고 있습니다. YouTube에서 열어 보세요.', true);
  }, 15000);

  try {
    const YT = await loadPlayerApi();
    if (!connected()) return;
    player = new YT.Player(frame, {
      events: {
        onReady: () => {
          if (!connected()) return;
          clearTimeout(playerTimer);
          message.hidden = true;
          alternatives.hidden = true;
        },
        onError: ({ data }) => {
          if (!connected()) return;
          clearTimeout(playerTimer);
          unavailableVideos.add(video.id);
          if (data === 100) {
            notify('영상이 삭제되었거나 비공개로 전환되어 재생할 수 없습니다.', true);
          } else {
            notify('앱 안에서 재생할 수 없습니다. YouTube에서 열어 보세요.', true);
          }
        },
        onAutoplayBlocked: () => {
          if (connected()) notify('플레이어의 재생 버튼을 눌러 시작해 주세요.');
        },
        onStateChange: ({ data }) => {
          if (connected() && (data === YT.PlayerState.PAUSED || data === YT.PlayerState.ENDED)) {
            captureClassroomPosition();
          }
          if (connected() && data === YT.PlayerState.PLAYING) {
            message.hidden = true;
            alternatives.hidden = true;
            unavailableVideos.delete(video.id);
            rememberRecent(video.id);
          }
        },
      },
    });
  } catch {
    if (connected()) notify('재생 상태를 확인할 수 없습니다. 플레이어가 열리지 않으면 YouTube에서 열어 보세요.', true);
  }
}

function showToast(message, followup) {
  clearTimeout(toastTimer);
  if (detail.open) detail.append(toast);
  else document.body.append(toast);
  $('#toast-message').textContent = message;
  toast.querySelector('button')?.remove();
  toast.hidden = false;
  if (followup) {
    const action = button(followup.label, () => {
      const origin = followup.trigger?.isConnected ? followup.trigger : detail.open ? detail.querySelector('.detail-top button') : libraryTitle;
      origin?.focus({ preventScroll: true });
      followup.action();
    });
    toast.append(action);
  }
  toastTimer = setTimeout(() => {
    if (!toast.contains(document.activeElement)) toast.hidden = true;
  }, followup ? 9000 : 2300);
}

async function copyLink(url, container) {
  const status = container.querySelector('[data-copy-status]');
  try {
    await navigator.clipboard.writeText(String(url));
    if (status) status.textContent = '주소를 복사했습니다.';
    else showToast('링크를 복사했습니다.');
  } catch {
    let field = container.querySelector('[data-home-address],.manual-link');
    if (!field) {
      field = element('input', '', 'manual-link');
      field.readOnly = true;
      field.setAttribute('aria-label', '복사할 공유 링크');
      container.append(field);
    }
    field.value = String(url);
    field.focus();
    field.select();
    if (status) status.textContent = '주소를 선택했습니다. 복사 메뉴를 사용해 주세요.';
  }
}

async function fetchPublishedRecords(source) {
  try {
    const response = await fetch(publishedCatalogRequestUrl(source), {
      cache: 'no-store',
      credentials: 'omit',
      priority: 'low',
      signal: AbortSignal.timeout(8000),
    });
    if (!isCatalogResponseUrl(response.url)) throw new Error('unexpected catalog response URL');
    const csv = await readCatalogCsv(response);
    const records = parseCatalog(csv);
    const savedAt = new Date();
    if ('caches' in window) {
      void caches.open(savedPublicCache).then((cache) => cache.put(source, new Response(csv, {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'X-Lesson-Checked-At': savedAt.toISOString() },
      }))).catch(() => {});
    }
    return { records, savedAt };
  } catch {
    return undefined;
  }
}

async function fetchCompactCatalog(signal) {
  try {
    const response = await fetch(new URL('./catalog-index.json', import.meta.url), {
      cache: 'no-cache',
      priority: 'high',
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (!response.ok) return;
    return decodeCatalogIndex(await response.json());
  } catch {
    return undefined;
  }
}

async function fetchCatalogTip(video) {
  const shard = new URL('./catalog-tips/' + video.tipRevision + '/' + catalogTipShard(video.id) + '.json', import.meta.url);
  if (!catalogTipRequests.has(shard.href)) {
    const request = fetch(shard, { signal: AbortSignal.timeout(8000) }).then(async (response) => {
      if (!response.ok) throw new Error('catalog tips unavailable');
      const { revision, entries } = await response.json();
      if (revision !== video.tipRevision) throw new Error('catalog tips changed');
      return new Map(entries);
    }).catch(() => {
      catalogTipRequests.delete(shard.href);
      return undefined;
    });
    catalogTipRequests.set(shard.href, request);
  }
  const entries = await catalogTipRequests.get(shard.href);
  const tip = videosById.get(video.id)?.tip ?? entries?.get(video.id);
  if (typeof tip === 'string') return tip;
  backupTipRequest ??= fetchBackupCatalog()
    .then(({ records }) => new Map(records.map(({ id, tip }) => [id, tip])))
    .catch(() => { backupTipRequest = undefined; });
  const fallback = await backupTipRequest;
  return videosById.get(video.id)?.tip ?? fallback?.get(video.id);
}

async function fetchBackupCatalog() {
  const response = await fetch(new URL('./videos.json', import.meta.url), { cache: 'no-cache', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('catalog unavailable');
  const { videos: records, source } = await response.json();
  if (!Array.isArray(records)) throw new Error('invalid catalog');
  const date = Date.parse(response.headers.get('last-modified'));
  return { records, source, date: Number.isNaN(date) ? null : new Date(date) };
}

async function readSavedPublic(source) {
  if (!source || !('caches' in window)) return;
  try {
    const response = await caches.match(source, { cacheName: savedPublicCache });
    if (!response) return;
    const records = parseCatalog(await readCatalogCsv(response));
    const timestamp = Date.parse(response.headers.get('X-Lesson-Checked-At'));
    return { records, savedAt: Number.isFinite(timestamp) ? new Date(timestamp) : undefined };
  } catch {
    return undefined;
  }
}

function compareBackup(state, backup) {
  const backupClasses = catalogClassification(backup.records);
  const publicClasses = state.online ? catalogClassification(state.records) : null;
  const classified = (entries, key) => entries?.filter((item) => item[key]).length;
  return {
    backupCount: backup.records.length, backupTime: backup.date,
    publicTypes: classified(publicClasses, 'types'), backupTypes: classified(backupClasses, 'types'),
    publicStages: classified(publicClasses, 'stages'), backupStages: classified(backupClasses, 'stages'),
    classification: publicClasses && compareClassifications(publicClasses, backupClasses),
    current: state.online && state.records.length === backup.records.length
      && JSON.stringify(state.records) === JSON.stringify(backup.records),
  };
}

async function checkBackupStatus() {
  const state = catalogState;
  if (catalogLoading || !state.online || state.backupChecked || state.backupPending || loadState !== 'ready') return;
  state.backupPending = true;
  renderCatalogStatus();
  try {
    Object.assign(state, compareBackup(state, await fetchBackupCatalog()));
  } catch {
    state.backupFailed = true;
  } finally {
    state.backupPending = false;
    state.backupChecked = true;
    if (catalogState === state) renderCatalogStatus();
  }
}

function renderCatalogStatus() {
  const output = $('#status-values');
  const format = (value) => Number.isInteger(value) ? value.toLocaleString('ko') + '편' : '확인할 수 없음';
  const date = (value) => value ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium',
    timeStyle: 'short' }).format(value) : '확인할 수 없음';
  const { publicCount, backupCount, backupTime, checkedAt, savedAt, online, current, classification, tipRevision,
    publicTypes, backupTypes, publicStages, backupStages, backupPending, backupFailed, cached } = catalogState;
  const lines = [['구글 시트 공개 목록', format(publicCount), 'status-count'], ['GitHub Pages 예비 목록', format(backupCount), 'status-count'],
    ['예비 목록 게시 시각', date(backupTime)], ['마지막 확인 시각', date(checkedAt)]];
  if (cached) lines.push(['이 기기의 보관 목록', format(displayedRecords?.length)], ['보관 목록 확인 시각', date(savedAt)]);
  if (managementCounts) {
    const [managed, approved] = managementCounts;
    const management = [['관리 시트 전체·공개 승인', format(managed) + ' · ' + format(approved)]];
    if (online) management.push(['공개 승인과 웹 목록', approved === publicCount ? '건수 일치' : '갱신 대기']);
    lines.splice(2, 0, ...management);
  }
  if (loadState === 'ready') {
    const pair = (a, b) => format(a) + ' / ' + format(b);
    lines.push(['영상 유형 등록 (공개 / 예비)', pair(publicTypes, backupTypes)],
      ['수업 단계 등록 (공개 / 예비)', pair(publicStages, backupStages)]);
  }
  if (classification) {
    lines.push(['유형이 다른 영상', format(classification.typeDifferences)],
      ['단계가 다른 영상', format(classification.stageDifferences)]);
    if (classification.publishedOnly || classification.backupOnly) {
      lines.push(['한 목록에만 있음 (공개 / 예비)', format(classification.publishedOnly) + ' / ' + format(classification.backupOnly)]);
    }
  }
  output.replaceChildren(...lines.map(([label, value, style]) => {
    const entry = element('div', '', 'status-entry');
    if (style) entry.classList.add(style);
    entry.append(element('dt', label), element('dd', value));
    return entry;
  }));
  const display = $('#catalog-display-status');
  display.textContent = loadState !== 'ready' ? ''
    : cached ? (catalogLoading ? '보관 목록 · 새 목록 확인 중' : '보관 목록 · 새 목록에 연결하지 못했습니다.')
    : tipRevision ? (catalogLoading ? '우선 검색 목록 · 새 목록 확인 중' : '예비 목록 표시 중')
    : online === true ? (catalogLoading ? '새 목록 확인 중' : '')
    : online === false ? (catalogLoading ? '예비 목록 · 새 목록 확인 중' : '예비 목록 표시 중') : '';
  display.hidden = !display.textContent;
  const summary = $('#status-summary');
  summary.textContent = loadState === 'loading' ? '목록을 확인하는 중입니다.'
    : loadState === 'error' ? '영상 목록을 불러오지 못했습니다.'
    : catalogLoading ? (cached ? '보관 목록으로 검색할 수 있습니다. 새 목록을 확인하는 중입니다.'
      : '현재 목록을 표시하며 새 목록을 확인하는 중입니다.')
    : cached ? '이 기기에 보관된 마지막 공개 목록을 표시합니다.'
    : online === false ? '공개 목록 연결이 지연되어 예비 목록을 표시합니다.'
    : online === undefined ? '배포된 예비 목록을 표시합니다.'
    : backupPending ? '예비 목록과 비교하는 중입니다.'
    : backupFailed ? '공개 목록을 표시합니다. 예비 목록에 연결할 수 없습니다.'
    : current ? '공개 목록과 예비 목록이 일치합니다.'
    : classification?.differences ? '공개 목록을 표시합니다. 예비 목록의 영상 유형 또는 수업 단계가 다릅니다.'
    : '공개 목록을 표시합니다. 예비 목록은 다음 배포 때 갱신됩니다.';
  const needsAttention = loadState === 'error' || (!catalogLoading && (cached || online === false || backupFailed));
  summary.dataset.state = needsAttention ? 'notice' : !catalogLoading && !backupPending && current ? 'match' : '';
  $('#refresh-status').disabled = catalogLoading;
  if ($('#coverage').open) updateCoverageSource();
}

function updateCoverageSource(total, review) {
  const summary = $('#coverage-summary');
  if (Number.isInteger(total)) {
    summary.dataset.count = String(total);
    summary.dataset.review = review ? '1' : '';
  }
  if (loadState !== 'ready' || !summary.dataset.count) return;
  const source = catalogState.online === true ? '웹 공개 목록' : catalogState.cached ? '이 기기에 보관된 목록' : '예비 목록';
  summary.textContent = source + ' 기준 ' + summary.dataset.count + '개 단원'
    + (summary.dataset.review ? ' · 마지막 확인 후 90일이 지난 영상' : '');
}

async function openCoverage() {
  $('#coverage').showModal();
  if (textbookReference) {
    renderCoverage();
    return;
  }
  $('#coverage-summary').textContent = '단원 기준을 불러오는 중입니다.';
  try {
    textbookRequest ??= fetch(new URL('./textbook-units.json', import.meta.url)).then(async (response) => {
      if (!response.ok) throw new Error('textbook units not available');
      textbookReference = await response.json();
      $('#coverage-grade').append(...grades.map((value) => new Option(value + '학년', value)));
      const subjectChoices = [...new Set(textbookReference.map((entry) => entry[1]))].sort((a, b) => a.localeCompare(b, 'ko'));
      $('#coverage-subject').append(...subjectChoices.map((value) => new Option(value, value)));
    });
    await textbookRequest;
    renderCoverage();
  } catch {
    textbookRequest = undefined;
    $('#coverage-summary').textContent = '단원 기준을 불러오지 못했습니다. 닫은 뒤 다시 열어 보세요.';
  }
}

function renderCoverage() {
  if (!textbookReference) return;
  const output = $('#coverage-results');
  const summary = $('#coverage-summary');
  if (loadState !== 'ready') {
    output.replaceChildren();
    summary.textContent = loadState === 'loading' ? '영상 목록을 확인하는 중입니다.' : '영상 목록에 연결한 뒤 다시 확인해 주세요.';
    return;
  }
  coverageRows ??= unitCoverage(textbookReference, videos);
  const grade = $('#coverage-grade').value;
  const course = $('#coverage-subject').value;
  const term = $('#coverage-term').value;
  const mode = $('#coverage-mode').value;
  const matchesStatus = { sparse: (unit) => unit.count <= 3, missing: (unit) => unit.count === 0,
    intro: (unit) => unit.introduction === 0, review: (unit) => unit.review > 0 };
  const matches = coverageRows.filter((unit) => (!grade || unit.grade === grade) && (!course || unit.subject === course)
    && (!term || unit.term === term) && (!mode || matchesStatus[mode](unit)));
  updateCoverageSource(matches.length, mode === 'review');
  const list = element('ul', '', 'coverage-list');
  const draw = (start = 0) => matches.slice(start, start + 30).forEach((unit) => {
    const row = element('li');
    const text = element('div', '', 'coverage-unit');
    const metrics = element('dl', '', 'coverage-metrics');
    for (const [label, count] of [['전체', unit.count], ['도입', unit.introduction], ['재확인', unit.review]]) {
      const metric = element('div');
      metric.append(element('dt', label), element('dd', count.toLocaleString('ko') + '편'));
      metrics.append(metric);
    }
    text.append(element('p', unit.grade + '학년 · ' + unit.subject + ' · ' + unit.term + '학기', 'coverage-meta'),
      element('strong', unit.label), metrics);
    row.append(text);
    if (unit.count) {
      const open = button('영상 보기', () => {
        $('#coverage').close();
        leaveSharedCollection();
        view = 'browse';
        applyFilters({ grade: unit.grade, subject: unit.subject, semester: unit.term,
          unit: unitLabel({ term: unit.term, label: unit.filterLabel }) });
        changeFilters();
        libraryTitle.focus();
      }, 'quiet coverage-open');
      open.setAttribute('aria-label', unit.label + ' 영상 보기');
      row.append(open);
    }
    list.append(row);
  });
  output.replaceChildren();
  if (!matches.length) {
    output.append(element('p', '조건에 해당하는 단원이 없습니다.', 'coverage-empty'));
    return;
  }
  draw();
  output.append(list);
  if (matches.length > 30) {
    const more = button('단원 더 보기', () => {
      const start = list.childElementCount;
      draw(start);
      if (list.childElementCount === matches.length) more.remove();
      const next = list.children[start];
      next.tabIndex = -1;
      next.focus();
    }, 'quiet coverage-more');
    output.append(more);
  }
}

$('#collection-destination').addEventListener('change', syncCollectionPicker);
$('#close-collection-picker').addEventListener('click', () => $('#collection-picker').close());
$('#add-to-collection').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!pickingVideo) return;
  const name = $('#new-collection-name').value.trim();
  const existing = personal.collections.find(({ id }) => id === $('#collection-destination').value);
  if (!existing && !name) return;
  const current = existing || addCollection(name);
  const message = $('#collection-picker-message');
  if (current.videos.includes(pickingVideo.id) || current.videos.length >= collectionVideoLimit) {
    message.textContent = current.videos.includes(pickingVideo.id) ? '이 영상이 이미 담겨 있습니다.'
      : '꾸러미 하나에는 최대 ' + collectionVideoLimit + '편을 담을 수 있습니다.';
    message.hidden = false;
    return;
  }
  $('#collection-picker').close();
  addToBundle(current, pickingVideo, document.activeElement);
});

function displayCatalog(records, nextState) {
  const changed = records !== displayedRecords && (Boolean(nextState.tipRevision) !== Boolean(catalogState.tipRevision)
    || records.length !== displayedRecords?.length || JSON.stringify(records) !== JSON.stringify(displayedRecords));
  if (changed) {
    const prepared = records.map((video) => {
      const units = lessonUnits(video);
      const stages = lessonStages(video);
      const searchTitle = normalize(video.title);
      const searchUnit = normalize([video.unit, ...units.map(({ label }) => label)].filter(Boolean).join(' '));
      return { ...video, tipRevision: nextState.tipRevision, months: occasionMonths(video), stages, types: videoTypes(video),
        recommendations: recommendationStages(video, stages), playback: playbackGuide(video),
        units, searchTitle, searchUnit,
        search: [searchTitle, searchUnit, normalize([video.topic, video.channel, ...video.tags,
          ...video.classes.map(({ subject }) => subject)].filter(Boolean).join(' '))].join(' ') };
    });
    const oldDetailMissing = detail.open && !videosById.has(renderedVideo);
    const focused = document.activeElement;
    const card = results.contains(focused) ? focused.closest('article') : null;
    const cardHref = card?.querySelector('.card-title')?.href;
    const focusIndex = card ? [...card.querySelectorAll('a, button')].indexOf(focused) : -1;
    videos = prepared;
    videosById = new Map(videos.map((video) => [video.id, video]));
    displayedRecords = records;
    coverageRows = undefined;
    loadState = 'ready';
    catalogState = nextState;
    const currentUnit = selectedUnit || new URLSearchParams(location.search).get('unit');
    updateUnitFilter(currentUnit);
    renderList();
    if (!focused?.isConnected && cardHref) {
      const replacement = [...results.querySelectorAll('.card-title')].find((link) => link.href === cardHref);
      (replacement?.closest('article')?.querySelectorAll('a, button')[focusIndex] ?? libraryTitle)
        .focus({ preventScroll: true });
    }
    if ($('#coverage').open) renderCoverage();
    const newDetailTip = videosById.get(renderedVideo)?.tip;
    if (newDetailTip != null) updateOpenTip?.(newDetailTip);
    if (oldDetailMissing && videosById.has(renderedVideo)) syncDetail(false, true);
  } else {
    catalogState = nextState;
  }
  renderCatalogStatus();
}

async function loadPublishedWithCache(source) {
  const request = fetchPublishedRecords(source);
  if (loadState !== 'ready' || catalogState.tipRevision) {
    const saved = readSavedPublic(source);
    const first = await Promise.race([request.then((fresh) => ({ fresh })), saved.then((cached) => ({ cached }))]);
    if (first.fresh) return first.fresh;
    const snapshot = first.cached ?? await saved;
    if (snapshot) {
      displayCatalog(snapshot.records, { cached: true, savedAt: snapshot.savedAt });
      syncDetail();
    }
  }
  return request;
}

async function loadCatalog() {
  if (catalogLoading) return;
  catalogLoading = true;
  if (loadState !== 'ready') {
    loadState = 'loading';
    count.textContent = '영상 목록을 불러오는 중입니다.';
    results.replaceChildren();
    if ($('#coverage').open) renderCoverage();
  }
  renderCatalogStatus();
  const controller = new AbortController();
  const compactRequest = loadState !== 'ready' ? fetchCompactCatalog(controller.signal).then((compact) => {
    if (compact && loadState !== 'ready') {
      try {
        displayCatalog(compact.records, { tipRevision: compact.revision, source: compact.source,
          online: catalogSource || compact.source ? false : undefined, backupCount: compact.records.length });
        syncDetail();
      } catch {
        return undefined;
      }
    }
    return compact;
  }) : undefined;
  try {
    let source = catalogSource || catalogState.source || (await compactRequest)?.source;
    let fresh = source ? await loadPublishedWithCache(source) : undefined;
    let backup;
    if (!fresh && loadState !== 'ready') await compactRequest;
    const sharedId = new URLSearchParams(location.search).get('video');
    if (!fresh && (loadState !== 'ready' || (catalogState.tipRevision && sharedId && !videosById.has(sharedId)))) {
      backup = await fetchBackupCatalog().catch(() => undefined);
      if (!source && backup?.source) {
        source = backup.source;
        fresh = await loadPublishedWithCache(source);
      }
    }
    if (fresh || backup) {
      const state = { records: fresh?.records, publicCount: fresh?.records.length, online: source ? Boolean(fresh) : undefined,
        checkedAt: new Date(), savedAt: fresh?.savedAt, backupChecked: Boolean(backup) };
      if (backup) Object.assign(state, compareBackup(state, backup));
      if (fresh || loadState !== 'ready' || !catalogState.cached) displayCatalog(fresh?.records ?? backup.records, state);
    } else if (loadState !== 'ready') {
      throw new Error('catalog unavailable');
    }
    if (!fresh && loadState === 'ready' && (catalogState.cached || catalogState.online === true)) {
      catalogState = { cached: true, online: false, savedAt: catalogState.savedAt, checkedAt: new Date() };
    }
  } catch {
    if (loadState !== 'ready') {
      loadState = 'error';
      catalogState = { checkedAt: new Date() };
      renderList();
    } else if (catalogState.cached || catalogState.online === true) {
      catalogState = { cached: true, online: false, savedAt: catalogState.savedAt, checkedAt: new Date() };
    }
  } finally {
    controller.abort();
    catalogLoading = false;
    renderCatalogStatus();
    if (loadState !== 'ready' && $('#coverage').open) renderCoverage();
    syncDetail();
    if ($('#catalog-status').open) void checkBackupStatus();
  }
}

renderGrades();
renderOccasionMonths();
lessonStage.append(...lessonStageNames.map((stage) => new Option(stage, stage)));
videoType.append(...videoTypeNames.map((type) => new Option(type, type)));
restoreFilters(new URLSearchParams(location.search));
function syncAdvancedFilters() {
  const expanded = toggleAdvanced.getAttribute('aria-expanded') === 'true';
  advancedFilters.hidden = compactFilters.matches && !expanded;
  toggleAdvanced.textContent = expanded ? '상세 조건 접기' : '상세 조건';
}
compactFilters.addEventListener('change', syncAdvancedFilters);
toggleAdvanced.addEventListener('click', () => {
  toggleAdvanced.setAttribute('aria-expanded', String(advancedFilters.hidden));
  syncAdvancedFilters();
});
syncAdvancedFilters();

function focusSearchResults() {
  if (results.getBoundingClientRect().top >= innerHeight) libraryTitle.scrollIntoView({ block: 'start' });
  libraryTitle.focus({ preventScroll: true });
}

function searchVideos(value, selectedFilters) {
  leaveSharedCollection();
  view = 'browse';
  applyFilters(interpretSearch(value, selectedFilters));
  changeFilters();
  focusSearchResults();
}

search.addEventListener('submit', (event) => {
  event.preventDefault();
  searchVideos(query.value, getFilters());
});
for (const example of document.querySelectorAll('[data-search-example]')) {
  example.addEventListener('click', () => searchVideos(example.textContent, {}));
}
query.addEventListener('input', () => {
  if (!query.value && searchText && view === 'browse') {
    searchText = '';
    changeFilters();
  }
});
filters.addEventListener('submit', (event) => event.preventDefault());
filters.addEventListener('change', (event) => {
  if (event.target.name === 'grade') {
    updateSubjectOptions(event.target.value, subject.value);
  }
  updateMonthFilter(occasionMonth.value);
  if (event.target === unit) selectedUnit = unit.value;
  else if (event.target === subject || event.target.name === 'grade') updateUnitFilter('');
  else if (event.target === semester) updateUnitFilter(selectedUnit);
  changeFilters();
});
order.addEventListener('change', changeFilters);
$('#browse').addEventListener('click', () => showView('browse'));
$('#video-shelf').addEventListener('click', () => showView('shelf'));
$('#export-library').addEventListener('click', downloadLibrary);
$('#import-library').addEventListener('click', () => $('#library-backup-file').click());
$('#library-backup-file').addEventListener('change', (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (file) void restoreLibrary(file);
});
$('#shelf-controls').addEventListener('click', (event) => {
  const next = event.target.closest('[data-shelf]')?.dataset.shelf;
  if (!next || next === shelf) return;
  if (next !== 'collections') leaveSharedCollection();
  shelf = next;
  visible = pageSize;
  renderList();
});
$('#current-occasion').addEventListener('click', (event) => {
  if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  leaveSharedCollection();
  view = 'browse';
  applyFilters({ grade: getFilters().grade, subject: occasionSubject, month: currentMonth });
  changeFilters();
  focusSearchResults();
});
$('#more').addEventListener('click', () => {
  const firstNew = visible;
  visible += pageSize;
  renderList();
  results.children[firstNew]?.querySelector('.card-title')?.focus();
});
const homeShare = {
  title: document.documentElement.dataset.qrName || document.title,
  url: document.documentElement.dataset.qrUrl || pageUrl().href,
};
for (const field of document.querySelectorAll('[data-home-address]')) field.value = homeShare.url;
for (const control of document.querySelectorAll('[data-copy-home]')) {
  control.addEventListener('click', () => copyLink(homeShare.url, control.closest('dialog')));
}
for (const dialog of document.querySelectorAll('.utility-dialog')) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
  });
}
const siteShare = $('#site-share');
const shareStatus = siteShare.querySelector('[data-copy-status]');
$('.share-site').addEventListener('click', () => {
  if (siteShare.open) return;
  shareStatus.textContent = '';
  siteShare.showModal();
});
const nativeShare = $('#share-native');
nativeShare.hidden = typeof navigator.share !== 'function'
  || (typeof navigator.canShare === 'function' && !navigator.canShare(homeShare));
nativeShare.addEventListener('click', async () => {
  nativeShare.disabled = true;
  shareStatus.textContent = '';
  try {
    await navigator.share(homeShare);
  } catch (error) {
    if (error?.name !== 'AbortError') shareStatus.textContent = '공유 메뉴를 열 수 없습니다. 주소를 복사해 공유해 주세요.';
  } finally {
    nativeShare.disabled = false;
    if (siteShare.open) nativeShare.focus({ preventScroll: true });
  }
});
addEventListener('appinstalled', () => showToast('앱을 설치했습니다. 기기에서 바로 열 수 있어요.'));
$('#share-list').addEventListener('click', () => copyLink(listUrl(), $('#list-actions')));
$('#show-status').addEventListener('click', () => {
  $('#catalog-status').showModal();
  void checkBackupStatus();
});
if (managementCounts) $('#catalog-status').showModal();
$('#refresh-status').addEventListener('click', loadCatalog);
$('#show-coverage').addEventListener('click', openCoverage);
$('#coverage-filters').addEventListener('change', renderCoverage);
detail.addEventListener('cancel', (event) => { event.preventDefault(); closeDetail(); });
window.addEventListener('pagehide', captureClassroomPosition);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) captureClassroomPosition();
});
playbackCheckDialog.addEventListener('close', () => {
  if (playbackCheckDialog.open) return;
  const session = currentPlaybackCheck;
  currentPlaybackCheck = undefined;
  session?.controller?.abort();
  $('#playback-check-stage').replaceChildren();
  if (!detail.open && session?.trigger?.isConnected) session.trigger.focus({ preventScroll: true });
});
window.addEventListener('popstate', () => {
  const before = getFilters();
  const params = new URLSearchParams(location.search);
  const restored = readSharedCollection(params, new URLSearchParams(location.hash.slice(1)));
  const sharedChanged = JSON.stringify(restored) !== JSON.stringify(sharedCollection);
  if (sharedChanged) {
    if (restored) { view = 'shelf'; shelf = 'collections'; }
    sharedCollection = restored;
  }
  if (sharedChanged || Object.entries(before).some(([key, value]) => (params.get(key) || '') !== value)) {
    restoreFilters(params);
    visible = pageSize;
    renderList();
  }
  syncDetail();
});
loadCatalog();
