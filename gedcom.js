// GEDCOM 5.5.1 — общий формат родословных программ. Фото и документы в него не входят.
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const PREFIX = { 'около': 'ABT', 'до': 'BEF', 'после': 'AFT' };

// «05.03.1950» → «5 MAR 1950»; непонятную запись кладём в скобки, как велит стандарт.
function gedDate(s) {
  const m = String(s).trim().match(/^(около|до|после)?\s*(?:(?:(\d{1,2})\.)?(\d{1,2})\.)?(\d{3,4})$/i);
  if (!m || m[3] && !MONTHS[m[3] - 1]) return `(${s})`;
  return [PREFIX[m[1]?.toLowerCase()], m[2] && +m[2], m[3] && MONTHS[m[3] - 1], m[4]].filter(Boolean).join(' ');
}

function ruDate(s) {
  s = String(s || '').trim();
  if (/^\(.*\)$/.test(s)) return s.slice(1, -1);
  const m = s.toUpperCase().match(/^(ABT|EST|CAL|BEF|AFT)?\s*(?:(?:(\d{1,2}) )?([A-Z]{3}) )?(\d{3,4})$/);
  const month = m ? MONTHS.indexOf(m[3]) + 1 : 0;
  if (!m || m[3] && !month) return s;
  const two = n => String(n).padStart(2, '0');
  const word = m[1] === 'BEF' ? 'до ' : m[1] === 'AFT' ? 'после ' : m[1] ? 'около ' : '';
  return word + [m[2] && two(m[2]), month && two(month), m[4]].filter(Boolean).join('.');
}

function toGedcom(t) {
  const out = ['0 HEAD', '1 SOUR MOE_DREVO', '1 SUBM @U1@', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8',
    '0 @U1@ SUBM', '1 NAME Moe drevo'];
  // длинный текст делится: CONT — новая строка, CONC — продолжение той же
  const add = (level, tag, value = '') => String(value).split(/\r?\n/).forEach((line, i) => {
    const parts = line.match(/.{1,200}/gu) || [''];
    parts.forEach((part, j) => {
      const [l, g] = j ? [level + 1, 'CONC'] : i ? [level + 1, 'CONT'] : [level, tag];
      out.push(`${l} ${g}${part ? ' ' + part.replace(/@/g, '@@') : ''}`);
    });
  });
  const ids = new Map(Object.keys(t.people).map((id, i) => [id, `@I${i + 1}@`]));

  // семьи: по парам и по наборам родителей каждого ребёнка
  const fams = new Map();
  const family = pair => {
    const key = [...pair].sort().join('|');
    if (!fams.has(key)) fams.set(key, { ref: `@F${fams.size + 1}@`, pair, kids: [], couple: null });
    return fams.get(key);
  };
  for (const [a, b, info] of t.couples) family([a, b]).couple = info || {};
  for (const child of Object.keys(t.people)) {
    const ps = t.parents.filter(r => r[1] === child).map(r => r[0]);
    for (let i = 0; i < ps.length; i += 2) family(ps.slice(i, i + 2)).kids.push(child);
  }
  for (const f of fams.values()) {
    const [a, b] = f.pair;
    const swap = t.people[a].sex === 'f' || b && t.people[b].sex === 'm';
    [f.husb, f.wife] = swap ? [b, a] : [a, b];
  }

  for (const [id, p] of Object.entries(t.people)) {
    out.push(`0 ${ids.get(id)} INDI`);
    const given = [p.first, p.middle].filter(Boolean).join(' ');
    const name = (surname, type) => {
      add(1, 'NAME', `${given} /${surname || ''}/`);
      if (type) add(2, 'TYPE', type);
      if (given) add(2, 'GIVN', given);
      if (surname) add(2, 'SURN', surname);
      if (p.middle) add(2, '_PATR', p.middle);
    };
    name(p.maiden || p.last);
    if (p.maiden) name(p.last, 'married');
    if (p.sex) add(1, 'SEX', p.sex.toUpperCase());
    if (p.born || p.place) {
      add(1, 'BIRT');
      if (p.born) add(2, 'DATE', gedDate(p.born));
      if (p.place) add(2, 'PLAC', p.place);
    }
    if (p.died || p.deathPlace) {
      const known = /\d{3,4}/.test(p.died);
      add(1, 'DEAT', known || p.deathPlace ? '' : 'Y');
      if (known) add(2, 'DATE', gedDate(p.died));
      if (p.deathPlace) add(2, 'PLAC', p.deathPlace);
    }
    if (p.burial) { add(1, 'BURI'); add(2, 'PLAC', p.burial); }
    if (p.job) add(1, 'OCCU', p.job);
    if (p.service) { add(1, 'FACT', p.service); add(2, 'TYPE', 'Военная служба'); }
    if (p.note) add(1, 'NOTE', p.note);
    if (p.unsure) add(1, '_UNSURE', 'Y');
    for (const f of fams.values()) {
      if (f.pair.includes(id)) add(1, 'FAMS', '\u0000' + f.ref);
      if (f.kids.includes(id)) add(1, 'FAMC', '\u0000' + f.ref);
    }
  }
  for (const f of fams.values()) {
    out.push(`0 ${f.ref} FAM`);
    if (f.husb) out.push(`1 HUSB ${ids.get(f.husb)}`);
    if (f.wife) out.push(`1 WIFE ${ids.get(f.wife)}`);
    for (const k of f.kids) out.push(`1 CHIL ${ids.get(k)}`);
    const c = f.couple;
    if (c) {
      out.push('1 MARR');
      if (c.from) add(2, 'DATE', gedDate(c.from));
      if (c.ex || c.to) { out.push('1 DIV Y'); if (c.to) add(2, 'DATE', gedDate(c.to)); }
    } else if (f.wife && f.husb) out.push('1 _NOCOUPLE Y'); // общие дети, но не пара
  }
  out.push('0 TRLR');
  // ссылки помечены \u0000, чтобы их «@» не удваивались
  return out.map(l => l.replace(/\u0000@@([^@]+)@@/, '@$1@')).join('\r\n') + '\r\n';
}

