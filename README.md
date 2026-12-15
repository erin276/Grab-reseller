# Grab

A phone-first thrift scanner for Erin. Point it at a shelf or one item. It names what's in the photo, checks recent eBay **sold** prices, and shows a short **Grab these** list: only the pieces that can net at least $10 after fees, shipping, and the thrift price.

It is an installable PWA. Big buttons, a camera capture, and results aimed at someone standing in a store.

## What she sees

1. **Scan a shelf** — one or more photos of a rack or shelf (books, CDs, VHS, DVDs, clothes, decor). Grab reads them in one pass, checks sold comps for the items that might clear the bar, and returns a ranked list. Each grab has a number on the photo and a plain position such as "top shelf, 3rd from left." Everything else is collapsed under Skipped.
2. **Check one item** — photos of the piece, especially the brand / size / material label. The answer is a large **YES** or **NO**: can it net the threshold? Brand, type, size, material, and era are on the card.

Each recommended item (and every single-item check) includes:

- Estimated sold price, fees, shipping, thrift cost, and **net**
- Confidence: high, medium, or low, and how many comps that came from
- Up to four recent eBay sold comps: photo, title, sold price, shipping when eBay showed it, sold date, and a link to that listing. If fewer than four exist, Grab says so.
- A link to the eBay sold-listings search, so she can verify with one tap
- After the list is on screen, active listing counts and price ranges for **eBay**, **Poshmark**, and **Etsy**, each with a search link. A source that fails shows **unavailable** and does not hold up the list. Loose title matches are labeled.

The thrift price is set once per scan (chips from $1 to $5, or any other amount) and can be edited on each card. Net updates immediately.

Scans are kept on the phone (local storage), not on the server. The server does not store photos.

## Profit math

```
fees = sold price × fee rate + per-order fee
net  = sold price − fees − shipping − thrift price
```

Defaults:

| Setting | Default |
| --- | --- |
| Threshold | $10 |
| Final value fee | 13.25% of the sold price |
| Per-order fee | $0.40 |
| Thrift price | $2, editable per item |

Shipping defaults use USPS prices effective October 4, 2026. Edit them in Settings.

| Category | Default | Why |
| --- | --- | --- |
| Books, CDs, DVDs, VHS | $4.39 | Media Mail, 1 lb |
| Vinyl | $5.13 | Media Mail, 2 lb |
| Clothes, toys, other | $8.55 | Ground Advantage commercial, 1 lb, zone 4 |
| Electronics | $10.05 | Ground Advantage retail, 1 lb, a nearby zone |
| Shoes, decor | $12.00 | Heavier Ground Advantage estimate |

Example, which the unit tests lock in: a book sold for **$30.00**, Media Mail **$4.39**, thrift price **$2.00**.

- Fees = 30 × 0.1325 + 0.40 = **$4.38**
- Net = 30 − 4.38 − 4.39 − 2 = **$19.23** → grab

