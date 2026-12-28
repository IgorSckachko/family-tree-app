// Обложка книги: название и подписи, от одной до четырёх картинок (коллаж),
// каждую можно сдвинуть, увеличить (обрезать) и растянуть.
// tree.cover = {title, subtitle, author, years, layout, color, slots: [{src, z, sx, sy, dx, dy} | null]}

// Раскладки: прямоугольники в долях листа [x, y, ширина, высота].
const LAYOUTS = {
  one: ['Одна картинка', [[0, 0, 1, 1]]],
  rows: ['Две: сверху и снизу', [[0, 0, 1, .5], [0, .5, 1, .5]]],
  cols: ['Две: рядом', [[0, 0, .5, 1], [.5, 0, .5, 1]]],
  three: ['Три', [[0, 0, 1, .6], [0, .6, .5, .4], [.5, .6, .5, .4]]],
  four: ['Четыре', [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]]]
};
const COLORS_COVER = { '#3f6b52': 'Зелёный', '#2f3e56': 'Синий', '#6b2f2f': 'Бордовый', '#5b4a32': 'Коричневый', '#222222': 'Чёрный' };

const emptyCover = () => ({ title: '', subtitle: '', author: '', years: '', layout: 'one', color: '#3f6b52', slots: [] });

const coverImages = new Map(); // src → загруженная картинка
const loadImage = src => new Promise((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img); img.onerror = no;
  img.src = src;
});
async function coverImage(src) {
  if (!coverImages.has(src)) coverImages.set(src, await loadImage(src));
  return coverImages.get(src);
}

