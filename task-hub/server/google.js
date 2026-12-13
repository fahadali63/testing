// Google OAuth + Calendar, Tasks and Gmail reads. Tokens are kept in data/google-token.json.
import { google } from 'googleapis';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
const TOKEN_FILE = path.join(DATA_DIR, 'google-token.json');

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks', // read + mark done
  'https://www.googleapis.com/auth/gmail.readonly',
  'openid',
  'email',
  'profile',
];

export function isConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function makeClient() {
  const port = process.env.PORT || 4000;
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI || `http://localhost:${port}/auth/google/callback`,
  );
}

let client = null;

function authedClient() {
  if (client) return client;
  if (!isConfigured() || !existsSync(TOKEN_FILE)) return null;
  client = makeClient();
  client.setCredentials(JSON.parse(readFileSync(TOKEN_FILE, 'utf8')));
  client.on('tokens', (tokens) => {
    // Google only sends refresh_token on first consent, so merge instead of overwrite.
    const current = existsSync(TOKEN_FILE) ? JSON.parse(readFileSync(TOKEN_FILE, 'utf8')) : {};
    saveTokens({ ...current, ...tokens });
  });
  return client;
}

function saveTokens(tokens) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), { mode: 0o600 });
}

export function isConnected() {
  return Boolean(authedClient());
}

export function authUrl(state) {
  return makeClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES,
    state,
  });
}

export async function handleCallback(code) {
  const c = makeClient();
  const { tokens } = await c.getToken(code);
  saveTokens(tokens);
  client = null;
  authedClient();
  return tokens; // includes id_token, used to sign in to Pinboard as the same person
}

export function disconnect() {
  if (existsSync(TOKEN_FILE)) rmSync(TOKEN_FILE);
  client = null;
}

function requireClient() {
  const c = authedClient();
  if (!c) {
    const err = new Error('Google is not connected');
    err.status = 401;
    throw err;
  }
  return c;
}

export async function getProfile() {
  const auth = requireClient();
  const { data } = await google.oauth2({ version: 'v2', auth }).userinfo.get();
  return { name: data.name, email: data.email, picture: data.picture };
}

export async function getEvents(days = Number(process.env.CALENDAR_DAYS || 14)) {
  const auth = requireClient();
  const calendar = google.calendar({ version: 'v3', auth });
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + days * 86400000);
  const { data } = await calendar.events.list({
    calendarId: 'primary',
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: true,
    orderBy: 'startTime',
    maxResults: 250,
  });
  return (data.items || [])
    .filter((e) => e.status !== 'cancelled')
    .map((e) => ({
      id: e.id,
      title: e.summary || '(no title)',
      start: e.start?.dateTime || e.start?.date,
      end: e.end?.dateTime || e.end?.date,
      allDay: Boolean(e.start?.date),
      location: e.location || '',
      meetLink: e.hangoutLink || e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri || '',
      link: e.htmlLink,
      attendees: (e.attendees || [])
        .filter((a) => !a.self && !a.resource)
        .map((a) => ({ name: a.displayName || '', email: a.email, response: a.responseStatus })),
    }));
}

export async function getTasks() {
  const auth = requireClient();
  const tasksApi = google.tasks({ version: 'v1', auth });
  const { data: lists } = await tasksApi.tasklists.list({ maxResults: 100 });
  const out = [];
  for (const list of lists.items || []) {
    let pageToken;
    do {
      const { data } = await tasksApi.tasks.list({
        tasklist: list.id,
        showCompleted: true,
        showHidden: true,
        maxResults: 100,
        pageToken,
      });
      for (const t of data.items || []) {
        if (!t.title) continue;
        out.push({
          id: t.id,
          listId: list.id,
          listName: list.title,
          title: t.title,
          notes: t.notes || '',
          due: t.due ? t.due.slice(0, 10) : null,
          done: t.status === 'completed',
          completedAt: t.completed || null,
          updatedAt: t.updated,
          link: t.webViewLink || '',
        });
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
  }
  return out;
}

export async function setTaskDone(listId, taskId, done) {
  const auth = requireClient();
  const { data } = await google.tasks({ version: 'v1', auth }).tasks.patch({
    tasklist: listId,
    task: taskId,
    requestBody: done ? { status: 'completed' } : { status: 'needsAction', completed: null },
  });
  return data;
}

export async function getMailTasks(query = process.env.GMAIL_QUERY || 'is:starred OR (is:important is:unread newer_than:7d)') {
  const auth = requireClient();
  const gmail = google.gmail({ version: 'v1', auth });
  const { data } = await gmail.users.messages.list({ userId: 'me', q: query, maxResults: 25 });
  const messages = data.messages || [];
  const details = await Promise.all(
    messages.map((m) =>
      gmail.users.messages.get({
        userId: 'me',
        id: m.id,
        format: 'metadata',
        metadataHeaders: ['Subject', 'From', 'Date'],
      }),
    ),
  );
  return details.map(({ data: m }) => {
    const h = Object.fromEntries((m.payload?.headers || []).map((x) => [x.name.toLowerCase(), x.value]));
    return {
      id: m.id,
      threadId: m.threadId,
      subject: h.subject || '(no subject)',
      from: (h.from || '').replace(/<.*>/, '').replace(/"/g, '').trim() || h.from,
      date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : null,
      snippet: m.snippet || '',
      starred: (m.labelIds || []).includes('STARRED'),
      unread: (m.labelIds || []).includes('UNREAD'),
      link: `https://mail.google.com/mail/u/0/#all/${m.threadId}`,
    };
  });
}
