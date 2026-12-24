# Runbooks

For whoever operates the service. Commands run on the server, in the repo folder, unless they say
otherwise. Backups and restore: [infra/restore.md](infra/restore.md).

## Deploy to a fresh server

1. A VPS with a current Linux, 2 GB of memory or more, and Docker Engine with the Compose plugin
   (2.24 or newer). Open ports 80 and 443 (TCP) and 443 (UDP), plus SSH. Nothing else.
2. Point the domain's A and AAAA records at it.
3. Clone the repo to `/srv/pwa-audio`, then `cp .env.example .env && chmod 600 .env`. Change every
   line marked `PROD:`. The important ones:

   | Variable                                  | Value                                      |
   | ----------------------------------------- | ------------------------------------------ |
   | `COMPOSE_PROFILES`                        | `prod`                                     |
   | `APP_ENV`                                 | `production`                               |
   | `ORIGIN` / `DOMAIN`                       | `https://your-domain` / `your-domain`      |
   | `APP_SECRET`                              | `openssl rand -base64 48`                  |
   | `POSTGRES_PASSWORD`                       | `openssl rand -hex 32`, before first start |
   | `SMTP_URL`, `EMAIL_FROM`                  | your mail provider, a neutral sender name  |
   | `HSTS_MAX_AGE`                            | `31536000`                                 |
   | `BLOCKED_COUNTRIES`, `GEO_UNKNOWN_POLICY` | your lawyer's answer                       |
   | `AV_PROVIDER`, `PAYMENT_PROVIDER`         | `yoti`, `verotel` (sections below)         |

4. Set up backups ([infra/restore.md](infra/restore.md)).
5. `npm run geoip:fetch` (or `bash scripts/fetch-geoip.sh`), and repeat it monthly from cron, followed
   by `docker compose restart app`.
6. `docker compose up -d --build`. The app refuses to start if the settings are unsafe, and
   `docker compose logs app` says which one.
7. Check `https://your-domain/healthz`, then go through the whole journey yourself: sign in, age check,
   buy, listen, cancel.

**Update:** `git pull && docker compose up -d --build`. Migrations run on start. Run
`docker compose exec backup backup now` first.

**Roll back:** `git checkout <previous commit> && docker compose up -d --build`. Migrations don't run
backwards; if the release changed the database, restore the backup too.

## Before going live

These can't be tested without real accounts, devices or advice:

- [ ] Legal texts in `src/lib/legal.ts` reviewed by a lawyer; every placeholder filled in.
- [ ] Real name in `src/lib/brand.ts` and `static/manifest.webmanifest`; real icons in `static/icons/`.
- [ ] Real plans and prices in `config/plans.json`, and matching products at the processor.
- [ ] A real Yoti check that passes, one that fails, and one that's abandoned.
- [ ] A real Verotel purchase, renewal, cancellation and refund, each arriving in `payment_events`.
- [ ] Playback on a real iPhone and Android phone, including a locked screen and an incoming call.
- [ ] A restore test with a real backup.
- [ ] Uptime monitoring on `/healthz` from outside the server.

## Add a session

1. Put the clips in `content/audio/` as `<clipId>.opus` **and** `<clipId>.m4a`. Use mono, 48 kHz and at
   most about three minutes each: a clip is decoded into memory whole. Split longer parts.
