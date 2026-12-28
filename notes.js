// Записи: заголовок, год, текст. В тексте выделенные слова можно связать с человеком.
// Хранятся в tree.notes = [{id, title, year, text, private}], ссылка в тексте: [[слова|id человека]].

const NOTE_LINK = /\[\[([^\]|]*)\|([^\]|]+)\]\]/g;

// Текст записи по частям: [[строка, id человека или undefined]].
function noteRuns(text) {
  const runs = [];
  let at = 0;
  for (const m of String(text || '').matchAll(NOTE_LINK)) {
    if (m.index > at) runs.push([text.slice(at, m.index)]);
    runs.push([m[1], m[2]]);
    at = m.index + m[0].length;
  }
  if (at < String(text || '').length) runs.push([text.slice(at)]);
  return runs;
}
const noteLinks = note => noteRuns(note.text).map(r => r[1]).filter(Boolean);
const sortedNotes = list => [...list].sort((a, b) => (yr(a.year) || 9999) - (yr(b.year) || 9999));

// Список записей.
function notes(v) {
  const all = tree.notes || [];
  v.innerHTML = `<h2>Записи</h2><p><button class="main li" id="addNote">+ Новая запись</button></p>
    ${all.length ? '<input type="search" id="search" placeholder="Поиск по записям"><div id="found"></div>'
      : '<p class="lbl">Воспоминания, семейные истории, события. Все записи попадают в семейную книгу.</p>'}`;
  $('#addNote').onclick = () => noteForm();
  if (!all.length) return;
  const draw = () => {
    const words = norm($('#search').value).split(/\s+/);
    $('#found').innerHTML = sortedNotes(all)
      .filter(n => words.every(w => norm(`${n.year} ${n.title} ${noteRuns(n.text).map(r => r[0]).join('')}`).includes(w)))
      .map(n => `<article class="info noteview"><h3>${n.year ? esc(n.year) + '. ' : ''}${esc(n.title)}</h3>
        <p class="note">${noteRuns(n.text).map(([s, id]) => tree.people[id] ? `<a data-id="${esc(id)}">${esc(s)}</a>` : esc(s)).join('')}</p>
        ${n.private ? '<p><small>Только для себя: не попадает в книгу и файл для родни.</small></p>' : ''}
        <div class="grid"><button data-note="${esc(n.id)}">Изменить</button><button data-unnote="${esc(n.id)}">Удалить</button></div></article>`).join('') || '<p class="lbl">Ничего не нашлось.</p>';
    v.querySelectorAll('[data-note]').forEach(b => b.onclick = () => noteForm(b.dataset.note));
    v.querySelectorAll('[data-unnote]').forEach(b => b.onclick = async () => {
      const n = tree.notes.find(x => x.id === b.dataset.unnote);
      if (!await ask(`Удалить запись «${n.title}»?`, 'Удалить', true)) return;
      tree.notes.splice(tree.notes.indexOf(n), 1);
      save(); render();
    });
  };
  $('#search').oninput = draw; draw();
}

const linkHTML = (text, id) => `<a data-p="${esc(id)}">${esc(text)}</a>`;

// Содержимое редактора обратно в строку с [[...]].
function editorText(node) {
  let out = '';
  for (const n of node.childNodes) {
    if (n.nodeType === 3) out += n.nodeValue;
    else if (n.nodeName === 'BR') out += '\n';
    else if (n.nodeName === 'A' && n.dataset.p) {
      const s = n.textContent.replace(/[[\]|]/g, '');
      out += s ? `[[${s}|${n.dataset.p}]]` : '';
    } else {
      if (/^(DIV|P)$/.test(n.nodeName) && out && !out.endsWith('\n')) out += '\n';
      out += editorText(n);
    }
  }
  return out;
}

