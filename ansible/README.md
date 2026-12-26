# ansible/

## Setup

```sh
cd ansible
cp env.example .env   # add your BWS_ACCESS_TOKEN
source .env
```

`.env` also sets `OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES`: the Rust bitwarden SDK used
by the Proxmox inventory plugin crashes in Ansible's forked workers on macOS without it.
`ansible.cfg` already sets the SSH user/key and enables sudo.

## Deploy a docker app

From this machine (copies `docker/<app>/` to the host, no git on the host):

```sh
ansible-playbook playbooks/deploy-docker-app-local.yml \
  -i inventory/hosts.yml -e target_host=network02 -e folder=technitium
```

All apps assigned to a host at once (the list comes from `docker_apps` in
`inventory/host_vars/<host>.yml`):

```sh
ansible-playbook playbooks/deploy-docker-apps.yml -i inventory/hosts.yml -e target_host=network01
```

`docker_apps` is also a guard: the single-app playbook refuses a folder the host does not list.

Both playbooks run `playbooks/tasks/docker-app-with-hooks.yml` for each app: copy
`docker/<app>/` to the host, resolve `docker/secret-mappings.yml` through `bws`, merge
with `docker_app_env.<folder>` from `inventory/host_vars`, write `/docker/<app>/.env`,
create `/docker/appdata/<app>/logs`, `docker compose up`.
`playbooks/tasks/pre-<folder>.yml` runs first when it exists (technitium: free port 53)
and `playbooks/tasks/post-<folder>.yml` runs last (caddy: reload the Caddyfile).

Fresh Debian host: run `playbooks/install-docker.yml -e hosts=<host>` once before deploying.

## Verify the live infrastructure

```sh
ansible-playbook playbooks/verify.yml -i inventory/hosts.yml   # or: npm run verify
```

Read-only and safe to run at any time: it runs on this machine and only sends DNS queries and
HTTPS requests. Every check runs even when an earlier one fails; the report at the end lists
each one as PASS or FAIL, and the play fails if any did. It needs `dig`, `curl` and the
`community.crypto` collection (bundled with the `ansible` package), no secrets and no SSH. Current checks (`playbooks/tasks/verify/`):

- **DNS**: each server in the `dns` group answers authoritatively for the internal zone, holds
  the same zone serial as the primary, and resolves the primary's name.
- **Reverse proxy**: every hostname in `docker/caddy/Caddyfile` serves a trusted certificate
  with at least 14 days left, and each DNS server's admin hostname reaches that server. These
  requests go straight to the proxy host's address, so they test its routes whatever DNS says.
