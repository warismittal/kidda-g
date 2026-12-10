# Deploy Kidda-G

Kidda-G needs a host that keeps a server running (WebSockets for live chat and calls, plus SQLite and uploads on disk).
**Render** (free) is the simplest. Vercel/Netlify won't work: their serverless functions can't hold WebSocket connections.

## Render (free, about 3 minutes)

**1. Put the code on GitHub.** Create an empty repo at https://github.com/new called `kidda-g` (private is fine), then on your Mac:

```bash
cd ~/Downloads/kidda-g
git init -b main
git add .
git commit -m "Kidda-G"
git remote add origin https://github.com/warismittal/kidda-g.git
git push -u origin main
```

**2. One-click deploy:** open
https://render.com/deploy?repo=https://github.com/warismittal/kidda-g
and sign in with GitHub. If the repo is private, allow Render to access it. Then click **Apply**.
`render.yaml` sets up the build, start command, health check and a random `JWT_SECRET` for you.

**3. Open your app** at `https://kidda-g.onrender.com` (Render shows the exact URL). Demo users load automatically on first boot: `aarav@kiddag.dev` / `kidda123`.
HTTPS is included, so the mic, camera, calls and location all work, including on phones.

**Optional: turn on extras** in Render → your service → **Environment**:
| Key | What it does |
|---|---|
| `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY` + `OPENAI_BASE_URL`) | Real Kidda AI and better translation |
| `GIPHY_API_KEY` or `TENOR_API_KEY` | GIF search |

### Free-plan limits
- Free instances normally **sleep after 15 min idle**. Kidda-G stops that by pinging its own `/healthz` every 10 min (`server/keepalive.js`, uses Render's automatic `RENDER_EXTERNAL_URL`). One service running 24/7 fits in Render's 750 free hours a month. Turn it off with env var `KEEPALIVE=off`.
- Data (chats, uploads) still resets when you **redeploy**. For permanent data use Starter + a disk.
- **There's no persistent disk**, so chats, uploads and new accounts **reset whenever the service restarts or redeploys**. The demo data reloads automatically each time.
- **To keep data:** in `render.yaml`, switch `plan: starter` (about $7 a month), uncomment the `disk:` block, and set `DATA_DIR` to `/var/data`.
- Calls connect peer-to-peer using public STUN servers. Most networks work; very strict ones need a TURN server (see the README).

## Other hosts
- **Railway / Fly.io / any VPS:** use the included `Dockerfile`. Mount a volume at `/data` and set `JWT_SECRET`.
- **Plain Node server:** `npm ci --omit=dev && NODE_ENV=production JWT_SECRET=<random> DATA_DIR=/srv/kidda node server/index.js`, run behind nginx or Caddy for HTTPS.
