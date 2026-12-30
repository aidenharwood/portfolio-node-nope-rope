# Nope Rope

A co-op game for one to six snakes, in the browser, on a computer or a phone. Start a nest, send round the four-letter code, and slip out of the house before Keith notices you aren't a draught excluder.

- **You are the whole snake.** Your body follows your head, and it's long, floppy and in the way. Rear up, climb the curtains, squeeze under doors, and bridge a gap for your friends.
- **You have two ends.** Bite with one, curl round things with the other. Snakes can bite each other's tails to make a longer snake.
- **What you swallow stays swallowed.** Snacks earn a bonus, but a lump in the middle won't fit under a door.
- **Keith sees you, eventually.** Keep still and he'll probably decide you're a belt. Move and he'll put you back in your tank, unless a friend trips him up or bites his ankles first.
- **Shed and carry on.** Everyone who gets out by sunrise picks from three perks. If nobody does, it's back to night one.

Every house, model, texture and sound is generated in code. The only assets are two fonts.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5200. Open it in a second window to be your own friend.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the game server and the client with hot reloading |
| `npm test` | Runs the tests |
| `npm run typecheck` | Checks the types |
| `npm run build` | Builds the client into `dist` |
| `npm start` | Serves the built game on port 7480 |

`PORT` changes the server's port and `MAX_LOBBIES` (12) how many nests can play at once. A full nest of six takes about 0.6 ms of each 16 ms step on a desktop processor.

## How it works

| Folder | Job |
|---|---|
| `src/shared` | The snake's body, the house and its furniture, what can be grabbed, rules and message types. Runs on both sides. |
| `src/server` | Lobbies, everything loose in the house (Rapier), Keith, Susan the cat, and serving the built client |
| `src/client` | Drawing (three.js), sound, voice, keyboard, mouse and touch controls, and menus |

A snake is a chain of balls in `src/shared/snake.ts`. Joints that rest on something push along the body, so it follows its own head like a train, and up to about half of it can hold itself in the air as long as the rest is on something.

The server runs each house at 60 steps a second and sends 20 snapshots a second. Browsers send only key presses and where they're looking. Your own snake is predicted with the same code the server runs, so it responds at once and agrees with the server. Everything else is drawn a tenth of a second in the past, so it moves smoothly.

A house is sent as a seed, and both sides build the same one from it.

Voice is Opus through the same WebSocket, passed on only to snakes within 16 metres. That needs no other service and shows nobody anyone else's address. Nothing is recorded.

On a phone the left thumb steers and the right thumb looks, with buttons for the rest. Phones get fewer lights, smaller shadows and a lower resolution if they can't keep up.

Lobbies live in memory. A nest's code works until a minute after the last snake leaves, or until the server restarts.

## Deploy it

It runs at `games.aidenharwood.uk/nope-rope/` through the pipeline in [portfolio-games](https://github.com/aidenharwood/portfolio-games), whose README has the steps. Every push to `main` is tested, built and released.

It has to stay at one replica, because a lobby lives in one process.
