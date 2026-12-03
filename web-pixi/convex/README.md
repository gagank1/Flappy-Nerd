# Blinky Bird accounts and scores

Run `npx convex dev` from the parent `web-pixi` directory. The CLI writes the frontend deployment URL to the ignored `.env.local`. For a disposable local backend without an account, run `CONVEX_AGENT_MODE=anonymous npx convex dev`.

For local play, set the frontend origin on the development deployment with `npx convex env set SITE_URL http://localhost:5173`. Open the game on that hostname. Production defaults to `https://bird.kaushikcodes.com`.

For passkey integration tests, use a disposable local deployment. The suite creates players and scores. While the backend is running, run these commands from `web-pixi`. Substitute the local API port printed by Convex if it differs.

```sh
npx convex env set SITE_URL http://localhost:4178
BLINKY_TEST_CONVEX_URL=http://127.0.0.1:3210 PLAYWRIGHT_CHANNEL=chrome npm test
npx convex env set SITE_URL http://localhost:5173
```

The public score query returns up to ten positive personal bests. The server records the time of each improvement for tie ordering. Scores are reported by the game. Convex Auth verifies passkeys, resolves usernames, and owns the private credential records.
