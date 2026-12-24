#!/bin/bash
# Encrypted Postgres backups.
#   backup loop    one backup a day at BACKUP_HOUR (UTC); the container's default
#   backup now     one backup, now
#   backup check   fails if the newest successful backup is over 26 hours old
set -euo pipefail

DIR=/backups
STAMP=$DIR/.last-success
KEEP=${BACKUP_KEEP_DAYS:-30}
export RCLONE_CONFIG=/tmp/rclone.conf # settings come from RCLONE_CONFIG_* variables

log() { echo "[backup] $*"; }

backup_now() {
	: "${BACKUP_AGE_RECIPIENT:?set BACKUP_AGE_RECIPIENT to an age public key in infra/backup.env}"
	local name file
	name="db-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
	file=$DIR/$name
	# Encrypted on the way out: the plain dump never touches the disk.
	if ! PGPASSWORD=$POSTGRES_PASSWORD pg_dump -Fc \
		-h "$POSTGRES_HOST" -p "$POSTGRES_PORT" -U "$POSTGRES_USER" "$POSTGRES_DB" |
		age -r "$BACKUP_AGE_RECIPIENT" >"$file.partial"; then
		rm -f "$file.partial"
		log 'FAILED: nothing was saved'
		return 1
	fi
	mv "$file.partial" "$file"

	if [[ -n ${BACKUP_REMOTE:-} ]]; then
		rclone copyto "$file" "$BACKUP_REMOTE/$name" || { log 'FAILED: off-site copy'; return 1; }
		rclone delete --min-age "${KEEP}d" --include 'db-*.dump.age' "$BACKUP_REMOTE" ||
			log 'warning: old off-site backups were not removed'
	else
		log 'warning: BACKUP_REMOTE is not set, so this backup exists only on this server'
	fi
	find "$DIR" -name 'db-*.dump.age' -mtime "+$KEEP" -delete
	touch "$STAMP"
	log "saved $name ($(stat -c %s "$file") bytes)"
}

case ${1:-loop} in
now) backup_now ;;
check) [[ -n $(find "$STAMP" -mmin -1560 2>/dev/null) ]] ;;
loop)
	# A first backup straight away proves the setup works.
	[[ -e $STAMP ]] || backup_now || true
	while true; do
		now=$(date -u +%s)
		next=$((now / 86400 * 86400 + 10#${BACKUP_HOUR:-3} * 3600))
		((next > now)) || next=$((next + 86400))
		sleep $((next - now)) &
		wait $!
		# One failed night must not end the loop; the health check reports it.
		backup_now || true
	done
	;;
*)
	echo "usage: backup [loop|now|check]" >&2
	exit 2
	;;
esac