function noteForm(id) {
  const old = tree.notes?.find(n => n.id === id);
  show(`<form id="n"><h2>${old ? 'Изменить запись' : 'Новая запись'}</h2>
    <label>Заголовок<input name="title" maxlength="120" value="${esc(old?.title)}"></label>
    <label>Год<input name="year" value="${esc(old?.year)}" placeholder="1945 или 1941–1945"></label>
    <label>Текст</label>
    <p><button type="button" id="toPerson">🔗 Ссылка на человека</button><br><small>Выделите слова в тексте и нажмите кнопку.</small></p>
    <div id="text_" contenteditable="true" role="textbox" aria-multiline="true">${noteRuns(old?.text).map(([s, p]) => tree.people[p] ? linkHTML(s, p) : esc(s)).join('')}</div>
    <label class="check"><input type="checkbox" name="private" ${old?.private ? 'checked' : ''}> Только для себя: не печатать в книге и не передавать родне</label>
    <div class="grid"><button class="main">Сохранить</button><button type="button" data-close>Отмена</button></div></form>`);
  const box = $('#text_'), el = $('#n').elements;
  let range = null; // последнее выделение: на телефоне оно пропадает при нажатии кнопки
  document.onselectionchange = () => {
    const s = getSelection();
    if (box.isConnected && s.rangeCount && box.contains(s.anchorNode) && box.contains(s.focusNode)) range = s.getRangeAt(0).cloneRange();
  };
  // вставляем только простой текст
  box.onpaste = e => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); };
  box.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); } };
  $('#toPerson').onpointerdown = e => e.preventDefault();
  $('#toPerson').onclick = () => pickLink(box, range);
  $('#n').onsubmit = e => {
    e.preventDefault();
    const text = editorText(box).replace(/\u00a0/g, ' ').trim(), title = el.title.value.trim();
    if (!title && !text) return say('Напишите заголовок или текст.');
    const n = old || { id: newId() };
    Object.assign(n, { title: title || 'Без названия', year: el.year.value.trim(), text, private: el.private.checked });
    if (!old) (tree.notes ||= []).push(n);
    save(); $('#dlg').close(); view = 'notes'; render();
  };
}

// Выбор человека для ссылки. Без выделения вставляется его имя.
function pickLink(box, range) {
  const people = Object.values(tree.people).filter(p => p.first || p.last).sort((a, b) => fullName(a).localeCompare(fullName(b), 'ru'));
  if (!people.length) return say('Сначала добавьте людей в древо.');
  const at = range && box.contains(range.startContainer) ? range : null;
  const inside = at && (at.commonAncestorContainer.nodeType === 3 ? at.commonAncestorContainer.parentElement : at.commonAncestorContainer).closest('a[data-p]');
  const picked = at ? at.toString() : '';
  const d = popup(`<h2>Кто это?</h2>${picked ? `<p>Выделено: «${esc(picked)}»</p>` : '<p><small>Ничего не выделено: будет вставлено имя.</small></p>'}
    <input type="search" id="lq" placeholder="Поиск по ФИО" autocomplete="off"><div id="ll"></div>
    <div class="grid">${inside ? '<button id="lrm">Убрать ссылку</button>' : ''}<button id="lx">Отмена</button></div>`);
  const draw = () => {
    const words = norm($('#lq').value).split(/\s+/);
    $('#ll').innerHTML = people.filter(p => words.every(w => norm(fullName(p)).includes(w)))
      .map(p => `<button type="button" class="li" data-to="${esc(p.id)}">${esc(fullName(p))} <small>${esc(years(p))}</small></button>`).join('') || '<p>Никого не нашлось.</p>';
    $('#ll').querySelectorAll('[data-to]').forEach(b => b.onclick = () => {
      const p = tree.people[b.dataset.to];
      if (inside) inside.dataset.p = p.id;
      else {
        const a = document.createElement('a');
        a.dataset.p = p.id;
        a.textContent = (picked.trim() || [p.first, p.last].filter(Boolean).join(' ')).replace(/\s*\n\s*/g, ' ');
        if (at) {
          // пробелы по краям выделения остаются обычным текстом
          const lead = picked.trim() ? picked.match(/^\s*/)[0] : '', tail = picked.trim() ? picked.match(/\s*$/)[0] : '';
          at.deleteContents();
          const part = document.createDocumentFragment();
          part.append(lead, a, tail);
          at.insertNode(part);
        } else box.append(' ', a, ' ');
      }
      d.close();
    });
  };
  $('#lq').oninput = draw; draw();
  $('#lx').onclick = () => d.close();
  if (inside) $('#lrm').onclick = () => { inside.replaceWith(inside.textContent); d.close(); };
}
