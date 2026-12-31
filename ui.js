// Общие элементы интерфейса: свои окна вместо системных (они показывают адрес сайта),
// выбор фото с камеры или из галереи, сжатие в WebP и увеличение двумя пальцами.

// Отдельный диалог поверх основного, чтобы не стирать открытую форму.
function popup(html) {
  const d = document.getElementById('ask');
  d.innerHTML = html;
  d.oncancel = null;
  if (!d.open) d.showModal();
  return d;
}

// Да/Нет. Возвращает Promise<boolean>.
const ask = (text, ok = 'Да', danger = false) => new Promise(done => {
  const d = popup(`<p class="note">${esc(text)}</p><div class="grid"><button class="${danger ? 'danger' : 'main'}" data-yes>${esc(ok)}</button><button data-no>Отмена</button></div>`);
  const finish = v => { d.close(); done(v); };
  d.querySelector('[data-yes]').onclick = () => finish(true);
  d.querySelector('[data-no]').onclick = () => finish(false);
  d.oncancel = () => done(false);
});

// Сообщение с одной кнопкой.
const say = text => new Promise(done => {
  const d = popup(`<p class="note">${esc(text)}</p><p><button class="main li" data-yes>Понятно</button></p>`);
  d.querySelector('[data-yes]').onclick = () => { d.close(); done(); };
  d.oncancel = () => done();
});

// WebP заметно меньше JPEG. Если браузер не умеет его создавать, остаётся JPEG.
function encode(canvas, quality = .8) {
  const url = canvas.toDataURL('image/webp', quality);
  return url.startsWith('data:image/webp') ? url : canvas.toDataURL('image/jpeg', quality);
}

// Уменьшает фото (по умолчанию до 1200 px по большей стороне).
async function shrink(file, max = 1200) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return encode(c);
}

// Две кнопки: из галереи (или файлов) и снимок камерой.
const photoInputs = (label, { multiple = false, accept = 'image/*' } = {}) => `<div class="photo-in">
  <label class="btn">🖼 ${label}<input type="file" data-photo accept="${accept}" ${multiple ? 'multiple' : ''} class="vh"></label>
  <label class="btn">📷 Камера<input type="file" data-photo accept="image/*" capture="environment" class="vh"></label></div>`;
// Вызывает handle со списком выбранных файлов из любой из двух кнопок.
function onPhotos(root, handle) {
  root.querySelectorAll('[data-photo]').forEach(input => input.onchange = async () => {
    const list = [...input.files];
    input.value = '';
    if (list.length) await handle(list);
  });
}

// Отдаёт файл пользователю. В приложении из F-Droid (window.Native) его сохраняет Android.
// Возвращает false, если пользователь отменил сохранение.
async function saveBlob(blob, name) {
  if (!window.Native) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return true;
  }
  Native.fileStart();
  for (let at = 0; at < blob.size; at += 393216) Native.fileChunk(toBase64(new Uint8Array(await blob.slice(at, at + 393216).arrayBuffer())));
  return new Promise(done => { window.fileSaved = done; Native.fileDone(name, blob.type); });
}

// Кнопка «Назад» в приложении: закрывает верхнее окно. false — закрывать нечего.
function closeTop() {
  const d = document.querySelector('#ask[open]') || document.querySelector('#dlg[open]');
  if (!d) return false;
  if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) d.close();
  return true;
}

// Щипок увеличивает только содержимое блока box, а не всю страницу.
// target() — увеличиваемый элемент внутри box, done(ширина) — запомнить масштаб.
function pinch(box, target, min, max, done) {
  let start = null;
  const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const middle = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  box.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return;
    const r = target().getBoundingClientRect(), m = middle(e.touches);
    start = { gap: gap(e.touches), width: r.width, u: (m.x - r.left) / r.width, v: (m.y - r.top) / r.height };
  }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!start || e.touches.length !== 2) return;
    e.preventDefault();
    const el = target(), m = middle(e.touches);
    const width = Math.max(min(), Math.min(max(), start.width * gap(e.touches) / start.gap));
    el.style.width = width + 'px';
    // точка между пальцами остаётся на месте
    const r = el.getBoundingClientRect();
    box.scrollLeft += r.left + start.u * r.width - m.x;
    box.scrollTop += r.top + start.v * r.height - m.y;
    done?.(width);
  }, { passive: false });
  box.addEventListener('touchend', e => { if (e.touches.length < 2) start = null; });
}
