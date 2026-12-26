#!/usr/bin/env bash
# Validate the compose files given as arguments. Used by scripts/check.sh for
# every stack and by the pre-commit hook for the stacks in a commit.
# --no-interpolate checks structure without needing each stack's generated .env.
set -u
status=0
for stack in "$@"; do
    if docker compose -f "$stack" config --quiet --no-interpolate; then
        printf 'ok: %s\n' "$stack"
    else
        printf 'FAILED: compose: %s\n' "$stack"
        status=1
    fi
done
exit "$status"
