# Task Hub

One dashboard for your Google Calendar events, Google Tasks, the Gmail messages that need action, and your Pinboard to-dos.

- **Dashboard:** stat cards, a weekly completion chart, your next meeting, upcoming to-dos, inbox tasks, a daily progress gauge, a time tracker, the people you meet with and today's schedule.
- **Tasks:** every to-do in one list. Ticking off a Google Task marks it done in Google Tasks too.
- **Calendar:** your events and to-dos with due dates, grouped by day.
- **Analytics:** completion rate, completions per day, a breakdown by source, and time entries.
- **Team:** people from your calendar invites, ranked by how many meetings you have with them.
- **Settings:** connection status, Pinboard sync and the time log.

New to-dos you add go to your Pinboard reminders, and Pinboard reminders show up here. The two stay in step both ways.

## Run it

Needs Node 22.9 or newer.

```powershell
cd task-hub
npm install
copy .env.example .env
npm start
```

Open http://localhost:4000. The app runs before Google is set up; you just won't see any Google data until it is.

## Google setup

You need one OAuth client from Google Cloud. It takes about 10 minutes.

### 1. Create or pick a project
Go to https://console.cloud.google.com and create a project (for example "Task Hub"). You can reuse the WhatsApp bot's project if you like, but create a **new Web client** in step 4, because the bot's client is a Desktop type.

### 2. Turn on the three APIs
Go to **APIs & Services > Library**, then search for each of these and click **Enable**:
- Google Calendar API
- Google Tasks API
- Gmail API

### 3. Set up the consent screen
Go to **Google Auth Platform** (labelled **OAuth consent screen** in older consoles).
1. **Branding:** app name `Task Hub` and your email as the support and developer contact.
2. **Audience:** choose **External**, then under **Test users** add the Google account(s) you'll sign in with.
3. **Data access:** add these scopes:
   - `.../auth/calendar.readonly`
   - `.../auth/tasks`
   - `.../auth/gmail.readonly`
   - `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`

### 4. Create the OAuth client
Go to **Clients > Create client** (or **Credentials > Create credentials > OAuth client ID**).
- Application type: **Web application**
- Authorized JavaScript origins: `http://localhost:4000`
- Authorized redirect URIs: `http://localhost:4000/auth/google/callback`

Click **Create** and copy the **Client ID** and **Client secret**.

### 5. Put the keys in `.env`
In `task-hub/.env`:
```
GOOGLE_CLIENT_ID=123456789-abc.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-...
GOOGLE_REDIRECT_URI=http://localhost:4000/auth/google/callback
```
If you change `PORT`, change the redirect URI here and in Google Cloud to match.

### 6. Connect
Restart the app (`npm start`), open http://localhost:4000 and click **Connect Google**.

Google will warn that the app isn't verified. That's expected for a personal app with Gmail access: click **Advanced > Go to Task Hub (unsafe)** and allow access. Your token is saved to `task-hub/data/google-token.json`, which is gitignored.

### Good to know
- **Weekly sign-in in Testing mode:** while the app's publishing status is Testing, Google expires the sign-in after 7 days, so you'll need to click Connect again. To stop that, go to **Audience** and click **Publish app**. For personal use you don't need verification; you'll just keep seeing the unverified-app warning when you sign in.
- **What Task Hub can do with your account:** it reads your calendar and email, and can read your Google Tasks and mark them done or not done. It never sends email or changes calendar events.
- **Which emails show up:** starred messages, plus important unread messages from the last 7 days. You can change this with `GMAIL_QUERY` in `.env`, which accepts any Gmail search.

## Pinboard

Task Hub syncs both ways with your Pinboard app (github.com/fahadali63/pinboard). Each top-level Pinboard reminder appears as a Task Hub to-do, and each to-do you add in Task Hub becomes a Pinboard reminder.

