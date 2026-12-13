# Pinboard adapters

The app talks to Pinboard only through an adapter, so the sync engine never changes when the Pinboard side does.

An adapter is a module that default-exports an object with:

| Method | Returns | Purpose |
|---|---|---|
| `name` | string | Shown in the UI |
| `isReady()` | boolean | True once its keys are set |
| `list()` | `Promise<PinboardItem[]>` | Every to-do currently in Pinboard |
| `create(todo)` | `Promise<PinboardItem>` | Add a to-do to Pinboard |
| `update(pinboardId, todo)` | `Promise<PinboardItem>` | Push title, notes, due or done changes |
| `remove(pinboardId)` | `Promise<void>` | Delete it in Pinboard |

`PinboardItem` is `{ id, title, notes, due, done, updatedAt }` where `due` is `YYYY-MM-DD` or null and `updatedAt` is an ISO timestamp.

`pinboard.js` is the adapter for the Pinboard app. It may also expose `configured()`, `account()`, `connectWithGoogleIdToken(idToken)` and `disconnect()`, which the server uses for sign-in.

To add one: create `server/pinboard/<name>.js`, register it in `server/pinboard/index.js`, then set `PINBOARD_ADAPTER=<name>` in `.env`.
