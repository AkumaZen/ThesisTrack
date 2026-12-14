# Scheduler for production: calls the app's /api/cron/* endpoints on the internal network with
# the CRON_SECRET bearer token. Replaces the Vercel crons and cron-job.org. Schedules: crontab (UTC).
FROM alpine:3.22
RUN apk add --no-cache curl tzdata
ENV TZ=UTC
COPY crontab /etc/crontabs/root
COPY call.sh entrypoint.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/call.sh /usr/local/bin/entrypoint.sh && chmod 0600 /etc/crontabs/root
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
