// Основная логика: хранение, отрисовка вкладок, карточки, формы, меню и файлы.
// Формат древа: { people: {id: человек}, parents: [], couples: [], me: id }.

// esc обязателен для любого пользовательского текста, вставляемого в HTML.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const empty = () => ({ people: {}, parents: [], couples: [], me: null });
let tree = empty(), center = null, view = 'fan', db;
// Проекты — отдельные семьи со своими людьми, записями и обложкой. У первого id пустой:
// его данные лежат под прежними ключами, поэтому ничего переносить не нужно.
let projects = { list: [{ id: '', name: '' }], current: '' };
const keyOf = (name, id = projects.current) => id ? `${name}:${id}` : name;
const store = () => db.transaction('s', 'readwrite').objectStore('s');
const freshBackup = () => ({ dirty: false, savedAt: 0, snooze: 0, changes: 0 });

// хранение в браузере (IndexedDB: вмещает и фото)
const openDB = () => new Promise((ok, no) => {
  const r = indexedDB.open('family-tree', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('s');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
// Напоминание о копии: копии ещё нет и в древе от 5 человек, либо ей больше 14 дней,
// и после неё были изменения. «Позже» откладывает на 3 дня.
const DAY = 864e5;
let backup = freshBackup();
function needBackup() {
  const count = Object.keys(tree.people).length, now = Date.now();
  return backup.dirty && now > backup.snooze && (backup.savedAt ? now - backup.savedAt > 14 * DAY : count >= 5);
}
function setBackup(change) {
  backup = { ...backup, ...change };
  if (db) store().put(backup, keyOf('backupInfo'));
}
const copied = () => setBackup({ dirty: false, savedAt: Date.now(), snooze: 0, changes: 0 });
const unsaved = () => backup.changes || (backup.dirty ? 1 : 0);

// Просим браузер не удалять данные при нехватке места. Возвращает true, если он согласился.
let asked = false;
async function protect() {
  if (!navigator.storage?.persist) return false;
  try { return await navigator.storage.persisted() || await navigator.storage.persist(); }
  catch { return false; }
}

function save() {
  setBackup({ dirty: true, changes: unsaved() + 1 });
  if (!asked) { asked = true; protect(); }
  if (!db) return;
  const tx = db.transaction('s', 'readwrite');
  tx.objectStore('s').put(tree, keyOf('tree'));
  tx.onabort = () => say('Не удалось сохранить. Сохраните копию в файл через меню.');
}
const load = key => new Promise(ok => {
  const r = db.transaction('s').objectStore('s').get(key);
  r.onsuccess = () => ok(r.result); r.onerror = () => ok(null);
});

const extraFacts = p => [['Место смерти', p.deathPlace], ['Профессия', p.job], ['Служба', p.service], ['Захоронение', p.burial]]
  .filter(x => x[1]).map(([t, v]) => `<div>${t}: ${esc(v)}</div>`).join('');

// Представление человека: ФИО, годы, фотографии.
const fullName = p => [p.last, p.maiden && `(${p.maiden})`, p.first, p.middle].filter(Boolean).join(' ') || 'Неизвестно';
const years = p => p.born || p.died ? `${p.born || '?'}${p.died ? ' – ' + p.died : ''}` : '';
const images = p => photosOf(p).filter(x => typeof x === 'string' && x.startsWith('data:image/'));
// картинка-заглушка по полу, если фото нет
const avatar = p => `img/${p.sex === 'm' ? 'male' : p.sex === 'f' ? 'female' : 'unknown'}.webp`;
const gallery = p => !images(p).length ? `<img class="ava" src="${avatar(p)}" alt="">` : `<div class="gal ${images(p).length > 1 ? 'many' : ''}">${images(p).map(x => `<img src="${esc(x)}" alt="">`).join('')}</div>`;

function reminder() {
  const box = $('#remind');
  box.hidden = !needBackup();
  if (box.hidden) return;
  $('#remindText').textContent = backup.savedAt
    ? `Последняя копия: ${new Date(backup.savedAt).toLocaleDateString('ru')}. С тех пор есть изменения.`
    : 'У вас ещё нет копии древа. Если браузер очистит данные, оно пропадёт.';
}

// Перерисовывает активную вкладку.
function render() {
  reminder();
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
  const v = $('#view');
  $('h1').textContent = document.title = tree.title || autoTitle();
  const current = projects.list.find(p => p.id === projects.current);
  if (current && current.name !== $('h1').textContent) { current.name = $('h1').textContent; saveProjects(); }
  const count = unsaved(), badge = $('#count');
  badge.hidden = !count; badge.textContent = count > 99 ? '99+' : count;
  $('#menuBtn').title = count ? `Меню. Несохранённых изменений: ${count}` : 'Меню';
  // щипок в дереве увеличивает только дерево, в остальных разделах — страницу как обычно
  document.documentElement.classList.toggle('nozoom', view === 'fan' || view === 'family');
  if (!tree.people[center]) center = tree.people[tree.me] ? tree.me : Object.keys(tree.people)[0] || null;
  if (view === 'notes') return notes(v);
  if (!center && !(view === 'book' && (tree.notes?.length || tree.cover))) {
    v.innerHTML = `<div class="empty"><img src="img/welcome.webp" alt=""><h2>Начните своё древо</h2><p><button class="main" id="start">Добавить себя</button></p><p><button id="open">Загрузить файл древа</button></p></div>`;
    $('#start').onclick = () => edit(null, 'me');
    $('#open').onclick = () => $('#file').click();
    return;
  }
  if (view === 'fan') fan(v);
  else if (view === 'time') timeline(v);
  else if (view === 'places') places(v);
  else if (view === 'book') book(v);
  else if (view === 'docs') documents(v);
  else if (view === 'family') {
    fullTree(v);
  } else {
    v.innerHTML = `<input id="search" placeholder="Поиск по имени"><div id="found"></div>`;
    const draw = () => {
      const q = $('#search').value.toLowerCase();
      $('#found').innerHTML = Object.values(tree.people).filter(p => fullName(p).toLowerCase().includes(q))
        .sort((a, b) => fullName(a).localeCompare(fullName(b), 'ru'))
        .map(p => `<button class="li row-p" data-id="${esc(p.id)}"><img src="${esc(images(p)[0] || avatar(p))}" alt=""><span><b>${esc(fullName(p))}</b> ${esc(years(p))}<br><small>${esc(kinship(tree, center, p.id))}</small></span></button>`).join('');
    };
    $('#search').oninput = draw; draw();
  }
}

// Открывает общий диалог с заданным содержимым.
function show(html) {
  const d = $('#dlg');
  d.innerHTML = html;
  d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => d.close());
  if (!d.open) d.showModal();
}

// Карточка человека с действиями.
function person(id) {
  const p = tree.people[id];
  show(`<h2>${esc(fullName(p))}</h2>${gallery(p)}
    <div>${esc(kinship(tree, center, id))}</div><div>${esc(years(p))}</div><div>${p.place ? 'Место рождения: ' + esc(p.place) : ''}</div>${extraFacts(p)}
    <p class="note">${esc(p.note)}</p>${p.unsure ? '<p><i>Сведения требуют проверки</i></p>' : ''}
    ${spousesOf(tree, id).map(s => `<button class="li" data-wed="${esc(s)}">💍 ${esc(fullName(tree.people[s]))}<br><small>${esc(weddingText(id, s))} — изменить</small></button>`).join('')}
    <p><button class="main" id="mk">Сделать центральным</button></p>
    <div class="grid"><button data-add="parent">+ Родитель</button><button data-add="spouse">+ Супруг(а)</button>
    <button data-add="child">+ Ребёнок</button><button data-add="step">+ Пасынок / падчерица</button>
    <button data-add="sibling">+ Брат / сестра</button><button id="ed">Изменить, фото</button><button id="docs">Документы${docsOf(id).length ? ' (' + docsOf(id).length + ')' : ''}</button><button id="del">Удалить</button></div><button data-close>Закрыть</button>`);
  $('#mk').onclick = () => { center = id; if (view !== 'family') view = 'fan'; $('#dlg').close(); render(); };
  $('#ed').onclick = () => edit(id);
  $('#docs').onclick = () => personDocs(id);
  $('#del').onclick = async () => {
    const own = docsOf(id).filter(d => d.people.length === 1).length;
    if (!await ask(`Удалить: ${fullName(p)}?${own ? ' Вместе с ним удалятся документы: ' + own + '.' : ''}`, 'Удалить', true)) return;
    delete tree.people[id];
    tree.parents = tree.parents.filter(r => r[0] !== id && r[1] !== id);
    tree.couples = tree.couples.filter(r => r[0] !== id && r[1] !== id);
    if (tree.me === id) tree.me = null;
    for (const d of tree.docs || []) d.people = d.people.filter(x => x !== id);
    tree.docs = (tree.docs || []).filter(d => d.people.length);
    cleanFiles();
    save(); $('#dlg').close(); render();
  };
  document.querySelectorAll('[data-wed]').forEach(b => b.onclick = () => wedding(id, b.dataset.wed));
  document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    if (b.dataset.add === 'step' && !spousesOf(tree, id).length) return say('Сначала добавьте супруга(у): пасынок и падчерица — это дети супруга.');
    edit(null, b.dataset.add, id);
  });
}

