# home-cluster

Infrastructure for the home lab: Proxmox VMs with Pulumi (`pulumi/`), host configuration
and container deploys with Ansible (`ansible/`), and the container stacks themselves
(`docker/`). Each folder has its own README.

## Repository checks

One command checks the repository without contacting any host:

```sh
npm ci          # once, installs prettier
npm run check
```

It runs six checks, keeps going when one fails, and exits non-zero if any did:

| Check              | Tool                                   | Covers                                           |
| ------------------ | -------------------------------------- | ------------------------------------------------ |
| Formatting         | prettier (`.prettierrc`)               | `pulumi/`, `ansible/`, `docker/`                 |
| YAML lint          | yamllint (`.yamllint`), warnings fail  | every YAML file git does not ignore              |
| Compose validation | `docker compose config`                | every `docker/<stack>/compose.yml`               |
| Placement tests    | python3 `unittest` (`ansible/tests`)   | which stacks a host's tags resolve to            |
| Ansible lint       | ansible-lint (`ansible/.ansible-lint`) | the playbooks and task files under `ansible/`    |
| Secret scan        | gitleaks (`.gitleaks.toml`)            | every commit in the history, plus staged changes |

Tools needed on the machine: Node, Python 3, Docker with the compose plugin, and

```sh
brew install yamllint gitleaks pre-commit ansible-lint
cd ansible && ansible-galaxy install -r requirements.yml
```

The second line installs the roles and collections the playbooks use (see `ansible/README.md`).

The same command runs on GitHub-hosted runners for every pull request and every push to
`main` (`.github/workflows/checks.yml`).

To run the checks on the files in each commit before it is made:

```sh
pre-commit install
```

### Exclusions

- **Compose files are validated without their `.env`.** The deploy playbooks generate it on
  the host, so validation checks structure, not the values.
- **Bitwarden secret IDs are allowed by the secret scan, in two files only.** They are UUIDs
  that name a secret in Bitwarden Secrets Manager and are useless without the access token.
  `.gitleaks.toml` allows them in `docker/secret-mappings.yml` and the Ansible Proxmox
  inventory; a UUID-shaped value anywhere else is still reported. `.gitleaksignore` lists one
  accepted finding from an old commit.
- **The secret scan reads commits and staged changes.** A secret in a file that is neither
  committed nor staged is not seen until it is staged.
- **Formatting covers `pulumi/`, `ansible/` and `docker/` only,** minus the paths in
  `.prettierignore`. The workflow file, the scripts and root files are not format-checked.
- **yamllint does not check layout.** Line length, document-start markers and comment
  indentation are off, and mapping keys such as `on:` are not treated as booleans.