- **What syncs:** title, notes, due date and done. Subtasks, lists, flags and priority stay in Pinboard as they are.
- **Repeating reminders:** ticking one off moves it to its next date, the same as in Pinboard. This uses Pinboard's own recurrence code, copied to `server/pinboard/vendor/`.
- **Due dates:** a to-do with a due date becomes an all-day reminder at 9:00 in your Pinboard timezone.
- **Conflicts:** if the same reminder changed in both apps since the last sync, the later edit wins. Deleting it in either app deletes it in the other.
- **Timing:** changes you make in Task Hub go to Pinboard straight away. Changes made in Pinboard come back on the next sync (every 5 minutes, or click **Sync now**).

### Setup
1. In `task-hub/.env`, set:
   ```
   PINBOARD_ADAPTER=pinboard
   PINBOARD_SUPABASE_URL=      # same as VITE_SUPABASE_URL in Pinboard's .env
   PINBOARD_SUPABASE_ANON_KEY= # same as VITE_SUPABASE_ANON_KEY in Pinboard's .env
   ```
   Both values are public by design. Task Hub never needs the service-role key.
2. Supabase has to accept Task Hub's Google sign-in. Do **one** of these:
   - **Easiest:** use Pinboard's existing Google OAuth client for Task Hub. In Google Cloud, open the client in `VITE_GOOGLE_CLIENT_ID`, add `http://localhost:4000` and `http://localhost:4000/auth/google/callback` (steps 4 and 5 above), enable the three APIs in that project, and use that client's ID and secret in `task-hub/.env`.
   - **Or:** keep a separate Task Hub client and add its Client ID in Supabase under **Authentication > Sign In / Providers > Google > Client IDs**. Separate multiple IDs with commas.
3. Restart and click **Connect Google**. That one sign-in connects both Google and Pinboard, as the same account you use in Pinboard.

Task Hub signs in to Pinboard as you, so Pinboard's row level security still applies: it can only see and change your own reminders. Reminders kept in Pinboard's no-account mode live only in that browser, so they can't sync. Sign in to Pinboard first.

## Deploy on Netlify

Task Hub is set up to deploy as a Netlify project with `task-hub/` as the base directory:

- `public/` is served as static files.
- `netlify/functions/api.mjs` serves every `/api` and `/auth` route.
- `netlify/functions/pinboard-sync.mjs` runs the Pinboard sync every 5 minutes.
- To-dos and sign-in tokens are kept in Netlify Blobs (store `taskhub`).

**Access:** keep **team login** on for all deploys (Project configuration > Access & security > Visitor access). Only people logged in to your Netlify team can open the site. The API also refuses any request without a Netlify login, so if protection is ever switched off, your data stays locked.

**Environment variables** (Project configuration > Environment variables):

| Name | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | From your Google OAuth client |
| `GOOGLE_CLIENT_SECRET` | From your Google OAuth client. Mark it as secret. |
| `PINBOARD_ADAPTER` | `pinboard` |
| `PINBOARD_SUPABASE_URL` | Same as Pinboard's `VITE_SUPABASE_URL` |
| `PINBOARD_SUPABASE_ANON_KEY` | Same as Pinboard's `VITE_SUPABASE_ANON_KEY` |

Don't set `GOOGLE_REDIRECT_URI` on Netlify: the app works it out from the site address. In Google Cloud, add the site to your OAuth client:

- Authorized JavaScript origin: `https://<your-site>.netlify.app`
- Authorized redirect URI: `https://<your-site>.netlify.app/auth/google/callback`

After changing environment variables, redeploy.

## Where data lives

| What | Where |
|---|---|
| Your to-dos | `data/todos.json` locally, Netlify Blobs when deployed |
| Google sign-in token | `data/google-token.json` locally, Netlify Blobs when deployed |
| Pinboard sign-in | `data/pinboard-session.json` locally, Netlify Blobs when deployed |
| Time tracker log | Your browser's local storage |

`data/` and `.env` are gitignored.
