// Task Hub frontend. No framework: one state object, render functions per view.

const state = {
  status: null,
  data: { todos: [], googleTasks: [], events: [], mail: [], errors: {}, pinboard: null, connected: false },
  view: 'dashboard',
  query: '',
  taskFilter: 'open',
  loading: true,
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  app: '<svg viewBox="0 0 24 24"><path d="M9 11l3 3 8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>',
  google: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
  gmail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  pinboard: '<svg viewBox="0 0 24 24"><path d="M15 3l6 6-4 1-4 4 1 5-2 1-4-5-5 5M9 15l-4-4 1-2 5 1 4-4 1-4"/></svg>',
  event: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/></svg>',
  play: '<svg viewBox="0 0 24 24" style="fill:currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" style="fill:currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  stop: '<svg viewBox="0 0 24 24" style="fill:currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.8-4M4 4v4h4M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4"/></svg>',
};

// ---------- Dates ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const localDay = (iso) => (iso ? ymd(new Date(iso)) : null);
const fmtDay = (s) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function relDue(due) {
  if (!due) return 'No due date';
  const t = today();
  if (due === t) return 'Due today';
  const diff = Math.round((new Date(due + 'T00:00:00') - new Date(t + 'T00:00:00')) / 86400000);
  if (diff === 1) return 'Due tomorrow';
  if (diff < 0) return `<span class="overdue">Overdue ${-diff}d</span>`;
  return `Due ${fmtDay(due)}`;
}

// ---------- Data ----------
async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

async function load() {
  try {
    const [status, data] = await Promise.all([api('/api/status'), api('/api/dashboard')]);
    state.status = status;
    state.data = data;
  } catch (err) {
    toast(err.message);
  }
  state.loading = false;
  render();
}

// Local to-dos and Google Tasks merged into one shape.
function allTodos() {
  const local = state.data.todos.map((t) => ({
    key: 'app:' + t.id, id: t.id, origin: 'app', source: t.pinboardId ? 'pinboard' : 'app',
    title: t.title, notes: t.notes, due: t.due, done: t.done, completedAt: t.completedAt,
  }));
  const google = state.data.googleTasks.map((t) => ({
    key: 'g:' + t.id, id: t.id, listId: t.listId, origin: 'google', source: 'google',
    title: t.title, notes: t.notes, due: t.due, done: t.done, completedAt: t.completedAt, list: t.listName, link: t.link,
  }));
  return [...local, ...google];
}

const matches = (...fields) => {
  const q = state.query.trim().toLowerCase();
  return !q || fields.some((f) => String(f || '').toLowerCase().includes(q));
};

function stats(todos) {
  const t = today();
  const open = todos.filter((x) => !x.done);
  const dueNow = open.filter((x) => x.due && x.due <= t);
  return {
    total: todos.length,
    done: todos.length - open.length,
    dueNow: dueNow.length,
    overdue: dueNow.filter((x) => x.due < t).length,
    pending: open.length - dueNow.length,
    doneToday: todos.filter((x) => x.done && localDay(x.completedAt) === t).length,
  };
}

// Today's set: due today, overdue and still open, or finished today.
function todayProgress(todos) {
  const t = today();
  const set = todos.filter((x) => (x.due === t) || (!x.done && x.due && x.due < t) || (x.done && localDay(x.completedAt) === t));
  const done = set.filter((x) => x.done).length;
  const overdue = set.filter((x) => !x.done && x.due < t).length;
  return { size: set.length, done, overdue, open: set.length - done - overdue, pct: set.length ? Math.round((done / set.length) * 100) : 0 };
}

function weekCompletions(todos) {
  const now = new Date();
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = ymd(d);
    return {
      key,
      label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
      count: todos.filter((x) => x.done && localDay(x.completedAt) === key).length,
      isToday: key === today(),
      isFuture: key > today(),
    };
  });
}

