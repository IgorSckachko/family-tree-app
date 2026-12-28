// Экспорт книги в файлы прямо на устройстве, без сторонних библиотек.
// PDF: каждая страница рисуется картинкой точного размера (кириллица и макет
// одинаковы везде, но текст в таком PDF нельзя выделить). EPUB: обычный текст.

const fileName = ext => (bookTitle().replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'kniga') + '.' + ext;
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

async function exportBook(make) {
  const d = popup('<p>Готовлю книгу…</p><p id="progress" class="lbl"></p>');
  d.oncancel = e => e.preventDefault();
  try {
    const [blob, ext] = await make(text => { const p = document.getElementById('progress'); if (p) p.textContent = text; });
    saveBlob(blob, fileName(ext));
    d.close();
  } catch (e) {
    console.error(e);
    await say('Не получилось собрать книгу. Попробуйте меньший размер или закройте другие приложения.');
  }
}

const jpeg = (canvas, quality = .85) => new Promise((ok, no) =>
  canvas.toBlob(async b => b ? ok(new Uint8Array(await b.arrayBuffer())) : no(new Error('canvas')), 'image/jpeg', quality));
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/* ---------- PDF ---------- */

// pages: [{w, h, data}] — размеры картинки в точках, страница mmW × mmH.
function makePdf(pages, mmW, mmH, title) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let length = 0;
  const put = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; };
  const obj = (n, body, stream) => {
    offsets[n] = length;
    put(`${n} 0 obj\n${body}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  const pt = mm => (mm * 72 / 25.4).toFixed(2), W = pt(mmW), H = pt(mmH);
  const hex = s => 'FEFF' + [...s].flatMap(c => Array.from({ length: c.length }, (_, i) => c.charCodeAt(i).toString(16).padStart(4, '0'))).join('');
  put('%PDF-1.4\n'); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}] >>`);
  obj(3, `<< /Title <${hex(title)}> >>`);
  pages.forEach((p, i) => {
    const n = 4 + i * 3, draw = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>`, draw);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.data.length} >>`, p.data);
  });
  const xref = length, count = 4 + pages.length * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let n = 1; n < count; n++) put(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

async function exportPdf(progress) {
  const [, mmW, mmH] = PAGES[pageSize];
  const dpi = 170, px = mm => Math.round(mm * dpi / 25.4);
  const W = px(mmW), H = px(mmH), margin = px(mmW < 120 ? 9 : 16);
  const base = (mmW < 120 ? 9 : 11) * dpi / 72, width = W - margin * 2, bottom = H - margin - base * 1.6;
  const pages = [];
  const canvas = newCanvas(W, H), x = canvas.getContext('2d');
  let y = margin, used = false;
  const blocks = bookBlocks();

  const cover = newCanvas(W, H);
  await drawCover(cover, tree.cover);
  pages.push({ w: W, h: H, data: await jpeg(cover, .9) });

  const clear = () => { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.textBaseline = 'top'; y = margin; used = false; };
  const flush = async () => {
    if (!used) return;
    x.fillStyle = '#777'; x.font = `${base * .8}px Georgia, serif`; x.textAlign = 'center';
    x.fillText(String(pages.length + 1), W / 2, H - margin);
    x.textAlign = 'left';
    pages.push({ w: W, h: H, data: await jpeg(canvas) });
    progress('Страниц: ' + pages.length);
    clear();
  };
  const room = async height => { if (used && y + height > bottom) await flush(); };
  clear();

  // титульный лист
  const c = tree.cover || emptyCover();
  y = H * .28;
  for (const [str, k, style] of [[bookTitle(), 2.2, 'bold'], [c.subtitle, 1.3, 'italic'], [c.author, 1.2, ''], [c.years, 1.1, ''],
    [(blocks[0]?.cls === 'rel' ? blocks.shift().runs[0][0] : ''), .85, 'italic']]) {
    if (!str) continue;
    const size = base * k;
    x.font = `${style} ${size}px Georgia, serif`;
    x.fillStyle = '#222'; x.textAlign = 'center';
    for (const row of breakLines(x, str, width)) { x.fillText(row, W / 2, y); y += size * 1.35; }
    y += base * 1.5;
  }
  x.textAlign = 'left'; used = true;
  await flush();

  const STYLE = { h1: [1.8, 'bold', '#2f5240'], h2: [1.3, 'bold', '#222'], p: [1, '', '#222'], rel: [.85, 'italic', '#666'], cap: [.9, 'bold', '#222'] };
  const text = async (str, kind, gap) => {
    const [k, style, color] = STYLE[kind] || STYLE.p, size = base * k, line = size * 1.35;
    const font = `${style} ${size}px Georgia, serif`;
    x.font = font;
    for (const row of breakLines(x, str, width)) {
      await room(line);
      x.font = font; x.fillStyle = color; x.textAlign = 'left';
      x.fillText(row, margin, y);
      y += line; used = true;
    }
    y += gap ?? base * .4;
  };

  for (const b of blocks) {
    if (b.t === 'h1') {
      await flush();
      await text(b.text, 'h1', base);
      x.fillStyle = '#3f6b52'; x.fillRect(margin, y - base * .6, width, Math.max(2, base * .1));
    } else if (b.t === 'h2') {
      y += used ? base * .8 : 0;
      await room(base * 8); // заголовок не остаётся один внизу страницы
      await text(b.text, 'h2');
    } else if (b.t === 'img') {
      const img = await loadImage(b.src).catch(() => null);
      if (!img) continue;
      const maxW = b.size === 'face' ? width * .34 : width, maxH = (bottom - margin) * (b.size === 'face' ? .3 : .7);
      const k = Math.min(maxW / img.width, maxH / img.height, b.size === 'face' ? Infinity : 1.5);
      const w = img.width * k, h = img.height * k;
      await room(h + base);
      x.drawImage(img, margin, y, w, h);
      y += h + base * .5; used = true;
    } else await text(b.runs.map(r => r[0]).join(''), b.cls || 'p');
  }
  await flush();
  return [makePdf(pages, mmW, mmH, bookTitle()), 'pdf'];
}

/* ---------- EPUB ---------- */

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = data => { let c = ~0; for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (~c) >>> 0; };

// ZIP без сжатия: [[имя, строка или байты]].
function makeZip(entries, type) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const bytes = (...fields) => {
    const out = [];
    for (const [value, size] of fields) for (let i = 0; i < size; i++) out.push((value >>> (8 * i)) & 255);
    return new Uint8Array(out);
  };
  for (const [name, content] of entries) {
    const n = enc.encode(name), d = typeof content === 'string' ? enc.encode(content) : content, crc = crc32(d);
    const common = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
    const local = bytes([0x04034b50, 4], ...common);
    parts.push(local, n, d);
    central.push(bytes([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), n);
    offset += local.length + n.length + d.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  return new Blob([...parts, ...central, bytes([0x06054b50, 4], [0, 4], [entries.length, 2], [entries.length, 2], [size, 4], [offset, 4], [0, 2])], { type });
}

// Текст для XML: без управляющих символов и с заменой <>&"'.
const xml = s => esc(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
const xhtml = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ru" lang="ru">
<head><meta charset="utf-8"/><title>${xml(title)}</title><link rel="stylesheet" href="style.css"/></head>
<body>${body}</body></html>`;

// Многие читалки не показывают WebP, поэтому в EPUB картинки кладутся в JPEG.
async function asJpeg(src) {
  const img = await loadImage(src), c = newCanvas(img.width, img.height), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0);
  return jpeg(c);
}

async function exportEpub(progress) {
  const title = bookTitle(), blocks = bookBlocks(), images = [];
  const cover = newCanvas(1200, 1700);
  await drawCover(cover, tree.cover);
  images.push(['cover.jpg', await jpeg(cover, .9)]);

  // главы: вступление и каждый заголовок первого уровня
  const chapters = [{ title, blocks: [] }];
  for (const b of blocks) {
    if (b.t === 'h1') chapters.push({ title: b.text, blocks: [b] });
    else chapters.at(-1).blocks.push(b);
  }
  if (!chapters[0].blocks.length) chapters.shift();
  const where = new Map(); // id человека → файл и якорь его статьи
  chapters.forEach((ch, i) => ch.blocks.forEach(b => { if (b.id) where.set(b.id, `c${i}.xhtml#${b.id.replace(/[^\w-]/g, '_')}`); }));

  const files_ = [];
  for (const [i, ch] of chapters.entries()) {
    let body = '';
    for (const b of ch.blocks) {
      if (b.t === 'h1') body += `<h1>${xml(b.text)}</h1>`;
      else if (b.t === 'h2') body += `<h2${b.id ? ` id="${xml(b.id.replace(/[^\w-]/g, '_'))}"` : ''}>${xml(b.text)}</h2>`;
      else if (b.t === 'img') {
        const name = `p${images.length}.jpg`;
        try { images.push([name, await asJpeg(b.src)]); body += `<div><img class="${b.size}" src="${name}" alt=""/></div>`; }
        catch { /* повреждённую картинку пропускаем */ }
        progress('Картинок: ' + images.length);
      } else body += `<p class="${b.cls || ''}">${b.runs.map(([s, id]) => where.has(id) ? `<a href="${xml(where.get(id))}">${xml(s)}</a>` : xml(s)).join('').replace(/\n/g, '<br/>')}</p>`;
    }
    files_.push([`c${i}.xhtml`, ch.title, xhtml(ch.title, body)]);
  }
  files_.unshift(['cover.xhtml', 'Обложка', xhtml(title, '<div class="cover"><img src="cover.jpg" alt="Обложка"/></div>')]);

  const uid = 'urn:uuid:' + (crypto.randomUUID?.() || '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12));
  const author = tree.cover?.author;
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ru">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${uid}</dc:identifier><dc:title>${xml(title)}</dc:title><dc:language>ru</dc:language>${author ? `<dc:creator>${xml(author)}</dc:creator>` : ''}<meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta><meta name="cover" content="i0"/></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>
${files_.map(([n], i) => `<item id="h${i}" href="${n}" media-type="application/xhtml+xml"/>`).join('')}
${images.map(([n], i) => `<item id="i${i}" href="${n}" media-type="image/jpeg"${i ? '' : ' properties="cover-image"'}/>`).join('')}</manifest>
<spine toc="ncx">${files_.map((_, i) => `<itemref idref="h${i}"/>`).join('')}</spine></package>`;
  const nav = xhtml('Содержание', `<nav epub:type="toc"><h1>Содержание</h1><ol>${files_.map(([n, t]) => `<li><a href="${n}">${xml(t)}</a></li>`).join('')}</ol></nav>`);
  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/></head><docTitle><text>${xml(title)}</text></docTitle>
<navMap>${files_.map(([n, t], i) => `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${xml(t)}</text></navLabel><content src="${n}"/></navPoint>`).join('')}</navMap></ncx>`;
  const css = 'body{font-family:serif;line-height:1.4}h1,h2{font-weight:bold}p{margin:.4em 0}.rel{color:#666;font-style:italic;font-size:.9em}.cap{font-weight:bold}img{max-width:100%}.face{max-width:40%}.cover{text-align:center}.cover img{max-height:100%}';

  return [makeZip([['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ['OEBPS/content.opf', opf], ['OEBPS/nav.xhtml', nav], ['OEBPS/toc.ncx', ncx], ['OEBPS/style.css', css],
    ...files_.map(([n, , c]) => ['OEBPS/' + n, c]), ...images.map(([n, d]) => ['OEBPS/' + n, d])], 'application/epub+zip'), 'epub'];
}
