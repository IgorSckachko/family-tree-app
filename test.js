const assert = require('assert');
const { kinship } = require('./kinship.js');
const p = (id, sex) => [id, { id, sex }];
const t = {
  people: Object.fromEntries([p('gg', 'm'), p('gran', 'f'), p('bro', 'm'), p('dad', 'm'), p('me', 'm'), p('wife', 'f'), p('son', 'm'), p('cousin', 'f'), p('wdad', 'm'), p('second', 'f'), p('step', 'f'), p('mom2', 'f')]),
  parents: [['gg', 'gran'], ['gg', 'bro'], ['gran', 'dad'], ['dad', 'me'], ['me', 'son'], ['bro', 'cousin'], ['wdad', 'wife'], ['wife', 'step']],
  couples: [['dad', 'mom2'], ['me', 'wife'], ['cousin', 'second']]
};
const cases = [['me', 'dad', 'отец'], ['me', 'gran', 'бабушка'], ['me', 'gg', 'прадед'], ['me', 'bro', 'двоюродный дед'],
  ['gran', 'bro', 'брат'], ['me', 'cousin', 'двоюродная тётя'], ['cousin', 'me', 'двоюродный племянник'],
  ['me', 'wife', 'жена'], ['me', 'wdad', 'тесть'], ['gg', 'me', 'правнук'], ['bro', 'me', 'внучатый племянник'], ['me', 'second', 'жена (двоюродная тётя)'], ['me', 'step', 'падчерица'], ['me', 'mom2', 'мачеха']];
for (const [c, x, want] of cases) assert.strictEqual(kinship(t, c, x), want, `${c}→${x}`);
t.couples.push(['dad', 'mom2x', { ex: true }]);
t.people.mom2x = { id: 'mom2x', sex: 'f' };
assert.strictEqual(kinship(t, 'dad', 'mom2x'), 'бывшая жена');

// объединение двух файлов
const { findMatches, mergeTrees, publicCopy, migrateDocs } = require('./merge.js');
const man = (id, first, more) => ({ id, first, last: 'Иванов', ...more });
const A = { people: { a: man('a', 'Пётр', { born: '1950', photo: 'data:image/1' }), k: man('k', 'Олег') }, parents: [['a', 'k']], couples: [], me: 'k' };
const B = { people: { z: man('z', 'Петр', { born: '02.03.1950', place: 'Речной Бор', photos: ['data:image/2'] }), w: man('w', 'Анна'), a: man('a', 'Иван') }, parents: [['z', 'a']], couples: [['z', 'w', { ex: true }]], me: null };
const found = findMatches(A, B);
assert.deepStrictEqual(found.map(m => [m.a, m.b, m.sure]), [['a', 'z', true]]);
const M = mergeTrees(A, B, found);
assert.strictEqual(Object.keys(M.people).length, 4);
assert.strictEqual(M.people.a.born, '02.03.1950');
assert.strictEqual(M.people.a.place, 'Речной Бор');
assert.deepStrictEqual(M.people.a.photos, ['data:image/1', 'data:image/2']);
assert.deepStrictEqual(M.parents, [['a', 'k'], ['a', 'ax']]);
assert.deepStrictEqual(M.couples, [['a', 'w', { ex: true }]]);
assert.strictEqual(mergeTrees(A, A, findMatches(A, A)).parents.length, 1);
console.log('OK', cases.length, '+ объединение');

// документы: перенос из старого вида, объединение и отбор для родни
const old = migrateDocs({ people: { a: man('a', 'Пётр', { docs: [{ img: 'data:image/1', title: 'Справка' }] }) } });
assert.deepStrictEqual([old.docs[0].people, old.docs[0].data, old.people.a.docs], [['a'], 'data:image/1', undefined]);
const one = (id, people, more) => ({ id, people, ...more });
const D = mergeTrees({ people: { a: man('a', 'Пётр') }, parents: [], couples: [], docs: [one('x', ['a'])] },
  { people: { b: man('b', 'Пётр'), w: man('w', 'Анна') }, parents: [], couples: [], docs: [one('x', ['b', 'w']), one('y', ['w'])] }, [{ a: 'a', b: 'b' }]);
assert.deepStrictEqual(D.docs.map(d => [d.id, d.people]), [['x', ['a', 'w']], ['y', ['w']]]);
const R = publicCopy({ people: { dead: man('dead', 'Пётр', { died: '1990' }), live: man('live', 'Олег') }, parents: [], couples: [],
  docs: [one('ok', ['dead']), one('shared', ['dead', 'live']), one('secret', ['dead'], { private: true })] }, 2026);
assert.deepStrictEqual(R.docs.map(d => d.id), ['ok']);

// файл для родни: у живых не остаётся дат, мест, заметок и фото
const S = publicCopy({ people: {
  l: man('l', 'Олег', { born: '1980', place: 'Речной Бор', note: 'x', photos: ['data:image/1'], photo: 'data:image/1' }),
  d: man('d', 'Пётр', { born: '1950', died: 'умер', place: 'Речной Бор' }),
  o: man('o', 'Фёдор', { born: '1890', note: 'y' }) }, parents: [['d', 'l']], couples: [['l', 'd', { ex: true, from: '2001' }]], me: 'l' }, 2026);
