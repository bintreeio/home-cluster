import * as proxmox from "@pulumi/proxmox";
import { Config } from "@pulumi/pulumi";
import { provider } from "../../provider";
import { localStorage, nasStorage } from "../storageConfig";
import * as yaml from "yaml";
interface CloudInitArgs {
    hostname: string;
    domain?: string;
    username?: string;
    sshKeys: string[];
}

function makeUserData(args: CloudInitArgs): string {
    const doc = {
        hostname: args.hostname,
        fqdn: `${args.hostname}.${args.domain ?? "home.bintree.io"}`,
        preserve_hostname: false,
        locale: "en_US.UTF-8",
        ssh_pwauth: false,
        disable_root: true,
        users: [
            {
                name: args.username ?? "vmuser",
                ssh_authorized_keys: args.sshKeys,
                lock_passwd: true,
                shell: "/bin/bash",
                sudo: "ALL=(ALL) NOPASSWD:ALL",
                groups: ["sudo"]
            }
        ],
        packages: ["qemu-guest-agent"],
        runcmd: ["systemctl enable --now qemu-guest-agent"]
    };
    return "#cloud-config\n" + yaml.stringify(doc);
}
/** Uploads the VM's cloud-init user-data twice and returns the *local* copy:
 *   - `local` on the VM's own PVE node: the one the VM references. Proxmox re-reads
 *     the snippet on every VM start to rebuild the cloud-init drive, so it has to
 *     live on storage that is always there at boot (the DNS VMs must be able to
 *     start while the NAS is down or unreachable).
 *   - `nas`: backup copy only, nothing boots from it.
 *  VMs are pinned to their node, so the local copy does not need to follow them. */
export default function debianCloudInit(vmHostName: string, pveHostName: string) {
    const config = new Config();
    const sourceRaw = {
        fileName: `${vmHostName}-debian-cloud-base.yaml`,
        data: makeUserData({
            hostname: vmHostName,
            sshKeys: [config.require("vmusersshkey")]
        })
    };

    // Backup copy. Keeps the original resource name so existing state is untouched.
    new proxmox.VirtualEnvironmentFile(
        `${vmHostName}-debian-cloud-init`,
        {
            contentType: "snippets",
            datastoreId: "nas",
            // shared storage: upload via one node, readable from all
            nodeName: pveHostName,
            sourceRaw
        },
        { provider, dependsOn: [nasStorage], retainOnDelete: true }
    );

    return new proxmox.VirtualEnvironmentFile(
        `${vmHostName}-debian-cloud-init-local`,
        {
            contentType: "snippets",
            datastoreId: "local",
            nodeName: pveHostName,
            sourceRaw
        },
        // retainOnDelete: the VM needs this file on every start, so never delete it
        // from under a VM even if the resource is renamed or dropped from the program.
        { provider, dependsOn: [localStorage], retainOnDelete: true }
    );
}
