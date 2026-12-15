# The CoinGecko check

Before a person confirms a YEET (buy) or a SKEET (sell), the basket card shows what CoinGecko's onchain data says about
each coin on Solana, next to the quote. `yeet_check` gives the same look at any Solana token, or the trending pools.

It informs. Nothing on a trade path reads it, waits for it or is refused by it:

- Reading starts with the request, beside the quote. When the quote is ready the check is taken if it has arrived;
  otherwise the card asks for it once on its own, and says so if none comes. The trade button works all the while.
- A failed read, a malformed answer or a missing key leaves the quote exactly as it was (`core/checks/checks.test.mjs`,
  `mcp/scripts/check-test.mjs`).
- Off (the default) the tool is not listed and every answer is what it was.

## What was built from 1 December 2026

Everything on the branch `feat/coingecko-checks`, on 15 December 2026: `connector/core/checks/`,
`connector/mcp/check-tool.mjs`, their wiring and tests here; `packages/widget/src/check-panel.*` and `check-card.*` in
yeet-win. YEET itself (the trading, the wallet, the cards, the route through NEAR Intents) was built in November 2026.

## How the CoinGecko API is used

Pro API, `/onchain`, network `solana`. The key is sent in a header by the core only.

| Endpoint | Gives | Kept |
|---|---|---|
| `/networks/solana/tokens/{mint}?include=top_pools&include_composition=true` | price, 24 h volume, the top pools with both sides' value, age, buys, sells and traders | 45 s |
| `/networks/solana/tokens/{mint}/info` | top-10 holder share, holder count, mint and freeze control | 10 min |
| `/networks/solana/tokens/{mint}/pools`, `/pools/multi/{pools}` | the pools of a token whose top pools are all against other coins (SOL) | 45 s |
| `/networks/solana/tokens/{mint}/trades` | the latest trades (`yeet_check`) | 30 s |
| `/networks/solana/trending_pools`, `/search/pools` | trending pools, a token by name (`yeet_check`) | 1 min |

At most 50 calls a minute for the service and 10 look-ups a minute per account. If a read fails, an answer up to 5
minutes old (holders: 60) is used and shown with its own time. "Data powered by CoinGecko" and the time are on every view.

## How Solana is used

The coins are Solana tokens, looked up by mint address: the same mints YEET trades. Pools are Solana pools. The check
reads Solana through CoinGecko and sends no transaction.

## The numbers

- **Price impact (estimate):** `d / (D + d)`, with `d` the size in USD and `D` the USD value of the smaller side of the
  deepest pool against USDC, USDT or SOL: the loss on a constant-product pool (x*y=k) if the whole trade went there.
  Pool fees are left out. Concentrated pools can do better or worse, and YEET's route need not use that pool.
- **Quote against CoinGecko:** buy `amount_in / est_out / price - 1`; sell `1 - est_out_usd / amount_in / price`. All costs of
  the route are in it.
- **Pool age:** the oldest of the token's top pools against USDC, USDT or SOL, not the token's own age.

| Flag | Look closer | High risk |
|---|---|---|
| Smaller side of the deepest pool | under $50K | under $5K |
| 24 h volume | under $10K | under $1K |
| Wallets trading in that pool, 24 h | under 50 | under 10 |
| Oldest pool | under 7 days | under 1 day |
| Price impact at this size | 1% | 5% |
| Quote worse than CoinGecko's price | 3% | 8% |
| Ten largest wallets hold (exchanges and pools included) | 50% | 80% |
| Fall in 24 h | 30% | 60% |
| More can be minted, or wallets can be frozen | yes | |
| CoinGecko marks it a honeypot | | yes |

These limits are YEET's own choice (`core/checks/math.mjs` `LIMITS`), not CoinGecko's. "No red flag" means none was
crossed, never that a coin is safe. Without pool data there is no verdict. A name that several tokens share gives a list
sorted by traders, because a pool's liquidity alone is easy to fake.

## Switch

`YEET_COINGECKO_CHECKS=on` for core and mcp, `COINGECKO_API_KEY` in the core's env file. Without the key the core reads
nothing. `yeet_check` is this server's own tool, not in the yeet-win contract, so the tools version does not move and nobody connected is
cut off; they see the new tool after they refresh YEET in ChatGPT. The check on a quote needs the new basket card.

## Try it without ChatGPT

Node 24, from the repository root (the second command loads the key from `.env`, see `.env.example`):

```
npm ci --prefix connector
node --env-file=.env scripts/check-preview.mjs
```

Then open http://127.0.0.1:38890/. It serves the `yeet_check` card with live data. Tests: `cd connector && node --test core/checks/checks.test.mjs mcp/scripts/check-test.mjs`.
