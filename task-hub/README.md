# Task Hub

One dashboard for your Google Calendar events, Google Tasks, the Gmail messages that need action, and your Pinboard to-dos.

- **Dashboard:** stat cards, a weekly completion chart, your next meeting, upcoming to-dos, inbox tasks, a daily progress gauge, a time tracker, the people you meet with and today's schedule.
- **Tasks:** every to-do in one list. Ticking off a Google Task marks it done in Google Tasks too.
- **Calendar:** your events and to-dos with due dates, grouped by day.
- **Analytics:** completion rate, completions per day, a breakdown by source, and time entries.
- **Team:** people from your calendar invites, ranked by how many meetings you have with them.
- **Settings:** connection status, Pinboard sync and the time log.

New to-dos you add are saved in Task Hub and pushed to Pinboard. Changes made in Pinboard come back on every sync (every 5 minutes by default), so the two stay in step.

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

Pinboard runs through an adapter (`server/pinboard/`). The sync engine is built and tested: new items, edits and deletions go both ways, and when the same item changes on both sides, the newer edit wins. The adapter for your actual Pinboard isn't wired in yet. Until it is, `PINBOARD_ADAPTER=none` and to-dos stay in Task Hub. See `server/pinboard/README.md` for the adapter contract.

## Where data lives

| What | Where |
|---|---|
| Your to-dos | `data/todos.json` |
| Google sign-in token | `data/google-token.json` |
| Time tracker log | Your browser's local storage |

`data/` and `.env` are gitignored.
