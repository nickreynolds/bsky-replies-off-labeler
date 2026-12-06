# bsky-replies-off-labeler

A tiny [Bluesky labeler](https://docs.bsky.app/docs/advanced-guides/moderation) that puts a **`replies-off`** label on every post whose author has turned replies off completely. Subscribe to it, set the label to **Hide**, and those posts vanish from all your feeds (Following, Discover, custom feeds) in the official app — no custom client needed.

The label goes on the **post**, not the account, so the same people's normal posts and their replies elsewhere still show up.

## How it works

- Bluesky stores reply controls as an `app.bsky.feed.threadgate` record next to the post. An `allow` list that is an **empty array** means nobody can reply. (A missing `allow` means anyone can; a non-empty one means followers / following / mentioned / list only.)
- The service subscribes to [Jetstream](https://github.com/bluesky-social/jetstream) filtered to just `app.bsky.feed.threadgate`, so it only receives a few events a second.
- Gate created/updated with `allow: []` → label the post. Gate relaxed or deleted → negate the label.
- Labels are signed and served by [`@skyware/labeler`](https://skyware.js.org/guides/labeler/introduction/getting-started/) from a local SQLite file; Bluesky's AppView subscribes to your labeler's `subscribeLabels` stream over HTTPS.
- The Jetstream cursor is saved in the same SQLite file every 5 s (only up to events already handled), and on restart it resumes slightly before that point. Handling is idempotent, so replays never duplicate labels. Jetstream keeps roughly a day of history, so outages shorter than that are caught up automatically.
- A watchdog forces a reconnect if the socket goes silent for 5 minutes.

## What you need

- A **separate Bluesky account** for the labeler (it becomes a labeler profile; don't use your main account).
- An always-on Linux box with Docker (or Node 22+), e.g. a mini PC.
- A domain on Cloudflare, for a Cloudflare Tunnel (gives you public HTTPS without opening ports or exposing your IP).

Running cost: $0 beyond the domain.

## Setup

### 1. Clone and configure

```bash
git clone https://github.com/nickreynolds/bsky-replies-off-labeler.git
cd bsky-replies-off-labeler
cp .env.example .env
mkdir -p data   # create it yourself so it's owned by your user (uid 1000), not root
```

### 2. Create the Cloudflare Tunnel

In the Cloudflare dashboard: **Zero Trust → Networks → Tunnels → Create a tunnel** (Cloudflared type). Copy the token into `CLOUDFLARE_TUNNEL_TOKEN` in `.env`. Add a **public hostname**, e.g. `labeler.yourdomain.com`, with service `http://labeler:14831`.

(Prefer cloudflared on the host instead of in Docker? See [`deploy/cloudflared-config.yml`](deploy/cloudflared-config.yml) and delete the `cloudflared` service from `docker-compose.yml`. Then point it at `http://127.0.0.1:14831`.)

### 3. Turn the account into a labeler

This updates the account's DID document with your endpoint and a signing key. It needs the labeler account's **main password** (not an app password) and sends a confirmation code to its email.

```bash
npx @skyware/labeler setup
```

- Endpoint: `https://labeler.yourdomain.com`
- Signing key: leave blank to generate one. **Copy the printed key into `SIGNING_KEY` in `.env`.**
- When it asks you to define labels you can skip it; step 5 declares the label.

Put the account's DID into `LABELER_DID` in `.env`. You can look it up with:

```bash
curl "https://bsky.social/xrpc/com.atproto.identity.resolveHandle?handle=your-labeler.bsky.social"
```

### 4. Start it

```bash
docker compose up -d --build
docker compose logs -f labeler
curl https://labeler.yourdomain.com/xrpc/_health
```

You should see `Jetstream connected` followed by `labeled at://…` lines within a few seconds.

**Without Docker:** `npm ci && npm run build && npm start`, or install [`deploy/replies-off-labeler.service`](deploy/replies-off-labeler.service) as a systemd unit.

### 5. Declare the label

From any machine with Node 22+ (an app password works here):

```bash
npm ci
LABELER_IDENTIFIER=your-labeler.bsky.social LABELER_PASSWORD=xxxx-xxxx-xxxx-xxxx npm run declare
```

This publishes the `replies-off` definition (name "Replies off", default setting **Hide**).

### 6. Subscribe

From your main account, open the labeler's profile in the Bluesky app → **Subscribe**, and make sure **Replies off** is set to **Hide**. It can take a few minutes for Bluesky to start picking up a new labeler.

## Operations

- **Backups:** [`deploy/backup.sh`](deploy/backup.sh) does an online SQLite backup and keeps 14 days. Example cron line is in the script. Keep `data/` on local disk, not a network share — SQLite and network filesystems don't mix.
- **Logs:** every 10 minutes the service logs counts of labeled / unlabeled / unchanged / errors.
- **Config** (all optional, in `.env`): `PORT`, `DB_PATH`, `JETSTREAM_URL`, `CURSOR_REWIND_SECONDS` (default 10), `IDLE_TIMEOUT_SECONDS` (default 300).

## Limitations / choices

- Only labels posts going forward from when you start it; there's no backfill of older posts.
- Only "nobody can reply" is labeled. If you also want to hide followers-only/mention-only posts, change `repliesFullyDisabled` in [`src/gate.ts`](src/gate.ts) (and probably add a second label so you can tune them separately).
- Quote-post restrictions live in a different record (`app.bsky.feed.postgate`) and are ignored.

## Development

```bash
npm ci
npm test        # unit tests + an in-process LabelerServer integration test
npm run typecheck
LABELER_DID=did:plc:test SIGNING_KEY=$(openssl rand -hex 32) npm run dev   # runs against live Jetstream
```

## License

MIT
