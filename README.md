# PQC Origin Check

A small, stateless Cloudflare Worker that:

1. Takes a customer's **Account API Token** + **Zone ID**.
2. Lists that zone's DNS hostnames (`A`/`AAAA`/`CNAME` records only).
3. Lets the user select which hostnames to test.
4. Checks each selected hostname's **client&rarr;Cloudflare** Post-Quantum TLS support via
   [Cloudflare Radar's public API](https://developers.cloudflare.com/api/resources/radar/subresources/post_quantum/subresources/tls/methods/support/).
5. Lets the user export the results as a CSV (comma-delimited, opens in both Excel and Google
   Sheets).

## What this does and does not test

This checks the **client&rarr;Cloudflare** leg only: Radar actively connects to the given
hostname and reports which TLS 1.3 key exchange group it negotiated. For a hostname proxied by
Cloudflare, that means it is testing the edge-facing connection, not reaching behind the proxy to
the customer's real origin server. It does **not** verify whether Cloudflare's own connection to
the origin uses post-quantum key exchange - that capability (an on-demand, customer-triggered
origin scan) does not exist as a callable Cloudflare API today.

## Zero data retention

This Worker has **no bindings** - no KV, D1, R2, Durable Objects, or Queues (see
`wrangler.jsonc`). It is a pure request/response pass-through:

```
Browser --/api/list-hosts--> Worker --Cloudflare DNS Records API (customer's token)--> Worker --> Browser
Browser --/api/verify------> Worker --Radar PQ TLS support API (this app's own token)-> Worker --> Browser
```

- The customer's Account API Token is read from the request body, used for exactly one outbound
  call (`src/cloudflare-dns.ts`), and never referenced again.
- Scan results are held in browser memory only. CSV export (`src/ui/page.ts`) builds the file and
  triggers a download entirely client-side - it never makes another request to the server.
- No `console.log` of request bodies, tokens, hostnames, or results anywhere in this codebase.
- Refreshing the page clears everything; there is no `localStorage`/`sessionStorage`/cookie usage.

## Two separate tokens, cleanly separated

| Token | Used for | Where it lives |
|---|---|---|
| Customer's Account API Token | Listing DNS records for one zone (`/api/list-hosts`) | Pasted into the browser form, held in-memory for one request |
| This app's own Radar-scoped token | Checking PQ TLS support (`/api/verify`) | `wrangler secret put RADAR_API_TOKEN`, never seen by the customer |

Recommend the customer scope their token to just `Zone:DNS:Read` (+ `Zone:Zone:Read`) for the one
target zone, and revoke it after use.

## Local development

```bash
npm install
npm run cf-typegen  # generates worker-configuration.d.ts (git-ignored, required for `tsc`/editor types)
npm run dev         # wrangler dev - local server at http://127.0.0.1:8787
npm test            # unit tests (cloudflare-dns.ts, radar-pqc.ts)
npm run typecheck
```

Re-run `npm run cf-typegen` any time `wrangler.jsonc` changes (e.g. if a binding is ever added).

`/api/verify` returns a `500` ("This deployment is missing its RADAR_API_TOKEN secret") until a
Radar-scoped token is configured - see Deployment step 2 below. For local dev only, you can put a
throwaway value in a `.dev.vars` file (git-ignored by `wrangler dev` convention, not committed):

```
RADAR_API_TOKEN=your-local-test-token
```

## Deployment

### Prerequisites

- A Cloudflare account with Workers enabled.
- [`wrangler`](https://developers.cloudflare.com/workers/wrangler/) authenticated against that
  account: `npx wrangler login` (or set `CLOUDFLARE_API_TOKEN` in the environment for a
  non-interactive/CI deploy).
- A Cloudflare API token for **this app's own use** (not a customer's), scoped to the `User
  Details Read` (or `User Details Write`) permission required by the
  [Radar Post-Quantum TLS support endpoint](https://developers.cloudflare.com/api/resources/radar/subresources/post_quantum/subresources/tls/methods/support/).
  Create it under **My Profile &rarr; API Tokens** in the dashboard before step 2 below.

### Steps

```bash
npm install

# 1. Point wrangler at the right account if you have more than one:
npx wrangler whoami                       # confirm which account/token wrangler is using

# 2. Store this app's own Radar-scoped token as a Worker secret (prompts for the value,
#    never written to any file in this repo):
npx wrangler secret put RADAR_API_TOKEN

# 3. Deploy:
npm run deploy
```

A successful deploy prints the live URL, e.g.:

```
Uploaded pqc-origin-check (…)
Deployed pqc-origin-check triggers (…)
  https://pqc-origin-check.<your-subdomain>.workers.dev
```

That `workers.dev` URL is reachable immediately with no further setup - open it, and step through
the UI (token &rarr; zone ID &rarr; load hostnames &rarr; select &rarr; verify &rarr; export CSV).

### Redeploying after a change

```bash
npm run deploy
```

Wrangler re-bundles `src/` and overwrites the live Worker. The `RADAR_API_TOKEN` secret persists
across deploys - you only need `wrangler secret put` again if you're rotating that token.

### Rotating or removing the secret

```bash
npx wrangler secret put RADAR_API_TOKEN     # overwrite with a new value
npx wrangler secret delete RADAR_API_TOKEN  # remove entirely (breaks /api/verify until reset)
```

### Access control

By default `workers_dev: true` (see `wrangler.jsonc`) makes the deployed URL **publicly
reachable by anyone who has it** - there is no login screen. The app itself never retains
anything a visitor submits (see "Zero data retention" above), but a visitor can still use it to
read DNS records for any zone whose Account API Token they happen to have. Reachability is a
platform-level decision, not something this codebase enforces:

- For an internal-only tool, gate the Worker route behind
  [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/)
  on a custom domain (Access policies are configured in the dashboard/Terraform, not in this repo).
- Alternatively, set `workers_dev: false` in `wrangler.jsonc` once a custom domain + Access policy
  is in place, so the bare `*.workers.dev` URL stops resolving at all.

## Project layout

```
src/
  index.ts              Hono app wiring (GET /, mounts /api/*)
  types.ts              Env interface (one secret, no other bindings)
  cloudflare-dns.ts      Lists A/AAAA/CNAME DNS records for a zone (customer's token)
  radar-pqc.ts           Wraps Cloudflare Radar's PQ TLS support check (this app's token)
  routes/api.ts          POST /api/list-hosts, POST /api/verify
  ui/page.ts             The entire frontend: one HTML page, inline CSS/JS, CSV export
test/
  cloudflare-dns.test.ts
  radar-pqc.test.ts
wrangler.jsonc           Worker config - no bindings by design (see "Zero data retention")
worker-configuration.d.ts  Generated by `wrangler types` - regenerate after changing wrangler.jsonc
```
