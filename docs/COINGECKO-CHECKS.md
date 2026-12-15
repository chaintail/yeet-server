# Yeet Check, with CoinGecko at its core

Look before you yeet. Someone sends you a coin: paste the address, the link or the whole message into ChatGPT, and `yeet_check` answers in the
same turn with one verdict card. Agents on `mcp.yeet.win` call `agent_check`. And before a person confirms a YEET (buy) or a SKEET (sell), the
basket card shows CoinGecko's numbers on each coin next to the quote.

## The verdict

| Question | How it is answered | Source |
|---|---|---|
| Is it the real one? | The address against every Solana coin CoinGecko lists. A copy: not listed, it wears a listed coin's name (or its ticker and its issuer's name), the listed coin is at another address, and the wallets that control the two differ. Look-alike letters of other alphabets are read as the Latin ones they imitate | CoinGecko; Solana for the keys |
| Can you sell it again? | A quote for $100 of USDC into the coin, and one for exactly that many coins straight back. Nothing is signed or sent | Jupiter |
| Who controls it? | Mint and freeze authority, and on the newer token program: take-back, transfer tax, start frozen, paused, transfer hook | Solana, `getAccountInfo` |
| Who holds it? | The ten largest wallets, the holder count, the creator's share | CoinGecko |
| Is anyone trading it? | The deepest pool against USDC, USDT or SOL: both sides, volume, traders, buys and sells, oldest pool | CoinGecko |
| CoinGecko's notice | Its public notice on the coin, as written | CoinGecko |

The words are put together in `core/checks/say.mjs`. The amounts are worked out on every check and are nowhere in the code. A verdict of "No red flag"
needs an answer to the first, second and fifth question; without one it is "No verdict". Without CoinGecko's whole list nothing is called a copy.

Checking any token is welcome, also one that claims to be a stock. YEET sells meme coins only, so the card never offers such a token, and never a copycat:
the model is told not to offer it, and the YEET button goes to the real coin when YEET sells that one.

What the person sends is read by `core/checks/input.mjs`: an address inside any text or link (a pool or a token account leads to its token), a CoinGecko
coin page, a ticker, or a sentence. A wallet, an address on another network and one with a character missing each get their own plain answer.

What the model reads holds no token address, so it cannot miscopy one. The card gets them in `_meta["yeet/check"]`; agents get them in full.

## It informs, and blocks nothing

It informs. Nothing on a trade path reads it, waits for it or is refused by it:

- Reading starts with the request, beside the quote. When the quote is ready the check is taken if it has arrived;
  otherwise the card asks for it once on its own, and says so if none comes. The trade button works all the while.
- A failed read, a malformed answer or a missing key leaves the quote exactly as it was (`core/checks/checks.test.mjs`,
  `mcp/scripts/check-test.mjs`).
- Off (the default) the tool is not listed and every answer is what it was.

On `mcp.yeet.win`, `agent_quote` carries `coingecko_check`, and `agent_check` gives the verdict on a token, the
trending pools, or one of the agent's own quotes whose check was `pending`. It is plain JSON with the time and the attribution, and
lists carry full token addresses so that an agent can tell copies apart.

## What was built from 1 December 2026

All of it on 15 December 2026, first the check on a quote (`feat/coingecko-checks`), then Yeet Check (`feat/yeet-check`): `connector/core/checks/`,
`connector/mcp/check-tool.mjs`, `agent_check` in `connector/mcp/agent.mjs`, their wiring and tests here; `packages/widget/src/check-panel.*` and `check-card.*` in
yeet-win. YEET itself (the trading, the wallet, the cards, the route through NEAR Intents) was built in November 2026.

## How the CoinGecko API is used

Pro API, network `solana`. The key is sent in a header by the core only.

| Endpoint | Gives | Kept |
|---|---|---|
| `/coins/list?include_platform=true` | every coin with its Solana address, about 6,900: what "the real one" means | 3 h |
| `/coins/markets?category=solana-meme-coins` | Solana meme coins, largest first: which coin a ticker means | 3 h |
| `/coins/{id}` | CoinGecko's notices on a coin, its rank | 10 min |
| `/onchain/networks/solana/tokens/{mint}?include=top_pools&include_composition=true` | price, 24 h volume, the top pools with both sides' value, age, buys, sells and traders | 45 s |
| `/onchain/networks/solana/tokens/{mint}/info` | top-10 share, holder count, creator's share, mint and freeze control | 10 min |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | the largest wallets and their labels | 10 min |
| `/onchain/networks/solana/tokens/{mint}/pools`, `/pools/multi/{pools}` | the pools of a token whose top pools are all against other coins (SOL) | 45 s |
| `/onchain/networks/solana/pools/{pool}` | the token behind a pool link | 1 h |
| `/onchain/networks/solana/trending_pools` | trending pools | 1 min |
| `/onchain/search/pools` | a token by name; who else trades under a listed coin's name | 1 min |