// Разбивает текст на строки по ширине; слишком длинное слово режется по буквам.
function breakLines(ctx, text, width) {
  const out = [];
  for (const part of String(text).split('\n')) {
    let line = '';
    for (let word of part.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (ctx.measureText(next).width <= width) { line = next; continue; }
      if (line) out.push(line);
      while (ctx.measureText(word).width > width && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n--;
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

// Рисует обложку на холсте. selected — номер выделенной ячейки (только в редакторе).
async function drawCover(canvas, cover, selected = -1) {
  const W = canvas.width, H = canvas.height, c = cover || emptyCover();
  const cells = (LAYOUTS[c.layout] || LAYOUTS.one)[1];
  const imgs = await Promise.all(cells.map((_, i) => c.slots[i] ? coverImage(c.slots[i].src).catch(() => null) : null));
  const x = canvas.getContext('2d');
  x.fillStyle = c.color || '#3f6b52';
  x.fillRect(0, 0, W, H);
  cells.forEach(([rx, ry, rw, rh], i) => {
    const s = c.slots[i], img = imgs[i], cx = rx * W, cy = ry * H, cw = rw * W, ch = rh * H;
    x.save();
    x.beginPath(); x.rect(cx, cy, cw, ch); x.clip();
    if (img) {
      const base = Math.max(cw / img.width, ch / img.height);
      const w = img.width * base * s.z * s.sx, h = img.height * base * s.z * s.sy;
      x.drawImage(img, cx + (cw - w) / 2 + s.dx * cw, cy + (ch - h) / 2 + s.dy * ch, w, h);
    } else if (selected >= 0) {
      x.fillStyle = '#ffffff22'; x.fillRect(cx + 4, cy + 4, cw - 8, ch - 8);
    }
    x.restore();
    if (cells.length > 1) { x.strokeStyle = '#fff'; x.lineWidth = W * .006; x.strokeRect(cx, cy, cw, ch); }
  });

  // подписи на полупрозрачных плашках, чтобы читались на любой картинке
  const block = (lines, at) => {
    let height = 0;
    const set = lines.filter(l => l[0]).map(([text, size, style]) => {
      const px = size * W;
      x.font = `${style} ${px}px Georgia, serif`;
      const rows = breakLines(x, text, W * .86);
      height += rows.length * px * 1.25;
      return { rows, px, style };
    });
    if (!set.length) return;
    const pad = W * .035;
    let y = at === 'top' ? H * .07 : H - H * .06 - height;
    if (imgs.some(Boolean)) { x.fillStyle = '#0007'; x.fillRect(0, y - pad, W, height + pad * 2); }
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const { rows, px, style } of set) {
      x.font = `${style} ${px}px Georgia, serif`;
      for (const row of rows) { x.fillText(row, W / 2, y + px * .625); y += px * 1.25; }
    }
  };
  block([[c.title || tree.title || autoTitle(), .085, 'bold'], [c.subtitle, .048, 'italic']], 'top');
  block([[c.author, .05, ''], [c.years, .042, '']], 'bottom');
  if (selected >= 0) {
    const [rx, ry, rw, rh] = cells[selected];
    x.strokeStyle = '#ffd54a'; x.lineWidth = W * .012; x.strokeRect(rx * W + 4, ry * H + 4, rw * W - 8, rh * H - 8);
  }
}

// Окно редактора обложки. Изменения копятся в черновике до «Сохранить».
function coverForm() {
  const c = structuredClone(tree.cover || emptyCover());
  let at = 0, queued = false;
  const inp = (k, t, hint) => `<label>${t}<input name="${k}" maxlength="150" value="${esc(c[k])}" placeholder="${esc(hint)}"></label>`;
  const slider = (k, t, min, max) => `<label>${t}<input type="range" data-k="${k}" min="${min}" max="${max}" step="0.01"></label>`;
  show(`<form id="c"><h2>Обложка книги</h2>
    <canvas id="cover_" width="600" height="848"></canvas>
    <p><small>Нажмите на часть обложки, чтобы выбрать её. Картинку можно двигать пальцем, двумя пальцами — увеличивать: всё, что вышло за рамку, обрезается.</small></p>
    <label>Коллаж<select name="layout">${Object.entries(LAYOUTS).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
    ${photoInputs('Выбрать картинку', { multiple: true })}
    <div id="tools">${slider('z', 'Увеличить / уменьшить', .2, 4)}${slider('sx', 'Растянуть по ширине', .4, 2.5)}${slider('sy', 'Растянуть по высоте', .4, 2.5)}
      <div class="grid"><button type="button" id="cFit">Целиком</button><button type="button" id="cFill">Заполнить рамку</button></div>
      <p><button type="button" class="li" id="cDrop">Убрать картинку</button></p></div>
    ${inp('title', 'Название', tree.title || autoTitle())}${inp('subtitle', 'Подзаголовок', 'История нашей семьи')}
    ${inp('author', 'Автор', 'Имя и фамилия составителя')}${inp('years', 'Годы описываемых событий', '1890–2026')}
    <label>Цвет фона<select name="color">${Object.entries(COLORS_COVER).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
    <div class="grid"><button class="main">Сохранить</button><button type="button" data-close>Отмена</button></div></form>`);
  const form = $('#c'), el = form.elements, canvas = $('#cover_');
  el.layout.value = c.layout; el.color.value = c.color;
  const cells = () => LAYOUTS[c.layout][1];
  const draw = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(async () => { queued = false; if (canvas.isConnected) await drawCover(canvas, c, at); });
  };
  const sync = () => {
    const s = c.slots[at];
    $('#tools').hidden = !s;
    if (s) form.querySelectorAll('[data-k]').forEach(r => r.value = s[r.dataset.k]);
    draw();
  };
  for (const k of ['title', 'subtitle', 'author', 'years', 'color']) el[k].oninput = () => { c[k] = el[k].value; draw(); };
  el.layout.onchange = () => { c.layout = el.layout.value; at = Math.min(at, cells().length - 1); sync(); };
  form.querySelectorAll('[data-k]').forEach(r => r.oninput = () => { c.slots[at][r.dataset.k] = +r.value; draw(); });
  onPhotos(form, async list => {
    let i = at;
    for (const file of list.slice(0, cells().length)) {
      try { c.slots[i] = { src: await shrink(file, 1600), z: 1, sx: 1, sy: 1, dx: 0, dy: 0 }; }
      catch { await say('Не получилось открыть ' + file.name + '. Выберите JPG, PNG или WebP.'); continue; }
      at = i; i = (i + 1) % cells().length;
    }
    sync();
  });
  $('#cFill').onclick = () => { Object.assign(c.slots[at], { z: 1, sx: 1, sy: 1, dx: 0, dy: 0 }); sync(); };
  $('#cFit').onclick = async () => {
    const img = await coverImage(c.slots[at].src), [, , rw, rh] = cells()[at];
    const cw = rw * canvas.width, ch = rh * canvas.height;
    const fill = Math.max(cw / img.width, ch / img.height), fit = Math.min(cw / img.width, ch / img.height);
    Object.assign(c.slots[at], { z: fit / fill, sx: 1, sy: 1, dx: 0, dy: 0 }); sync();
  };
  $('#cDrop').onclick = () => { c.slots[at] = null; sync(); };

  // касания: выбор ячейки, перетаскивание одним пальцем, масштаб двумя
  const fingers = new Map();
  let gap = 0;
  const point = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    const p = point(e);
    if (!fingers.size) {
      const hit = cells().findIndex(([x, y, w, h]) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h);
      if (hit >= 0 && hit !== at) { at = hit; sync(); }
    }
    fingers.set(e.pointerId, p); gap = 0;
  };
  canvas.onpointermove = e => {
    const old = fingers.get(e.pointerId), s = c.slots[at];
    if (!old) return;
    const p = point(e);
    fingers.set(e.pointerId, p);
    if (!s) return;
    if (fingers.size === 1) {
      const [, , w, h] = cells()[at];
      s.dx += (p.x - old.x) / w; s.dy += (p.y - old.y) / h;
      draw();
    } else {
      const [a, b] = [...fingers.values()], d = Math.hypot((a.x - b.x) * canvas.width, (a.y - b.y) * canvas.height);
      if (gap) { s.z = Math.max(.2, Math.min(4, s.z * d / gap)); form.querySelector('[data-k="z"]').value = s.z; draw(); }
      gap = d;
    }
  };
  canvas.onpointerup = canvas.onpointercancel = e => { fingers.delete(e.pointerId); gap = 0; };

  form.onsubmit = e => {
    e.preventDefault();
    for (const k of ['title', 'subtitle', 'author', 'years']) c[k] = c[k].trim();
    c.slots = c.slots.slice(0, cells().length);
    for (let i = 0; i < c.slots.length; i++) c.slots[i] ||= null;
    tree.cover = c;
    save(); $('#dlg').close(); view = 'book'; render();
  };
  sync();
}