2. Write `sessions/<id>.json` ([README](README.md#sessions)) with `"access": "free"` or `"paid"`.
3. `npm run validate:sessions`.
4. With Bunny, upload the audio **before** deploying:
   `npx tsx --env-file=.env scripts/sync-audio-to-bunny.ts --dry-run`, then again without `--dry-run`.
5. To sell it in a pack, add its id to that pack in `config/plans.json`. People who already own the
   pack keep what they bought and don't get the addition.
6. Commit and deploy.

To replace a clip, use a new clip id: the CDN and browsers may still hold the old file.

## Age verification (Yoti)

Set `AV_PROVIDER=yoti`, `YOTI_SDK_ID` and `YOTI_API_KEY`. Try the sandbox on staging first with
`YOTI_BASE_URL=https://age.yoti.com/sandbox/api/v1`. The app passes Yoti the address for its signed
notifications itself, so there's nothing to configure on their side for that.

If Yoti is down, new visitors can't verify. That's intended: the check never fails open. People who
have already verified are unaffected.

## Payments (Verotel)

1. Set `PAYMENT_PROVIDER=verotel`, `VEROTEL_SHOP_ID` and `VEROTEL_SIGNATURE_KEY`.
2. In Verotel's control center, set the postback URL to `https://your-domain/pay/postback/verotel`. The
   app sends the return address with each order.
3. The postback must be reachable from the internet. It's exempt from geo-blocking, and its signature
   is what protects it.

**Someone paid but has no access.** Look at `docker compose exec app node infra/admin.mjs show <email>`.
If the payment isn't listed, the postback never arrived: check `docker compose logs app | grep payments`
and resend it from the control center. Sending it twice is safe.

**Refund.** Do it at the processor. Its postback ends the access. If that doesn't arrive, use `revoke`
below.

**Switch processor.** Add a provider beside `src/lib/server/payments/verotel.ts`, register it in
`payments/index.ts` and change `PAYMENT_PROVIDER`. Old subscriptions keep renewing at the old processor,
so keep its settings in `.env` until the last one has ended.

## Support tasks

```sh
docker compose exec app node infra/admin.mjs show   someone@example.com
docker compose exec app node infra/admin.mjs grant  someone@example.com --plan monthly --days 30 --reason "outage, ticket 12"
docker compose exec app node infra/admin.mjs revoke someone@example.com --ref <providerRef> --reason "refund, ticket 13"
```

Each change is stored with its reason. Don't put personal details in a reason. `revoke` is final for
that purchase and doesn't stop the processor from charging: cancel it there too. There is no command to
skip the age check, on purpose.

People can export and delete their own data at `/account`.

## Audio delivery (Bunny)

1. Create a storage zone and a pull zone on top of it.
2. In the pull zone, turn on **token authentication** and **CORS headers for `opus` and `m4a`**. The
   player reads clips with `fetch`, so without CORS no sound loads.
3. Set `STORAGE_DRIVER=bunny`, `BUNNY_PULL_ZONE_URL`, `BUNNY_TOKEN_KEY` and `BUNNY_PATH_PREFIX`.
4. Keep `BUNNY_STORAGE_*` on the computer that uploads. The server doesn't need them.
5. Check that a clip's address without its token answers 403.

## Analytics (optional)

```sh
cp infra/umami.env.example infra/umami.env    # set the password and APP_SECRET
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "create role umami login password '"'THE_PASSWORD'"'" -c "create database umami owner umami"'
```

Add `analytics` to `COMPOSE_PROFILES` and run `docker compose up -d`. Open the dashboard through a
tunnel (`ssh -L 3001:127.0.0.1:3001 SERVER`, then <http://localhost:3001>), and **change the default
login (admin / umami) at once**. Add the site there, put its id in `UMAMI_WEBSITE_ID` and restart the
app. Mention analytics in the privacy policy. It isn't covered by the nightly backup.

## The server is lost

1. Deploy to a fresh server as above, with your saved `.env` and `infra/backup.env`.
2. Get the newest backup from the off-site bucket and restore it ([infra/restore.md](infra/restore.md)).
3. Move the DNS records. Up to a day of data is lost; the restore guide explains how to catch up on
   payments.

## A secret leaked

| Secret                  | Do this                                                                     |
| ----------------------- | --------------------------------------------------------------------------- |
| `APP_SECRET`            | New value, `docker compose up -d`. Media links issued before stop working   |
| `POSTGRES_PASSWORD`     | `alter role … password …` in psql, then `.env`, then `docker compose up -d` |
| `VEROTEL_SIGNATURE_KEY` | New key in the control center and `.env` together                           |
| `BUNNY_TOKEN_KEY`       | Reset it in the pull zone, then `.env`                                      |
| `YOTI_API_KEY`          | Replace it in Yoti's portal, then `.env`                                    |
| Backup private key      | New key pair. Delete the old backups: whoever has the key can read them     |
| Someone's session       | `delete from sessions;` in psql signs everybody out                         |

If personal data may have been exposed, call your lawyer the same day: the GDPR gives 72 hours to
report it.
