// Объединение двух файлов древа: поиск общих людей и слияние без потери сведений.
// Чистые функции без DOM, проверяются в test.js.

// Нормализация для сравнения: регистр, «ё», пробелы.
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();
const surnames = p => [p.last, ...String(p.maiden || '').split(/[,;]+/)].map(norm).filter(Boolean);
const yr = s => String(s || '').match(/\d{4}/)?.[0] || '';
const fits = (a, b) => !a || !b || a === b;
const photosOf = p => p.photos?.length ? p.photos : p.photo ? [p.photo] : [];

// 0 — разные люди, 1 — возможно тот же, 2 — почти наверняка тот же
function likeness(a, b) {
  if (!norm(a.first) || norm(a.first) !== norm(b.first)) return 0;
  if (!fits(norm(a.middle), norm(b.middle)) || !fits(a.sex, b.sex)) return 0;
  if (!fits(yr(a.born), yr(b.born)) || !fits(yr(a.died), yr(b.died))) return 0;
  const x = surnames(a), y = surnames(b), common = x.some(s => y.includes(s));
  if (x.length && y.length && !common) return 0;
  if (a.id === b.id || (yr(a.born) && yr(b.born)) || (norm(a.middle) && norm(b.middle) && common)) return 2;
  return 1;
}

// Пары «мой человек — человек из файла», каждый участвует не более одного раза.
function findMatches(mine, other) {
  const found = [];
  for (const a of Object.values(mine.people)) for (const b of Object.values(other.people)) {
    const s = likeness(a, b);
    if (s) found.push({ a: a.id, b: b.id, sure: s === 2, score: s + (a.id === b.id ? 1 : 0) });
  }
  const usedA = new Set(), usedB = new Set();
  return found.sort((x, y) => y.score - x.score)
    .filter(m => !usedA.has(m.a) && !usedB.has(m.b) && usedA.add(m.a) && usedB.add(m.b));
}

// Поля, расхождения в которых записываются в заметки.
const LABELS = { first: 'имя', last: 'фамилия', middle: 'отчество', maiden: 'девичья фамилия', sex: 'пол', born: 'дата рождения', died: 'дата смерти', place: 'место рождения', deathPlace: 'место смерти', job: 'профессия', service: 'военная служба', burial: 'место захоронения' };

// Свои значения главнее; пустые поля заполняются из файла, фото складываются.
function mergePerson(a, b) {
  const p = { ...a }, differs = [];
  for (const [k, label] of Object.entries(LABELS)) {
    if (!b[k] || a[k] === b[k]) continue;
    if (!a[k]) p[k] = b[k];
    else if ((k === 'born' || k === 'died') && yr(a[k]) === yr(b[k]) && (a[k] === yr(a[k]) || b[k] === yr(b[k]))) p[k] = a[k].length > b[k].length ? a[k] : b[k];
    else differs.push(`${label} — ${b[k]}`);
  }
  const notes = [a.note, b.note && !String(a.note || '').includes(b.note) ? b.note : '',
    differs.length ? 'В другом файле: ' + differs.join('; ') : ''];
  p.note = notes.filter(Boolean).join('\n');
  p.photos = [...new Set([...photosOf(a), ...photosOf(b)])];
  p.photo = p.photos[0] || '';
  p.unsure = !!(a.unsure && b.unsure);
  return p;
}

