// Документы: фото и PDF, один документ на нескольких людей.
// Сведения лежат в tree.docs = [{id, type, title, date, text, mime, name, people[], private}],
// а сами файлы отдельно (ключи 'file:<id>'), чтобы не переписывать их при каждом сохранении.

const TYPES = ['Свидетельство о рождении', 'Свидетельство о заключении брака', 'Свидетельство о расторжении брака',
  'Свидетельство о смерти', 'Свидетельство о перемене имени', 'Свидетельство об усыновлении', 'Аттестат', 'Диплом',
  'Трудовая книжка', 'Военный билет', 'Наградной лист', 'Архивная справка', 'Письмо', 'Другое'];
const MARRIAGE = TYPES[1], DIVORCE = TYPES[2];
const PDF_LIMIT = 10 * 1024 * 1024;

const files = new Map(); // id документа → data: URL
const docsOf = id => (tree.docs || []).filter(d => d.people.includes(id));

function putFile(id, data) {
  files.set(id, data);
  if (!db) return;
  const tx = db.transaction('s', 'readwrite');
  tx.objectStore('s').put(data, 'file:' + id);
  tx.onabort = () => say('Не хватило места для документа. Сохраните копию и освободите память.');
}

const request = r => new Promise(ok => { r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); });
async function loadFiles() {
  const keys = await request(db.transaction('s').objectStore('s').getAllKeys()) || [];
  for (const k of keys.filter(k => String(k).startsWith('file:'))) files.set(k.slice(5), await load(k));
}

// Переносит файлы из прочитанного древа в хранилище: в самом древе остаются только сведения.
function unpack(t) {
  migrateDocs(t);
  for (const d of t.docs || []) {
    // тот же номер с другим файлом (например, из другого проекта) получает новый
    if (d.data && files.has(d.id) && files.get(d.id) !== d.data) d.id = newId();
    if (d.data && !files.has(d.id)) putFile(d.id, d.data);
    delete d.data;
  }
  delete t.noDocs;
  return t;
}

// Стирает файлы, на которые не ссылается ни древо, ни копия для отмены объединения.
async function cleanFiles() {
  const all = [tree];
  if (db) for (const p of projects.list) all.push(await load(keyOf('tree', p.id)), await load(keyOf('backup', p.id)));
  const used = new Set(all.flatMap(t => t?.docs || []).map(d => d.id));
  for (const id of [...files.keys()]) if (!used.has(id)) {
    files.delete(id);
    if (db) db.transaction('s', 'readwrite').objectStore('s').delete('file:' + id);
  }
}

// Древо вместе с файлами — для сохранения и отправки.
const withFiles = t => ({ ...t, docs: (t.docs || []).map(d => ({ ...d, data: files.get(d.id) })) });

// Картинка или кнопка открытия PDF.
function preview_(d) {
  const data = files.get(d.id);
  if (!data) return '<p><i>Файл не найден.</i></p>';
  return d.mime === 'application/pdf' ? `<button type="button" data-pdf="${esc(d.id)}">📄 Открыть PDF</button>`
    : `<img src="${esc(data)}" alt="">`;
}
// PDF из data: URL браузер открыть не даёт, поэтому отдаём его файлом.
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pdf]');
  if (!b) return;
  const d = tree.docs.find(x => x.id === b.dataset.pdf);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await (await fetch(files.get(d.id))).blob());
  a.download = d.name || 'document.pdf';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

const docCaption = d => `<figcaption><b>${esc(d.title)}</b>${d.date ? ' · ' + esc(d.date) : ''}<div class="note">${esc(d.text)}</div>
  <small>${esc(d.people.map(i => fullName(tree.people[i])).join(', '))}${d.private ? ' · не передаётся родне' : ''}</small></figcaption>`;

// Все документы древа: поиск и отбор по типу.
function documents(v) {
  const all = tree.docs || [];
  if (!all.length) {
    v.innerHTML = '<h2>Документы</h2><div class="empty"><img src="img/empty.webp" alt=""><p class="lbl">Откройте карточку человека и нажмите «Документы».</p></div>';
    return;
  }
  v.innerHTML = `<h2>Документы</h2><input type="search" id="search" placeholder="Название или ФИО">
    <select id="kind"><option value="">Все типы</option>${TYPES.filter(t => all.some(d => d.type === t)).map(t => `<option>${esc(t)}</option>`).join('')}</select><div id="found"></div>`;
  const draw = () => {
    const words = norm($('#search').value).split(/\s+/), kind = $('#kind').value;
    const list = all.filter(d => (!kind || d.type === kind)
      && words.every(w => norm(d.title + ' ' + d.people.map(i => fullName(tree.people[i])).join(' ')).includes(w)));
    $('#found').innerHTML = list.map(d => `<button class="li doc" data-open="${esc(d.people[0])}">
      ${d.mime === 'application/pdf' ? '<i>📄</i>' : `<img src="${esc(files.get(d.id))}" alt="">`}<span><b>${esc(d.title)}</b><br>
      <small>${esc(d.people.map(i => fullName(tree.people[i])).join(', '))}</small></span></button>`).join('') || '<p class="lbl">Ничего не нашлось.</p>';
    v.querySelectorAll('[data-open]').forEach(b => b.onclick = () => personDocs(b.dataset.open));
  };
  $('#search').oninput = $('#kind').onchange = draw;
  draw();
}