The sold price is the median of recent sold comps (or the vision model's guess when no comps come back, labeled **estimate, no comps**). Fees are calculated on the item price only. eBay also charges the final value fee on shipping the buyer pays; if she charges buyers for shipping, she can raise the fee percent in Settings.

A grab sorts comp-backed items by net, then estimates. An estimate never outranks a real comp.

## Why it's fast

Target is roughly 10–20 seconds in the store. The phone waits up to 90 seconds if vision is slow, and shows "Reading shelf…" then "Checking comps…" while it works.

1. The phone shrinks photos to a 1600px long edge, JPEG quality about 0.8, before upload.
2. One vision call names every readable item across the photos. It does not research them one by one.
3. Sold comps run for the 5 items with the highest likely sold price, in parallel. The model's "might clear" flag does not block a lookup. Each CompSniper call asks for 30 sales and gives up after about 12 seconds. A repeat of the same keyword uses the 10-minute cache and does not spend another request.
4. The grab list, including the four sold comps, is returned in that response.
5. eBay, Poshmark, and Etsy counts load afterward, and only for recommended items (plus every single-item check). Each CompSniper lookup is another request. A slow source becomes "unavailable" and the others still fill in.

## Sold comps

eBay does not give new developers an API for sold listings (checked December 2026):

| Source | What it returns | Can Erin use it? |
| --- | --- | --- |
| Marketplace Insights | Sold history | No. Limited release, not open to new apps. |
| Finding API `findCompletedItems` | It used to | No. Decommissioned February 4, 2025. |
| Browse API | Active listings only | Optional fallback if CompSniper is not set. |
| Sold-search HTML | Sold listings | Often **403** from cloud and datacenter IPs. Last resort before an estimate. |

Grab asks for sold prices in this order:

1. **CompSniper** `GET https://api.compsniper.com/v1/scrape` when `COMPSNIPER_API_KEY` is set. Parameters: `keyword`, `ebaySite=ebay.com`, `sold=true`, `count=30`, `relevance=true` (drops lots, parts, and wrong models). The estimated sold price is `summary.median`. The card shows the `p25`–`p75` range. `summary.count` is the number of comps. Confidence is high at 20 or more, medium at 5–19, and low below 5. The first four `items` are the comp cards (`soldPrice`, title, `shippingPrice`, `endedAt`, `url`, `thumbnailUrl`). `matchQuality: "similar"` is labeled close matches, not an exact hit. A 429 or 503 waits for `Retry-After` and retries once inside the 12 second budget. A 400 or `quota_exceeded` is not retried. Quota shows as **CompSniper quota used up**.
2. **SoldComps.io** when `SOLDCOMPS_API_KEY` is set and CompSniper did not answer. Each card that uses it links "Sold data by SoldComps.io".
3. The public eBay sold-search page, which many cloud hosts block.
4. The vision model's price, labeled **estimate, no comps**, with the eBay sold search still one tap away.

Keywords stay short: brand plus model, or title plus author or artist. Extra words remove matches. A shelf scan checks at most **5** items, the ones most likely to be worth money, so a full shelf costs at most 5 CompSniper requests. The free plan is **100 requests a month**. Starter is **$9 for 2,000**. Growth is **$29 for 10,000**. Failed requests are not charged. Active-listing lookups are separate requests and run only for grabs and single-item checks. Results are cached for 10 minutes, and a repeated keyword does not spend another request.

Photo search (`POST /v1/scrape/image`) can identify an item from a picture and return sold comps in one call. It costs 2 requests and is a possible future for single-item mode. Grab does not use it yet. The shelf scan still names items with the vision model, then looks up short keywords.

## Active listings

These never block the grab list.

| Marketplace | How | If it fails |
| --- | --- | --- |
| eBay | CompSniper `GET /v1/scrape?sold=false` with the same key. Browse API (`EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET`, Production keyset) only if that call fails or the key is absent. | "CompSniper quota used up", "Timed out", or "unavailable". The search link still works. |
| Etsy | Open API v3 `GET /v3/application/listings/active`. Header is `x-api-key: KEYSTRING:SHARED_SECRET` (the shared secret has been required since February 9, 2026). CompSniper does not cover Etsy. | Same pattern. |
| Poshmark | CompSniper `GET /v1/poshmark/listings` when the key is set, then the public search JSON (`/vm-rest/posts`). | **Unavailable** only if both fail. |

Counts and the low / high / median come from the sample those calls return. If the marketplace reports more listings than the sample, the card says the range is from that sample. A match that doesn't share the brand or the distinctive words is marked **Loose matches**. Poshmark stops counting at 10,000 and the card says so.

## Keys

Copy `.env.example` to `.env`. Restart the server after changing it. If the vision key is missing, the app opens on a setup screen with these same links instead of the scanner.

| Variable | Required | Where to get it |
| --- | --- | --- |
| `GEMINI_API_KEY` | One of the two vision keys | [Google AI Studio](https://aistudio.google.com/apikey). Model defaults to `gemini-3.5-flash-lite` (`GEMINI_MODEL` overrides). If that model returns 503, Grab retries with backoff and then calls `gemini-3.6-flash` (`GEMINI_FALLBACK_MODEL` overrides). |
| `OPENAI_API_KEY` | One of the two vision keys | [OpenAI API keys](https://platform.openai.com/api-keys). Model defaults to `gpt-4.1-mini` (`OPENAI_VISION_MODEL` overrides). |
| `VISION_PROVIDER` | No | `gemini` or `openai` if both keys are set. Gemini is the default. |
| `COMPSNIPER_API_KEY` | Strongly recommended | [CompSniper](https://compsniper.com). Keys start with `cs_`. Free plan 100 requests a month, Starter $9 for 2,000, Growth $29 for 10,000. |
| `SOLDCOMPS_API_KEY` | No | [SoldComps.io](https://www.soldcomps.io). Used only when CompSniper does not answer. |
| `EBAY_CLIENT_ID` | No | [eBay developer keys](https://developer.ebay.com/my/keys). Production App ID. Fallback for active eBay counts. |
| `EBAY_CLIENT_SECRET` | With the client id | Production Cert ID (Client Secret) on that same keyset. |
| `ETSY_KEYSTRING` | No | [Etsy Your Apps](https://www.etsy.com/developers/your-apps). |
| `ETSY_SHARED_SECRET` | With the keystring | Shared secret on that app. |
| `APP_PASSWORD` | Before a public deploy | Any password. The phone asks for it once and sends it with each scan. Leave blank on your own machine. |
| `PORT` | No | Defaults to `8787`. |

Photos are sent to whichever vision provider you configure. They are not written to disk.

## Local setup

Node 20 or newer.

```bash
cp .env.example .env
# fill in at least one vision key, and COMPSNIPER_API_KEY for real sold prices
npm install
npm test
npm run dev
```

Open http://localhost:5173. The API is on port 8787 and the dev server proxies `/api` to it.

`npm test` checks the profit math, the sold-comps JSON mapping, and the eBay HTML parser. `npm run typecheck` checks the client and the server.

On a phone, the camera button needs a secure context. `localhost` is fine on the phone itself. A LAN address over plain HTTP can block the camera; use **Add from photos**, or deploy with HTTPS and use **Take photo**.

### Install on an iPhone

Deploy with HTTPS (below), open the site in Safari, tap Share, then **Add to Home Screen**. The icon is Grab and it opens full screen. The service worker caches the app shell so the screen paints if the store Wi-Fi is bad. Scans still need a network connection.

## Deploy

A shelf scan can take up to about 90 seconds when the vision service is slow, so use a normal Node host, not a 10-second serverless limit. The phone and the server share that budget. Opening the app pings `/api/health` so a free-plan cold start can finish while the photo is framed.

The container listens on `8787` and serves the built PWA plus the API. Set the environment variables in the host's dashboard. Do not bake `.env` into the image.

```bash
docker build -t grab .
docker run --env-file .env -p 8787:8787 grab
```

### Render

`render.yaml` is a Blueprint for a free Node web service in Ohio. In the Render dashboard, create a Blueprint from this repo (branch `main`). Render will ask for these values; they are not stored in the file:

- `GEMINI_API_KEY`
- `COMPSNIPER_API_KEY`
- `ETSY_KEYSTRING`
- `ETSY_SHARED_SECRET`
- `APP_PASSWORD`

| | |
| --- | --- |
| Node | 22 (`NODE_VERSION` and `engines.node`) |
| Build | `npm ci && npm run build` |
| Start | `npm start` (`NODE_ENV=production tsx src/server/index.ts`, listens on `PORT`) |
| Health check | `/api/health` |

Set `APP_PASSWORD` before the service is public. Scans, price checks, and marketplace lookups all require it.

### Fly.io

`fly.toml` is included. Set a real app name, then:

```bash
fly launch
fly secrets set GEMINI_API_KEY=... COMPSNIPER_API_KEY=... APP_PASSWORD=...
fly deploy
```

Add the eBay and Etsy secrets the same way if you want active-listing counts.

## Project layout

- `src/client` — the PWA (Vite, React)
- `src/server` — the API (Hono). Keys are read here only.
- `src/shared` — profit math, categories, and the types both sides use

`GET /api/health` reports which integrations are configured, without revealing key values. `POST /api/scan` runs a shelf or single-item scan. `POST /api/quote` checks sold comps for one item already named. `POST /api/competition` loads one marketplace (`ebay`, `poshmark`, or `etsy`) for one item.
