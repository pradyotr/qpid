FROM postgres:17-alpine
RUN apk add --no-cache age rclone tzdata
COPY backup.sh /usr/local/bin/backup
COPY restore.sh /usr/local/bin/restore
RUN chmod +x /usr/local/bin/backup /usr/local/bin/restore
COPY healthy.sh /usr/local/bin/healthy
RUN chmod +x /usr/local/bin/healthy
HEALTHCHECK --interval=10m --start-period=5m CMD healthy
ENTRYPOINT []
CMD ["backup", "daily"]