function weddingText(a, b) {
  const w = marriage(tree, a, b)?.[2] || {};
  return (w.ex ? 'брак расторгнут' : 'в браке') + (w.from ? ', с ' + w.from : '') + (w.to ? ' по ' + w.to : '');
}

// Форма брака: статус, даты, удаление связи.
function wedding(id, other) {
  const r = marriage(tree, id, other), w = r[2] || {};
  show(`<form id="w"><h2>Брак</h2><p>${esc(fullName(tree.people[id]))} и ${esc(fullName(tree.people[other]))}</p>
    <label>Статус<select name="ex"><option value="">В браке</option><option value="1">Бывшие супруги</option></select></label>
    <label>Год или дата свадьбы<input name="from" value="${esc(w.from)}"></label>
    <label>Год или дата развода<input name="to" value="${esc(w.to)}"></label>
    <div class="grid"><button class="main">Сохранить</button><button type="button" data-close>Отмена</button></div>
    <button type="button" id="cert"></button> <button type="button" id="unlink">Удалить эту связь</button></form>`);
  const el = $('#w').elements;
  el.ex.value = w.ex ? '1' : '';
  $('#w').onsubmit = e => {
    e.preventDefault();
    r[2] = { ex: !!el.ex.value, from: el.from.value.trim(), to: el.to.value.trim() };
    save(); render(); person(id);
  };
  const kind = w.ex ? DIVORCE : MARRIAGE;
  const have = docsOf(id).find(d => d.type === kind && d.people.includes(other));
  $('#cert').textContent = have ? 'Открыть свидетельство' : '+ Свидетельство';
  $('#cert').onclick = () => have ? personDocs(id) : docForm(id, null, { type: kind, people: [id, other] });
  $('#unlink').onclick = async () => {
    if (!await ask('Удалить связь супругов? Оба человека останутся в древе.', 'Удалить', true)) return;
    tree.couples.splice(tree.couples.indexOf(r), 1);
    save(); render(); person(id);
  };
}