// Документы одного человека.
function personDocs(id) {
  const list = docsOf(id), others = (tree.docs || []).filter(d => !d.people.includes(id));
  show(`<h2>Документы</h2><p>${esc(fullName(tree.people[id]))}</p>
    ${list.map(d => `<figure>${preview_(d)}${docCaption(d)}</figure>
      <div class="grid"><button data-edit="${esc(d.id)}">Изменить</button><button data-remove="${esc(d.id)}">${d.people.length > 1 ? 'Открепить' : 'Удалить'}</button></div>`).join('') || '<p>Пока нет ни одного.</p>'}
    <div class="grid"><button class="main" id="addDoc">+ Новый файл</button>${others.length ? '<button id="attach">Из уже загруженных</button>' : ''}<button id="back">Назад</button></div>`);
  $('#back').onclick = () => person(id);
  $('#addDoc').onclick = () => docForm(id);
  if ($('#attach')) $('#attach').onclick = () => attach(id);
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => docForm(id, b.dataset.edit));
  document.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
    const d = tree.docs.find(x => x.id === b.dataset.remove), shared = d.people.length > 1;
    if (!await ask(shared ? 'Открепить документ от этого человека? У остальных он останется.' : 'Удалить документ?', shared ? 'Открепить' : 'Удалить', true)) return;
    d.people = d.people.filter(x => x !== id);
    if (!d.people.length) tree.docs.splice(tree.docs.indexOf(d), 1);
    save(); cleanFiles(); render(); personDocs(id);
  });
}

// Прикрепить уже загруженный документ без повторной загрузки.
function attach(id) {
  const others = tree.docs.filter(d => !d.people.includes(id));
  show(`<h2>Из уже загруженных</h2><input type="search" id="q" placeholder="Название или ФИО"><div id="list"></div><button id="back">Назад</button>`);
  const names = d => d.people.map(i => fullName(tree.people[i])).join(', ');
  const draw = () => {
    const words = norm($('#q').value).split(/\s+/);
    $('#list').innerHTML = others.filter(d => words.every(w => norm(d.title + ' ' + names(d)).includes(w)))
      .map(d => `<button class="li" data-take="${esc(d.id)}"><b>${esc(d.title)}</b><br><small>${esc(names(d))}</small></button>`).join('') || '<p>Ничего не нашлось.</p>';
    $('#list').querySelectorAll('[data-take]').forEach(b => b.onclick = () => {
      others.find(d => d.id === b.dataset.take).people.push(id);
      save(); render(); personDocs(id);
    });
  };
  $('#q').oninput = draw; draw();
  $('#back').onclick = () => personDocs(id);
}

// Кому документ нужен по умолчанию: для брака и развода — ещё и супругу.
function suggested(id, type) {
  if (type !== MARRIAGE && type !== DIVORCE) return [id];
  let mates = spousesOf(tree, id);
  if (type === DIVORCE && mates.some(s => isEx(tree, id, s))) mates = mates.filter(s => isEx(tree, id, s));
  return mates.length === 1 ? [id, mates[0]] : [id];
}

const readData = file => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result); r.onerror = no;
  r.readAsDataURL(file);
});