// pairs — подтверждённые совпадения [{a: мой, b: из файла}]
function mergeTrees(mine, other, pairs) {
  const t = structuredClone(mine), map = new Map(pairs.map(m => [m.b, m.a]));
  for (const b of Object.values(other.people)) {
    if (map.has(b.id)) { t.people[map.get(b.id)] = mergePerson(t.people[map.get(b.id)], b); continue; }
    let id = b.id;
    while (t.people[id]) id += 'x';
    map.set(b.id, id);
    t.people[id] = { ...b, id };
  }
  for (const [p, c] of other.parents) {
    const r = [map.get(p), map.get(c)];
    if (r[0] !== r[1] && !t.parents.some(x => x[0] === r[0] && x[1] === r[1])) t.parents.push(r);
  }
  for (const [a, b, info] of other.couples) {
    const x = map.get(a), y = map.get(b);
    if (x === y) continue;
    const old = t.couples.find(r => (r[0] === x && r[1] === y) || (r[0] === y && r[1] === x));
    if (!old) t.couples.push(info ? [x, y, { ...info }] : [x, y]);
    else if (info) old[2] = { ...info, ...old[2] };
  }
  for (const d of other.docs || []) {
    const people = d.people.map(i => map.get(i)).filter(Boolean);
    const same = (t.docs ||= []).find(x => x.id === d.id);
    if (same) same.people = [...new Set([...same.people, ...people])];
    else t.docs.push({ ...d, people });
  }
  // записи: ссылки переводятся на новые номера людей; та же запись не задваивается
  for (const n of other.notes || []) {
    const text = n.text.replace(/\[\[([^\]|]*)\|([^\]|]+)\]\]/g, (all, s, id) => `[[${s}|${map.get(id) || id}]]`);
    const list = t.notes ||= [];
    if (list.some(x => x.title === n.title && x.year === n.year && x.text === text)) continue;
    let id = n.id;
    while (list.some(x => x.id === id)) id += 'x';
    list.push({ ...n, id, text });
  }
  if (other.cover) t.cover ||= other.cover;
  t.me ||= map.get(other.me) || null;
  if (other.title) t.title ||= other.title;
  return t;
}
// Живым считаем того, у кого нет отметки о смерти и кто не родился больше 110 лет назад.
function isLiving(p, now = new Date().getFullYear()) {
  return !p.died && !(yr(p.born) && now - yr(p.born) > 110);
}

// Копия для родни: у живых остаются только ФИО, пол и связи, у их браков нет дат.
function publicCopy(t, now) {
  const hidden = new Set(Object.values(t.people).filter(p => isLiving(p, now)).map(p => p.id));
  const people = Object.fromEntries(Object.entries(t.people).map(([id, p]) => [id, hidden.has(id)
    ? { id, first: p.first, last: p.last, middle: p.middle, maiden: p.maiden, sex: p.sex, unsure: p.unsure }
    : structuredClone(p)]));
  const couples = t.couples.map(([a, b, info]) => !info ? [a, b]
    : [a, b, hidden.has(a) || hidden.has(b) ? { ex: !!info.ex } : { ...info }]);
  // документ передаётся, только если никто из связанных с ним не жив
  const docs = (t.docs || []).filter(d => !d.private && d.people.length && d.people.every(i => people[i] && !hidden.has(i)))
    .map(d => ({ ...d, people: [...d.people] }));
  // запись передаётся, только если она явно о людях и никто из них не жив
  const notes = (t.notes || []).filter(n => {
    const ids = [...n.text.matchAll(/\[\[[^\]|]*\|([^\]|]+)\]\]/g)].map(m => m[1]);
    return !n.private && ids.length && ids.every(i => people[i] && !hidden.has(i));
  }).map(n => ({ ...n }));
  return { docs, notes, people, parents: t.parents.map(r => [...r]), couples, me: t.me, ...(t.title && { title: t.title }) };
}
// Старый вид (документы внутри человека: {img, title, text}) переводится в общий список.
function migrateDocs(t) {
  for (const p of Object.values(t.people)) {
    (p.docs || []).forEach((d, i) => (t.docs ||= []).push({ id: `${p.id}-${i}`, type: 'Другое', title: d.title || 'Документ',
      date: '', text: d.text || '', mime: 'image/jpeg', name: '', people: [p.id], private: false, data: d.img }));
    delete p.docs;
  }
  return t;
}
if (typeof module !== 'undefined') module.exports = { findMatches, mergeTrees, publicCopy, migrateDocs };
