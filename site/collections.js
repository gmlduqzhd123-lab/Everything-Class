export const collectionVideoLimit = 12;
export const backupSizeLimit = 2_000_000;
export const lessonPromptLimit = 120;
const backupFormat = 'everything-class-library';
const encodedPlanLimit = collectionVideoLimit * (lessonPromptLimit * 6 + 48) * 2;

export function cleanVideoIds(ids) {
  return Array.isArray(ids)
    ? [...new Set(ids.filter((id) => typeof id === 'string' && /^[\w-]{11}$/.test(id)))]
    : [];
}

function numberOrEmpty(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function cleanVideoPlan(plan) {
  if (!plan || typeof plan !== 'object') return undefined;
  const start = numberOrEmpty(plan.start);
  const end = numberOrEmpty(plan.end);
  const prompt = typeof plan.prompt === 'string' ? plan.prompt.trim().slice(0, lessonPromptLimit) : '';
  if (end !== null && end <= (start ?? 0) || start === null && end === null && !prompt) return undefined;
  return { start, end, prompt };
}

function planFields(data, ids) {
  if (!data || typeof data !== 'object') return {};
  const plans = Object.fromEntries(ids.flatMap((id) => {
    const plan = Object.hasOwn(data, id) ? cleanVideoPlan(data[id]) : undefined;
    return plan ? [[id, plan]] : [];
  }));
  return Object.keys(plans).length ? { plans } : {};
}

export function plannedClip(collection, video) {
  const plan = cleanVideoPlan(collection?.plans?.[video.id]);
  const custom = Boolean(plan && (plan.start !== null || plan.end !== null)
    && (plan.start ?? 0) < (plan.end ?? video.duration) && (plan.end ?? video.duration) <= video.duration);
  const start = custom ? (plan.start ?? 0) : (video.start ?? null);
  const end = custom ? plan.end : (video.end ?? null);
  return { start, end, duration: (end ?? video.duration) - (start ?? 0), prompt: plan?.prompt || '', custom };
}

export function readCollections(data) {
  if (!Array.isArray(data)) return [];
  const ids = new Set();
  return data.flatMap((item) => {
    if (!item || typeof item.id !== 'string' || !/^[\w-]{1,60}$/.test(item.id) || ids.has(item.id)) return [];
    if (typeof item.name !== 'string' || !item.name.trim()) return [];
    ids.add(item.id);
    const videos = cleanVideoIds(item.videos).slice(0, collectionVideoLimit);
    return [{ id: item.id, name: item.name.trim().slice(0, 50), videos, ...planFields(item.plans, videos) }];
  });
}

function decodeSharedPlans(value, ids) {
  if (!value || value.length > encodedPlanLimit || !/^[\w-]+$/.test(value)) return {};
  try {
    const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
    const entries = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!Array.isArray(entries) || entries.length > collectionVideoLimit) return {};
    const plans = Object.fromEntries(entries.flatMap((entry) => {
      if (!Array.isArray(entry)) return [];
      const [index, start, end, prompt] = entry;
      return Number.isInteger(index) && ids[index] ? [[ids[index], { start, end, prompt }]] : [];
    }));
    return planFields(plans, ids);
  } catch {
    return {};
  }
}

export function readSharedCollection(params, fragment = new URLSearchParams()) {
  const value = params.get('bundle');
  if (!value || value.length > collectionVideoLimit * 12) return null;
  const videos = cleanVideoIds(value.split('.'));
  if (!videos.length || videos.length > collectionVideoLimit) return null;
  return { name: (params.get('name') || '').trim().slice(0, 50) || '공유받은 수업 꾸러미', videos,
    ...decodeSharedPlans(fragment.get('plan'), videos) };
}

export function setSharedCollection(url, collection) {
  url.searchParams.set('bundle', collection.videos.join('.'));
  url.searchParams.set('name', collection.name);
  const entries = collection.videos.flatMap((id, index) => {
    const plan = cleanVideoPlan(collection.plans?.[id]);
    return plan ? [[index, plan.start, plan.end, plan.prompt]] : [];
  });
  if (entries.length) {
    const bytes = new TextEncoder().encode(JSON.stringify(entries));
    const value = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
    url.hash = 'plan=' + value;
  }
  return url;
}

export function moveCollectionVideo(ids, index, offset) {
  const nextIndex = index + offset;
  if (index < 0 || index >= ids.length || nextIndex < 0 || nextIndex >= ids.length) return ids;
  const next = ids.slice();
  [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
  return next;
}

export function exportLibrary({ favorites, collections }) {
  return JSON.stringify({ format: backupFormat, version: 2, favorites, collections }, null, 2);
}

export function readLibraryBackup(text) {
  const data = JSON.parse(text);
  if (data?.format !== backupFormat || ![1, 2].includes(data.version)
      || !Array.isArray(data.favorites) || !Array.isArray(data.collections)) throw new Error('invalid backup');

  const favorites = cleanVideoIds(data.favorites);
  const collections = readCollections(data.collections);
  if (favorites.length !== data.favorites.length || collections.length !== data.collections.length
      || collections.some((item, i) => !Array.isArray(data.collections[i].videos)
        || item.videos.length !== data.collections[i].videos.length)) {
    throw new Error('invalid backup contents');
  }
  return { favorites, collections };
}

export function mergeLibrary(current, backup, newId = () => crypto.randomUUID()) {
  const favorites = [...new Set([...current.favorites, ...backup.favorites])];
  const collections = [...current.collections];
  const ids = new Set(collections.map(({ id }) => id));
  const signature = ({ name, videos, plans }) => JSON.stringify([name, videos, videos.map((id) => plans?.[id] ?? null)]);
  const contents = new Set(collections.map(signature));
  for (const item of backup.collections) {
    const key = signature(item);
    if (contents.has(key)) continue;
    let id = item.id;
    while (ids.has(id)) id = newId();
    ids.add(id);
    contents.add(key);
    collections.push({ ...item, id });
  }
  return { ...current, favorites, collections };
}