// Уникальный id и добавление связи без дублей.
const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const link = (list, a, b) => {
  if (a !== b && !list.some(r => r[0] === a && r[1] === b)) list.push([a, b]);
};

// rel: me | parent | spouse | child | step | sibling; to — к кому добавляем
function edit(id, rel, to, sex) {
  const base = tree.people[to], old = tree.people[id];
  const p = old || { sex: sex || '' };
  if (!old && base) {
    if (rel === 'child' || rel === 'sibling') p.last = base.last;
    if (rel === 'step') p.last = tree.people[currentSpousesOf(tree, to)[0] || spousesOf(tree, to)[0]].last;
    if (rel === 'sibling') p.middle = base.middle;
    if (rel === 'spouse') p.sex = base.sex === 'm' ? 'f' : base.sex === 'f' ? 'm' : '';
  }
  const inp = (k, t, hint = '') => `<label>${t}<input name="${k}" value="${esc(p[k])}" placeholder="${hint}"></label>`;
  const near = to ? [to, ...parentsOf(tree, to), ...childrenOf(tree, to), ...spousesOf(tree, to), ...siblingsOf(tree, to)] : [];
  const linked = { parent: () => [...parentsOf(tree, to), ...childrenOf(tree, to), ...spousesOf(tree, to)],
    child: () => [...childrenOf(tree, to), ...parentsOf(tree, to), ...spousesOf(tree, to)],
    spouse: () => [...spousesOf(tree, to), ...parentsOf(tree, to), ...childrenOf(tree, to)],
    step: () => [...childrenOf(tree, to), ...parentsOf(tree, to), ...spousesOf(tree, to)],
    sibling: () => [...siblingsOf(tree, to), ...parentsOf(tree, to), ...childrenOf(tree, to), ...spousesOf(tree, to)] }[rel];
  const others = linked && to ? Object.values(tree.people).filter(x => x.id !== to && !linked().includes(x.id)) : [];
  const second = rel === 'child' || rel === 'step' ? [...currentSpousesOf(tree, to), ...spousesOf(tree, to).filter(s => isEx(tree, to, s))] : [];
  let pics = old ? [...photosOf(old)] : [];
  show(`<form id="f"><h2>${id ? 'Изменить' : { me: 'Расскажите о себе', parent: 'Новый родитель', spouse: 'Новый супруг(а)', child: 'Новый ребёнок', step: 'Пасынок или падчерица', sibling: 'Брат или сестра' }[rel]}</h2>
    ${others.length ? `<label>Уже есть в древе?<input type="search" id="who" placeholder="Начните вводить ФИО" autocomplete="off"></label><input type="hidden" name="exist"><div id="hits" hidden></div>
    <p id="chosen" hidden><b></b> <button type="button" id="unpick">Отменить выбор</button></p>` : ''}
    ${second.length ? `<label>${rel === 'step' ? 'Чей это ребёнок' : 'Второй родитель'}<select name="second">${second.map(s => `<option value="${esc(s)}">${esc(fullName(tree.people[s]))}${isEx(tree, to, s) ? ' (бывший брак)' : ''}</option>`).join('')}${rel === 'step' ? '' : '<option value="">Не указывать</option>'}</select></label>` : ''}
    ${rel === 'spouse' ? '<label><input type="checkbox" name="ex"> Бывший супруг(а)</label>' : ''}
    <div id="fields">${inp('first', 'Имя')}${inp('last', 'Фамилия')}${inp('middle', 'Отчество')}${inp('maiden', 'Девичья фамилия')}
    <label>Пол<select name="sex"><option value="">не указан</option><option value="m">мужской</option><option value="f">женский</option></select></label>
    ${inp('born', 'Дата рождения', '05.03.1950, 1893 или около 1920')}${inp('place', 'Место рождения')}${inp('died', 'Дата смерти', 'дата или «умер»')}${inp('deathPlace', 'Место смерти')}
    ${inp('job', 'Профессия')}${inp('service', 'Военная служба', 'звание, часть, годы')}${inp('burial', 'Место захоронения', 'кладбище, село')}
    <label>Заметки<textarea name="note" rows="3">${esc(p.note)}</textarea></label>
    <div id="pics"></div>${photoInputs('Добавить фото', { multiple: true })}
    <label><input type="checkbox" name="unsure" ${p.unsure ? 'checked' : ''}> Предположительно (нужно проверить)</label></div>
    <div class="grid"><button class="main">Сохранить</button><button type="button" data-close>Отмена</button></div></form>`);
  const f = $('#f'), el = f.elements;
  el.sex.value = p.sex || '';
  const drawPics = () => {
    $('#pics').innerHTML = pics.map((x, i) => `<div class="pic"><img src="${esc(x)}" alt="">${i ? `<button type="button" data-main="${i}">Сделать главным</button>` : '<small>Главное фото</small>'}<button type="button" data-drop="${i}">Убрать</button></div>`).join('');
    f.querySelectorAll('[data-main]').forEach(b => b.onclick = () => { pics.unshift(...pics.splice(+b.dataset.main, 1)); drawPics(); });
    f.querySelectorAll('[data-drop]').forEach(b => b.onclick = () => { pics.splice(+b.dataset.drop, 1); drawPics(); });
  };
  drawPics();
  onPhotos(f, async list => {
    for (const file of list) {
      try { pics.push(await shrink(file)); } catch { await say('Не получилось открыть фото ' + file.name + '. Выберите JPG, PNG или WebP.'); }
    }
    drawPics();
  });
  if (el.exist) picker(el.exist, others);
  f.onsubmit = async e => {
    e.preventDefault();
    let pid = el.exist?.value;
    if (!pid) {
      const data = {};
      for (const k of ['first', 'last', 'middle', 'maiden', 'sex', 'born', 'died', 'place', 'deathPlace', 'job', 'service', 'burial', 'note']) data[k] = el[k].value.trim();
      if (!data.first && !data.last) return say('Введите имя или фамилию.');
      data.unsure = el.unsure.checked;
      data.photos = pics;
      data.photo = pics[0] || '';
      pid = id || newId();
      tree.people[pid] = { ...old, id: pid, ...data };
    }
    if (!id) connect(rel, to, pid, el.second?.value, el.ex?.checked);
    save(); $('#dlg').close(); render();
  };
}

