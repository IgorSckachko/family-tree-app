// Связи и подписи родства. Чистые функции без DOM, проверяются в test.js.
// Хранятся только два вида связей: parents [родитель, ребёнок] и couples [a, b, {ex, from, to}].
// Всё остальное (дяди, двоюродные, свояки) вычисляется на лету.

// Ближайшие родственники по id: t — древо.
const parentsOf = (t, id) => t.parents.filter(r => r[1] === id).map(r => r[0]);
const childrenOf = (t, id) => t.parents.filter(r => r[0] === id).map(r => r[1]);
const spousesOf = (t, id) => t.couples.filter(r => r.includes(id)).map(r => r[0] === id ? r[1] : r[0]);
// Запись о паре в любом порядке; ex — брак расторгнут.
const marriage = (t, a, b) => t.couples.find(r => (r[0] === a && r[1] === b) || (r[0] === b && r[1] === a));
const isEx = (t, a, b) => !!marriage(t, a, b)?.[2]?.ex;
const currentSpousesOf = (t, id) => spousesOf(t, id).filter(s => !isEx(t, id, s));
const siblingsOf = (t, id) => [...new Set(parentsOf(t, id).flatMap(p => childrenOf(t, p)))].filter(x => x !== id);

// все предки с расстоянием в поколениях
function ancestors(t, id) {
  const d = new Map([[id, 0]]), q = [id];
  while (q.length) {
    const x = q.shift();
    for (const p of parentsOf(t, x)) if (!d.has(p)) { d.set(p, d.get(x) + 1); q.push(p); }
  }
  return d;
}

// Кровное родство x по отношению к c. Ищем ближайшего общего предка:
// a — поколений до него от c, b — от x. Нет общего предка — null.
function blood(t, c, x) {
  const A = ancestors(t, c), B = ancestors(t, x);
  let best = null;
  for (const [id, a] of A) if (B.has(id) && (!best || a + B.get(id) < best[0] + best[1])) best = [a, B.get(id)];
  if (!best) return null;
  const [a, b] = best, s = t.people[x].sex;
  const g = (m, f) => s === 'm' ? m : s === 'f' ? f : m + '/' + f;
  const pra = n => 'пра'.repeat(Math.max(0, n));
  const up = n => n === 1 ? g('отец', 'мать') : pra(n - 2) + g('дед', 'бабушка');
  const down = n => n === 1 ? g('сын', 'дочь') : pra(n - 2) + g('внук', 'внучка');
  if (!a && !b) return 'центр';
  if (!b) return up(a);
  if (!a) return down(b);
  const level = Math.min(a, b), diff = a - b;
  const cousin = n => ['', '', g('двоюродный', 'двоюродная'), g('троюродный', 'троюродная'), g('четвероюродный', 'четвероюродная')][n] ?? g(n + '-юродный', n + '-юродная');
  if (level === 1) {
    if (!diff) return g('брат', 'сестра');
    if (diff === 1) return g('дядя', 'тётя');
    if (diff > 1) return cousin(2) + ' ' + pra(diff - 2) + g('дед', 'бабушка');
    if (diff === -1) return g('племянник', 'племянница');
    return pra(-diff - 2) + g('внучатый племянник', 'внучатая племянница');
  }
  let word;
  if (!diff) word = g('брат', 'сестра');
  else if (diff === 1) word = g('дядя', 'тётя');
  else if (diff > 1) word = pra(diff - 2) + g('дед', 'бабушка');
  else if (diff === -1) word = g('племянник', 'племянница');
  else word = pra(-diff - 2) + g('внук', 'внучка');
  return cousin(diff > 1 ? level + 1 : level) + ' ' + word;
}

// Подпись родства: сначала кровное, затем брак, сводные и свойственники.
// При неизвестном поле возвращает оба варианта через «/».
function kinship(t, c, x) {
  if (c === x) return 'в центре';
  const direct = blood(t, c, x);
  if (direct) return direct;
  const s = t.people[x].sex, cs = t.people[c].sex;
  const g = (m, f) => s === 'm' ? m : s === 'f' ? f : m + '/' + f;
  if (spousesOf(t, c).includes(x)) return isEx(t, c, x) ? g('бывший муж', 'бывшая жена') : g('муж', 'жена');
  for (const sp of currentSpousesOf(t, c)) if (childrenOf(t, sp).includes(x)) return g('пасынок', 'падчерица');
  for (const p of parentsOf(t, c)) if (currentSpousesOf(t, p).includes(x)) return g('отчим', 'мачеха');
  for (const sp of currentSpousesOf(t, c)) {
    if (parentsOf(t, sp).includes(x)) return cs === 'm' ? g('тесть', 'тёща') : cs === 'f' ? g('свёкор', 'свекровь') : 'родитель супруга';
  }
  for (const sp of spousesOf(t, x)) {
    if (childrenOf(t, c).includes(sp)) return g('зять', 'невестка');
    const r = blood(t, c, sp);
    if (r) return (isEx(t, x, sp) ? g('бывший муж', 'бывшая жена') : g('муж', 'жена')) + ' (' + r + ')';
  }
  for (const sp of currentSpousesOf(t, c)) {
    const r = blood(t, sp, x);
    if (r) return r + ' супруга(и)';
  }
  return '';
}
// Фамилия для «Семья …»: Берёзкин → Берёзкиных, Кобисская → Кобисских.
// Скачко, Ким, Черных и другие несклоняемые во множественном числе остаются как есть.
function familyOf(last) {
  return String(last).trim().split('-').map(part => part
    .replace(/(ов|ев|ёв|ин|ын)а?$/i, '$1ых')
    .replace(/([гкхжшщч])(ий|ая|ой)$/i, '$1их')
    .replace(/(..[бвдзлмнпрст])(ый|ой|ая)$/i, '$1ых')
    .replace(/(..н)(ий|яя)$/i, '$1их')).join('-');
}

if (typeof module !== 'undefined') module.exports = { currentSpousesOf, kinship, parentsOf, childrenOf, spousesOf, siblingsOf, familyOf };
