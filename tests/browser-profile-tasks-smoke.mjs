// Requires a built frontend, Chrome, Node 20 --experimental-websocket and the isolated backend fixture.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve, extname, join, dirname, basename } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

const backend = "http://127.0.0.1:8013";
const origin = "http://127.0.0.1:4175";
const chromePath = process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const directory = await mkdtemp(join(tmpdir(), "legacy-tasks-chrome-"));
const artifacts = resolve(process.env.SMOKE_ARTIFACT_DIR || "../.tools/browser");
await mkdir(artifacts, { recursive: true });
const dist = resolve("dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".gif": "image/gif" };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, origin).pathname);
    const file = resolve(dist, "." + pathname);
    if (!file.startsWith(dist)) { response.writeHead(403).end(); return; }
    if (pathname.startsWith("/api/")) {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const result = await fetch(backend + pathname + new URL(request.url, origin).search, { method: request.method, headers: request.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined });
      response.writeHead(result.status, { "Content-Type": "application/json" });
      response.end(Buffer.from(await result.arrayBuffer()));
      return;
    }
    const extension = extname(file);
    const body = await readFile(extension ? file : join(dist, "index.html"));
    response.writeHead(200, { "Content-Type": types[extension || ".html"] || "application/octet-stream" });
    response.end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolveReady => server.listen(4175, "127.0.0.1", resolveReady));

