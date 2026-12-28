// Вкладка «Древо» (веер: предки сверху, потомки снизу), «Хронология» и «Места».

const RINGS = [55, 135, 220, 305, 395];
let fanZoom = 1;

// Возвращает [отец, мать]; если пол не указан, занимает свободное место.
function fanParents(id) {
  const list = parentsOf(tree, id);
  const sex = x => tree.people[x].sex;
  const dad = list.find(x => sex(x) === 'm') || list.find(x => sex(x) !== 'f');
  const mom = list.find(x => x !== dad && sex(x) === 'f') || list.find(x => x !== dad);
  return [dad, mom];
}

const COLORS = ['#d8cbb8', '#c5ddc1', '#bfd0da', '#dfc2c2'];
// поколение каждого родственника относительно центрального (родители = 1, дети = -1)
function generations() {
  const gen = new Map([[center, 0]]), q = [center];
  while (q.length) {
    const x = q.shift(), g = gen.get(x);
    for (const [list, d] of [[parentsOf(tree, x), 1], [childrenOf(tree, x), -1], [spousesOf(tree, x), 0]])
      for (const y of list) if (!gen.has(y)) { gen.set(y, g + d); q.push(y); }
  }
  return gen;
}

// Рисует веер вокруг центрального человека в элемент v (SVG).
function fan(v) {
  const slots = [, center]; // номер 2n — отец номера n, 2n+1 — мать
  for (let n = 1; n < 16; n++) if (slots[n]) [slots[2 * n], slots[2 * n + 1]] = fanParents(slots[n]);
  const shown = new Set(slots.filter(Boolean));

  // потомки центра
  const kids = id => childrenOf(tree, id).filter(x => !shown.has(x));
  const tier = [];
  (function walk(id, from, to, depth) {
    const list = kids(id);
    list.forEach(x => shown.add(x));
    const w = (to - from) / list.length;
    list.forEach((x, i) => {
      (tier[depth] ||= []).push([x, from + i * w, from + (i + 1) * w]);
      walk(x, from + i * w, from + (i + 1) * w, depth + 1);
    });
  })(center, Math.PI, 2 * Math.PI, 0);
  // супруги потомков пишутся в том же секторе
  const mates = {};
  for (const [id] of tier.flat()) for (const x of currentSpousesOf(tree, id)) if (!shown.has(x)) { (mates[id] ||= []).push(x); shown.add(x); }

  const top = 4, bottom = Math.max(1, tier.length);
  const radius = [55];
  for (let i = 1; i <= Math.max(top, bottom); i++) radius.push(55 + i * 90);
  const R = radius[top] + 5, pt = (r, a) => [R + r * Math.cos(a), R - r * Math.sin(a)].map(n => n.toFixed(1));
  let paths = '', texts = '';

  // a > b: сектор идёт по часовой стрелке от угла a к углу b
  function sector(ring, a, b, id, color, extra = '') {
    const r0 = radius[ring], r1 = radius[ring + 1], large = a - b > Math.PI - 0.001 ? 1 : 0;
    const m = large ? (a + b) / 2 : a; // полукруг рисуем двумя дугами
    const p = id && tree.people[id];
    const attr = id ? `data-pick="${esc(id)}"` : extra;
    paths += `<path ${attr} fill="${color}" fill-opacity="${!id ? .35 : 1}" d="M${pt(r0, a)}L${pt(r1, a)}A${r1} ${r1} 0 0 1 ${pt(r1, large ? m : b)}${large ? `A${r1} ${r1} 0 0 1 ${pt(r1, b)}` : ''}L${pt(r0, b)}A${r0} ${r0} 0 0 0 ${pt(r0, large ? m : a)}${large ? `A${r0} ${r0} 0 0 0 ${pt(r0, a)}` : ''}Z"/>`;
    const words = p ? [p.first || '?', p.last, ...(mates[id] || []).map(s => '+ ' + (tree.people[s].first || '?'))].filter(Boolean) : extra ? ['+'] : [];
    if (words.length) label(a, b);
    function label(a, b) {
      const mid = (a + b) / 2, r = (r0 + r1) / 2, deg = mid * 180 / Math.PI;
      const [x, y] = pt(r, mid).map(Number), arc = Math.min(a - b, 2) * r;
      // узкие секторы подписываем вдоль радиуса, широкие — горизонтально
      const narrow = arc < 110;
      const turn = narrow ? `rotate(${(-deg + (Math.cos(mid) < 0 ? 180 : 0)).toFixed(1)} ${x} ${y})` : '';
      const size = Math.max(7, Math.min(18, (narrow ? arc : r1 - r0) / (words.length + .3)));
      texts += `<text x="${x}" y="${y}" font-size="${size.toFixed(1)}" transform="${turn}">${words.map((s, i) => `<tspan x="${x}" dy="${i ? size : (1 - words.length) * size / 2 + size / 3}">${esc(s.length > 12 ? s.slice(0, 11) + '…' : s)}</tspan>`).join('')}</text>`;
    }
  }

  // верх: предки (и боковые родственники внутри сектора своего предка)
  for (let g = 1; g <= 4; g++) {
    const count = 2 ** g, w = Math.PI / count;
    for (let k = 0; k < count; k++) {
      const n = count + k, id = slots[n], child = slots[n >> 1];
      const color = g === 1 ? (k ? '#c3d3dc' : '#d3c7b0') : COLORS[n >> (g - 2) & 3];
      sector(g - 1, Math.PI - k * w, Math.PI - (k + 1) * w, id, color,
        !id && child ? `data-new="${esc(child)}" data-sex="${n % 2 ? 'f' : 'm'}"` : '');
    }
  }
  // низ: потомки (углы π..2π, слева направо)
  if (!tier.length) sector(0, 2 * Math.PI, Math.PI, null, '#d3c7b0', `data-new="${esc(center)}" data-child="1"`);
  tier.forEach((list, depth) => list.forEach(([id, from, to]) => sector(depth, to, from, id, COLORS[depth % 4])));

  const c = tree.people[center], wife = currentSpousesOf(tree, center).map(s => tree.people[s].first || '?');
  const height = R + radius[bottom] + 5;
  v.innerHTML = `
    <div id="fanbox"><svg class="fan" viewBox="0 0 ${2 * R} ${height}">${paths}<circle data-pick="${esc(center)}" cx="${R}" cy="${R}" r="55"/>${texts}<text x="${R}" y="${R + 6 - wife.length * 9}" font-size="19">${esc(c.first || c.last || '?')}${wife.map(n => `<tspan x="${R}" dy="18" font-size="14">+ ${esc(n)}</tspan>`).join('')}</text></svg></div>
    <div class="row noprint">${printButton}</div>
    <p class="lbl">Сверху ваши предки, снизу потомки. Вся родня — во вкладке «Всё дерево».</p>
    <div id="info" class="info"></div>`;

  const box = $('#fanbox'), svg = box.querySelector('svg');
  if (fanZoom > 1) svg.style.width = fanZoom * 100 + '%';
  pinch(box, () => svg, () => box.clientWidth, () => box.clientWidth * 5, w => fanZoom = w / box.clientWidth);

  const info = id => {
    const p = tree.people[id];
    $('#info').innerHTML = `<b>${esc(fullName(p))}</b><br>${esc(kinship(tree, center, id))}<br>${esc(years(p))}${p.place ? '<br>Место рождения: ' + esc(p.place) : ''}${p.deathPlace ? '<br>Место смерти: ' + esc(p.deathPlace) : ''}
      <p class="note">${esc(p.note)}</p>${gallery(p)}<div class="row">${spousesOf(tree, id).map(s => `<button data-mate="${esc(s)}">${isEx(tree, id, s) ? 'Бывший брак' : 'Супруг(а)'}: ${esc(fullName(tree.people[s]))}</button>`).join('')}</div>
      <p><button class="main" data-id="${esc(id)}">Добавить родных или изменить</button></p>`;
    v.querySelectorAll('[data-mate]').forEach(b => b.onclick = () => info(b.dataset.mate));
  };
  v.querySelectorAll('[data-pick]').forEach(s => s.onclick = () => info(s.dataset.pick));
  v.querySelectorAll('[data-new]').forEach(s => s.onclick = () => s.dataset.child ? edit(null, 'child', s.dataset.new) : edit(null, 'parent', s.dataset.new, s.dataset.sex));
  v.querySelector('[data-print]').onclick = () => printView(false);
  info(center);
}

