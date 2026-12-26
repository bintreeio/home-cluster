import * as proxmox from "@pulumi/proxmox";
import { provider } from "../../provider";
import { nasStorage } from "../storageConfig";
import { primaryPveNode } from "../../utils/checkpvehosts";

interface ImageDef {
    url: string;
    fileName: string; // .qcow2 / .raw / .vmdk
}

const imageCatalog = {
    talos: {
        url: "https://pxe.factory.talos.dev/image/376567988ad370138ad8b2698212367b8edcb69b5fd68c80be1f2ec7d603b4ba/v1.13.8/metal-amd64.iso",
        fileName: "talos-v1.13.8-metal-amd64.iso"
    },
    debian: {
        url: "https://cloud.debian.org/images/cloud/trixie/20260831-2587/debian-13-generic-amd64-20260831-2587.qcow2",
        fileName: "debian-13-genericcloud-20260831.qcow2"
    }
} satisfies Record<string, ImageDef>;

export type ImageName = keyof typeof imageCatalog; // "talos" | "debian"

const cache = new Map<ImageName, proxmox.DownloadFile>();

/** Download an image once onto the shared NAS datastore. The node argument is
 *  accepted for call-site compatibility; the download always goes through the
 *  primary node and the result is visible from every node. */
export function osImage(image: ImageName, _nodeName?: string): proxmox.DownloadFile {
    let img = cache.get(image);
    if (!img) {
        const def = imageCatalog[image];
        img = new proxmox.DownloadFile(
            `${image}-image`,
            {
                contentType: "import",
                datastoreId: "nas",
                nodeName: primaryPveNode,
                url: def.url,
                fileName: def.fileName,
                overwrite: false
            },
            { provider, dependsOn: [nasStorage], protect: false }
        );
        cache.set(image, img);
    }
    return img;
}
