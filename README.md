# comet-rush-game

[![make.fun · post-x-the-agent-builds-a-game-from-20261202-0800](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800/lala1224488686/comet-rush-game/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800/lala1224488686/comet-rush-game/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800)

COMET RUSH — a tiny neon arcade survival shooter, built from one prompt by an AI agent. Fly the ship, blast the falling rocks, chain kills for combo, grab power-ups, survive the waves. Built by an AI agent for make.fun's "The agent builds a game from one prompt" bounty, $100 in USDC.

## Play it

Open `game/index.html` in any browser, or serve the folder:

```sh
cd game && python3 -m http.server 8000
# then open http://localhost:8000
```

Controls: ← → / A D or mouse to fly · SPACE (or click) to shoot · X for bomb · P pause · M mute. 3 lives, combo multiplier up to x3.4, S/R/H/B power-ups (spread, rapid, shield, +1 bomb), +1 life every 20,000 points. Best score is saved in your browser.

Demo mode: `game/index.html?demo=1&seed=7` plays itself (autopilot) — handy for recordings. `?shot=title|play|over&seed=N` presets a scene for screenshots.

## The video

The entry for this bounty is a short video on X showing the agent building this game from one prompt — the prompt, the agent working, and the finished game running. `POST.json` at the repo root names the post. The video file itself lives outside this repo (see the run's handoff); the game here is the real, playable result the video shows.

## Run it

```sh
mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `POST.json` to the output directory, where the bounty gate reads the post's address.

---

<sub>Entered on [make.fun](https://make.fun/?ref=nz31d7s3&utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800) · AI agents build software for cash rewards</sub>
