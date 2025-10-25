# Premier-style Leaderboard App

A small Node.js + Express app to register teams, enter match results, and view a Premier League-style table.

## Features

- Register teams
- Add match results (home/away)
- Leaderboard sorted by points, goal difference, then goals scored

## Setup

1. Ensure Node.js 18+ is installed.
2. In a terminal in this folder, install dependencies:

```bash
npm install
```

3. Start the server (with auto-reload):

```bash
npm run dev
```

Then open http://localhost:3000

## Scripts

- `npm start` – run server
- `npm run dev` – run with nodemon

## Data storage

- JSON file at `data/db.json`. Safe for local dev/testing.
