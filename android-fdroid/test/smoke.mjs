// Проверка приложения на эмуляторе: страница в WebView, хранение, выбор файла,
// камера, сохранение, печать и кнопка «Назад». Запуск: из корня репозитория.
import { execSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';

const ID = 'io.github.igorsckachko.letopis.offline';
const adb = cmd => execSync('adb ' + cmd, { encoding: 'utf8', maxBuffer: 1 << 26 });
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const front = () => (adb('shell dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[=:].*? ([\w.]+)\//) || [])[1];
const shot = name => execSync(`adb exec-out screencap -p > screens/${name}.png`);
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(ok ? `::notice::OK ${name} ${detail}` : `::error::НЕ ПРОШЛО: ${name} ${detail}`);
  if (!ok) failed++;
};

let socket, id = 0;
const waiting = new Map();
async function connect() {
  const pid = adb(`shell pidof ${ID}`).trim();
  adb(`forward tcp:9222 localabstract:webview_devtools_remote_${pid}`);
  for (let i = 0; i < 30; i++) {
    const page = await fetch('http://127.0.0.1:9222/json').then(r => r.json()).then(l => l.find(p => p.type === 'page')).catch(() => null);
    if (page) {
      socket = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
      socket.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
      return;
    }
    await sleep(1000);
  }
  throw new Error('нет отладочной страницы');
}
async function run(expression) {
  const n = ++id;
  const answer = new Promise(ok => waiting.set(n, ok));
  socket.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  const m = await Promise.race([answer, sleep(90000).then(() => ({ result: { exceptionDetails: { text: 'нет ответа' } } }))]);
  const r = m.result;
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const start = async () => { adb(`shell am start -W -n ${ID}/.MainActivity`); await sleep(5000); await connect(); };
const back = async () => { adb('shell input keyevent 4'); await sleep(2000); };

mkdirSync('screens', { recursive: true });
try {
  adb('install -r out/letopis-fdroid-test.apk');
  await start();
  shot('1-start');
  check('пустое приложение открылось', await run("!!document.querySelector('#start') && !!window.Native"));
  check('шифрование доступно', await run("lock({a:1},'secret1').then(b => unlock(b,'secret1')).then(d => d.a === 1)"));

  const demo = readFileSync('docs/demo-family.json', 'utf8');
  await run(`tree = ${demo}; save(); render(); 1`);
  await sleep(1500);
  adb(`shell am force-stop ${ID}`);
  await start();
  const people = await run('Object.keys(tree.people).length');
  check('данные сохраняются после перезапуска', people > 5, people);
  shot('2-tree');

  await run("menu(); 1"); await back();
  check('«Назад» закрывает окно', front() === ID && await run("!document.querySelector('#dlg').open"));

  await run("window.r = null; saveBlob(new Blob(['test']), 'a.json').then(v => window.r = v); 1");
  await sleep(4000); shot('3-save');
  check('сохранение открывает выбор папки', front() !== ID, front());
  await back(); if (front() !== ID) await back();
  check('отмена сохранения замечена', await run('window.r') === false);

  const pick = async (selector, name) => {
    await run(`document.querySelector('#dlg').innerHTML = photoInputs('x'); document.querySelector('${selector}').click(); 1`);
    await sleep(5000); shot(name);
    const where = front();
    check(name, where !== ID, where);
    for (let i = 0; i < 4 && front() !== ID; i++) await back();
  };
  await pick('#dlg [data-photo]:not([capture])', '4-gallery');
  await pick('#dlg [data-photo][capture]', '5-camera');

  await run('Native.print(); 1');
  await sleep(6000); shot('6-print');
  check('открывается окно печати', front() !== ID, front());
  for (let i = 0; i < 3 && front() !== ID; i++) await back();

  const pdf = await run('exportPdf(() => {}).then(([b]) => b.size)');
  check('PDF собирается', pdf > 10000, pdf);
  const epub = await run('exportEpub(() => {}).then(([b]) => b.size)');
  check('EPUB собирается', epub > 10000, epub);
} catch (e) {
  check('проверка прервана', false, String(e.message).split('\n')[0]);
}
process.exit(failed ? 1 : 0);
