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
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  event: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/></svg>',
  people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14.5c2.3 0 4 1.5 4.5 4"/></svg>',
  done: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16 10"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
  play: '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/></svg>',
  stop: '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
};

const SOURCE = { app: 'Task Hub', pinboard: 'Pinboard', google: 'Google Tasks' };

// ---------- Dates ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const localDay = (iso) => (iso ? ymd(new Date(iso)) : null);
const eventDay = (e) => (e.allDay ? e.start : localDay(e.start));
const fmtDay = (s) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);

function dueLabel(x) {
  if (!x.due) return 'No due date';
  const diff = daysBetween(today(), x.due);
  if (x.done) return fmtDay(x.due);
  if (diff === 0) return '<span class="today">Due today</span>';
  if (diff === 1) return 'Due tomorrow';
  if (diff < 0) return `<span class="overdue">${-diff} day${diff === -1 ? '' : 's'} overdue</span>`;
  if (diff < 7) return `Due ${new Date(x.due + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long' })}`;
  return `Due ${fmtDay(x.due)}`;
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

// Local to-dos (Task Hub + Pinboard) and Google Tasks merged into one shape.
function allTodos() {
  const local = state.data.todos.map((t) => ({
    key: 'app:' + t.id, id: t.id, origin: 'app', source: t.pinboardId ? 'pinboard' : 'app',
    title: t.title, notes: t.notes, due: t.due, done: t.done, completedAt: t.completedAt,
  }));
  const google = state.data.googleTasks.map((t) => ({
    key: 'g:' + t.id, id: t.id, listId: t.listId, origin: 'google', source: 'google',
    title: t.title, notes: t.notes, due: t.due, done: t.done, completedAt: t.completedAt, list: t.listName,
  }));
  return [...local, ...google];
}

const byDue = (a, b) => (a.done - b.done) || (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title);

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
    open: open.length,
    done: todos.length - open.length,
    dueNow: dueNow.length,
    overdue: dueNow.filter((x) => x.due < t).length,
    later: open.length - dueNow.length,
    doneToday: todos.filter((x) => x.done && localDay(x.completedAt) === t).length,
  };
}

// Today's set: due today, overdue and still open, or finished today.
function todayProgress(todos) {
  const t = today();
  const set = todos.filter((x) => x.due === t || (!x.done && x.due && x.due < t) || (x.done && localDay(x.completedAt) === t));
  const done = set.filter((x) => x.done).length;
  const overdue = set.filter((x) => !x.done && x.due < t).length;
  return { size: set.length, done, overdue, open: set.length - done - overdue, pct: set.length ? Math.round((done / set.length) * 100) : 0 };
}

function weekCompletions(todos) {
  const monday = new Date();
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const key = ymd(d);
    return {
      key,
      label: d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3),
      count: todos.filter((x) => x.done && localDay(x.completedAt) === key).length,
      isToday: key === today(),
    };
  });
}

