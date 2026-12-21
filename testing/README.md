# Testing

A throwaway local instance of the app with accounts that are already logged in, for trying a change without Docker, a real account or your own browser. It has its own Postgres, uploads folder and browser profiles, all in `testing/.data`. The project's `.env`, database and `uploads` are never touched.

Once per machine:

```sh
npm install --prefix testing
npx --prefix testing playwright install chromium
```

Then, from the project root:

| Command                          | What it does                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run test:app`               | Builds the app and serves it on port 3000 until Ctrl+C. `-- --no-build` reuses the last build, `-- --reset` deletes the old test data first. |
| `npm run test:app:seed`          | Replaces the test data with two accounts, `alice` and `bob`, that share a verified DM with 80 messages (long texts and pictures included).   |
| `npm run test:app:check`         | Checks where the chat ends up when it opens and reconnects, and which pushes show a notification. Takes about 40 seconds.                    |
| `npm run test:app:open -- alice` | Opens a window logged in as `alice` (or `bob`).                                                                                              |

Good to know:

- It serves the production build, because the service worker and the socket behave differently in `vite dev`. After changing the app, restart `test:app`.
- An account only works together with its browser profile, that is where its master key is. A profile can only be open once, so close the window from `test:app:open` before running the check.
- New scripts can use `openProfile` from `lib.mjs` and the helpers in `chat.mjs`.
- Pushes in the check are handed to the service worker directly. Real delivery through Google's push service is not covered.
