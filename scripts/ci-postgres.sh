#!/usr/bin/env bash
# Starts the CI's throwaway Postgres 15 on localhost:5432 (user, password
# postgres; database onatest), for the route smoke and the e2e shards of
# .github/workflows/ci.yml.
#
# It used to be a `services:` container, and GitHub pulls those once, with no
# way to retry: Docker Hub cut GitHub's machines with 429 (16-dic), and on
# 2026-12-23 Amazon's public copy answered «toomanyrequests» to one of 12
# jobs at once, a red with nothing to do with the code. Here it comes from
# Google's copy of Docker Hub's official images (mirror.gcr.io) first, then
# Amazon's, with retries.
#
# Usage: scripts/ci-postgres.sh start | wait
#   start: pulls and starts the container (returns at once)
#   wait:  waits until it accepts connections

set -euo pipefail

NAME=ci-postgres
IMAGES=(mirror.gcr.io/library/postgres:15-alpine public.ecr.aws/docker/library/postgres:15-alpine)

case "${1:-}" in
  start)
    for attempt in 1 2 3; do
      for image in "${IMAGES[@]}"; do
        if docker pull -q "$image" >/dev/null; then
          docker run -d --name "$NAME" -p 5432:5432 \
            -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=onatest \
            "$image" >/dev/null
          echo "Postgres from $image."
          exit 0
        fi
        echo "::warning title=Postgres::could not pull $image (attempt $attempt)"
      done
      sleep $((attempt * 10))
    done
    echo "::error title=Postgres::no copy of postgres:15-alpine could be pulled"
    exit 1
    ;;
  wait)
    for i in $(seq 1 60); do
      # Over TCP: while the image's init runs, its temporary server only listens on the socket.
      if docker exec "$NAME" psql -h 127.0.0.1 -U postgres -d onatest -tAc 'select 1' >/dev/null 2>&1; then exit 0; fi
      sleep 1
    done
    docker logs --tail 50 "$NAME" || true
    echo "::error title=Postgres::not ready after 60 s"
    exit 1
    ;;
  *)
    echo "usage: scripts/ci-postgres.sh start | wait" >&2
    exit 2
    ;;
esac
