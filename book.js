// Семейная книга. Содержимое собирается один раз в список блоков,
// из которого строятся и страница на экране, и PDF, и EPUB (export.js).

// Открывает печать; в окне печати выбирают «Сохранить как PDF».
function printView(landscape) {
  let s = document.getElementById('page');
  if (!s) document.head.append(s = Object.assign(document.createElement('style'), { id: 'page' }));
  s.textContent = `@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:10mm}`;
  if (window.Native) Native.print();
  else window.print();
}
const printButton = '<button class="main" data-print>Печать / PDF</button>';

// Размеры страницы книги, мм.
const PAGES = { a5: ['A5 (148×210) — обычная книга', 148, 210], a4: ['A4 (210×297) — альбом', 210, 297], a6: ['A6 (105×148) — карманная', 105, 148],
  b5: ['B5 (176×250)', 176, 250], novel: ['60×90/16 (145×215)', 145, 215], square: ['Квадрат (210×210)', 210, 210] };

// Блоки: {t:'h1'|'h2', text, id?}, {t:'p', runs:[[текст, id человека?]], cls?}, {t:'img', src, size:'face'|'big'}.
function bookBlocks() {
  const out = [], gen = generations();
  const known = Object.values(tree.people).filter(p => p.first || p.last);
  const levels = [...new Set(known.map(p => gen.get(p.id) ?? 0))].sort((a, b) => b - a);
  const p = (text, cls) => out.push({ t: 'p', runs: [[text]], cls });
  const row = (label, ids, tail = '') => {
    const list = ids.map(i => tree.people[i]).filter(x => x.first || x.last);
    if (list.length) out.push({ t: 'p', runs: [[label + ': '], ...list.flatMap((x, i) => [...(i ? [[', ']] : []), [fullName(x), x.id]]), [tail + '.']] });
  };
  const shown = new Set(); // общий документ печатается один раз
  const figure = d => {
    if (shown.has(d.id)) return p(`Документ: ${d.title} (показан выше).`, 'rel');
    shown.add(d.id);
    const pic = d.mime !== 'application/pdf' && files.get(d.id);
    if (pic) out.push({ t: 'img', src: pic, size: 'big' });
    p(d.title + (d.date ? ' · ' + d.date : '') + (d.mime === 'application/pdf' ? ' (PDF, файл хранится в приложении)' : ''), 'cap');
    if (d.text) p(d.text, 'rel');
  };
  const story = x => {
    const g = (m, f) => x.sex === 'm' ? m : x.sex === 'f' ? f : `${m}(ась)`;
    out.push({ t: 'h2', text: fullName(x), id: x.id });
    p(x.id === center ? 'от этого человека считается родство' : kinship(tree, center, x.id), 'rel');
    const photo = images(x)[0];
    if (photo) out.push({ t: 'img', src: photo, size: 'face' });
    const facts = [x.born && `${g('Родился', 'Родилась')}: ${x.born}.`, x.place && `Место рождения: ${x.place}.`,
      x.died && (year(x.died) ? `${g('Умер', 'Умерла')}: ${x.died}.` : `${g('Умер', 'Умерла')}.`), x.deathPlace && `Место смерти: ${x.deathPlace}.`].filter(Boolean).join(' ');
    if (facts) p(facts);
    for (const [label, v] of [['Профессия', x.job], ['Служба', x.service], ['Захоронение', x.burial]]) if (v) p(`${label}: ${v}`);
    row('Родители', parentsOf(tree, x.id));
    for (const s of spousesOf(tree, x.id)) {
      const w = marriage(tree, x.id, s)[2] || {};
      row(w.ex ? 'Бывший брак' : 'Брак', [s], (w.from ? ', с ' + w.from : '') + (w.to ? ' по ' + w.to : ''));
    }
    row('Дети', childrenOf(tree, x.id));
    if (x.note) p(x.note);
    if (x.unsure) p('Сведения требуют проверки.', 'rel');
    docsOf(x.id).filter(d => !d.private).forEach(figure);
  };

  if (known.length) p(`Людей: ${known.length}, поколений: ${levels.length}.`, 'rel');
  levels.forEach((l, i) => {
    out.push({ t: 'h1', text: `Поколение ${i + 1}` });
    known.filter(x => (gen.get(x.id) ?? 0) === l).sort((a, b) => (year(a.born) || 9999) - (year(b.born) || 9999)).forEach(story);
  });
  const list = sortedNotes((tree.notes || []).filter(n => !n.private));
  if (list.length) out.push({ t: 'h1', text: 'Записи' });
  for (const n of list) {
    out.push({ t: 'h2', text: (n.year ? n.year + '. ' : '') + n.title });
    out.push({ t: 'p', runs: noteRuns(n.text).map(([s, id]) => [s, tree.people[id] ? id : undefined]) });
  }
  return out;
}

const bookTitle = () => tree.cover?.title || tree.title || autoTitle();

// Вкладка «Семейная книга»: обложка, выбор размера, экспорт и предпросмотр.
let pageSize = 'a5';
function book(v) {
  const html = bookBlocks().map(b => {
    if (b.t === 'h1') return `<h2 class="gen">${esc(b.text)}</h2>`;
    if (b.t === 'h2') return `<h3>${b.id ? `<a data-id="${esc(b.id)}">${esc(b.text)}</a>` : esc(b.text)}</h3>`;
    if (b.t === 'img') return `<img class="${b.size}" src="${esc(b.src)}" alt="">`;
    return `<p class="note ${b.cls || ''}">${b.runs.map(([s, id]) => id ? `<a data-id="${esc(id)}">${esc(s)}</a>` : esc(s)).join('')}</p>`;
  }).join('');
  v.innerHTML = `<div class="noprint"><h2>Семейная книга</h2>
      <p><button class="li" id="coverBtn">🎨 Обложка: картинки и надписи</button></p>
      <label>Размер книги (для PDF)<select id="size">${Object.entries(PAGES).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <div class="grid"><button class="main" id="pdf">Скачать PDF</button><button class="main" id="epub">Скачать EPUB</button></div></div>
    <div class="book"><canvas id="coverView" width="420" height="594"></canvas>${html}</div>`;
  $('#size').value = pageSize;
  const preview = () => {
    const [, w, h] = PAGES[pageSize], c = $('#coverView');
    c.height = Math.round(c.width * h / w);
    drawCover(c, tree.cover);
  };
  preview();
  $('#size').onchange = () => { pageSize = $('#size').value; preview(); };
  $('#coverBtn').onclick = coverForm;
  $('#pdf').onclick = () => exportBook(exportPdf);
  $('#epub').onclick = () => exportBook(exportEpub);
}
