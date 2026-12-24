# Backups and restore

With `COMPOSE_PROFILES=prod`, the `backup` service dumps the database every night at `BACKUP_HOUR`
(UTC), encrypts it with [age](https://age-encryption.org), keeps it for `BACKUP_KEEP_DAYS` days in
the `backups` volume and copies it off the server.

The database is the only thing backed up. Everything else can be recreated: code and session files
from git, audio from your master files, certificates by Caddy. Keep your own copy of `.env`,
`infra/backup.env` and the audio masters.

## Set up

1. On **your own computer**: `age-keygen -o pwa-backup.key`. Store that file in your password
   manager and never on the server. **Without it, no backup can be read.**
2. On the server: `cp infra/backup.env.example infra/backup.env`, then set `BACKUP_AGE_RECIPIENT` to
   the `age1…` public key, and `BACKUP_REMOTE` with its rclone credentials. Give those credentials
   access to that one bucket only. If the provider offers object lock or versioning, turn it on.
3. `docker compose up -d`, then `docker compose exec backup backup now`. It must print `saved …` with
   no warning.
4. Run the restore test below.

`docker compose ps` shows `backup` as **unhealthy** when the newest good backup is over 26 hours old.

## Restore test (monthly, and before launch)

Run it on your own computer, which has the key. It needs Docker and age. It restores into a
throwaway container and never touches the live database.

```sh
infra/backup/restore-test.sh db-20260101T030000Z.dump.age pwa-backup.key
```

Compare the row counts it prints with what you expect.

## Restore the live database

This replaces everything in the database with the backup.

```sh
# 1. On the server: stop the app, and keep a copy of what is there now.
docker compose stop app
docker compose exec backup backup now

# 2. Empty the database. This is the point of no return.
docker compose exec postgres sh -c \
  'dropdb --force -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'

# 3. On your computer: decrypt and stream it in. The key never reaches the server.
age -d -i pwa-backup.key db-….dump.age | ssh SERVER \
  'cd /srv/pwa-audio && docker compose exec -T postgres sh -c \
   "pg_restore -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" --no-owner --exit-on-error"'

# 4. On the server: start the app, which applies any newer migrations.
docker compose start app
```

Then catch up on what happened after the backup was made:

- **Payments.** Compare the processor's sales list with the `payment_events` table from the backup's
  time onwards. Resend missing postbacks from the processor's control panel, or use
  `infra/admin.mjs grant` and `revoke` (see [RUNBOOKS.md](../RUNBOOKS.md)).
- **Deleted accounts.** Accounts deleted since the backup are back. Delete them again.

To get a backup off the server's own volume: `docker compose cp backup:/backups ./backups`.
