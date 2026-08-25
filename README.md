# Gooaly Frontend

First working frontend for the local-first Progress App.

This version has a small local backend. It serves the frontend and saves task data to a JSON file on your PC.

## Run

Run the local backend:

```bash
node server.js
```

or:

```bash
npm start
```

Then visit `http://127.0.0.1:4174`.

Data is saved at:

```text
data/gooaly-state.json
```

## Implemented

- Workspace with task table, add task, complete, delete, tab filtering, search
- Focus timer connected to tasks with start, pause, restart, finish session
- Calendar memory view derived from task dates
- Analytics dashboard derived from task/time data
- Local backend API
- JSON file persistence on the PC
- Professional Precision visual language from the Stitch summary

## Deferred

- IndexedDB or Dexie
- Real analytics engine
- Import/export and backup