function people(events) {
  const map = new Map();
  for (const e of events) {
    for (const a of e.attendees) {
      const p = map.get(a.email) || { name: a.name, email: a.email, count: 0, next: null };
      p.count++;
      if (!p.next && new Date(e.end) > new Date()) p.next = e;
      if (a.name) p.name = a.name;
      map.set(a.email, p);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

const initials = (s) => (s || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

// ---------- Actions ----------
async function toggle(key) {
  const item = allTodos().find((x) => x.key === key);
  if (!item) return;
  const done = !item.done;
  try {
    if (item.origin === 'app') {
      const updated = await api(`/api/todos/${item.id}`, { method: 'PATCH', body: { done } });
      state.data.todos = state.data.todos.map((t) => (t.id === updated.id ? updated : t));
    } else {
      await api(`/api/google-tasks/${encodeURIComponent(item.listId)}/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: { done } });
      state.data.googleTasks = state.data.googleTasks.map((t) => (t.id === item.id ? { ...t, done, completedAt: done ? new Date().toISOString() : null } : t));
    }
    render();
  } catch (err) {
    toast(err.message);
  }
}

async function removeTodo(id) {
  try {
    await api(`/api/todos/${id}`, { method: 'DELETE' });
    state.data.todos = state.data.todos.filter((t) => t.id !== id);
    render();
  } catch (err) {
    toast(err.message);
  }
}

function openAdd() {
  const pb = state.data.pinboard;
  $('#addHint').textContent = pb?.ready ? `Also saved to Pinboard (${pb.adapter}).` : 'Saved in Task Hub. Pinboard sync starts once it is connected.';
  $('#addForm').reset();
  $('#addDialog').showModal();
}

async function submitAdd(e) {
  e.preventDefault();
  const form = new FormData(e.target);
  try {
    const todo = await api('/api/todos', { method: 'POST', body: { title: form.get('title'), notes: form.get('notes'), due: form.get('due') || null } });
    state.data.todos.push(todo);
    $('#addDialog').close();
    toast('To-do added');
    render();
  } catch (err) {
    toast(err.message);
  }
}

async function syncPinboard(btn) {
  if (btn) btn.disabled = true;
  try {
    await api('/api/pinboard/sync', { method: 'POST' });
    await load();
    toast('Pinboard synced');
  } catch (err) {
    toast(err.message);
  }
}

async function disconnectGoogle() {
  await api('/auth/google/disconnect', { method: 'POST' });
  toast('Google disconnected');
  load();
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- Time tracker (stored in the browser) ----------
const TT_KEY = 'taskhub.timer';
const tt = () => JSON.parse(localStorage.getItem(TT_KEY) || '{"startedAt":null,"label":"","log":[]}');
const ttSave = (v) => localStorage.setItem(TT_KEY, JSON.stringify(v));
function ttElapsed(v = tt()) {
  return v.startedAt ? Date.now() - v.startedAt : 0;
}
function ttTodayMs(v = tt()) {
  const t = today();
  return v.log.filter((x) => localDay(new Date(x.start).toISOString()) === t).reduce((s, x) => s + (x.end - x.start), 0) + ttElapsed(v);
}
const hms = (ms) => { const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
function ttStartPause() {
  const v = tt();
  if (v.startedAt) { v.log.push({ label: v.label, start: v.startedAt, end: Date.now() }); v.startedAt = null; }
  else { v.label = $('#ttLabel')?.value.trim() || v.label; v.startedAt = Date.now(); }
  v.log = v.log.slice(-200);
  ttSave(v);
  render();
}
function ttStop() {
  const v = tt();
  if (v.startedAt) v.log.push({ label: v.label, start: v.startedAt, end: Date.now() });
  v.startedAt = null;
  v.label = '';
  ttSave(v);
  render();
}
setInterval(() => {
  const clock = $('#ttClock');
  if (clock) clock.textContent = hms(ttElapsed());
}, 1000);

// ---------- Components ----------
function todoRow(x, { showDelete = false } = {}) {
  const icon = ICON[x.source] || ICON.app;
  const where = x.source === 'google' ? `Google Tasks${x.list ? ' · ' + esc(x.list) : ''}` : x.source === 'pinboard' ? 'Pinboard' : 'Task Hub';
  return `<li class="row ${x.done ? 'done' : ''}">
    <button class="check ${x.done ? 'on' : ''}" data-toggle="${esc(x.key)}" aria-label="${x.done ? 'Mark not done' : 'Mark done'}">${ICON.check}</button>
    <span class="icon src-${x.source}">${icon}</span>
    <div class="body"><div class="title">${esc(x.title)}</div><div class="meta">${relDue(x.due)} · ${where}</div></div>
    ${showDelete && x.origin === 'app' ? `<button class="del" data-delete="${esc(x.id)}" aria-label="Delete">${ICON.trash}</button>` : ''}
  </li>`;
}

function mailRow(m) {
  return `<li class="row">
    <span class="icon src-gmail">${ICON.gmail}</span>
    <div class="body"><div class="title">${esc(m.subject)}</div><div class="meta">${esc(m.from)} · ${m.date ? fmtDay(localDay(m.date)) : ''}</div></div>
    <a class="btn ghost small" href="${esc(m.link)}" target="_blank" rel="noopener">Open</a>
  </li>`;
}

function eventRow(e) {
  const time = e.allDay ? 'All day' : `${fmtTime(e.start)} – ${fmtTime(e.end)}`;
  return `<li class="row">
    <span class="icon src-event">${ICON.event}</span>
    <div class="body"><div class="title">${esc(e.title)}</div><div class="meta">${time}${e.location ? ' · ' + esc(e.location) : ''}</div></div>
    ${e.meetLink ? `<a class="btn ghost small" href="${esc(e.meetLink)}" target="_blank" rel="noopener">Join</a>` : `<a class="btn ghost small" href="${esc(e.link)}" target="_blank" rel="noopener">Open</a>`}
  </li>`;
}

function statCard(label, value, foot, chip, hero = false) {
  return `<div class="card stat ${hero ? 'hero' : ''}">
    <div class="label">${label}</div>
    <a class="arrow" href="#tasks" aria-label="Open tasks">${ICON.arrow}</a>
    <div class="value">${value}</div>
    <div class="foot"><span class="chip">${chip}</span>${foot}</div>
  </div>`;
}

function barChart(week) {
  const max = Math.max(1, ...week.map((d) => d.count));
  return `<div class="bars">${week.map((d) => {
    const h = d.count ? Math.max(18, (d.count / max) * 100) : 22;
    const cls = ['bar', d.count ? 'has' : '', d.isToday ? 'today' : ''].join(' ');
    return `<div class="bar-col"><div class="${cls}" style="height:${h}%" title="${d.count} done">${d.isToday && d.count ? `<span class="tip">${d.count}</span>` : ''}</div><span>${d.label}</span></div>`;
  }).join('')}</div>`;
}

function donut(p) {
  const len = Math.PI * 80;
  const done = (p.size ? p.done / p.size : 0) * len;
  const open = (p.size ? p.open / p.size : 0) * len;
  const arc = 'M 20 100 A 80 80 0 0 1 180 100';
  return `<div class="donut-wrap">
    <div class="donut">
      <svg viewBox="0 0 200 112">
        <defs><pattern id="hatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:#eef1ee;stroke:none"/><line x1="0" y1="0" x2="0" y2="6" style="stroke:#d3d9d4;stroke-width:3"/></pattern></defs>
        <path d="${arc}" stroke="url(#hatch)" stroke-linecap="round"/>
        ${p.open ? `<path d="${arc}" stroke="var(--green-500)" stroke-linecap="round" stroke-dasharray="${done + open} ${len}"/>` : ''}
        ${p.done ? `<path d="${arc}" stroke="var(--green-800)" stroke-linecap="round" stroke-dasharray="${done} ${len}"/>` : ''}
      </svg>
      <div class="donut-label"><b>${p.pct}%</b><span>${p.size ? `${p.done} of ${p.size} done today` : 'Nothing due today'}</span></div>
    </div>
    <div class="legend"><span><i style="background:var(--green-800)"></i>Done</span><span><i style="background:var(--green-500)"></i>Open</span><span><i style="background:#d7ddd8"></i>Overdue</span></div>
  </div>`;
}

function reminderCard(events) {
  const next = events.find((e) => !e.allDay && new Date(e.end) > new Date()) || events.find((e) => new Date(e.end) > new Date());
  if (!next) return `<div class="card reminder"><div class="card-head"><h2>Reminders</h2></div><p class="empty">${state.data.connected ? 'No upcoming meetings.' : 'Connect Google to see your next meeting.'}</p></div>`;
  const day = localDay(next.start) === today() ? 'Today' : fmtDay(localDay(next.start));
  const time = next.allDay ? 'All day' : `${fmtTime(next.start)} – ${fmtTime(next.end)}`;
  const action = next.meetLink
    ? `<a class="btn primary" href="${esc(next.meetLink)}" target="_blank" rel="noopener">${ICON.video}Start meeting</a>`
    : `<a class="btn primary" href="${esc(next.link)}" target="_blank" rel="noopener">${ICON.event}Open event</a>`;
  return `<div class="card reminder"><div class="card-head"><h2>Reminders</h2></div>
    <h3>${esc(next.title)}</h3><div class="when">${day} · ${time}</div>${action}</div>`;
}

function teamCard(list, limit = 5) {
  const rows = list.slice(0, limit).map((p) => `<div class="person"><span class="avatar">${esc(initials(p.name || p.email))}</span>
    <div class="who"><b>${esc(p.name || p.email)}</b><span>${p.next ? `Next: ${esc(p.next.title)}` : esc(p.email)}</span></div>
    <span class="tag">${p.count} mtg${p.count === 1 ? '' : 's'}</span></div>`).join('');
  return rows || `<p class="empty">${state.data.connected ? 'People you meet with will show up here.' : 'Connect Google to see who you meet with.'}</p>`;
}

function timerCard() {
  const v = tt();
  return `<div class="card timer">
    <div class="card-head"><h2>Time Tracker</h2></div>
    <input id="ttLabel" placeholder="What are you working on?" value="${esc(v.label)}" ${v.startedAt ? 'disabled' : ''} />
    <div class="clock" id="ttClock">${hms(ttElapsed(v))}</div>
    <div class="controls">
      <button class="round light" data-tt="toggle" aria-label="${v.startedAt ? 'Pause' : 'Start'}">${v.startedAt ? ICON.pause : ICON.play}</button>
      <button class="round stop" data-tt="stop" aria-label="Stop">${ICON.stop}</button>
    </div>
    <div class="today">Tracked today: ${hms(ttTodayMs(v))}</div>
  </div>`;
}

// ---------- Views ----------
function viewDashboard() {
  const todos = allTodos();
  const s = stats(todos);
  const upcoming = todos.filter((x) => !x.done && matches(x.title, x.notes))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')).slice(0, 6);
  const mail = state.data.mail.filter((m) => matches(m.subject, m.from, m.snippet)).slice(0, 6);
  return `
  <div class="page-head">
    <div><h1>Dashboard</h1><p>Your calendar, to-dos and inbox tasks in one place.</p></div>
    <div class="actions"><button class="btn primary" data-add>${ICON.plus}Add to-do</button><a class="btn ghost" href="#calendar">View calendar</a></div>
  </div>
  <section class="grid stats">
    ${statCard('Total To-dos', s.total, 'Across Task Hub, Pinboard and Google Tasks', '∑', true)}
    ${statCard('Completed', s.done, `${s.doneToday} finished today`, '✓')}
    ${statCard('Due Now', s.dueNow, s.overdue ? `${s.overdue} overdue` : 'Nothing overdue', '!')}
    ${statCard('Pending', s.pending, 'Open, due later or no date', '…')}
  </section>
  <section class="grid dash-row">
    <div class="card"><div class="card-head"><h2>Weekly Analytics</h2><span class="tag">Completed per day</span></div>${barChart(weekCompletions(todos))}</div>
    ${reminderCard(state.data.events)}
    <div class="card"><div class="card-head"><h2>Up Next</h2><button class="link" data-add>+ New</button></div>
      <ul class="list">${upcoming.map((x) => todoRow(x)).join('') || '<p class="empty">No open to-dos. Nice.</p>'}</ul></div>
  </section>
  <section class="grid dash-row-2">
    <div class="card"><div class="card-head"><h2>From Your Inbox</h2><a class="link" href="#tasks">See all</a></div>
      <ul class="list">${mail.map(mailRow).join('') || `<p class="empty">${state.data.connected ? 'No starred or important unread email.' : 'Connect Google to pull tasks from Gmail.'}</p>`}</ul></div>
    <div class="card"><div class="card-head"><h2>Daily Progress</h2></div>${donut(todayProgress(todos))}</div>
    ${timerCard()}
  </section>
  <section class="grid two-col">
    <div class="card"><div class="card-head"><h2>Team</h2><a class="link" href="#team">See all</a></div>${teamCard(people(state.data.events))}</div>
    <div class="card"><div class="card-head"><h2>Today's Schedule</h2><a class="link" href="#calendar">Full calendar</a></div>
      <ul class="list">${state.data.events.filter((e) => localDay(e.start) === today() || e.start.slice(0, 10) === today()).map(eventRow).join('') || '<p class="empty">No events today.</p>'}</ul></div>
  </section>`;
}

function viewTasks() {
  const todos = allTodos().filter((x) => matches(x.title, x.notes, x.list));
  const t = today();
  const filters = {
    open: (x) => !x.done,
    today: (x) => !x.done && x.due && x.due <= t,
    done: (x) => x.done,
    all: () => true,
  };
  const list = todos.filter(filters[state.taskFilter])
    .sort((a, b) => (a.done - b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
  const pill = (k, label) => `<button class="pill ${state.taskFilter === k ? 'on' : ''}" data-filter="${k}">${label}</button>`;
  return `
  <div class="page-head"><div><h1>Tasks</h1><p>Task Hub, Pinboard and Google Tasks together. Check one off anywhere and it updates at the source.</p></div>
    <div class="actions"><button class="btn primary" data-add>${ICON.plus}Add to-do</button></div></div>
  <section class="grid two-col">
    <div class="card"><div class="toolbar">${pill('open', 'Open')}${pill('today', 'Due now')}${pill('done', 'Completed')}${pill('all', 'All')}</div>
      <ul class="list">${list.map((x) => todoRow(x, { showDelete: true })).join('') || '<p class="empty">Nothing here.</p>'}</ul></div>
    <div class="card"><div class="card-head"><h2>From Your Inbox</h2></div>
      <ul class="list">${state.data.mail.filter((m) => matches(m.subject, m.from, m.snippet)).map(mailRow).join('') || '<p class="empty">No matching email.</p>'}</ul></div>
  </section>`;
}

function viewCalendar() {
  const groups = new Map();
  for (const e of state.data.events.filter((e) => matches(e.title, e.location))) {
    const key = e.allDay ? e.start : localDay(e.start);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const dueByDay = new Map();
  for (const x of allTodos().filter((x) => !x.done && x.due && matches(x.title))) {
    if (!dueByDay.has(x.due)) dueByDay.set(x.due, []);
    dueByDay.get(x.due).push(x);
  }
  const days = [...new Set([...groups.keys(), ...dueByDay.keys()])].filter((d) => d >= today()).sort();
  const body = days.map((d) => `<div class="day-group"><h3>${d === today() ? 'Today' : fmtDay(d)}</h3><ul class="list">
    ${(groups.get(d) || []).map(eventRow).join('')}${(dueByDay.get(d) || []).map((x) => todoRow(x)).join('')}</ul></div>`).join('');
  return `<div class="page-head"><div><h1>Calendar</h1><p>Events from Google Calendar plus to-dos that are due.</p></div></div>
    <div class="card">${body || `<p class="empty">${state.data.connected ? 'Nothing scheduled.' : 'Connect Google to load your calendar.'}</p>`}</div>`;
}

function viewAnalytics() {
  const todos = allTodos();
  const s = stats(todos);
  const bySource = ['app', 'pinboard', 'google'].map((src) => {
    const items = todos.filter((x) => x.source === src);
    const done = items.filter((x) => x.done).length;
    return { src, total: items.length, done, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
  });
  const names = { app: 'Task Hub', pinboard: 'Pinboard', google: 'Google Tasks' };
  const v = tt();
  const recent = [...v.log].reverse().slice(0, 8);
  return `<div class="page-head"><div><h1>Analytics</h1><p>How you are tracking this week.</p></div></div>
  <section class="grid stats">
    ${statCard('Completion Rate', s.total ? Math.round((s.done / s.total) * 100) + '%' : '0%', `${s.done} of ${s.total} to-dos`, '%', true)}
    ${statCard('Done This Week', weekCompletions(todos).reduce((a, d) => a + d.count, 0), 'Monday to today', '✓')}
    ${statCard('Overdue', s.overdue, 'Open and past due', '!')}
    ${statCard('Tracked Today', hms(ttTodayMs(v)).slice(0, 5), 'Hours and minutes', '⏱')}
  </section>
  <section class="grid two-col">
    <div class="card"><div class="card-head"><h2>Completed per Day</h2></div>${barChart(weekCompletions(todos))}</div>
    <div class="card"><div class="card-head"><h2>By Source</h2></div><ul class="list">
      ${bySource.map((b) => `<li class="row"><span class="icon src-${b.src}">${ICON[b.src]}</span><div class="body"><div class="title">${names[b.src]}</div><div class="meta">${b.done} of ${b.total} done</div></div><span class="tag">${b.pct}%</span></li>`).join('')}
    </ul></div>
  </section>
  <div class="card"><div class="card-head"><h2>Recent Time Entries</h2></div><ul class="list">
    ${recent.map((r) => `<li class="row"><div class="body"><div class="title">${esc(r.label || 'Untitled')}</div><div class="meta">${new Date(r.start).toLocaleString()}</div></div><span class="tag">${hms(r.end - r.start)}</span></li>`).join('') || '<p class="empty">Use the time tracker on the dashboard to log focus time.</p>'}
  </ul></div>`;
}

function viewTeam() {
  const list = people(state.data.events).filter((p) => matches(p.name, p.email));
  return `<div class="page-head"><div><h1>Team</h1><p>People on your calendar over the next ${state.data.events.length ? 'few weeks' : 'while'}, ranked by meetings.</p></div></div>
    <div class="card">${teamCard(list, 100)}</div>`;
}

function viewSettings() {
  const g = state.status?.google || {};
  const pb = state.data.pinboard || state.status?.pinboard || {};
  const gStatus = g.connected ? '<span class="status ok">Connected</span>' : g.configured ? '<span class="status off">Not connected</span>' : '<span class="status err">Keys missing</span>';
  const gAction = g.connected ? '<button class="btn ghost small" data-disconnect>Disconnect</button>' : g.configured ? '<a class="btn primary small" href="/auth/google">Connect Google</a>' : '';
  const errs = Object.entries(state.data.errors || {}).filter(([, v]) => v);
  return `<div class="page-head"><div><h1>Settings</h1><p>Connections and sync.</p></div></div>
  <div class="card">
    <div class="setting"><span class="icon src-google row" style="padding:0">${ICON.google}</span><div class="body"><b>Google (Calendar, Tasks, Gmail)</b>
      <span>${g.connected && g.profile ? esc(g.profile.email) : g.configured ? 'Keys found. Click connect to sign in.' : 'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env. See README.'}</span></div>${gStatus}${gAction}</div>
    ${errs.map(([k, v]) => `<div class="setting"><div class="body"><b>${esc(k)} error</b><span>${esc(v)}</span></div><span class="status err">Error</span></div>`).join('')}
    <div class="setting"><span class="icon src-pinboard">${ICON.pinboard}</span><div class="body"><b>Pinboard</b>
      <span>${pb.ready ? `Adapter: ${esc(pb.adapter)}. Last sync ${pb.lastSync ? new Date(pb.lastSync).toLocaleString() : 'never'}.` : 'No adapter wired in yet. Set PINBOARD_ADAPTER in .env once it is built.'}${pb.lastError ? ` Last error: ${esc(pb.lastError)}` : ''}</span></div>
      <span class="status ${pb.ready ? 'ok' : 'off'}">${pb.ready ? 'Ready' : 'Off'}</span>${pb.ready ? '<button class="btn ghost small" data-sync>Sync now</button>' : ''}</div>
    <div class="setting"><div class="body"><b>Time tracker</b><span>Stored in this browser only.</span></div><button class="btn ghost small" data-tt="clear">Clear log</button></div>
  </div>`;
}

// ---------- Render ----------
function renderChrome() {
  document.querySelectorAll('[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === state.view));
  const open = allTodos().filter((x) => !x.done).length;
  $('#navTaskCount').textContent = open ? String(open) : '';

  const g = state.status?.google;
  const p = g?.profile;
  $('#profile').innerHTML = p
    ? `${p.picture ? `<img class="avatar" src="${esc(p.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(initials(p.name || p.email))}</span>`}
       <div class="profile-text"><div class="profile-name">${esc(p.name || 'You')}</div><div class="profile-mail">${esc(p.email)}</div></div>`
    : g?.configured ? '<a class="btn primary small" href="/auth/google">Connect Google</a>' : '';

  const pb = state.data.pinboard;
  $('#syncCard').innerHTML = `<strong>Pinboard sync</strong><p>${pb?.ready ? (pb.lastSync ? `Last synced ${fmtTime(pb.lastSync)}` : 'Not synced yet') : 'Waiting for the Pinboard adapter.'}</p>
    <button data-sync ${pb?.ready ? '' : 'disabled'}>${pb?.ready ? 'Sync now' : 'Not connected'}</button>`;

  let banner = '';
  if (state.status && !g?.configured) banner = `<div class="banner warn">Google keys are missing. Add them to <code>task-hub/.env</code> and restart. Steps are in the README.</div>`;
  else if (state.status && !g?.connected) banner = `<div class="banner">Connect your Google account to pull in Calendar, Tasks and Gmail.<a class="btn primary small" href="/auth/google">Connect Google</a></div>`;
  else if (Object.values(state.data.errors || {}).some(Boolean)) banner = `<div class="banner warn">Some Google data could not load. Details are in <a href="#settings">Settings</a>.</div>`;
  $('#banner').innerHTML = banner;
}

function render() {
  renderChrome();
  if (state.loading) { $('#view').innerHTML = '<div class="skeleton">Loading…</div>'; return; }
  const views = { dashboard: viewDashboard, tasks: viewTasks, calendar: viewCalendar, analytics: viewAnalytics, team: viewTeam, settings: viewSettings };
  $('#view').innerHTML = (views[state.view] || viewDashboard)();
}

// ---------- Events ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-toggle],[data-delete],[data-add],[data-filter],[data-sync],[data-disconnect],[data-tt]');
  if (!el) return;
  if (el.dataset.toggle) toggle(el.dataset.toggle);
  else if (el.dataset.delete) removeTodo(el.dataset.delete);
  else if ('add' in el.dataset) openAdd();
  else if (el.dataset.filter) { state.taskFilter = el.dataset.filter; render(); }
  else if ('sync' in el.dataset) syncPinboard(el);
  else if ('disconnect' in el.dataset) disconnectGoogle();
  else if (el.dataset.tt === 'toggle') ttStartPause();
  else if (el.dataset.tt === 'stop') ttStop();
  else if (el.dataset.tt === 'clear') { const v = tt(); v.log = []; ttSave(v); toast('Time log cleared'); render(); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'ttLabel') { const v = tt(); v.label = e.target.value; ttSave(v); }
});

$('#addForm').addEventListener('submit', submitAdd);
$('#addCancel').addEventListener('click', () => $('#addDialog').close());
$('#search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { e.preventDefault(); $('#search').focus(); }
});

function route() {
  state.view = (location.hash || '#dashboard').slice(1);
  render();
}
window.addEventListener('hashchange', route);

const params = new URLSearchParams(location.search);
if (params.get('google') === 'connected') toast('Google connected');
if (params.get('google') === 'denied') toast('Google access was not granted');
if (params.has('google')) history.replaceState(null, '', location.pathname + location.hash);

route();
load();
setInterval(load, 5 * 60000);
