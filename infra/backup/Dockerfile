# Must be at least the server's major version (postgres:16 in docker-compose.yml).
FROM postgres:16-alpine
RUN apk add --no-cache age rclone tini \
 && mkdir -p /backups && chown postgres:postgres /backups
COPY --chmod=755 backup.sh /usr/local/bin/backup
USER postgres
ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/backup"]
CMD ["loop"]