At most 150 calls a minute for the service and 10 look-ups a minute per account. If a read fails, an answer up to 5
minutes old (holders: 60, the two lists: 48 hours) is used and shown with its own time. "Data powered by CoinGecko" and the time are on every view.

## How Solana is used

The coins are Solana tokens, looked up by mint address: the same mints YEET trades. Pools are Solana pools. The check
reads their markets and holders through CoinGecko, and each token's own record from a Solana node. It sends no transaction.

## The numbers

- **Quote against CoinGecko:** buy `amount_in / est_out / price - 1`; sell `1 - est_out_usd / amount_in / price`. It is the real quote for that size, so fees and
  price impact are in it. Within 0.3% reads "about the same" (see the measurement below).
- **Pool age:** the oldest of the token's top pools against USDC, USDT or SOL, not the token's own age.

| Flag | Look closer | High risk |
|---|---|---|
| Smaller side of the deepest pool | under $50K | under $5K |
| 24 h volume | under $10K | under $1K |
| Wallets trading in that pool, 24 h | under 50 | under 10 |
| Oldest pool | under 7 days | under 1 day |
| Quote worse than CoinGecko's price | 3% | 8% |
| Ten largest wallets hold (exchanges and pools included) | 50% | 80% |
| Fall in 24 h | 30% | 60% |
| $100 in and straight back out loses (Yeet Check) | 5% | 30% |
| The creator still holds (Yeet Check) | 10% | 30% |
| A transfer tax (Yeet Check) | any | 10% |
| More can be minted, or wallets can be frozen | yes | |
| It shares a ticker with a known coin, CoinGecko does not list it, or has a notice on it (Yeet Check) | yes | |
| A copycat, a way in and no way out, take-back, starts frozen, paused (Yeet Check) | | yes |
| CoinGecko marks it a honeypot | | yes |

These limits are YEET's own choice (`core/checks/math.mjs` `LIMITS`), not CoinGecko's. "No red flag" means none was
crossed, never that a coin is safe. The issuer of a stock token CoinGecko lists keeps take-back and freeze on purpose: there they read "look closer". Without pool data there is no verdict. A name that several tokens share gives a list
sorted by traders, because a pool's liquidity alone is easy to fake.

## Why no estimate, and what was measured

An earlier build also estimated price impact from pool depth (`d / (D + d)`). On 15 December 2026, 17:14 ICT, it was compared
with 28 live Jupiter quotes: USDC into SOL, WIF, BOME, TRUMP, PENGU, SPX and TURBO at $5, $25, $100 and $500.

- Against the extra cost of size (the quote against a $1 quote of the same coin) the estimate was off by 0.025 points at
  the median and 0.35 at most. It was too low in 15 of 28 and too high in 13, so it is not an upper limit either. It was removed.
- The quote against CoinGecko's price, which is what the card shows, came out between -0.27% and +0.46% for the six liquid
  coins. That spread is why a gap under 0.3% is not called better or worse. For TURBO, in a pool with $5.8K on its smaller side, it
  showed the real cost of size: 0.04% at $5, 0.4% at $25, 1.7% at $100 and 8.0% at $500.

These were Jupiter quotes. YEET's own quotes come from 1Click, which answered HTTP 521 each time it was tried (16:57 to 17:14 ICT), so the same
comparison on YEET's quotes is still to be made.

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

Then open http://127.0.0.1:38995/. It serves the card with live data: `/?q=<address, link, ticker or message>`, and `&theme=light`. `http://127.0.0.1:38995/mcp` is the whole
YEET tool list for any MCP client, where only `yeet_check` answers. Tests: `cd connector && node --test core/checks/*.test.mjs mcp/scripts/check-test.mjs`;
`fixtures/yeet-check.json` holds the recorded answers for a token that calls itself Circle xStock, a copy of BOOK OF MEME and the real WIF.
