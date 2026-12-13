// Google OAuth + Calendar, Tasks and Gmail reads. Tokens are kept in the "google-token" slot.
import { OAuth2Client } from 'google-auth-library';
import { calendar as calendarApi } from '@googleapis/calendar';
import { tasks as tasksApiFactory } from '@googleapis/tasks';
import { gmail as gmailApi } from '@googleapis/gmail';
import { oauth2 as oauth2Api } from '@googleapis/oauth2';
import { slot } from './kv.js';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/tasks', // read + mark done
  'https://www.googleapis.com/auth/gmail.readonly',
  'openid',
  'email',
  'profile',
];

const tokens = slot('google-token', () => null);
export const load = () => tokens.load();
export const flush = () => tokens.flush();

export function isConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

// The redirect URI follows the address the app is served from, unless set explicitly.
function makeClient(origin) {
  const redirect = process.env.GOOGLE_REDIRECT_URI || (origin ? `${origin}/auth/google/callback` : undefined);
  return new OAuth2Client({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET, redirectUri: redirect });
}

let client = null;
let clientFor = null;

function authedClient() {
  const current = tokens.get();
  if (!isConfigured() || !current) return null;
  if (client && clientFor === current) return client;
  client = makeClient();
  client.setCredentials(current);
  client.on('tokens', (fresh) => {
    // Google only sends refresh_token on first consent, so merge instead of overwrite.
    const merged = { ...tokens.get(), ...fresh };
    tokens.set(merged);
    clientFor = merged;
  });
  clientFor = current;
  return client;
}

export function isConnected() {
  return Boolean(authedClient());
}

export function authUrl(origin, state) {
  return makeClient(origin).generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES, state });
}

export async function handleCallback(origin, code) {
  const { tokens: fresh } = await makeClient(origin).getToken(code);
  tokens.set(fresh);
  client = null;
  return fresh; // includes id_token, used to sign in to Pinboard as the same person
}

export function disconnect() {
  tokens.set(null);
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
  const { data } = await oauth2Api({ version: 'v2', auth }).userinfo.get();
  return { name: data.name, email: data.email, picture: data.picture };
}

export async function getEvents(days = Number(process.env.CALENDAR_DAYS || 14)) {
  const auth = requireClient();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + days * 86400000);
  const { data } = await calendarApi({ version: 'v3', auth }).events.list({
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
  const api = tasksApiFactory({ version: 'v1', auth });
  const { data: lists } = await api.tasklists.list({ maxResults: 100 });
  const out = [];
  for (const list of lists.items || []) {
    let pageToken;
    do {
      const { data } = await api.tasks.list({ tasklist: list.id, showCompleted: true, showHidden: true, maxResults: 100, pageToken });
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
  const { data } = await tasksApiFactory({ version: 'v1', auth }).tasks.patch({
    tasklist: listId,
    task: taskId,
    requestBody: done ? { status: 'completed' } : { status: 'needsAction', completed: null },
  });
  return data;
}

export async function getMailTasks(query = process.env.GMAIL_QUERY || 'is:starred OR (is:important is:unread newer_than:7d)') {
  const auth = requireClient();
  const gmail = gmailApi({ version: 'v1', auth });
  const { data } = await gmail.users.messages.list({ userId: 'me', q: query, maxResults: 25 });
  const details = await Promise.all(
    (data.messages || []).map((m) =>
      gmail.users.messages.get({ userId: 'me', id: m.id, format: 'metadata', metadataHeaders: ['Subject', 'From', 'Date'] }),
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
