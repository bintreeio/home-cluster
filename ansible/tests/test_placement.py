"""Offline tests for placement resolution (run by `npm run check`).

Placement decides which docker stacks a host runs: docker/placement.yml maps a
tag to its stacks, and a host gets the union of the stacks of every tag it carries.
"""

import os
import re
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "plugins", "filter"))

from placement import PlacementError, group_name, stacks_for_groups  # noqa: E402

PLACEMENT = {
    "dns": ["technitium"],
    "dns-main": ["caddy", "dnsweaver"],
    "monitoring": ["caddy", "uptime"],
}


class StacksForGroups(unittest.TestCase):
    def test_single_tag(self):
        self.assertEqual(stacks_for_groups(PLACEMENT, ["dns"]), ["technitium"])

    def test_union_of_two_tags(self):
        self.assertEqual(
            stacks_for_groups(PLACEMENT, ["dns", "dns_main"]),
            ["technitium", "caddy", "dnsweaver"],
        )

    def test_stack_under_two_tags_is_listed_once(self):
        self.assertEqual(
            stacks_for_groups(PLACEMENT, ["dns_main", "monitoring"]),
            ["caddy", "dnsweaver", "uptime"],
        )

    def test_tag_with_no_entry_adds_nothing(self):
        self.assertEqual(
            stacks_for_groups(PLACEMENT, ["debian", "dns", "pulumi"]), ["technitium"]
        )

    def test_host_with_no_tags_gets_nothing(self):
        self.assertEqual(stacks_for_groups(PLACEMENT, []), [])

    def test_only_unknown_tags_gets_nothing(self):
        self.assertEqual(stacks_for_groups(PLACEMENT, ["debian", "all"]), [])

    def test_order_follows_the_placement_file_not_the_host(self):
        self.assertEqual(
            stacks_for_groups(PLACEMENT, ["dns_main", "dns"]),
            ["technitium", "caddy", "dnsweaver"],
        )

    def test_tag_is_matched_by_its_inventory_group_name(self):
        # Ansible group names cannot hold "-", so the tag dns-main is the group dns_main.
        self.assertEqual(stacks_for_groups(PLACEMENT, ["dns-main"]), [])

    def test_tag_listed_without_stacks_adds_nothing(self):
        self.assertEqual(stacks_for_groups({"nas": None, "dns": ["technitium"]}, ["nas"]), [])

    def test_malformed_placement_is_refused(self):
        for bad in (["technitium"], {"dns": "technitium"}, {"dns": [1]}, None):
            with self.assertRaises(PlacementError):
                stacks_for_groups(bad, ["dns"])


REPO = os.path.join(os.path.dirname(__file__), "..", "..")


def read_placement_file():
    """docker/placement.yml, read without a YAML library: only `tag:` and `  - stack` lines."""
    placement, tag = {}, None
    with open(os.path.join(REPO, "docker", "placement.yml")) as handle:
        for number, line in enumerate(handle, 1):
            line = line.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            is_tag = re.fullmatch(r"([a-z][a-z0-9_-]*):", line)
            is_stack = re.fullmatch(r"  - ([a-z0-9][a-z0-9_-]*)", line)
            if is_tag:
                tag = is_tag.group(1)
                placement[tag] = []
            elif is_stack and tag is not None:
                placement[tag].append(is_stack.group(1))
            else:
                raise AssertionError("docker/placement.yml line %d is not `tag:` or `  - stack`: %r" % (number, line))
    return placement


class PlacementFile(unittest.TestCase):
    def test_every_placed_stack_has_a_compose_file(self):
        placement = read_placement_file()
        self.assertTrue(placement)
        for tag, stacks in placement.items():
            for stack in stacks:
                path = os.path.join(REPO, "docker", stack, "compose.yml")
                self.assertTrue(os.path.isfile(path), "%s places %s, but docker/%s/compose.yml is missing" % (tag, stack, stack))

    def test_no_two_tags_become_the_same_group(self):
        groups = [group_name(tag) for tag in read_placement_file()]
        self.assertEqual(len(groups), len(set(groups)))

    def test_the_dns_hosts_resolve_as_intended(self):
        placement = read_placement_file()
        self.assertEqual(stacks_for_groups(placement, ["debian", "dns"]), ["technitium"])
        self.assertEqual(stacks_for_groups(placement, ["debian", "dns", "dns_main"]), ["technitium", "caddy", "dnsweaver"])


if __name__ == "__main__":
    unittest.main()