// Разбор текста в дерево узлов {tag, id, value, kids}.
function gedNodes(text) {
  const root = { kids: [] }, stack = [root];
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const m = line.match(/^\s*(\d+) (?:(@[^@]+@) )?(\S+)(?: (.*))?$/);
    if (!m) continue;
    const level = +m[1], value = (m[4] || '').replace(/@@/g, '@'), parent = stack[level];
    if (!parent) continue;
    if (m[3] === 'CONC') parent.value += value;
    else if (m[3] === 'CONT') parent.value += '\n' + value;
    else {
      const node = { tag: m[3], id: m[2], value, kids: [] };
      parent.kids.push(node);
      stack.length = level + 1;
      stack.push(node);
    }
  }
  return root.kids;
}

function fromGedcom(text, newId) {
  const records = gedNodes(text);
  const all = (n, tag) => n.kids.filter(k => k.tag === tag);
  const one = (n, tag) => n && all(n, tag)[0];
  const val = (n, ...path) => path.reduce(one, n)?.value.trim() || '';
  const people = {}, ids = new Map(), notes = new Map();
  for (const r of records) if (r.tag === 'NOTE' && r.id) notes.set(r.id, r.value);

  for (const r of records.filter(r => r.tag === 'INDI')) {
    const id = newId();
    ids.set(r.id, id);
    const names = all(r, 'NAME');
    const married = names.find(n => /married/i.test(val(n, 'TYPE')));
    const birth = names.find(n => n !== married) || married;
    const split = n => {
      const m = (n?.value || '').match(/^([^/]*)(?:\/([^/]*)\/?)?/);
      return { given: val(n, 'GIVN') || m[1].trim(), surname: (m[2] || val(n, 'SURN')).trim() };
    };
    const b = split(birth), w = married && married !== birth ? split(married) : null;
    const patr = val(birth, '_PATR') || val(birth, '_MIDN');
    const words = b.given.split(/\s+/).filter(Boolean);
    const first = patr && b.given.endsWith(patr) ? b.given.slice(0, -patr.length).trim() : words[0] || '';
    const last = w?.surname || b.surname;
    const sex = val(r, 'SEX').toUpperCase();
    const military = [...all(r, 'FACT'), ...all(r, 'EVEN')].find(n => /воен|milit|служб/i.test(val(n, 'TYPE')));
    const p = { id, first, middle: patr || words.slice(1).join(' '), last,
      maiden: w && b.surname !== last ? b.surname : val(birth, '_MARNM') ? b.surname : '',
      sex: sex === 'M' ? 'm' : sex === 'F' ? 'f' : '',
      born: ruDate(val(r, 'BIRT', 'DATE')), place: val(r, 'BIRT', 'PLAC'),
      died: ruDate(val(r, 'DEAT', 'DATE')) || (one(r, 'DEAT') ? 'умер' : ''),
      deathPlace: val(r, 'DEAT', 'PLAC'),
      burial: val(r, 'BURI', 'PLAC'), job: all(r, 'OCCU').map(n => n.value).filter(Boolean).join(', '),
      service: military?.value || val(r, '_MILT'),
      note: all(r, 'NOTE').map(n => notes.get(n.value.trim()) ?? n.value).join('\n'),
      unsure: !!one(r, '_UNSURE'), photos: [], photo: '' };
    if (val(birth, '_MARNM')) p.last = val(birth, '_MARNM');
    people[id] = p;
  }

  const parents = [], couples = [];
  for (const f of records.filter(r => r.tag === 'FAM')) {
    const pair = ['HUSB', 'WIFE'].map(tag => ids.get(val(f, tag))).filter(Boolean);
    for (const c of all(f, 'CHIL').map(c => ids.get(c.value.trim())).filter(Boolean))
      for (const p of pair) if (p !== c && !parents.some(x => x[0] === p && x[1] === c)) parents.push([p, c]);
    if (pair.length === 2 && pair[0] !== pair[1] && !one(f, '_NOCOUPLE')) {
      const info = {};
      if (val(f, 'MARR', 'DATE')) info.from = ruDate(val(f, 'MARR', 'DATE'));
      if (one(f, 'DIV')) { info.ex = true; if (val(f, 'DIV', 'DATE')) info.to = ruDate(val(f, 'DIV', 'DATE')); }
      couples.push(Object.keys(info).length ? [...pair, info] : pair);
    }
  }
  return { people, parents, couples, me: Object.keys(people)[0] || null };
}

// Старые программы пишут в кодировке Windows-1251.
function decodeText(bytes) {
  const u = new Uint8Array(bytes);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder('utf-16le').decode(u);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder('utf-16be').decode(u);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u); }
  catch { return new TextDecoder('windows-1251').decode(u); }
}

if (typeof module !== 'undefined') module.exports = { toGedcom, fromGedcom, gedDate, ruDate, decodeText };
