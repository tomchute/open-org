#!/usr/bin/env bash
# Builds the image and starts it by running the install commands extracted from the README, with
# placeholder values only. Needs a Docker daemon; without one it says so and exits 0 so an offline
# build is never blocked (CI has Docker, and runs it for real).
#
# Names are made unique and the README's `open-org` is renamed to them, so nothing of yours is touched:
# the image, container and volume it creates are removed on exit. Set SMOKE_PORT to use another host port.
set -euo pipefail

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "skipped: no Docker daemon"
  exit 0
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAME="open-org-smoke-$$"
PORT="${SMOKE_PORT:-3000}"
WORK="$(mktemp -d)"
FAILED=1

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker rm -f "$NAME-missing" >/dev/null 2>&1 || true
  docker volume rm "$NAME-data" >/dev/null 2>&1 || true
  docker image rm "$NAME" >/dev/null 2>&1 || true
  if [ "$FAILED" -ne 0 ]; then
    echo "container smoke FAILED" >&2
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "smoke check failed: $*" >&2
  docker logs "$NAME" 2>&1 | tail -n 30 >&2 || true
  exit 1
}

# A clean copy of the working tree, as a fresh clone would be (no node_modules, no history, no local .env).
(cd "$ROOT" && tar -c --exclude=./node_modules --exclude=./dist --exclude=./.git --exclude=./.env --exclude=./data --exclude=./backups .) | tar -x -C "$WORK"
cd "$WORK"

mapfile -t COMMANDS < <(node scripts/extract-readme-install.mjs README.md)
[ "${#COMMANDS[@]}" -gt 0 ] || fail "no install commands were found in the README"

for command in "${COMMANDS[@]}"; do
  case "$command" in
    "git clone "*|"cd open-org") continue ;; # the copy above stands in for the clone
  esac
  # Unique names, and the chosen host port.
  run="$(printf '%s' "$command" | sed -e "s/open-org/$NAME/g" -e "s/127\\.0\\.0\\.1:3000:3000/127.0.0.1:$PORT:3000/")"
  echo "+ $run"
  bash -c "$run"
  if [ "$command" = "cp .env.example .env" ]; then
    # Placeholders only. The base URL is plain http://localhost so the checks below can reach it.
    sed -i -e 's#^OPEN_ORG_BASE_URL=.*#OPEN_ORG_BASE_URL=http://localhost:3000#' .env
  fi
done

echo "waiting for /healthz"
healthy=0
for _ in $(seq 1 30); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/healthz" || true)" = "200" ]; then
    healthy=1
    break
  fi
  sleep 1
done
[ "$healthy" = 1 ] || fail "/healthz did not return 200 within 30 seconds"

[ "$(docker inspect -f '{{len .Mounts}}' "$NAME")" = "1" ] || fail "the container does not have exactly one mount"
[ "$(docker inspect -f '{{(index .Mounts 0).Destination}}' "$NAME")" = "/data" ] || fail "the one mount is not /data"
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/")" = "302" ] || fail "a signed-out / did not answer 302"
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/login")" = "200" ] || fail "/login did not answer 200"
user="$(docker exec "$NAME" id -u)"
[ "$user" != "0" ] || fail "the process runs as root"

# Fail fast: one required variable removed must stop the start, quickly, naming the variable.
grep -v '^DISCORD_BOT_TOKEN=' .env > .env.missing
set +e
output="$(timeout 10 docker run --rm --name "$NAME-missing" --env-file .env.missing "$NAME" 2>&1)"
status=$?
set -e
[ "$status" -ne 0 ] || fail "a start with a missing variable did not stop"
[ "$status" -ne 124 ] || fail "a start with a missing variable did not stop within 10 seconds"
echo "$output" | grep -q "Missing: DISCORD_BOT_TOKEN" || fail "the start-up message did not name the missing variable"

FAILED=0
echo "container smoke passed"
