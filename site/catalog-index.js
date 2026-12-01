import { recommendationStages } from './catalog.js';

const schema = 1;
const shardCount = 32;

export function catalogTipShard(id) {
  let hash = 0;
  for (const character of id) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return hash % shardCount;
}

function dictionary() {
  const values = [];
  const offsets = new Map();
  const add = (value, key = value) => {
    if (!offsets.has(key)) {
      offsets.set(key, values.length);
      values.push(value);
    }
    return offsets.get(key);
  };
  return { add, values };
}

export function encodeCatalogIndex(records, revision, source) {
  const labels = dictionary();
  const classes = dictionary();
  const tags = dictionary();
  const tips = Array.from({ length: shardCount }, () => []);
  const rows = records.map((video) => {
    const recommendation = recommendationStages(video).length ? video.tip : null;
    if (recommendation === null) tips[catalogTipShard(video.id)].push([video.id, video.tip]);
    const classPairs = video.classes.map(({ grade, subject }) => [grade, labels.add(subject)]);
    const tagIds = video.tags.map((tag) => labels.add(tag));
    const row = [video.id, video.title, video.duration, labels.add(video.channel),
      classes.add(classPairs, JSON.stringify(classPairs)), labels.add(video.topic), labels.add(video.checkedAt),
      video.semester, labels.add(video.unit), tags.add(tagIds, tagIds.join(',')), video.start, video.end];
    if (recommendation !== null) row.push(recommendation);
    return row;
  });
  return { index: { schema, revision, source, labels: labels.values, classes: classes.values, tags: tags.values, rows }, tips };
}

export function decodeCatalogIndex(input) {
  const { schema: version, revision, source, labels, classes: classIds, tags: tagIds, rows } = input;
  if (version !== schema || !/^[a-f0-9]{16}$/.test(revision)
      || ![labels, classIds, tagIds, rows].every(Array.isArray) || !rows.length) {
    throw new Error('invalid catalog index');
  }
  const classGroups = classIds.map((group) => group.map(([grade, subject]) => ({ grade, subject: labels[subject] })));
  const tagGroups = tagIds.map((group) => group.map((tag) => labels[tag]));
  const records = rows.map(([id, title, duration, channel, classes, topic, checkedAt, semester, unit, tags, start, end, tip = null]) => ({
    id, title, channel: labels[channel], duration, classes: classGroups[classes], topic: labels[topic], tip,
    checkedAt: labels[checkedAt], semester, unit: labels[unit], tags: tagGroups[tags], start, end,
  }));
  return { revision, source, records };
}