function people(events) {
  const map = new Map();
  for (const e of events) {
    for (const a of e.attendees || []) {
      const p = map.get(a.email) || { name: a.name, email: a.email, count: 0, next: null };
      p.count++;
      if (!p.next && new Date(e.end) > new Date()) p.next = e;
      if (a.name) p.name = a.name;
      map.set(a.email, p);
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || (a.name || a.email).localeCompare(b.name || b.email));
}

const initials = (s) => (s || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- Actions ----------
async function toggle(key) {
  const item = allTodos().find((x) => x.key === key);
  if (!item) return;
  const done = !item.done;
  try {
    if (item.origin === 'app') {
      const updated = await api(`/api/todos/${item.id}`, { method: 'PATCH', body: { done } });
      state.data.todos = state.data.todos.map((t) => (t.id === updated.id ? updated : t));
      if (done && !updated.done) toast(`Repeats. Next one ${updated.due ? fmtDay(updated.due) : 'scheduled'}.`);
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
  $('#addHint').innerHTML = `${ICON.info}<span>${pb?.ready ? 'This also goes to your Pinboard reminders.' : 'Saved in Task Hub. It goes to Pinboard once Pinboard is connected.'}</span>`;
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
    toast(todo.pinboardId ? 'Added to Task Hub and Pinboard' : 'To-do added');
    render();
  } catch (err) {
    toast(err.message);
  }
}

async function syncPinboard(btn) {
  if (btn) btn.setAttribute('aria-disabled', 'true');
  try {
    const s = await api('/api/pinboard/sync', { method: 'POST' });
    await load();
    toast(s.lastError ? `Sync failed: ${s.lastError}` : 'Pinboard is up to date');
  } catch (err) {
    toast(err.message);
  }
}

async function disconnect(what) {
  await api(what === 'google' ? '/auth/google/disconnect' : '/api/pinboard/disconnect', { method: 'POST' });
  toast(`${what === 'google' ? 'Google' : 'Pinboard'} disconnected`);
  load();
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// ---------- Time tracker (kept in this browser) ----------
const TT_KEY = 'taskhub.timer';
const tt = () => JSON.parse(localStorage.getItem(TT_KEY) || '{"startedAt":null,"label":"","log":[]}');
const ttSave = (v) => localStorage.setItem(TT_KEY, JSON.stringify(v));
const ttElapsed = (v = tt()) => (v.startedAt ? Date.now() - v.startedAt : 0);
function ttTodayMs(v = tt()) {
  const t = today();
  return v.log.filter((x) => localDay(new Date(x.start).toISOString()) === t).reduce((s, x) => s + (x.end - x.start), 0) + ttElapsed(v);
}
const hms = (ms) => { const s = Math.floor(ms / 1000); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
const hm = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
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
const empty = (icon, title, text = '', action = '') =>
  `<div class="empty"><span class="empty-icon">${icon}</span><b>${title}</b>${text ? `<p>${text}</p>` : ''}${action}</div>`;
// Before Google keys exist, "Connect" would only error, so point to setup instead.
const connectBtn = () => (state.status?.google?.configured
  ? '<a class="btn primary small" href="/auth/google">Connect Google</a>'
  : '<a class="btn ghost small" href="#settings">Set up Google</a>');
const meta = (...parts) => parts.filter(Boolean).join('<span class="dot"></span>');

function todoRow(x, { showDelete = false, showSource = true } = {}) {
  return `<li class="row ${x.done ? 'done' : ''}">
    <button class="check ${x.done ? 'on' : ''}" data-toggle="${esc(x.key)}" aria-label="${x.done ? 'Mark as not done' : 'Mark as done'}">${ICON.check}</button>
    <div class="row-body">
      <div class="row-title">${esc(x.title)}</div>
      <div class="row-meta">${meta(dueLabel(x), x.list ? esc(x.list) : '')}</div>
    </div>
    <div class="row-end">
      ${showSource ? `<span class="badge ${x.source}"><i></i>${SOURCE[x.source]}</span>` : ''}
      ${!showDelete ? '' : x.origin === 'app' ? `<button class="icon-btn" data-delete="${esc(x.id)}" aria-label="Delete ${esc(x.title)}">${ICON.trash}</button>` : '<span class="icon-btn" aria-hidden="true"></span>'}
    </div>
  </li>`;
}

function mailRow(m) {
  return `<li class="row">
    <span class="tile mail">${ICON.mail}</span>
    <div class="row-body"><div class="row-title">${esc(m.subject)}</div><div class="row-meta">${meta(esc(m.from), m.date ? fmtDay(localDay(m.date)) : '')}</div></div>
    <div class="row-end"><a class="btn ghost tiny" href="${esc(m.link)}" target="_blank" rel="noopener">Open</a></div>
  </li>`;
}

function eventRow(e, { withTimeCol = false } = {}) {
  const time = e.allDay ? 'All day' : `${fmtTime(e.start)} to ${fmtTime(e.end)}`;
  const href = e.meetLink || e.link;
  return `<li class="row">
    ${withTimeCol ? `<span class="time-col">${e.allDay ? 'All day' : fmtTime(e.start)}</span>` : ''}
    <span class="tile event">${ICON.event}</span>
    <div class="row-body"><div class="row-title">${esc(e.title)}</div><div class="row-meta">${meta(time, e.location ? esc(e.location) : '')}</div></div>
    <div class="row-end"><a class="btn ghost tiny" href="${esc(href)}" target="_blank" rel="noopener">${e.meetLink ? 'Join' : 'Open'}</a></div>
  </li>`;
}

function statCard(label, value, chip, foot, { hero = false, bad = false, href = '#tasks' } = {}) {
  return `<div class="card stat span-3 ${hero ? 'hero' : ''}">
    <div class="stat-top"><span class="stat-label">${label}</span><a class="stat-go" href="${href}" aria-label="Open ${label}">${ICON.arrow}</a></div>
    <div class="stat-value num">${value}</div>
    <div class="stat-foot"><span class="stat-chip ${bad ? 'bad' : ''}">${chip}</span><span>${foot}</span></div>
  </div>`;
}

function chart(week) {
  const max = Math.max(1, ...week.map((d) => d.count));
  return `<div class="chart">${week.map((d) => `
    <div class="chart-col ${d.isToday ? 'today' : ''} ${d.count ? 'has' : ''}" title="${d.count} done on ${fmtDay(d.key)}">
      <div class="chart-track">${d.count ? `<div class="chart-fill" style="height:${(d.count / max) * 100}%"><span class="chart-val num">${d.count}</span></div>` : ''}</div>
      <span class="chart-day">${d.label}</span>
    </div>`).join('')}</div>`;
}

function gauge(p) {
  const len = Math.PI * 90;
  const done = p.size ? (p.done / p.size) * len : 0;
  const open = p.size ? ((p.done + p.open) / p.size) * len : 0;
  const arc = 'M 20 110 A 90 90 0 0 1 200 110';
  return `<div class="gauge">
    <svg viewBox="0 0 220 124" role="img" aria-label="${p.pct}% of today's to-dos done">
      <defs><pattern id="hatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="6" height="6" style="fill:#eef0ed;stroke:none"/><line x1="0" y1="0" x2="0" y2="6" style="stroke:#d6dcd7;stroke-width:3"/></pattern></defs>
      <path d="${arc}" style="stroke:url(#hatch)" stroke-linecap="round"/>
      ${p.open ? `<path d="${arc}" style="stroke:var(--green-300)" stroke-linecap="round" stroke-dasharray="${open} ${len}"/>` : ''}
      ${p.done ? `<path d="${arc}" style="stroke:var(--green-800)" stroke-linecap="round" stroke-dasharray="${done} ${len}"/>` : ''}
      <text x="110" y="104" text-anchor="middle" class="gauge-pct num">${p.pct}%</text>
    </svg>
    <div class="gauge-sub">${p.size ? `${p.done} of ${p.size} done today` : 'Nothing due today'}</div>
    <div class="legend"><span><i style="background:var(--green-800)"></i>Done</span><span><i style="background:var(--green-300)"></i>Open</span><span><i style="background:#d6dcd7"></i>Overdue</span></div>
  </div>`;
}

function reminderCard(events, cls) {
  const now = new Date();
  const next = events.find((e) => !e.allDay && new Date(e.end) > now) || events.find((e) => new Date(e.end) > now);
  const head = '<div class="card-head"><h2>Reminders</h2></div>';
  if (!next) {
    return `<div class="card ${cls}">${head}${state.data.connected
      ? empty(ICON.event, 'No upcoming meetings', 'Your next calendar event shows up here.')
      : empty(ICON.event, 'No calendar yet', 'Connect Google to see your next meeting.', connectBtn())}</div>`;
  }
  const day = eventDay(next) === today() ? 'Today' : fmtDay(eventDay(next));
  const time = next.allDay ? 'All day' : `${fmtTime(next.start)} to ${fmtTime(next.end)}`;
  const faces = (next.attendees || []).slice(0, 4);
  const extra = (next.attendees || []).length - faces.length;
  return `<div class="card ${cls}">${head}
    <div class="meeting-title">${esc(next.title)}</div>
    <div class="meeting-when">${ICON.clock}<span>${day}, ${time}</span></div>
    ${faces.length ? `<div class="faces">${faces.map((a) => `<span class="avatar" title="${esc(a.name || a.email)}">${esc(initials(a.name || a.email))}</span>`).join('')}${extra > 0 ? `<small>+${extra} more</small>` : ''}</div>` : ''}
    <div class="push"><a class="btn primary" href="${esc(next.meetLink || next.link)}" target="_blank" rel="noopener">${next.meetLink ? `${ICON.video}Start meeting` : `${ICON.event}Open event`}</a></div>
  </div>`;
}

function peopleList(list, limit) {
  if (!list.length) {
    return state.data.connected
      ? empty(ICON.people, 'No one on your calendar yet', 'People you have meetings with show up here.')
      : empty(ICON.people, 'No calendar yet', 'Connect Google to see who you meet with.', connectBtn());
  }
  return `<div>${list.slice(0, limit).map((p) => `<div class="person">
    <span class="avatar">${esc(initials(p.name || p.email))}</span>
    <div class="row-body"><div class="row-title">${esc(p.name || p.email)}</div><div class="row-meta">${p.next ? `Next: ${esc(p.next.title)}` : esc(p.email)}</div></div>
    <span class="badge plain num">${plural(p.count, 'meeting')}</span>
  </div>`).join('')}</div>`;
}

function timerCard(cls) {
  const v = tt();
  return `<div class="card timer ${cls}">
    <div class="card-head"><h2>Time Tracker</h2></div>
    <input id="ttLabel" placeholder="What are you working on?" value="${esc(v.label)}" ${v.startedAt ? 'disabled' : ''} aria-label="What are you working on?" />
    <div class="clock" id="ttClock">${hms(ttElapsed(v))}</div>
    <div class="timer-run">
      <div class="timer-today">Tracked today<b class="num">${hm(ttTodayMs(v))}</b></div>
      <div class="controls">
        <button class="round light" data-tt="toggle" aria-label="${v.startedAt ? 'Pause' : 'Start'}">${v.startedAt ? ICON.pause : ICON.play}</button>
        <button class="round stop" data-tt="stop" aria-label="Stop" ${v.startedAt ? '' : 'disabled'}>${ICON.stop}</button>
      </div>
    </div>
  </div>`;
}

const listOrEmpty = (rows, emptyHtml) => (rows.length ? `<ul class="list">${rows.join('')}</ul>` : emptyHtml);

// ---------- Views ----------
function viewDashboard() {
  const todos = allTodos();
  const s = stats(todos);
  const week = weekCompletions(todos);
  const weekTotal = week.reduce((a, d) => a + d.count, 0);
  const upcoming = todos.filter((x) => !x.done && matches(x.title, x.notes)).sort(byDue).slice(0, 5);
  const mail = state.data.mail.filter((m) => matches(m.subject, m.from, m.snippet)).slice(0, 4);
  const todaysEvents = state.data.events.filter((e) => eventDay(e) === today() && matches(e.title, e.location));
  return `
  <div class="page-head">
    <div><h1>Dashboard</h1><p>Your calendar, to-dos and inbox in one place.</p></div>
    <div class="actions"><button class="btn primary" data-add>${ICON.plus}Add to-do</button><a class="btn ghost" href="#calendar">View calendar</a></div>
  </div>

  <section class="grid">
    ${statCard('All To-dos', s.total, `${s.open} open`, 'Task Hub, Pinboard, Google', { hero: true })}
    ${statCard('Completed', s.done, `+${s.doneToday}`, 'finished today')}
    ${statCard('Due Now', s.dueNow, s.overdue ? `${s.overdue} late` : 'On time', s.overdue ? 'need attention' : 'nothing overdue', { bad: s.overdue > 0 })}
    ${statCard('Coming Up', s.later, 'Later', 'or no due date')}
  </section>

  <section class="grid">
    <div class="card span-5 wide-md"><div class="card-head"><h2>Weekly Analytics</h2><span class="card-sub">${plural(weekTotal, 'to-do')} done this week</span></div>${chart(week)}</div>
    ${reminderCard(state.data.events, 'span-3')}
    <div class="card span-4"><div class="card-head"><h2>Up Next</h2><button class="link" data-add>+ New</button></div>
      ${listOrEmpty(upcoming.map((x) => todoRow(x)), empty(ICON.done, state.query ? 'No matches' : 'All caught up', state.query ? '' : 'Add a to-do and it shows up here.'))}</div>
  </section>

  <section class="grid">
    <div class="card span-5 wide-md"><div class="card-head"><h2>Team</h2><a class="link" href="#team">See all</a></div>${peopleList(people(state.data.events), 4)}</div>
    <div class="card span-4"><div class="card-head"><h2>Daily Progress</h2></div>${gauge(todayProgress(todos))}</div>
    ${timerCard('span-3')}
  </section>

  <section class="grid">
    <div class="card span-6"><div class="card-head"><h2>From Your Inbox</h2><a class="link" href="#tasks">See all</a></div>
      ${listOrEmpty(mail.map(mailRow), state.data.connected ? empty(ICON.mail, 'Inbox is clear', 'Starred and important unread email shows up here.') : empty(ICON.mail, 'No inbox yet', 'Connect Google to pull tasks from Gmail.', connectBtn()))}</div>
    <div class="card span-6"><div class="card-head"><h2>Today's Schedule</h2><a class="link" href="#calendar">Full calendar</a></div>
      ${listOrEmpty(todaysEvents.map((e) => eventRow(e, { withTimeCol: true })), empty(ICON.event, 'Nothing scheduled today', state.data.connected ? 'Enjoy the free time.' : 'Connect Google to load your calendar.'))}</div>
  </section>`;
}

function viewTasks() {
  const todos = allTodos().filter((x) => matches(x.title, x.notes, x.list));
  const t = today();
  const filters = {
    open: ['Open', (x) => !x.done],
    today: ['Due now', (x) => !x.done && x.due && x.due <= t],
    done: ['Completed', (x) => x.done],
    all: ['All', () => true],
  };
  const list = todos.filter(filters[state.taskFilter][1]).sort(byDue);
  const pills = Object.entries(filters).map(([k, [label, fn]]) =>
    `<button class="pill ${state.taskFilter === k ? 'on' : ''}" data-filter="${k}">${label}<small class="num">${todos.filter(fn).length}</small></button>`).join('');
  const mail = state.data.mail.filter((m) => matches(m.subject, m.from, m.snippet));
  return `
  <div class="page-head"><div><h1>Tasks</h1><p>Task Hub, Pinboard and Google Tasks in one list. Checking one off updates it everywhere.</p></div>
    <div class="actions"><button class="btn primary" data-add>${ICON.plus}Add to-do</button></div></div>
  <section class="grid">
    <div class="card span-7 wide-md"><div class="toolbar">${pills}</div>
      ${listOrEmpty(list.map((x) => todoRow(x, { showDelete: true })), empty(ICON.done, 'Nothing here', state.taskFilter === 'open' ? 'Every to-do is done.' : ''))}</div>
    <div class="card span-5 wide-md"><div class="card-head"><h2>From Your Inbox</h2><span class="card-sub">${esc(plural(mail.length, 'email'))}</span></div>
      ${listOrEmpty(mail.map(mailRow), empty(ICON.mail, state.data.connected ? 'No matching email' : 'No inbox yet', state.data.connected ? '' : 'Connect Google to pull tasks from Gmail.', state.data.connected ? '' : connectBtn()))}</div>
  </section>`;
}

function viewCalendar() {
  const groups = new Map();
  const add = (day, html) => { if (!groups.has(day)) groups.set(day, []); groups.get(day).push(html); };
  for (const e of state.data.events.filter((e) => matches(e.title, e.location))) add(eventDay(e), eventRow(e, { withTimeCol: true }));
  for (const x of allTodos().filter((x) => !x.done && x.due && matches(x.title)).sort(byDue)) add(x.due < today() ? today() : x.due, todoRow(x));
  const days = [...groups.keys()].filter((d) => d >= today()).sort();
  const body = days.map((d) => `<div class="day-group"><h3>${d === today() ? 'Today' : daysBetween(today(), d) === 1 ? 'Tomorrow' : fmtDay(d)}</h3><ul class="list">${groups.get(d).join('')}</ul></div>`).join('');
  return `<div class="page-head"><div><h1>Calendar</h1><p>Google Calendar events and to-dos with due dates, day by day.</p></div></div>
    <div class="card">${body || (state.data.connected ? empty(ICON.event, 'Nothing scheduled', 'Upcoming events and due to-dos show up here.') : empty(ICON.event, 'No calendar yet', 'Connect Google to load your calendar.', connectBtn()))}</div>`;
}

function viewAnalytics() {
  const todos = allTodos();
  const s = stats(todos);
  const week = weekCompletions(todos);
  const v = tt();
  const bySource = Object.keys(SOURCE).map((src) => {
    const items = todos.filter((x) => x.source === src);
    const done = items.filter((x) => x.done).length;
    return { src, total: items.length, done, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
  });
  const recent = [...v.log].reverse().slice(0, 8);
  return `<div class="page-head"><div><h1>Analytics</h1><p>How your week is going.</p></div></div>
  <section class="grid">
    ${statCard('Completion Rate', `${s.total ? Math.round((s.done / s.total) * 100) : 0}%`, `${s.done}/${s.total}`, 'to-dos done', { hero: true })}
    ${statCard('Done This Week', week.reduce((a, d) => a + d.count, 0), 'Week', 'Monday to today')}
    ${statCard('Overdue', s.overdue, s.overdue ? 'Late' : 'None', 'open and past due', { bad: s.overdue > 0 })}
    ${statCard('Tracked Today', hm(ttTodayMs(v)), 'Timer', 'focus time today', { href: '#dashboard' })}
  </section>
  <section class="grid">
    <div class="card span-7 wide-md"><div class="card-head"><h2>Completed per Day</h2><span class="card-sub">This week</span></div>${chart(week)}</div>
    <div class="card span-5 wide-md"><div class="card-head"><h2>By Source</h2></div><ul class="list">
      ${bySource.map((b) => `<li class="row"><div class="row-body"><div class="row-title"><span class="badge ${b.src}"><i></i>${SOURCE[b.src]}</span></div></div>
        <div class="row-end"><span class="row-meta num">${b.done} of ${b.total} done</span><span class="badge plain num">${b.pct}%</span></div></li>`).join('')}
    </ul></div>
  </section>
  <div class="card"><div class="card-head"><h2>Recent Time Entries</h2></div>
    ${listOrEmpty(recent.map((r) => `<li class="row"><div class="row-body"><div class="row-title">${esc(r.label || 'Untitled')}</div><div class="row-meta">${new Date(r.start).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</div></div><span class="badge plain num">${hm(r.end - r.start)}</span></li>`),
      empty(ICON.clock, 'No time logged yet', 'Start the time tracker on the dashboard to log focus time.'))}</div>`;
}

function viewTeam() {
  const list = people(state.data.events).filter((p) => matches(p.name, p.email));
  return `<div class="page-head"><div><h1>Team</h1><p>People from your upcoming calendar events, sorted by how often you meet.</p></div></div>
    <div class="card">${peopleList(list, 200)}</div>`;
}

function viewSettings() {
  const g = state.status?.google || {};
  const pb = state.data.pinboard || state.status?.pinboard || {};
  const errs = Object.entries(state.data.errors || {}).filter(([, v]) => v);
  const names = { events: 'Calendar', tasks: 'Google Tasks', mail: 'Gmail' };

  const gStatus = g.connected ? ['ok', 'Connected'] : g.configured ? ['off', 'Not connected'] : ['err', 'Keys missing'];
  const gText = g.connected && g.profile ? `Signed in as ${esc(g.profile.email)}` : g.configured ? 'Your keys are in place. Connect to sign in.' : 'Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to <code>.env</code>. The README has the steps.';
  const gAction = g.connected ? '<button class="btn danger small" data-disconnect="google">Disconnect</button>' : g.configured ? '<a class="btn primary small" href="/auth/google">Connect</a>' : '';

  let pStatus, pText, pAction = '';
  if (pb.key !== 'pinboard') { pStatus = ['off', 'Off']; pText = 'Set <code>PINBOARD_ADAPTER=pinboard</code> in <code>.env</code> to turn on sync.'; }
  else if (!pb.configured) { pStatus = ['err', 'Keys missing']; pText = 'Add <code>PINBOARD_SUPABASE_URL</code> and <code>PINBOARD_SUPABASE_ANON_KEY</code> to <code>.env</code>.'; }
  else if (!pb.ready) { pStatus = ['off', 'Not connected']; pText = 'Connect signs you in to Pinboard with the same Google account.'; pAction = '<a class="btn primary small" href="/auth/google">Connect</a>'; }
  else {
    pStatus = pb.lastError ? ['err', 'Sync error'] : ['ok', 'Connected'];
    pText = `${pb.account?.email ? `Signed in as ${esc(pb.account.email)}. ` : ''}Last sync ${pb.lastSync ? new Date(pb.lastSync).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : 'pending'}.${pb.lastError ? ` ${esc(pb.lastError)}` : ''}`;
    pAction = '<button class="btn ghost small" data-sync>Sync now</button><button class="btn danger small" data-disconnect="pinboard">Disconnect</button>';
  }

  const setting = (title, text, [cls, label], action = '') => `<div class="setting">
    <div class="row-body"><b>${title}</b><span>${text}</span></div>
    <span class="status ${cls}">${label}</span>${action ? `<div class="actions">${action}</div>` : ''}</div>`;

  return `<div class="page-head"><div><h1>Settings</h1><p>Connections and sync.</p></div></div>
  <div class="card">
    ${setting('Google', `Calendar, Tasks and Gmail. ${gText}`, gStatus, gAction)}
    ${errs.map(([k, v]) => setting(`${names[k] || k} could not load`, esc(v), ['err', 'Error'])).join('')}
    ${setting('Pinboard', `Two-way sync with your Pinboard reminders. ${pText}`, pStatus, pAction)}
    ${setting('Time tracker', 'Saved in this browser only.', ['off', `${tt().log.length} entries`], '<button class="btn danger small" data-tt="clear">Clear log</button>')}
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
       <div class="profile-text"><span class="profile-name">${esc(p.name || 'You')}</span><span class="profile-mail">${esc(p.email)}</span></div>`
    : g?.configured ? connectBtn() : '';

  const pb = state.data.pinboard || {};
  const line = pb.ready
    ? (pb.lastError ? 'Last sync failed. Open Settings for details.' : pb.lastSync ? `Synced at ${fmtTime(pb.lastSync)}` : 'Syncing for the first time')
    : pb.key === 'pinboard' && pb.configured ? 'Sign in to start syncing reminders.' : 'Not set up yet. See Settings.';
  $('#syncCard').innerHTML = `<strong>Pinboard sync</strong><p>${line}</p>${pb.ready
    ? '<button class="btn small" data-sync>Sync now</button>'
    : pb.key === 'pinboard' && pb.configured ? '<a class="btn small" href="/auth/google">Connect</a>' : '<a class="btn small" href="#settings">Open settings</a>'}`;

  let banner = '';
  if (state.status && !g?.configured) banner = `<div class="banner warn">${ICON.info}<span><b>Google isn't set up yet.</b> Add your keys to .env and restart. The README walks through it.</span></div>`;
  else if (state.status && !g?.connected) banner = `<div class="banner">${ICON.info}<span>Connect Google to bring in your Calendar, Tasks and Gmail.</span>${connectBtn()}</div>`;
  else if (Object.values(state.data.errors || {}).some(Boolean)) banner = `<div class="banner warn">${ICON.info}<span>Some Google data didn't load.</span><a class="btn ghost small" href="#settings">Details</a></div>`;
  $('#banner').innerHTML = banner;
  $('#banner').hidden = !banner;
}

function render() {
  renderChrome();
  if (state.loading) { $('#view').innerHTML = '<div class="loading">Loading…</div>'; return; }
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
  else if (el.dataset.disconnect) disconnect(el.dataset.disconnect);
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
if (params.get('google') === 'connected') toast(params.get('pinboard') === 'connected' ? 'Google and Pinboard connected' : 'Google connected');
if (params.get('pinboard') === 'failed') toast(`Google connected, but Pinboard sign-in failed: ${params.get('reason') || 'unknown error'}`);
if (params.get('google') === 'denied') toast('Google access was not granted');
if (params.has('google')) history.replaceState(null, '', location.pathname + location.hash);

route();
load();
setInterval(load, 5 * 60000);
