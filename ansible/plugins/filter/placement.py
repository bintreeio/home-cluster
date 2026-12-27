"""Placement resolution: which docker stacks a host runs.

docker/placement.yml maps a tag to a list of stacks. A host carries a tag when it
is in the inventory group of that name (Proxmox tags become groups through
inventory/inventory.proxmox.yml; other hosts are put in the same groups in
inventory/hosts.yml). A host gets the union of the stacks of every tag it carries.

Kept free of Ansible imports so ansible/tests can run it with plain python3.
"""

import re


class PlacementError(ValueError):
    """docker/placement.yml does not have the shape tag -> list of stack names."""


def group_name(tag):
    """The inventory group a tag becomes: Ansible replaces characters such as "-" with "_"."""
    return re.sub(r"[^A-Za-z0-9_]", "_", tag)


def stacks_for_groups(placement, groups):
    """Stacks for a host in `groups`, each once, in the order placement.yml lists them."""
    if not isinstance(placement, dict):
        raise PlacementError("placement must map each tag to a list of stacks")
    carried = set(groups)
    stacks = []
    for tag, tag_stacks in placement.items():
        if tag_stacks is None:
            tag_stacks = []
        if not isinstance(tag_stacks, list) or not all(isinstance(s, str) for s in tag_stacks):
            raise PlacementError("placement tag %r must hold a list of stack names" % (tag,))
        if group_name(str(tag)) not in carried:
            continue
        for stack in tag_stacks:
            if stack not in stacks:
                stacks.append(stack)
    return stacks


class FilterModule(object):
    def filters(self):
        return {"stacks_for_groups": stacks_for_groups}
