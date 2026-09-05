# Gooaly

A private, local-first progress and task app. It runs entirely on your own
computer — no accounts, no login, no cloud, and no paid services. Your task
data is saved to a plain JSON file on your PC.

## Requirements

- [Node.js](https://nodejs.org) (any recent version). This is the only thing
  you need to install, and it is free.

## Run

From this folder, start the local server:

```bash
node server.js
```

or:

```bash
npm start
```

Then open `http://127.0.0.1:4174` in your browser. The app opens straight into
your workspace — there is nothing to sign in to.

> **Important:** Run the app with `node server.js` and open it at
> `http://127.0.0.1:4174`. That is what saves your tasks to the JSON file on
> your PC. If you open `index.html` some other way (double-clicking it, or a
> "Live Preview"/"Live Server" tool), the file won't be written — but your data
> is still kept safe in the browser's own storage as a backup (see below).

## Where your data lives

Your tasks are saved in two places so they always survive a page refresh:

1. **A file on your computer (primary):**

   ```text
   data/gooaly-state.json
   ```

   This is written by the local server whenever you run `node server.js`. It is
   the copy you can back up and move between computers.

2. **The browser's own storage (automatic backup):** used whenever the local
   server isn't running, so your data never disappears on refresh.

The status badge in the top bar tells you which one is active: **"Saved to
file"** means it was written to `data/gooaly-state.json`, and **"Saved in
browser"** means the server wasn't reachable so only the browser backup was
updated. If you start with data in the browser and later run `node server.js`,
that data is written into the file automatically.

To back up your data, run the app with `node server.js` and copy
`data/gooaly-state.json` somewhere safe. To move to another computer, copy that
same file across (keep it at `data/gooaly-state.json`).

## Features

- Workspace with task table: add, complete, delete, tab filtering, and search
- Focus timer connected to tasks: start, pause, restart, finish session
- Calendar memory view derived from task dates
- Analytics dashboard derived from task/time data
- Fully offline local storage: a JSON file on the PC, plus a browser backup

## Notes

- This app previously used a hosted Supabase database with email/password
  accounts. That has been removed — the app is now 100% local and free, with no
  external database or network dependency.
- Because there are no accounts, anyone who can open the app on this computer
  can see the data. Keep the folder where you'd keep any other personal file.
