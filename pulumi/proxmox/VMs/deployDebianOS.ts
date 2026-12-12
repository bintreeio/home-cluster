import * as pulumi from "@pulumi/pulumi";
import { ImageName, osImage } from "../storage/images/imageCatalog";
import * as proxmox from "@pulumi/proxmox";
import { provider } from "../provider";
import { pveNode } from "../utils/checkpvehosts";
import debianCloudInit from "../storage/cloud-init/debianBase";
import { Config } from "@pulumi/pulumi";

interface VmArgs {
    image?: ImageName;
    cores?: number;
    memoryMb?: number;
    osDiskSize?: number;
    dataDiskSize?: number;
    vlanId?: number;
    vmName?: string;
    ipAddress?: string;
    gateway?: string;
    /** Resolvers written into the guest by cloud-init. Defaults to public resolvers:
     *  without this Proxmox copies the PVE node's own resolv.conf into the VM, and the
     *  DNS servers themselves must not resolve through themselves (bootstrap +
     *  split-horizon ACME failures). Point every *other* host at dns01/dns02. */
    dnsServers?: string[];
    userDataFileId?: pulumi.Input<string>;
    protect?: boolean;
    retainOnDelete?: boolean;
    extraIgnoreChanges?: string[];
    enforcePlacement?: boolean;
    replicateDisk?: boolean;
    tags?: string[];
}
const DEFAULT_TAGS = ["debian", "pulumi", "managed"];
function defaultTags(extra: string[] = []): string[] {
    return [...new Set([...DEFAULT_TAGS, ...extra])].sort();
}

export function deployDebianVM(
    hostName: string,
    pveHostName: string,
    args: VmArgs = {}
): proxmox.VirtualEnvironmentVm {
    const node = pveNode(pveHostName);
    const vm = new proxmox.VirtualEnvironmentVm(
        hostName,
        {
            name: args.vmName ?? hostName,
            stopOnDestroy: true,
            onBoot: true,
            bios: "ovmf", // UEFI, matches systemd-boot + disko ESP
            machine: "q35",
            bootOrders: ["scsi0"],
            tags: defaultTags(args.tags),
            efiDisk: { datastoreId: "local-lvm", type: "4m", preEnrolledKeys: false },
            // serial console works around the debian-12 genericcloud + OVMF + resized-disk
            // first-boot kernel panic (proxmox forum #160125, bpg provider issue #1639)
            serialDevices: [{ device: "socket" }],
            nodeName: node.name, //pve01, pve02, pve03

            agent: {
                enabled: true,
                timeout: "5m" // fail fast instead of the 15m default if cloud-init broke
            },
            cpu: {
                cores: args.cores ?? 2,
                type: "host"
            },
            memory: { dedicated: args.memoryMb ?? 2048 },
            disks: [
                {
                    interface: "scsi0",
                    datastoreId: "local-lvm",
                    size: args.osDiskSize ?? 20,
                    importFrom: osImage("debian", pveHostName).id,
                    replicate: args.replicateDisk ?? false
                },
                ...(args.dataDiskSize
                    ? [{ interface: "scsi2", datastoreId: "local-lvm", size: args.dataDiskSize }]
                    : [])
            ],
            initialization: {
                datastoreId: "local-lvm",

                interface: "scsi1",
                userDataFileId: debianCloudInit(args.vmName ?? hostName, node.name).id,
                dns: { servers: args.dnsServers ?? ["172.16.32.11", "172.16.32.12"] },
                ipConfigs: [
                    {
                        ipv4: args.ipAddress
                            ? { address: args.ipAddress, gateway: args.gateway }
                            : { address: "dhcp" }
                    }
                ]
            },

            networkDevices: [
                {
                    bridge: "vmbr0",
                    vlanId: args.vlanId ?? 10
                }
            ]
        },
        {
            protect: args.protect ?? false,
            retainOnDelete: args.retainOnDelete ?? false,
            /** If true (default), Proxmox HA/migration owns VM placement and
             *  Pulumi won't try to move it back. Set false to have Pulumi
             *  strictly enforce nodeName. */
            ignoreChanges: [
                ...((args.enforcePlacement ?? true) ? ["nodeName"] : []),
                // Changing either forces a VM replacement in the provider. The image is
                // only consumed at first boot. The snippet is NOT: Proxmox re-reads it
                // on every start, so the VM keeps pointing at whatever path it was
                // created with (local:snippets/..., see debianBase.ts) and that file
                // has to keep existing.
                "disks[0].importFrom",
                "initialization.userDataFileId",
                ...(args.extraIgnoreChanges ?? [])
            ],
            provider
        }
    );

    return vm;
}
