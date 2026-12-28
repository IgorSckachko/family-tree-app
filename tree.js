// Вкладка «Всё дерево». Ряды — поколения, супруги рядом, линии от родителей к детям.
// Расположение: обход от центра задаёт порядок, затем блоки несколько раз
// подтягиваются под родителей и над детьми без наложений.

// Размеры карточки и промежутки, в единицах SVG.
const W = 136, H = 92, GAP = 14, PAIR = 8, ROW = 154;
let zoom = 1;

// Разбивает длинную подпись родства по словам на строки (не больше трёх).
function wrap(s, max = 18) {
  const out = [];
  for (const word of s.split(' ')) {
    if (out.length && (out.at(-1) + ' ' + word).length <= max) out[out.length - 1] += ' ' + word;
    else out.push(word);
  }
  return out.length > 3 ? [...out.slice(0, 2), out.slice(2).join(' ')] : out;
}

// Координаты каждого человека: Map id → {x, y}.
function layout() {
  const gen = generations();
  for (const id of Object.keys(tree.people)) if (!gen.has(id)) gen.set(id, 0); // пока ни с кем не связаны

  // начальный порядок: обход от центра, отцовская сторона раньше материнской
  const seq = [], seen = new Set();
  (function walk(id) {
    if (seen.has(id)) return;
    seen.add(id);
    const par = [...parentsOf(tree, id)].sort((a, b) => (tree.people[a].sex === 'f') - (tree.people[b].sex === 'f'));
    par.forEach(walk);
    seq.push(id);
    siblingsOf(tree, id).forEach(walk);
    spousesOf(tree, id).forEach(walk);
    childrenOf(tree, id).forEach(walk);
  })(center);
  Object.keys(tree.people).forEach(id => { if (!seen.has(id)) seq.push(id); });

  // супруги одного поколения образуют общий блок
  const unitOf = new Map(), rows = new Map();
  for (const id of seq) {
    if (unitOf.has(id)) continue;
    const ids = [], q = [id];
    unitOf.set(id, null);
    while (q.length) {
      const x = q.shift();
      ids.push(x);
      for (const s of spousesOf(tree, x)) if (!unitOf.has(s) && gen.get(s) === gen.get(x)) { unitOf.set(s, null); q.push(s); }
    }
    // в паре муж слева; у кого несколько браков — в середине
    if (ids.length === 2) ids.sort((a, b) => (tree.people[a].sex === 'f') - (tree.people[b].sex === 'f'));
    else if (ids.length > 2) { const hub = ids.shift(); ids.splice(Math.floor(ids.length / 2), 0, hub); }
    const unit = { ids, gen: gen.get(id), w: ids.length * W + (ids.length - 1) * PAIR, x: 0 };
    ids.forEach(i => unitOf.set(i, unit));
    if (!rows.has(unit.gen)) rows.set(unit.gen, []);
    rows.get(unit.gen).push(unit);
  }
  const levels = [...rows.keys()].sort((a, b) => b - a);
  const offset = id => unitOf.get(id).ids.indexOf(id) * (W + PAIR) + W / 2;
  const cx = id => unitOf.get(id).x + offset(id);
  const pack = row => row.reduce((x, u) => (u.x = x, x + u.w + GAP), 0);
  levels.forEach(l => pack(rows.get(l)));

  // ставим блок под (над) родными, сохраняя порядок и не допуская наложений
  const wish = (u, rel) => {
    const d = u.ids.flatMap(id => rel(tree, id).map(o => cx(o) - offset(id)));
    return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
  };
  function place(row, rel, reorder) {
    const want = new Map(row.map(u => [u, wish(u, rel)]));
    if (reorder) row.sort((a, b) => (want.get(a) ?? a.x) - (want.get(b) ?? b.x));
    // соседи, мешающие друг другу, объединяются и центрируются вместе
    const blocks = [];
    for (const u of row) {
      let b = { units: [u], w: u.w, sum: want.get(u) ?? u.x, n: 1 };
      b.x = b.sum;
      while (blocks.length && blocks.at(-1).x + blocks.at(-1).w + GAP > b.x) {
        const p = blocks.pop(), shift = p.w + GAP;
        b = { units: [...p.units, ...b.units], w: shift + b.w, sum: p.sum + b.sum - b.n * shift, n: p.n + b.n };
        b.x = b.sum / b.n;
      }
      blocks.push(b);
    }
    blocks.forEach(b => b.units.reduce((x, u) => (u.x = x, x + u.w + GAP), b.x));
  }
  for (let pass = 0; pass < 6; pass++) {
    const last = pass >= 4;
    levels.slice(1).forEach(l => place(rows.get(l), parentsOf, !last));
    [...levels].reverse().slice(1).forEach(l => place(rows.get(l), childrenOf, !last));
  }
  levels.slice(1).forEach(l => place(rows.get(l), parentsOf, false));

  const min = Math.min(...[...rows.values()].flat().map(u => u.x));
  const pos = new Map();
  levels.forEach((l, i) => rows.get(l).forEach(u => u.ids.forEach(id => pos.set(id, { x: cx(id) - min + 10, y: i * ROW + 10 }))));
  return pos;
}