// preset: { type, people } — когда форму открывают из окна брака.
function docForm(id, docId, preset = {}) {
  const old = tree.docs?.find(d => d.id === docId);
  const type = old?.type || preset.type || TYPES[0];
  const chosen = new Set(old?.people || preset.people || suggested(id, type));
  let data = old && files.get(old.id), mime = old?.mime || '', fileName = old?.name || '', changed = false;
  const people = Object.values(tree.people).filter(p => p.first || p.last)
    .sort((a, b) => chosen.has(b.id) - chosen.has(a.id) || fullName(a).localeCompare(fullName(b), 'ru'));
  show(`<form id="d"><h2>${old ? 'Изменить документ' : 'Новый документ'}</h2>
    ${old ? '' : '<p><small>Фото, скан или PDF (можно выбрать с Google Диска)</small></p>' + photoInputs('Выбрать файл', { accept: 'image/*,application/pdf' })}
    <div id="view_"></div>
    <label>Тип<select name="type">${TYPES.map(t => `<option>${esc(t)}</option>`).join('')}</select></label>
    <label>Название<input name="title" value="${esc(old?.title)}" placeholder="Пусто — по типу"></label>
    <label>Дата документа<input name="date" value="${esc(old?.date)}"></label>
    <label>Расшифровка: перепишите текст<textarea name="text" rows="5">${esc(old?.text)}</textarea></label>
    <label>Кого касается<input type="search" id="pq" placeholder="Поиск по ФИО" autocomplete="off"></label>
    <div id="who_">${people.map(p => `<label><input type="checkbox" value="${esc(p.id)}" ${chosen.has(p.id) ? 'checked' : ''}> ${esc(fullName(p))} <small>${esc(years(p))}</small></label>`).join('')}</div>
    <label><input type="checkbox" name="private" ${old?.private ? 'checked' : ''}> Не передавать родне и не печатать в книге</label>
    <div class="grid"><button class="main">Сохранить</button><button type="button" id="cancel">Отмена</button></div></form>`);
  const form = $('#d'), el = form.elements, boxes = [...$('#who_').querySelectorAll('input')];
  el.type.value = type;
  el.type.onchange = () => {
    if (old) return;
    const ids = suggested(id, el.type.value);
    boxes.forEach(b => b.checked = ids.includes(b.value));
  };
  $('#pq').oninput = () => {
    const words = norm($('#pq').value).split(/\s+/);
    boxes.forEach(b => b.parentElement.hidden = !words.every(w => norm(b.parentElement.textContent).includes(w)));
  };
  $('#pq').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };

  const draw = () => {
    $('#view_').innerHTML = !data ? '' : mime === 'application/pdf'
      ? `<p>📄 ${esc(fileName)}<br><small>В PDF закрасить сведения нельзя: сделайте это до загрузки или снимите страницу фотоаппаратом.</small></p>`
      : `<img src="${esc(data)}" alt=""><p><button type="button" id="hide">Закрасить номера и адреса</button></p>`;
    if ($('#hide')) $('#hide').onclick = () => redact($('#view_'), data, result => {
      if (result) { data = result; changed = true; }
      draw();
    });
  };
  draw();
  onPhotos(form, async ([f]) => {
    data = null;
    try {
      if (f.type === 'application/pdf') {
        if (f.size > PDF_LIMIT) { draw(); return say('PDF больше 10 МБ. Уменьшите его или снимите нужные страницы.'); }
        data = await readData(f); mime = f.type;
      } else {
        data = await shrink(f, 2000); // крупнее портретов: текст должен читаться
        mime = data.slice(5, data.indexOf(';'));
      }
      fileName = f.name;
    } catch { say('Не получилось открыть файл. Выберите JPG, PNG, WebP или PDF.'); }
    draw();
  });
  $('#cancel').onclick = () => personDocs(id);
  form.onsubmit = e => {
    e.preventDefault();
    if (!data && !old) return say('Выберите файл.');
    if ($('#canvas_')) return say('Сначала закончите закрашивание: «Готово» или «Отмена».');
    const ids = boxes.filter(b => b.checked).map(b => b.value);
    if (!ids.length) return say('Отметьте, кого касается документ.');
    const d = old || { id: newId() };
    Object.assign(d, { type: el.type.value, title: el.title.value.trim() || el.type.value, date: el.date.value.trim(),
      text: el.text.value.trim(), mime, name: fileName, people: ids, private: el.private.checked });
    if (!old) (tree.docs ||= []).push(d);
    // закрашенный файл кладётся под новым номером, прежний стирается, если нигде не нужен
    if (old && changed) { d.id = newId(); d.mime = data.slice(5, data.indexOf(';')); }
    if (!old || changed) putFile(d.id, data);
    save(); if (changed) cleanFiles(); render(); personDocs(ids.includes(id) ? id : ids[0]);
  };
}

// Закрашивание: пальцем обводят прямоугольники, они навсегда становятся чёрными.
function redact(box, src, done) {
  box.innerHTML = `<p><small>Проведите пальцем по тому, что нужно скрыть. После сохранения открыть закрашенное будет нельзя.</small></p>
    <canvas id="canvas_"></canvas><div class="grid"><button type="button" class="main" id="rOk">Готово</button><button type="button" id="rUndo">Шаг назад</button><button type="button" id="rNo">Отмена</button></div>`;
  const c = $('#canvas_'), x = c.getContext('2d'), img = new Image(), rects = [];
  let from = null, to = null;
  const paint = () => {
    x.drawImage(img, 0, 0);
    x.fillStyle = '#000';
    for (const [a, b] of from ? [...rects, [from, to]] : rects) x.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  };
  img.onload = () => { c.width = img.width; c.height = img.height; paint(); };
  img.src = src;
  const at = e => {
    const r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) * c.width / r.width, y: (e.clientY - r.top) * c.height / r.height };
  };
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); from = to = at(e); };
  c.onpointermove = e => { if (from) { to = at(e); paint(); } };
  c.onpointerup = () => { if (from) rects.push([from, to]); from = null; paint(); };
  c.onpointercancel = () => { from = null; paint(); };
  $('#rOk').onclick = () => done(rects.length ? encode(c, .85) : null);
  $('#rUndo').onclick = () => { rects.pop(); paint(); };
  $('#rNo').onclick = () => done(null);
}
