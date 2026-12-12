import { Config } from "@pulumi/pulumi";
import * as ct from "@pulumi/ct";
import * as proxmox from "@pulumi/proxmox";
import * as yaml from "js-yaml";
import { provider } from "../../provider";
import { localStorage, nasStorage } from "../storageConfig";
import { primaryPveNode } from "../../utils/checkpvehosts";

const config = new Config();
const pubKey = config.require("flatcar_ssh_key");

const butaneYaml = yaml.dump({
    variant: "flatcar",
    version: "1.1.0",
    passwd: {
        users: [
            {
                name: "core",
                ssh_authorized_keys: [pubKey]
            }
        ]
    },
    storage: {
        disks: [
            {
                device: "/dev/vdb",
                wipe_table: false,
                partitions: [
                    {
                        label: "appdata",
                        number: 1
                    }
                ]
            }
        ],
        filesystems: [
            {
                device: "/dev/disk/by-partlabel/appdata",
                format: "ext4",
                label: "appdata",
                wipe_filesystem: false,
                with_mount_unit: true,
                path: "/var/lib/appdata"
            }
        ]
    }
});

function convertButaneToIginition(butaneConfig: string) {
    const ignitionFile = ct.getConfigOutput({
        content: butaneConfig,
        strict: true
    });
    return ignitionFile;
}

const ignitionFile = convertButaneToIginition(butaneYaml);

const sourceRaw = { data: ignitionFile.rendered, fileName: "flatcar-base.ign" };

let nasBackup: proxmox.VirtualEnvironmentFile | undefined;
const cache = new Map<string, proxmox.VirtualEnvironmentFile>();

/** Ignition snippet on the given node's `local` datastore, which is what the VM
 *  references: Proxmox re-reads the snippet on every VM start, so it must not depend
 *  on the NAS being reachable. A single backup copy is also kept on the NAS. */
export function ignitionSnippetBase(nodeName: string): proxmox.VirtualEnvironmentFile {
    if (!nasBackup) {
        // Backup copy only; keeps the original resource name.
        nasBackup = new proxmox.VirtualEnvironmentFile(
            "flatcarBaseIgnition",
            {
                nodeName: primaryPveNode,
                datastoreId: "nas",
                contentType: "snippets",
                sourceRaw
            },
            { provider, dependsOn: [nasStorage] }
        );
    }
    let snippet = cache.get(nodeName);
    if (!snippet) {
        snippet = new proxmox.VirtualEnvironmentFile(
            `flatcarBaseIgnition-${nodeName}`,
            {
                nodeName,
                datastoreId: "local",
                contentType: "snippets",
                sourceRaw
            },
            { provider, dependsOn: [localStorage], retainOnDelete: true }
        );
        cache.set(nodeName, snippet);
    }
    return snippet;
}