// Рисует линии и карточки, центрирует прокрутку на центральном человеке.
function fullTree(v) {
  const pos = layout(), all = [...pos.values()];
  const width = Math.max(...all.map(p => p.x)) + W / 2 + 10, height = Math.max(...all.map(p => p.y)) + H + 10;
  let lines = '', boxes = '';
  for (const [a, b] of tree.couples) {
    const [p, q] = [pos.get(a), pos.get(b)].sort((m, n) => m.x - n.x);
    const ex = isEx(tree, a, b) ? 'class="ex" ' : '';
    lines += p.y === q.y && q.x - p.x <= W + PAIR + 1
      ? `<path ${ex}d="M${p.x + W / 2},${p.y + H / 2}H${q.x - W / 2}"/>`
      : `<path ${ex}d="M${p.x},${p.y + H}v8H${q.x}V${q.y + H}"/>`;
  }
  // дети с одними и теми же родителями — на общей линии
  const families = new Map();
  for (const id of pos.keys()) {
    const par = parentsOf(tree, id).sort();
    if (!par.length) continue;
    const key = par.join();
    if (!families.has(key)) families.set(key, { par, kids: [] });
    families.get(key).kids.push(id);
  }
  const used = {};
  for (const { par, kids } of families.values()) {
    const ps = par.map(i => pos.get(i)), x = ps.reduce((s, p) => s + p.x, 0) / ps.length;
    const together = ps.length === 2 && ps[0].y === ps[1].y && Math.abs(ps[0].x - ps[1].x) <= W + PAIR + 1;
    const top = together ? ps[0].y + H / 2 : Math.max(...ps.map(p => p.y)) + H;
    const kidY = Math.min(...kids.map(i => pos.get(i).y));
    const lane = used[kidY] = (used[kidY] ?? -1) + 1;
    const bus = kidY - 16 - (lane % 4) * 9;
    if (ps.length > 1 && !together) lines += ps.map(p => `<path d="M${p.x},${p.y + H}V${top + 10}H${x}"/>`).join('');
    lines += `<path d="M${x},${together || ps.length === 1 ? top : top + 10}V${bus}"/>`;
    for (const k of kids) { const p = pos.get(k); lines += `<path d="M${x},${bus}H${p.x}V${p.y}"/>`; }
  }
  const rank = id => { const k = kinship(tree, center, id); return k.includes('/') ? 'укажите пол' : k; };
  const short = s => esc(s.length > 20 ? s.slice(0, 19) + '…' : s);
  for (const [id, { x, y }] of pos) {
    const p = tree.people[id];
    boxes += `<g data-id="${esc(id)}" class="${p.sex === 'm' ? 'm' : p.sex === 'f' ? 'f' : ''} ${p.unsure ? 'u' : ''} ${id === center ? 'c' : ''}"><title>${esc(fullName(p))}</title>
      <rect x="${x - W / 2}" y="${y}" width="${W}" height="${H}" rx="10"/>
      <text x="${x}" y="${y + 19}">${short(p.first || '?')}</text><text x="${x}" y="${y + 36}">${short(p.last || '')}</text>
      ${wrap(rank(id)).map((s, i) => `<text x="${x}" y="${y + 55 + i * 13}" class="k">${esc(s)}</text>`).join('')}</g>`;
  }
  v.innerHTML = `<div class="row noprint"><button id="out" aria-label="Уменьшить">−</button><button id="in" aria-label="Увеличить">+</button>${printButton}</div>
    <div id="pan"><svg class="tree" viewBox="0 0 ${width} ${height}"><g class="ln">${lines}</g>${boxes}</svg></div>
    <p class="lbl">Двигайте дерево пальцем. Нажмите на человека, чтобы открыть карточку или добавить родных.</p>`;
  const svg = v.querySelector('svg.tree'), pan = $('#pan');
  // то, что всё равно шире карточки, слегка сжимаем
  for (const t of svg.querySelectorAll('text')) if (t.getComputedTextLength() > W - 12) {
    t.setAttribute('textLength', W - 12);
    t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
  const apply = () => {
    svg.style.width = width * zoom + 'px';
    pan.scrollLeft = pos.get(center).x * zoom - pan.clientWidth / 2;
    pan.scrollTop = pos.get(center).y * zoom - pan.clientHeight / 2;
  };
  v.querySelector('[data-print]').onclick = () => printView(width > height);
  pinch(pan, () => svg, () => width * .25, () => width * 3, w => zoom = w / width);
  $('#in').onclick = () => { zoom = Math.min(3, zoom * 1.3); apply(); };
  $('#out').onclick = () => { zoom = Math.max(.25, zoom / 1.3); apply(); };
  apply();
}
