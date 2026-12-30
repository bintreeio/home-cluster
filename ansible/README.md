# ansible/

## Setup

```sh
cd ansible
cp env.example .env   # add your BWS_ACCESS_TOKEN
source .env
ansible-galaxy install -r requirements.yml
```

`requirements.yml` pins every role and collection the playbooks use that does not ship with
ansible-core. Roles are installed into `galaxy-roles/`, which is not committed. Add to it
whenever a playbook starts using a new one.

`.env` also sets `OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES`: the Rust bitwarden SDK used
by the Proxmox inventory plugin crashes in Ansible's forked workers on macOS without it.
`ansible.cfg` already sets the SSH user/key and enables sudo.

## Deploy a docker app

From this machine (copies `docker/<app>/` to the host, no git on the host):

```sh
ansible-playbook playbooks/deploy-docker-app-local.yml \
  -i inventory -e target=network02 -e folder=technitium
```

Every stack placed on a host at once:

```sh
ansible-playbook playbooks/deploy-docker-apps.yml -i inventory -e target=network01
```

### Which stacks go on which host

Nothing lists apps per host. `../docker/placement.yml` maps a tag to its stacks, and a host
runs the stacks of every tag it carries (each stack once):

- **VMs** get their tags in `pulumi/index.ts`. `inventory/inventory.proxmox.yml` reads them
  from Proxmox and puts the VM in a group named after each tag (`-` becomes `_`: the tag
  `dns-main` is the group `dns_main`).
- **Hosts Pulumi does not create** (NAS, VPS) are listed in `inventory/hosts.yml` under the
  group of the same name.

Always pass the whole directory (`-i inventory`) so both parts are read. Reading the Proxmox
part needs `BWS_ACCESS_TOKEN` (`source .env`) and Proxmox to be reachable.

To see what a host resolves to:

```sh
ansible -i inventory network01 -m ansible.builtin.debug -a var=docker_apps
```

The resolved list is also a guard: the single-app playbook refuses a folder that none of the
host's tags places there. `inventory/host_vars/<host>.yml` holds only values that differ per
host for the same stack. The resolution logic is `plugins/filter/placement.py`, tested by
`tests/` (part of `npm run check`).

Both playbooks run `playbooks/tasks/docker-app-with-hooks.yml` for each app: copy
`docker/<app>/` to the host, resolve `docker/secret-mappings.yml` through `bws`, merge
with `docker_app_env.<folder>` from `inventory/host_vars`, write `/docker/<app>/.env`,
create `/docker/appdata/<app>/logs`, `docker compose up`.
`playbooks/tasks/pre-<folder>.yml` runs first when it exists (technitium: free port 53)
and `playbooks/tasks/post-<folder>.yml` runs last (caddy: reload the Caddyfile).

Fresh Debian host: run `playbooks/install-docker.yml -i inventory -e target=<host>` once before
deploying. It installs Docker with the `geerlingguy.docker` role.

Every playbook that acts on hosts you choose takes them as `-e target=<host>[,<host>...]`.

## Hosts Pulumi does not create

The NAS (`nas01`), the VPS (`vps01`) and the Mac Studio (`mac-studio01`) are listed in
`inventory/hosts.yml`. Their SSH keys live in Bitwarden, not on this machine, and the VPS's
public address does too. The secret IDs are under `hosts` in `../docker/secret-mappings.yml`.

Before a playbook that logs in to one of them, load the keys into the ssh-agent (they are
never written to disk and leave the agent after 8 hours):

```sh
source .env && ../scripts/load-ssh-keys.sh
```

The weekly playbooks (`playbooks/weekly/`) run on the `debian` group only: every Debian VM
plus `vps01`. The Proxmox nodes, the NAS and the Mac are never in that group.

### Stacks on the NAS

```sh
source .env && ../scripts/load-ssh-keys.sh
ansible-playbook playbooks/deploy-docker-apps.yml -i inventory -e target=nas01
```

Same playbook and same stack folders as every other host, with two differences set in
`inventory/group_vars/nas.yml`:

- Stacks live in `/mnt/ssd_fast/apps/<stack>/`, beside the app's own data folders.
- A stack is not started with `docker compose`. It is registered as a TrueNAS custom app whose
  whole definition is one line including the stack's `compose.yml`
  (`playbooks/tasks/truenas-app.yml`), so it shows in the TrueNAS Apps page and TrueNAS starts
  it after a reboot. Compose reads the `.env` beside the file.

Apart from the two files in the stack's folder, only TrueNAS's app interface is used; no
package, system setting or share is touched, and the stack's pre and post hooks do not run. A
redeploy recreates the container, so it happens only when the compose file, the `.env` or
the app's definition changed. A second run changes nothing.

A stack that needs a different setup on TrueNAS ships a `compose.truenas.yml` beside its
`compose.yml`; the app then includes that file instead. The DNS server does: on the NAS its
container gets its own LAN address (`dns_lan_address` in `inventory/host_vars/nas01.yml`)
because port 53 on the NAS itself is partly taken by TrueNAS. The NAS cannot reach that
address, so the NAS itself resolves names through the primary DNS server only.

How the zone reaches a secondary DNS server: the servers form a Technitium cluster, and the
cluster copies zones and settings from the primary to every other node. Ansible only starts
the server; joining it to the cluster is done once by hand in the new server's admin page
(Administration, Cluster, join with the primary's address and admin login). The node's name
(`DNS_SERVER_DOMAIN`) must resolve to the node itself, and the cluster owns that record.

### SSH lockdown

```sh
ansible-playbook playbooks/ssh-lockdown.yml -i inventory -e target=vps01
```

Turns password login off on the named hosts (comma-separated), leaving SSH keys as the only
way in. You must name the hosts; there is no default. It allows the host's key from Bitwarden
(or, for a host without one, the key file Ansible uses), proves from this machine that the key
gets in, and only then turns passwords off. Safe to re-run; add `--check --diff` for a preview.

Debian hosts only: the NAS and the Mac are refused. After a reset or reinstall of a host, run
it once with `--ask-pass` and the provider's password (needs `brew install sshpass`); see the
header of the playbook.

## Verify the live infrastructure

```sh
source .env && ../scripts/load-ssh-keys.sh
ansible-playbook playbooks/verify.yml -i inventory   # or: npm run verify
```

Read-only and safe to run at any time: nothing is changed on any host. Every check runs even
when an earlier one fails; the report at the end lists each one as PASS or FAIL, and the play
fails if any did. It needs `dig`, `curl`, the `community.crypto` collection (bundled with the
`ansible` package), `BWS_ACCESS_TOKEN` to read the inventory, and SSH to the docker hosts.
Current checks (`playbooks/tasks/verify/`):

- **DNS**: each server in the `dns` group answers authoritatively for the internal zone, holds
  the same zone serial as the primary, and resolves the primary's name.
- **Reverse proxy**: every hostname in `docker/caddy/Caddyfile` serves a trusted certificate
  with at least 14 days left, and each DNS server's admin hostname reaches that server and resolves to the proxy. These
  requests go straight to the proxy host's address, so they test its routes whatever DNS says.
- **Placed stacks**: each host with stacks placed on it runs exactly those stacks. This is the
  one check that logs in to the hosts; it runs `docker ps` and nothing else. It fails
  when a placed stack is absent, when any container is stopped, and when a container is
  there that no tag places on the host.
