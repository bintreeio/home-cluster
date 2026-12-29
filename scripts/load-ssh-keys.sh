#!/usr/bin/env bash
# Puts the SSH keys of the hosts Pulumi does not create (NAS, VPS, Mac) into the
# running ssh-agent, straight from Bitwarden. The keys are never written to disk
# and leave the agent after 8 hours. Run it before a playbook that logs in to one
# of those hosts:
#
#   cd ansible && source .env && ../scripts/load-ssh-keys.sh
#
# Which keys: every `ssh_private_key` under `hosts` in docker/secret-mappings.yml.
# Needs BWS_ACCESS_TOKEN, bws, python3 and an ssh-agent (SSH_AUTH_SOCK).
set -eu

root=$(git rev-parse --show-toplevel)

if [ -z "${BWS_ACCESS_TOKEN:-}" ]; then
    echo "BWS_ACCESS_TOKEN is not set (cd ansible && source .env)" >&2
    exit 1
fi
if [ -z "${SSH_AUTH_SOCK:-}" ]; then
    echo 'no ssh-agent is running (start one with: eval "$(ssh-agent -s)")' >&2
    exit 1
fi

# "<host> <secret id>" for each host with a key, read without a YAML library.
python3 - "$root/docker/secret-mappings.yml" <<'PY' |
import re
import sys

in_hosts, host = False, None
for line in open(sys.argv[1]):
    if re.match(r"\S", line):
        in_hosts = line.startswith("hosts:")
        continue
    if not in_hosts:
        continue
    is_host = re.fullmatch(r"  ([A-Za-z0-9_-]+):\s*", line.rstrip("\n"))
    is_key = re.fullmatch(r"    ssh_private_key:\s*([0-9a-f-]{36})\s*", line.rstrip("\n"))
    if is_host:
        host = is_host.group(1)
    elif is_key and host:
        print(host, is_key.group(1))
PY
    while read -r host secret_id; do
        # An OpenSSH key must end with a newline, which Bitwarden may have trimmed.
        if bws secret get --color no -o json "$secret_id" |
            python3 -c 'import json, sys; print(json.load(sys.stdin)["value"].strip())' |
            ssh-add -q -t 8h - 2>/dev/null; then
            echo "loaded the key for $host"
        else
            echo "could not load the key for $host" >&2
            exit 1
        fi
    done
