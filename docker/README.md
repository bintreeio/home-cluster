# docker/

One folder per app, one `compose.yml` per app (kept separate for independent
versioning and image bumps). Apps are deployed by the playbooks in `../ansible`.

## Host layout

```
/docker/<app>/                 compose.yml (+ Caddyfile), generated .env (0600)
/docker/appdata/<app>/data     persistent state — back this up
/docker/appdata/<app>/logs     log bind mount — collected later, disposable
```

On the NAS (TrueNAS) the layout differs: a stack lives in `/mnt/ssd_fast/apps/<app>/` beside
that app's data folders and runs as a TrueNAS custom app (see `../ansible/README.md`). A stack
that must be set up differently there has a second file, `compose.truenas.yml`, used on the
NAS instead of `compose.yml`. Technitium has one: on the NAS its container gets its own LAN
address instead of host networking.

Caddy also keeps `/docker/appdata/caddy/config`. On the VMs both apps use `network_mode: host`:
technitium must bind :53/:5380 on the real interfaces, and caddy proxies to technitium
on the host's `127.0.0.1:5380`. Container stdout is capped by the json-file logging
options; application logs go to the `logs` bind mount.

## Configuration

There are no hand-written env files. The playbooks generate `/docker/<app>/.env` from:

- **Plain config** — `ansible/inventory/group_vars/all.yml` and
  `ansible/inventory/host_vars/<host>.yml` (`docker_app_env.<app>`).
- **Secrets** — `secret-mappings.yml`, mapping env var names to Bitwarden Secrets Manager
  IDs, resolved with `bws` on the machine running Ansible.
- **Which apps go where** — `placement.yml` maps a tag to its stacks, and a host runs the
  stacks of every tag it carries. VMs get tags in `pulumi/index.ts`; other hosts are grouped
  in `ansible/inventory/hosts.yml`. The playbooks refuse an app that is not placed on the
  host; `deploy-docker-apps.yml` deploys everything placed there, so a deploy only has to
  name the host. See `../ansible/README.md`.
