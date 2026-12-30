# Bingo musical

A Spanish-language musical bingo for a party, played from each guest's phone. A separate Cloudflare Worker
(`bingo-musical`), unrelated to the apartment analyzer.

- `songs.js`: the 90 songs (category, title, artist, Deezer track id).
- `worker.js`: serves the page and keeps each room in a Durable Object (cards, marks checked on claim, score).
- Scoring: each player answers every song (tap it, or "No la tengo"); up to 1000 or 500 points, halving over 30 s;
  line +1000, bingo +3000; leaderboard every 5 songs.
- `index.html`: the whole client. The host's phone plays Deezer's 30-second previews.
- `NAMES` (Worker variable, optional): `[["Name", team], …]` shows one-tap name buttons. Keep real names out of this repository.

Run it with `npx wrangler dev -c bingo/wrangler.jsonc`. Deploy with `npx wrangler deploy -c bingo/wrangler.jsonc --keep-vars`.