// Год из свободно записанной даты («около 1920» → 1920).
const year = s => Number(String(s).match(/\d{4}/)?.[0]) || 0;
const item = (p, title, text) => `<button class="li" data-id="${esc(p.id)}"><b>${esc(title)}</b><br>${esc(text)}</button>`;

// Рождения и смерти по годам.
function timeline(v) {
  const events = [];
  for (const p of Object.values(tree.people)) {
    if (p.born) events.push([p.born, 'Рождение', p]);
    if (year(p.died)) events.push([p.died, 'Смерть', p]);
  }
  events.sort((a, b) => year(a[0]) - year(b[0]));
  v.innerHTML = events.map(([d, w, p]) => item(p, d, `${w}: ${fullName(p)}`)).join('') || '<div class="empty"><img src="img/empty.webp" alt=""><p class="lbl">Добавьте даты в карточках.</p></div>';
}

// Люди, сгруппированные по месту рождения.
function places(v) {
  const list = Object.values(tree.people).filter(p => p.place).sort((a, b) => a.place.localeCompare(b.place, 'ru'));
  v.innerHTML = list.map(p => item(p, p.place, `${fullName(p)} ${years(p)}`)).join('') || '<div class="empty"><img src="img/empty.webp" alt=""><p class="lbl">Добавьте места рождения в карточках.</p></div>';
}
