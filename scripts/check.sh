#!/usr/bin/env bash
# Offline repository checks: nothing here contacts a host or needs credentials.
# Run from anywhere in the repo with `npm run check`. The pull-request workflow
# runs this same script. The pre-commit hooks run the same tools, but only on the
# files in the commit (and the secret scan only on what is staged).
#
# Every check runs even if an earlier one fails; the exit code is non-zero if any did.
set -u

root=$(git rev-parse --show-toplevel) || exit 2
cd "$root" || exit 2

failed=()

section() { printf '\n== %s\n' "$1"; }

fail() {
    failed+=("$1")
    printf 'FAILED: %s\n' "$1"
}

# have <label> <command...>: true when the command succeeds; otherwise says what
# is missing. A missing tool fails its check, it never skips it.
have() {
    local label=$1
    shift
    if "$@" >/dev/null 2>&1; then
        return 0
    fi
    printf '%s is not available (see README.md, "Repository checks")\n' "$label"
    return 1
}

# Files in git plus new files not yet added; ignored files are left out.
repo_files() { git ls-files --cached --others --exclude-standard "$@"; }

section "formatting"
if have "npm" command -v npm; then
    npm run --silent format:check || fail "formatting"
else
    fail "formatting"
fi

section "yaml lint"
# --strict turns warnings into failures so they do not pile up.
if have "yamllint" command -v yamllint; then
    repo_files -z '*.yml' '*.yaml' | xargs -0 yamllint --strict -f parsable || fail "yaml lint"
else
    fail "yaml lint"
fi

section "compose validation"
if have "docker compose" docker compose version; then
    stacks=()
    while IFS= read -r stack; do
        stacks+=("$stack")
    done < <(repo_files 'docker/*/compose.yml' 'docker/*/compose.truenas.yml')
    if [ "${#stacks[@]}" -eq 0 ]; then
        printf 'no compose files found under docker/\n'
        fail "compose validation"
    else
        scripts/check-compose.sh "${stacks[@]}" || fail "compose validation"
    fi
else
    fail "compose validation"
fi

section "placement tests"
# Which stacks a host's tags resolve to (ansible/plugins/filter/placement.py).
if have "python3" command -v python3; then
    python3 -m unittest discover -s ansible/tests || fail "placement tests"
else
    fail "placement tests"
fi

section "ansible lint"
if have "ansible-lint" command -v ansible-lint; then
    scripts/check-ansible.sh || fail "ansible lint"
else
    fail "ansible lint"
fi

section "secret scan"
# Scans every commit, so a secret that was committed and later removed still
# fails, then whatever is staged for the next commit. Files that are neither
# committed nor staged are not scanned.
if have "gitleaks" command -v gitleaks; then
    gitleaks git --no-banner --redact --verbose . || fail "secret scan (history)"
    gitleaks git --pre-commit --staged --no-banner --redact --verbose . || fail "secret scan (staged)"
else
    fail "secret scan"
fi

printf '\n'
if [ "${#failed[@]}" -gt 0 ]; then
    printf 'Checks failed:\n'
    printf '  - %s\n' "${failed[@]}"
    exit 1
fi
printf 'All checks passed.\n'