// Выбор человека из уже добавленных: поиск по словам из ФИО в любом порядке.
function picker(field, others) {
  const who = $('#who'), hits = $('#hits');
  const choose = x => {
    field.value = x?.id || '';
    $('#chosen').hidden = !x;
    $('#chosen b').textContent = x ? `Выбран: ${fullName(x)} ${years(x)}` : '';
    $('#fields').hidden = !!x;
    hits.hidden = true; who.value = '';
  };
  const draw = () => {
    const words = norm(who.value).split(/\s+/);
    const list = others.filter(x => words.every(w => norm(fullName(x)).includes(w)))
      .sort((a, b) => fullName(a).localeCompare(fullName(b), 'ru'));
    hits.hidden = false;
    hits.innerHTML = list.map(x => `<button type="button" class="li" data-hit="${esc(x.id)}">${esc(fullName(x))} <small>${esc(years(x))}</small></button>`).join('')
      || '<p><small>Никого не нашлось. Заполните поля ниже, чтобы добавить нового.</small></p>';
    hits.querySelectorAll('[data-hit]').forEach(b => b.onclick = () => choose(tree.people[b.dataset.hit]));
  };
  who.onfocus = who.oninput = draw;
  who.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
  $('#unpick').onclick = () => choose(null);
}

// Название вверху страницы: своё или по фамилии того, кто отмечен «Это я».
const autoTitle = () => tree.people[tree.me]?.last ? 'Семья ' + familyOf(tree.people[tree.me].last) : 'Семейная летопись';
function rename() {
  show(`<form id="t"><h2>Название семьи</h2>
    <label>Что показывать вверху<input name="title" maxlength="60" value="${esc(tree.title)}" placeholder="${esc(autoTitle())}"></label>
    <p><small>Оставьте поле пустым, чтобы название снова подставлялось по фамилии.</small></p>
    <div class="grid"><button class="main">Сохранить</button><button type="button" data-close>Отмена</button></div></form>`);
  $('#t').onsubmit = e => {
    e.preventDefault();
    tree.title = $('#t').elements.title.value.trim();
    save(); $('#dlg').close(); render();
  };
}

