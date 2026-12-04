# Daily Collision

![Daily Collision](docs/images/hero.png)

**Reconstruct today's particle collision.** A daily logic puzzle for Reddit, built on [Devvit Web](https://developers.reddit.com/docs) by [Brando Marzio Sabatini](https://www.linkedin.com/in/brandosabatini/).

**▶ Play in your browser: [brandosabatini.github.io/daily-collision](https://brandosabatini.github.io/daily-collision/)** (a standalone version, no Reddit account needed)

Every day at 00:00 UTC a new collision event lands in the subreddit. You see what a particle detector sees: a ring of hits and nothing else. Your job is to join the hits into the particle tracks that made them, and to avoid the **ghost tracks**: hits that line up by chance.

Made for [Reddit's Game of the Day Hackathon](https://redditgameofday2026.devpost.com/) (2026).

> **Simulated events.** The LHC has been in [Long Shutdown 3](https://ats-news.web.cern.ch/?p=2009) since June 2026 while it is rebuilt as the High-Luminosity LHC. Until beams return, every collision in this game is generated, not recorded.

## How to play

![How it plays](docs/images/gameplay.png)

![Collision flash, particles running out to the calorimeter, a ghost track, and the final reconstruction](docs/images/effects.png)

No physics needed: the first time you open it, a playable one-minute training walks you through it in four small steps.

- **Connect the dots.** Two particles collided in the centre. Each piece that flew out left one dot on every ring. Tap two dots to draw its track.
- **Tracks curve evenly.** A track moves the same amount from ring to ring. Tap a dot and dashed lines show every track that fits through it.
- **Watch for ghosts.** Some dots line up by accident. There are exactly *N* real tracks and they never share a dot, so only one set fits.
- **Drawing is free, checking is not.** Press Check: real tracks lock in green, and any check that holds a ghost costs one of your three lives. One hint per event.
- **Practice levels.** After the daily event, play endless Easy, Medium and Hard events. They never touch your streak or the leaderboard.

| Training | How to play | Practice |
| --- | --- | --- |
| ![Training](docs/images/phone-training.png) | ![How to play](docs/images/phone-help.png) | ![Practice levels](docs/images/phone-practice.png) |

A week of events runs from gentle to brutal:

![A week of physics](docs/images/week.png)

| Day | Event | Tracks | What to look for |
| --- | --- | --- | --- |
| Mon | Minimum bias | 4 | A quiet warm-up |
| Tue | W boson | 5 | One stiff muon |
| Wed | Z boson | 5 | Two muons, back to back, opposite charge |
| Thu | Top pair | 6 | Curly tracks everywhere |
| Fri | Di-jet | 6 | Crossings and more ghosts |
| Sat | Pile-up | 7 | A busy, noisy crossing |
| Sun | Higgs Sunday | 8 | Four golden muons in a crowd |

## Reddit features

<img src="docs/images/feed-preview.png" alt="The post in the Reddit feed" width="560">

- **A post a day.** A scheduled job creates the day's post at 00:00 UTC. Old posts stay playable as an archive.
- **Inline preview.** The feed card shows the day's live event display, the event type, its difficulty, your streak and how many people have played.
- **Streaks and flair.** Finishing today's event keeps your streak. Your subreddit flair shows a rank named after real roles in an LHC collaboration (Summer Student, PhD Student, Shifter, Shift Leader, Run Coordinator, Spokesperson) and your streak.
- **Comments.** "Comment my result" posts your result grid as *you*, only when you press it. A bare result replies under one pinned results comment; add your own words and it goes top level, so the main thread stays a real conversation.
- **Community stats.** After you finish you see how many players finished clean or with one, two or three ghosts, and which ghost track fooled the most people (drawn on the board).
- **Leaderboard.** Fewest ghosts first, then fastest time.
- **Join the community** button, kept separate from every other action.
- Logged-out players can play the whole event; logging in saves a streak and flair.

## Web version

The same game runs outside Reddit as a static site: [brandosabatini.github.io/daily-collision](https://brandosabatini.github.io/daily-collision/). It uses the same puzzle engine in the browser, keeps progress and streaks in local storage, and adds `?date=YYYY-MM-DD` to replay any past event. Reddit-only features (comments, flair, leaderboard, community stats) live in the Reddit version.

```bash
npm run build:web      # builds dist/web
npm run preview:web    # serves it locally
```

A GitHub Actions workflow builds and publishes it to GitHub Pages on every push to `main`.

## The puzzle engine

Everything lives in [`src/shared/puzzle.ts`](src/shared/puzzle.ts) and is deterministic: the same date always gives the same event.

1. Place the day's real tracks (golden muons first, in opposite-charge pairs).
2. Plant ghosts: a ghost is a line through one hit of one real track and one hit of another, completed with extra noise hits. Because every ghost crosses **at least two** real tracks, you can never swap one in for a real track and still have a full set.
3. Add random noise.
4. Enumerate every possible track in the event and count the ways to choose *N* that share no hit, with a small backtracking solver. Keep the event only if there is **exactly one** answer and the number of ghosts fits the day's difficulty.

The tests generate a full year of events and check every one for a unique answer, ghost count, charge balance and that the solver agrees with the generator.

The answer never leaves the server: the client gets only the hits, and checks go through `/api/attempt`.

## Project layout

```
src/shared/puzzle.ts     puzzle generator, solver, checker, ranks (with tests)
src/shared/api.ts        types shared by client and server
src/server/              Hono server: API, Redis state, daily scheduler, menu, triggers
src/client/splash.*      inline view shown in the feed
src/client/game.*        expanded game view
src/client/Detector.tsx  SVG event display
src/client/web/          standalone web build: in-browser game server and Devvit stand-ins
devvit.json              Devvit configuration (entry points, scheduler, permissions)
```

## Develop

Requires Node.js 22.6 or newer and a Reddit account.

```bash
npm install
npm run test:unit      # puzzle engine tests
npm run test:types     # TypeScript
npm run lint
npm run login          # devvit login
npm run dev            # devvit playtest in your test subreddit
npm run deploy         # type check, lint, devvit upload
```

Moderators get two subreddit menu items: **post today's event** (does nothing if it exists) and **new demo post**.

## About the author

I'm **[Brando Marzio Sabatini](https://www.linkedin.com/in/brandosabatini/)**, a computing infrastructure engineer in the data-acquisition group of a large LHC experiment, where I keep the online computing cluster healthy and observable. Before that I ran data-centre operations for weather-satellite missions, supported enterprise storage across EMEA, and wrote *Kubernetes for Absolute Beginners* (Apress). Every day the detector I work on turns collisions into hits, and software turns hits back into particles. Daily Collision is that job, shrunk to a coffee-break puzzle.

Fan project. Not affiliated with or endorsed by CERN or any experiment. Physics is simplified for play.

## License

Copyright (C) 2026 Brando Marzio Sabatini.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).