let chrome;
let websocket;
const calls = new Map();
let nextId = 0;
const apiRequests = [];
const runtimeErrors = [];
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
const command = (method, params = {}) => new Promise((resolveCommand, rejectCommand) => {
  const id = ++nextId;
  const timeout = setTimeout(() => { calls.delete(id); rejectCommand(new Error(`CDP timeout: ${method}`)); }, 15_000);
  calls.set(id, { resolve: result => { clearTimeout(timeout); resolveCommand(result); },
    reject: error => { clearTimeout(timeout); rejectCommand(error); } });
  websocket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
};
const waitFor = async (expression, label) => {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    try { if (await evaluate(`Boolean(${expression})`)) return; } catch { /* Navigation can replace the execution context. */ }
    await delay(100);
  }
  throw new Error(`Timed out: ${label}; body: ${await evaluate("document.body.innerText")}`);
};
const navigate = async path => {
  await command("Page.navigate", { url: origin + path });
  await waitFor("document.readyState === 'complete' && document.querySelector('#root')?.children.length > 0", path);
};
const click = async selector => {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await delay(100);
};
const fill = async (selector, value) => {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true})); })()`);
  await delay(50);
};
const memberLogin = async login => {
  await evaluate("if (location.protocol === 'http:') localStorage.removeItem('jwt_token')");
  await navigate("/login");
  await fill("#login", login);
  await fill("#password", "smoke-password");
  await click("button[type=submit]");
  await waitFor("location.pathname === '/home' && (document.querySelector('header') || document.querySelector('.personal-data form'))", "login or test-account consent");
  if (await evaluate("!!document.querySelector('.personal-data form')")) {
    await click('.personal-data form input[type=checkbox]');
    await click('.personal-data-actions button:first-child');
  }
  await waitFor("document.querySelector('header')", "member login");
};


try {
  assert.equal((await fetch(backend)).status, 200, 'Start tasks-back/tests/serve_tasks_smoke.py first');
  chrome = spawn(chromePath, ['--headless', '--no-sandbox', '--disable-gpu', '--in-process-gpu', '--disable-software-rasterizer', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${directory}`, '--remote-debugging-port=9227', 'about:blank'], { windowsHide:true, stdio:'ignore' });
  let pages;
  for(let attempt=0; attempt<60; attempt++) { try { pages=await (await fetch('http://127.0.0.1:9227/json/list')).json(); if(pages.length) break; } catch {} await delay(100); }
  assert.ok(pages?.length, 'Chrome started');
  websocket=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  websocket.addEventListener('message', event=> { const message=JSON.parse(event.data); if(message.id && calls.has(message.id)) {const pending=calls.get(message.id); calls.delete(message.id); if(message.error) pending.reject(new Error(JSON.stringify(message.error))); else pending.resolve(message.result); } if(message.method==='Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails); });
  await new Promise((resolveOpen,rejectOpen)=>{websocket.addEventListener('open',resolveOpen);websocket.addEventListener('error',rejectOpen);});
  await command('Page.enable'); await command('Runtime.enable');
  await command('Emulation.setDeviceMetricsOverride',{width:1440,height:1050,deviceScaleFactor:1,mobile:false});
  const byText=async text=>{ await evaluate(`Array.from((document.querySelector('dialog[open]') || document).querySelectorAll('button')).find(b=>b.innerText.trim()===${JSON.stringify(text)}).click()`); await delay(100); };
  await navigate('/login');
  await memberLogin('member');
  await navigate('/account');
  await waitFor("document.querySelector('.raccoon-settings input')", 'raccoon preference');
  assert.equal(await evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.innerText==='Редактировать')"),false,'ordinary member self edit denied');
  await waitFor("document.querySelector('.raccoon-character')",'generated mascot');
  await click('.raccoon-character');
  assert.ok(await evaluate("document.querySelector('.raccoon-bubble').innerText.length > 10"));
  await click('.raccoon-settings input');
  await waitFor("!document.querySelector('.raccoon-character')",'mascot disabled');
  await navigate('/account');
  await waitFor("document.querySelector('.raccoon-settings input')",'preference reload');
  assert.equal(await evaluate("document.querySelector('.raccoon-settings input').checked"),false,'preference persisted');
  await click('.raccoon-settings input');
  await waitFor("document.querySelector('.raccoon-character')",'mascot reenabled');
  await writeFile(join(artifacts,'raccoon-profile-desktop.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await navigate('/tasks');
  await waitFor("document.querySelectorAll('.task-table tbody tr').length >= 5",'task list');
  await fill('select[aria-label="Статус"]','near');
  await waitFor("document.querySelectorAll('.task-table tbody tr').length === 1",'near deadline filter');
  assert.ok(await evaluate("document.querySelector('.task-table tbody').innerText.includes('близко к дедлайну')"));
  await fill('select[aria-label="Статус"]','all');
  await fill('select[aria-label="Ответственный"]','none');
  await waitFor("document.querySelectorAll('.task-table tbody tr').length === 1",'unassigned filter');
  assert.ok(await evaluate("document.querySelector('.task-table tbody').innerText.includes('Не назначены')"));
  await memberLogin('deputy');
  await navigate('/account');
  await waitFor("Array.from(document.querySelectorAll('button')).some(b=>b.innerText==='Редактировать')",'privileged self edit');
  await byText('Редактировать');
  await waitFor("document.querySelector('input[name=first_name]')",'self editor');
  assert.equal(await evaluate("!!document.querySelector('select[name=position]')"),false,'position excluded from self editor');
  await fill('input[name=first_name]','Мария Новая');
  await fill('input[name=telegram]','@temporary_contact');
  await byText('Сохранить');
  await waitFor("!document.querySelector('input[name=first_name]') && document.body.innerText.includes('Мария Новая')",'self profile saved');
  await byText('Редактировать');
  await waitFor("document.querySelector('input[name=telegram]')?.value === '@temporary_contact'",'contact persisted');
  await fill('input[name=telegram]','');
  await byText('Сохранить');
  await waitFor("!document.querySelector('input[name=telegram]')",'contact cleared');
  assert.equal(await evaluate("(async()=>{const r=await fetch('/api/user/me',{headers:{Authorization:'Bearer '+localStorage.getItem('jwt_token')}});return (await r.json()).telegram})()"),null,'cleared contact persisted as null');
  await navigate('/accounts');
  await waitFor("document.querySelector('select.select-sm')",'account list');
  await evaluate("Array.from(document.querySelectorAll('label')).find(l=>l.innerText.trim()==='Нет отделов').querySelector('input').click()");
  await waitFor("document.querySelectorAll('table tbody tr').length === 1",'no departments filter');
  assert.ok(await evaluate("document.querySelector('table tbody').innerText.includes('other')"));
  await navigate('/tasks');
  await waitFor("document.querySelectorAll('.task-table tbody tr').length >= 5",'manager task list');
  await byText('Перенести выполненные таски в архив');
  await waitFor("document.querySelector('dialog[open]')",'bulk confirmation');
  await byText('Перенести в архив');
  await waitFor("!document.querySelector('dialog[open]') && document.body.innerText.includes('Перенесено в архив: 1')",'bulk archived');
  await click('.task-archive-filter input');
  await waitFor("document.querySelector('.task-table tbody')?.innerText.includes('Подготовить отчёт за месяц')",'archive list');
  await byText('Восстановить');
  await waitFor("document.body.innerText.includes('В архиве пока нет тасок')",'restore task');
  await click('.task-archive-filter input');
  await waitFor("document.querySelector('.task-table tbody')?.innerText.includes('Подготовить отчёт за месяц') || Array.from(document.querySelectorAll('.task-table tbody')).some(t=>t.innerText.includes('Подготовить отчёт за месяц'))",'restored visible');
  await navigate('/card/1/1');
  await waitFor("document.querySelector('#card-tasks-tab')",'department card');
  await click('#card-tasks-tab');
  await waitFor("document.querySelector('#card-tasks-panel')",'task tab');
  await byText('Сгенерировать отчёт');
  await waitFor("document.querySelector('dialog[open] select')?.value === '1'",'report department auto selected');
  await command('Page.setDownloadBehavior',{behavior:'allow',downloadPath:artifacts});
  await byText('Скачать DOCX');
  await waitFor("document.querySelector('dialog[open]')?.innerText.includes('Отчёт DOCX скачан')",'DOCX downloaded');
  await byText('Закрыть');
  const loadingStarted=Date.now();
  await navigate('/departments');
  await waitFor("document.querySelector('table tbody')?.innerText.includes('Информационный отдел')",'department deletion UI');
  assert.ok(Date.now()-loadingStarted >= 900,'initial loading screen lasts approximately a second');
  await evaluate("window.confirm=()=>true; Array.from(document.querySelectorAll('table tbody tr')).find(r=>r.innerText.includes('Информационный отдел')).querySelector('button:last-child').click()");
  await waitFor("document.querySelector('table tbody')?.innerText.includes('Отделы пока не добавлены')",'department deleted');
  assert.equal(await evaluate("(async()=>{const rows=await (await fetch('/api/users',{headers:{Authorization:'Bearer '+localStorage.getItem('jwt_token')}})).json();return rows.length===3 && rows.every(u=>u.departments.length===0)})()"),true,'department deletion preserves people and clears memberships');
  await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await navigate('/tasks');
  await waitFor("document.querySelector('.raccoon-character') && document.querySelector('.task-table')",'mobile tasks');
  assert.ok(await evaluate("document.querySelector('.raccoon-character').getBoundingClientRect().right <= innerWidth"),'mascot fits mobile');
  await writeFile(join(artifacts,'raccoon-tasks-mobile.png'),Buffer.from((await command('Page.captureScreenshot',{format:'png'})).data,'base64'));
  assert.equal(runtimeErrors.length,0,JSON.stringify(runtimeErrors));
  console.log('PASS: role-specific self edit, mascot and persisted toggle, deadline and unassigned filters, users without departments, bulk archive/restore, DOCX download, department deletion and minimum loader, mobile mascot; no runtime errors.');
} finally {
  for(const pending of calls.values()) pending.reject(new Error('Browser test finished'));
  websocket?.close();
  if(chrome && chrome.exitCode===null) {chrome.kill(); await delay(500);}
  await new Promise(resolveClosed=>server.close(resolveClosed));
  assert.equal(resolve(dirname(directory)),resolve(tmpdir()),'Temporary browser cleanup stays in temp root');
  assert.ok(basename(directory).startsWith('legacy-tasks-chrome-'));
  await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