// Создаёт связи для нового или выбранного человека.
function connect(rel, to, pid, second, ex) {
  if (rel === 'me') { tree.me = center = pid; return; }
  if (rel === 'parent') {
    parentsOf(tree, to).forEach(o => { if (o !== pid && parentsOf(tree, to).length === 1) link(tree.couples, o, pid); });
    link(tree.parents, pid, to);
  }
  if (rel === 'spouse' && !marriage(tree, to, pid)) tree.couples.push(ex ? [to, pid, { ex: true }] : [to, pid]);
  if (rel === 'step') link(tree.parents, second, pid);
  if (rel === 'child') { link(tree.parents, to, pid); if (second) link(tree.parents, second, pid); }
  if (rel === 'sibling') {
    let par = parentsOf(tree, to);
    if (!par.length) { // общий родитель пока неизвестен
      const x = newId();
      tree.people[x] = { id: x, first: '', last: '', sex: '', unsure: true };
      link(tree.parents, x, to); par = [x];
    }
    par.forEach(x => link(tree.parents, x, pid));
  }
}

// Отдаёт древо файлом.
function download(data, name) {
  const a = document.createElement('a'), text = typeof data === 'string';
  a.href = URL.createObjectURL(new Blob([text ? data : JSON.stringify(data)], { type: text ? 'text/plain' : 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Полная копия древа: после неё напоминание исчезает. С паролем файл зашифрован.
async function saveCopy(docs = true, password = '') {
  const name = (tree.title || autoTitle()).replace(/[\\/:*?"<>|]+/g, ' ').trim();
  const data = docs ? withFiles(tree) : { ...tree, docs: undefined, noDocs: true };
  download(password ? await lock(data, password) : data, docs ? `${name}.json` : `${name} без документов.json`);
  // копия без документов не считается полной, пока они есть
  if (docs || !tree.docs?.length) copied();
  render();
}

// Окно сохранения: пароль по желанию и, если есть документы, выбор «с ними или без».
// Открывается поверх других окон.
function chooseCopy() {
  const size = (tree.docs || []).reduce((n, d) => n + (files.get(d.id)?.length || 0), 0) / 1048576;
  const d = popup(`<form id="sv"><h2>Сохранить копию</h2>
    <label>Пароль на файл (можно не заполнять)<input type="password" name="p1" autocomplete="new-password"></label>
    <label>Пароль ещё раз<input type="password" name="p2" autocomplete="new-password"></label>
    <label class="check"><input type="checkbox" name="see"> Показать пароль</label>
    <p><small>Забытый пароль восстановить нельзя: такой файл не откроет никто, и разработчик тоже.</small></p>
    ${tree.docs?.length ? `<p>Документов: ${tree.docs.length}, около ${size.toFixed(1)} МБ.</p>
      <p><button class="main li" name="docs" value="1">С документами (полная копия)</button><button class="li" name="docs" value="">Без документов (маленький файл)</button></p>`
      : '<p><button class="main li" name="docs" value="1">Сохранить</button></p>'}
    <button type="button" id="svNo">Отмена</button></form>`);
  const el = $('#sv').elements;
  el.see.onchange = () => el.p1.type = el.p2.type = el.see.checked ? 'text' : 'password';
  $('#svNo').onclick = () => d.close();
  $('#sv').onsubmit = async e => {
    e.preventDefault();
    const password = el.p1.value, docs = !!(e.submitter?.value ?? '1');
    if (password !== el.p2.value) return el.p2.setCustomValidity('Пароли не совпадают'), el.p2.reportValidity();
    if (password && password.length < 6) return el.p1.setCustomValidity('Не короче 6 знаков'), el.p1.reportValidity();
    popup('<p>Сохраняю копию…</p>');
    try {
      await saveCopy(docs, password);
      d.close();
      if ($('#exp')) $('#dlg').close(); // пришли из меню
    } catch { say('Не получилось сохранить копию.'); }
  };
  el.p1.oninput = el.p2.oninput = () => { el.p1.setCustomValidity(''); el.p2.setCustomValidity(''); };
}

// Спрашивает пароль, пока файл не откроется. null — пользователь передумал.
function openLocked(box, wrong = false) {
  return new Promise(done => {
    const d = popup(`<form id="pw"><h2>Файл под паролем</h2>${wrong ? '<p class="warn">Пароль не подошёл.</p>' : ''}
      <label>Пароль<input type="password" name="p" autocomplete="current-password" required></label>
      <label class="check"><input type="checkbox" name="see"> Показать пароль</label>
      <div class="grid"><button class="main">Открыть</button><button type="button" id="pwNo">Отмена</button></div></form>`);
    const el = $('#pw').elements;
    el.see.onchange = () => el.p.type = el.see.checked ? 'text' : 'password';
    d.oncancel = () => done(null);
    $('#pwNo').onclick = () => { d.close(); done(null); };
    $('#pw').onsubmit = async e => {
      e.preventDefault();
      const password = el.p.value;
      popup('<p>Открываю файл…</p>').oncancel = e => e.preventDefault();
      try { const data = await unlock(box, password); d.close(); done(data); }
      catch { done(await openLocked(box, true)); }
    };
  });
}

// Перед отправкой показывает, чьи сведения будут скрыты.
function share() {
  const living = Object.values(tree.people).filter(p => isLiving(p)).map(fullName).sort((a, b) => a.localeCompare(b, 'ru'));
  show(`<h2>Файл для родни</h2><p>Останутся имена и связи. У живых (${living.length}) не попадут в файл даты, место рождения, заметки и фото:</p>
    <ul>${living.map(n => `<li>${esc(n)}</li>`).join('') || '<li>никого</li>'}</ul>
    <p><small>Умер, а он в списке? Откройте его карточку и впишите в «Дата смерти» год или слово «умер».<br>
    Заметки, фото и документы умерших остаются: проверьте, нет ли в них сведений о живых.<br>
    Документ не передаётся, если он касается хотя бы одного живого или отмечен «Не передавать».<br>
    Запись передаётся, только если в ней есть ссылки и все они на умерших. Обложка не передаётся.</small></p>
    <div class="grid"><button class="main" id="send">Сохранить файл</button><button data-close>Отмена</button></div>`);
  $('#send').onclick = () => download(withFiles(publicCopy(tree)), 'drevo-dlya-rodni.json');
}

// Файл для других родословных программ.
function exportGedcom() {
  show(`<h2>Экспорт GEDCOM</h2><p>Для других родословных программ и сайтов. Фото и документы в этот формат не входят.</p>
    <p><small>Отправляете не близким или загружаете на сайт — выбирайте «Без сведений о живых».</small></p>
    <p><button class="li" id="gSafe">Без сведений о живых</button><button class="li" id="gAll">Все сведения</button></p><button data-close>Отмена</button>`);
  const out = (t, name) => { download(toGedcom(t), name); $('#dlg').close(); };
  $('#gSafe').onclick = () => out(publicCopy(tree), 'drevo-dlya-rodni.ged');
  $('#gAll').onclick = () => out(tree, 'moe-drevo.ged');
}

// Стирает всё: древо, документы, копию для отмены и отметки о копиях. Только после подтверждения.
function wipe() {
  show(`<h2>Очистить всё?</h2><p>Будет удалено всё приложение: проектов — ${projects.list.length}, с людьми, фото, документами и записями. Вернуть их можно только из сохранённых копий.</p>
    <p><button class="main li" id="wSave">Сначала сохранить копию открытого проекта</button></p>
    <label class="check"><input type="checkbox" id="wOk"> Да, удалить все данные</label>
    <div class="grid"><button class="danger" id="wGo" disabled>Удалить</button><button data-close>Отмена</button></div>`);
  $('#wSave').onclick = chooseCopy;
  $('#wOk').onchange = () => $('#wGo').disabled = !$('#wOk').checked;
  $('#wGo').onclick = () => {
    if (db) store().clear();
    projects = { list: [{ id: '', name: '' }], current: '' };
    tree = empty(); center = null; view = 'fan';
    files.clear();
    backup = freshBackup();
    $('#dlg').close(); render();
  };
}

// Меню: сохранение, загрузка, объединение, отмена.
function menu() {
  show(`<h2>Меню</h2>${unsaved() ? `<p class="warn">Несохранённых изменений: ${unsaved()}</p>` : ''}<p><button class="li" id="projects">📁 Проекты (${projects.list.length})</button><button class="li" id="notes">Записи</button><button class="li" id="book">Семейная книга и обложка</button><button class="li" id="alldocs">Документы</button><button class="li" id="ren">Название семьи</button><button class="li" id="exp">Сохранить копию в файл</button><button class="li" id="pub">Файл для родни (без сведений о живых)</button><button class="li" id="ged">Экспорт GEDCOM</button><button class="li" id="imp">Загрузить из файла (заменить)</button>
    <button class="li" id="mrg">Объединить с другим файлом</button><button class="li" id="undo">Отменить последнее объединение</button><button class="li danger" id="wipe">Очистить всё</button>
    ${tree.people[center] ? '<button class="li" id="me">Это я (для кнопки 🏠)</button>' : ''}</p>
    <p><small>Данные хранятся только в этом браузере. Регулярно сохраняйте копию.<br>
    Последняя копия: ${backup.savedAt ? new Date(backup.savedAt).toLocaleDateString('ru') : 'ещё не сохранялась'}.<br>
    <span id="guard"></span><br>
    <a href="privacy.html">Политика конфиденциальности</a></small></p><button data-close>Закрыть</button>`);
  protect().then(ok => {
    if ($('#guard')) $('#guard').textContent = ok
      ? 'Защита от автоудаления: включена.'
      : 'Защита от автоудаления: браузер пока не включил. Добавьте приложение на главный экран и храните копию.';
  });
  $('#ren').onclick = rename;
  $('#projects').onclick = projectList;
  $('#notes').onclick = () => { view = 'notes'; $('#dlg').close(); render(); };
  $('#book').onclick = () => { view = 'book'; $('#dlg').close(); render(); };
  $('#alldocs').onclick = () => { view = 'docs'; $('#dlg').close(); render(); };
  $('#exp').onclick = chooseCopy;
  $('#pub').onclick = share;
  $('#ged').onclick = exportGedcom;
  $('#wipe').onclick = wipe;
  $('#imp').onclick = () => { merging = false; $('#file').click(); };
  $('#mrg').onclick = () => { merging = true; $('#file').click(); };
  $('#undo').onclick = async () => {
    const old = await load(keyOf('backup'));
    if (!old) return say('Отменять нечего.');
    if (!await ask('Вернуть древо, каким оно было до объединения? Изменения после объединения пропадут.')) return;
    tree = old; center = tree.me; save(); $('#dlg').close(); render();
  };
  if ($('#me')) $('#me').onclick = () => { tree.me = center; save(); $('#dlg').close(); render(); };
}

// Читает открытый проект из хранилища.
async function loadProject() {
  tree = await load(keyOf('tree')) || empty();
  // у тех, кто пользовался приложением раньше, копии ещё не отмечены
  backup = await load(keyOf('backupInfo')) || { ...freshBackup(), dirty: Object.keys(tree.people).length > 0 };
  // документы из прошлой версии переносятся в общий список
  if (Object.values(tree.people).some(p => p.docs)) store().put(unpack(tree), keyOf('tree'));
}
const saveProjects = () => { if (db) store().put(projects, 'projects'); };

async function switchProject(id) {
  projects.current = id; saveProjects();
  await loadProject();
  center = null; view = 'fan'; zoom = 1; fanZoom = 1;
  $('#dlg').close(); render();
}

// Список проектов: открыть, создать, удалить.
function projectList() {
  show(`<h2>Проекты</h2><p><small>Отдельные семьи: у каждой свои люди, записи, документы и обложка. Переименовать — нажмите на название вверху экрана.</small></p>
    ${projects.list.map(p => `<div class="proj"><button class="li ${p.id === projects.current ? 'main' : ''}" data-open-project="${esc(p.id)}">${esc(p.id === projects.current ? tree.title || autoTitle() : p.name || 'Семейная летопись')}</button><button data-drop-project="${esc(p.id)}" aria-label="Удалить проект">🗑</button></div>`).join('')}
    <form id="np"><label>Новый проект<input name="name" maxlength="60" placeholder="Например: Род Берёзкиных"></label>
    <div class="grid"><button class="main">Создать</button><button type="button" data-close>Закрыть</button></div></form>`);
  $('#np').onsubmit = e => {
    e.preventDefault();
    const name = $('#np').elements.name.value.trim();
    if (!name) return say('Введите название проекта.');
    const id = newId();
    projects.list.push({ id, name });
    if (db) store().put({ ...empty(), title: name }, keyOf('tree', id));
    switchProject(id);
  };
  document.querySelectorAll('[data-open-project]').forEach(b => b.onclick = () => switchProject(b.dataset.openProject));
  document.querySelectorAll('[data-drop-project]').forEach(b => b.onclick = async () => {
    const id = b.dataset.dropProject, p = projects.list.find(x => x.id === id);
    const name = id === projects.current ? tree.title || autoTitle() : p.name || 'Семейная летопись';
    if (!await ask(`Удалить проект «${name}» со всеми людьми, документами и записями? Вернуть можно только из сохранённой копии.`, 'Удалить', true)) return;
    for (const k of ['tree', 'backup', 'backupInfo']) if (db) store().delete(keyOf(k, id));
    projects.list.splice(projects.list.indexOf(p), 1);
    if (!projects.list.length) projects.list.push({ id: '', name: '' });
    const next = id === projects.current ? projects.list[0].id : projects.current;
    projects.current = next; saveProjects();
    await loadProject();
    center = null;
    await cleanFiles();
    render(); projectList();
  });
}

let merging = false;
// Проверка совпадений перед объединением; прежнее древо уходит в backup.
function preview(other) {
  const matches = findMatches(tree, other);
  const line = p => `${esc(fullName(p))} ${esc(years(p))}`;
  show(`<form id="m"><h2>Объединение</h2><p>Отметьте, где это один и тот же человек. Неотмеченные добавятся отдельно.</p>
    ${matches.map((m, i) => `<label><input type="checkbox" name="m${i}" ${m.sure ? 'checked' : ''}> ${line(tree.people[m.a])}<br>= ${line(other.people[m.b])}${m.sure ? '' : ' <i>(проверьте)</i>'}</label>`).join('') || '<p>Совпадений не найдено.</p>'}
    <p>Людей в файле: ${Object.keys(other.people).length}. Найдено совпадений: ${matches.length}.</p>
    <div class="grid"><button class="main">Объединить</button><button type="button" data-close>Отмена</button></div></form>`);
  $('#m').onsubmit = e => {
    e.preventDefault();
    const pairs = matches.filter((m, i) => $('#m').elements['m' + i].checked);
    store().put(tree, keyOf('backup'));
    // тот же файл под другим номером не должен задвоиться
    for (const d of other.docs || []) {
      const same = (tree.docs || []).find(x => d.data && files.get(x.id) === d.data);
      if (same) d.id = same.id;
    }
    tree = unpack(mergeTrees(tree, other, pairs));
    save(); $('#dlg').close(); render();
  };
}

// Чтение файла древа с проверкой структуры.
$('#file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  try {
    const text = decodeText(await file.arrayBuffer());
    const ged = /^\uFEFF?\s*0 HEAD/.test(text);
    let t = ged ? fromGedcom(text, newId) : JSON.parse(text);
    if (isLocked(t) && !(t = await openLocked(t))) return;
    // в GEDCOM нет фото и документов: при замене свои документы сохранить не к кому
    if (ged && !Object.keys(t.people).length) throw 0;
    const ok = t && t.people && Array.isArray(t.parents) && Array.isArray(t.couples)
      && Object.entries(t.people).every(([k, p]) => p && p.id === k)
      && [...t.parents, ...t.couples].every(r => t.people[r[0]] && t.people[r[1]])
      && (t.docs === undefined || Array.isArray(t.docs) && t.docs.every(d => d && typeof d.id === 'string' && Array.isArray(d.people)
        && (!d.data || /^data:(image\/|application\/pdf)/.test(d.data))))
      && (t.notes === undefined || Array.isArray(t.notes) && t.notes.every(n => n && ['id', 'title', 'year', 'text'].every(k => typeof n[k] === 'string')))
      && (t.cover === undefined || t.cover && Array.isArray(t.cover.slots) && LAYOUTS[t.cover.layout]
        && t.cover.slots.every(s => !s || /^data:image\//.test(s.src) && ['z', 'sx', 'sy', 'dx', 'dy'].every(k => Number.isFinite(s[k]))));
    if (!ok) throw 0;
    migrateDocs(t);
    for (const d of t.docs || []) d.people = d.people.filter(i => t.people[i]);
    if (merging && Object.keys(tree.people).length) return preview(t);
    if ((Object.keys(tree.people).length || tree.notes?.length) && !await ask('Заменить открытый проект данными из файла?' + (ged ? ' В GEDCOM нет фото, документов, записей и обложки: нынешние будут удалены. Сначала сохраните копию.' : ' Чтобы сохранить оба, отмените и создайте новый проект в меню «Проекты».'), 'Заменить', true)) return;
    // в копии без документов их нет: оставляем свои у тех, кто есть в новом древе
    if (t.noDocs) t.docs = (tree.docs || []).map(d => ({ ...d, people: d.people.filter(i => t.people[i]) })).filter(d => d.people.length);
    tree = unpack(t); center = t.me; save(); if (!ged) copied(); cleanFiles(); $('#dlg').close(); render();
  } catch { say('Это не файл древа или он повреждён.'); }
};

document.addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) person(b.dataset.id); });
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { view = b.dataset.v; render(); });
$('#remindSave').onclick = chooseCopy;
$('#remindLater').onclick = () => { setBackup({ snooze: Date.now() + 3 * DAY }); reminder(); };
$('#home').onclick = () => { if (tree.people[tree.me]) center = tree.me; view = 'fan'; render(); };
$('#menuBtn').onclick = menu;
$('h1').onclick = rename;

(async () => {
  try {
    db = await openDB();
    projects = await load('projects') || projects;
    await loadFiles();
    await loadProject();
  }
  catch { say('Браузер не разрешает хранить данные. Не используйте режим инкогнито.'); }
  render();
  if (Object.keys(tree.people).length) { asked = true; protect(); }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
})();
