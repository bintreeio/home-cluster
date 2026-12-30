#!/usr/bin/env bash
# Lint the Ansible playbooks (settings in ansible/.ansible-lint). Offline: the roles
# and collections in ansible/requirements.yml must already be installed
# (`cd ansible && ansible-galaxy install -r requirements.yml`).
set -u

root=$(git rev-parse --show-toplevel) || exit 2
cd "$root/ansible" || exit 2

# The full `ansible` package ships its collections inside its own Python folder,
# where a separately installed ansible-lint does not look. Add that folder.
paths="$HOME/.ansible/collections"
if command -v ansible >/dev/null 2>&1; then
    module_dir=$(ansible --version 2>/dev/null | sed -n 's/^ *ansible python module location = //p')
    if [ -n "$module_dir" ]; then
        paths="$paths:$(dirname "$module_dir")"
    fi
fi

ANSIBLE_COLLECTIONS_PATH="${ANSIBLE_COLLECTIONS_PATH:+$ANSIBLE_COLLECTIONS_PATH:}$paths" exec ansible-lint