assert.deepStrictEqual(['born', 'place', 'note', 'photos', 'photo'].filter(k => k in S.people.l), []);
assert.strictEqual(S.people.d.place, 'Речной Бор');
assert.strictEqual(S.people.o.note, 'y');
assert.deepStrictEqual(S.couples, [['l', 'd', { ex: true }]]);

// GEDCOM: туда и обратно
const { toGedcom, fromGedcom, gedDate, ruDate, decodeText } = require('./gedcom.js');
assert.deepStrictEqual(['05.03.1950', 'около 1920', '1893', 'весна 1941'].map(gedDate), ['5 MAR 1950', 'ABT 1920', '1893', '(весна 1941)']);
assert.deepStrictEqual(['5 MAR 1950', 'ABT 1920', '(весна 1941)', 'BET 1900 AND 1910'].map(ruDate), ['05.03.1950', 'около 1920', 'весна 1941', 'BET 1900 AND 1910']);
const src = { people: {
  a: man('a', 'Пётр', { last: 'Берёзкин', middle: 'Иванович', born: '05.03.1950', died: 'умер', deathPlace: 'село Ясное', job: 'тракторист', service: 'сержант', burial: 'Речной Бор', note: 'раз\nдва @ ' + 'я'.repeat(450) }),
  b: man('b', 'Анна', { sex: 'f', last: 'Берёзкина', maiden: 'Соколова', unsure: true }),
  c: man('c', 'Олег', { last: 'Берёзкин' }), d: man('d', 'Ира', { sex: 'f' }) },
  parents: [['a', 'c'], ['b', 'c'], ['a', 'd']], couples: [['a', 'b', { ex: true, from: '1970', to: '1980' }]] };
const ged = toGedcom(src);
assert(ged.split('\r\n').every(l => l.length < 256));
let n = 0;
const back = fromGedcom(ged, () => 'n' + ++n);
const q = Object.values(back.people);
for (const [i, k] of ['first', 'last', 'middle', 'maiden', 'sex', 'born', 'died', 'deathPlace', 'job', 'service', 'burial', 'note'].entries())
  for (const [j, p] of Object.values(src.people).entries()) assert.strictEqual(q[j][k], p[k] || '', k + ' ' + j);
assert.deepStrictEqual(back.parents.sort(), [['n1', 'n3'], ['n1', 'n4'], ['n2', 'n3']]);
assert.deepStrictEqual(back.couples, [['n1', 'n2', { from: '1970', ex: true, to: '1980' }]]);
assert.strictEqual(decodeText(new Uint8Array([0xcf, 0xb8, 0xf2, 0xf0])), 'Пётр');

// записи: объединение с переносом ссылок и отбор для родни
const note = (id, text, more) => ({ id, title: 't' + id, year: '1945', text, ...more });
const N = mergeTrees({ people: { a: man('a', 'Пётр') }, parents: [], couples: [], notes: [note('n', 'Про [[деда|a]]')] },
  { people: { b: man('b', 'Пётр'), w: man('w', 'Анна') }, parents: [], couples: [], notes: [{ ...note('n', 'Про [[деда|b]]') }, note('n2', '[[Аня|w]]')] }, [{ a: 'a', b: 'b' }]);
assert.deepStrictEqual(N.notes.map(n => n.text), ['Про [[деда|a]]', '[[Аня|w]]']);
const P = publicCopy({ people: { d: man('d', 'Пётр', { died: '1990' }), l: man('l', 'Олег') }, parents: [], couples: [], cover: { slots: [] },
  notes: [note('1', '[[он|d]]'), note('2', '[[он|d]] и [[я|l]]'), note('3', 'без ссылок'), note('4', '[[он|d]]', { private: true })] }, 2026);
assert.deepStrictEqual(P.notes.map(n => n.id), ['1']);
assert.strictEqual(P.cover, undefined);
console.log('OK записи');

// пароль на файл копии
const { lock, unlock, isLocked } = require('./lock.js');
(async () => {
  const data = { people: { a: man('a', 'Пётр', { note: 'я'.repeat(100000) }) } };
  const box = await lock(data, 'Берёзки 1945');
  assert(isLocked(box) && !JSON.stringify(box).includes('Пётр'));
  assert.deepStrictEqual(await unlock(box, 'Берёзки 1945'), data);
  await assert.rejects(unlock(box, 'берёзки 1945'));
  console.log('OK пароль');
})();

// название семьи по фамилии
const { familyOf } = require('./kinship.js');
for (const [last, want] of [['Берёзкин', 'Берёзкиных'], ['Берёзкина', 'Берёзкиных'], ['Иванова', 'Ивановых'], ['Соловьёв', 'Соловьёвых'],
  ['Кобисской', 'Кобисских'], ['Кобисская', 'Кобисских'], ['Толстой', 'Толстых'], ['Белый', 'Белых'], ['Синяя', 'Синих'], ['Петров-Водкин', 'Петровых-Водкиных'],
  ['Скачко', 'Скачко'], ['Ким', 'Ким'], ['Бобырь', 'Бобырь'], ['Черных', 'Черных'], ['Цой', 'Цой']]) assert.strictEqual(familyOf(last), want, last);
console.log('OK название семьи');
