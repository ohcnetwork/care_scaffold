#!/usr/bin/env python3
"""Compare the scaffold catalog and shared dependencies with a local care_fe checkout."""

import argparse
from collections import defaultdict
from pathlib import Path
import re


SCAFFOLD = Path(__file__).resolve().parent.parent


def check(host):
    src = host / "src"
    types = (src / "pluginTypes.ts").read_text()
    catalog = (SCAFFOLD / "skills/care-extension-points/SKILL.md").read_text()
    slots = re.search(r"export type SupportedPluginComponents\s*=\s*\{(.*?)\};", types, re.S)
    if not slots:
        raise ValueError("Could not locate SupportedPluginComponents in src/pluginTypes.ts")
    declared = set(re.findall(r"^\s*(\w+)\s*:", slots[1], re.M))
    rows = dict(
        re.findall(
            r"^\| `(\w+)` \|.*?\| (.*) \|$",
            catalog.partition("### Other manifest surfaces")[0],
            re.M,
        )
    )
    sites = defaultdict(set)
    for path in src.rglob("*.tsx"):
        for name in re.findall(r'__name="(\w+)"', path.read_text()):
            sites[name].add(path.relative_to(src))

    errors = []
    for name in sorted(declared | rows.keys() | sites.keys()):
        if name not in declared:
            errors.append(f"{name} is absent from SupportedPluginComponents")
        elif name not in rows:
            errors.append(f"{name} is missing from the catalog")
        elif name not in sites and "No render site" not in rows[name]:
            errors.append(f"{name} has no matching render site")
        else:
            for path in sorted(sites.get(name, ())):
                if path.name not in rows[name]:
                    errors.append(f"{name} has an undocumented render site in {path}")

    config = (host / "vite.config.mts").read_text()
    template = (SCAFFOLD / "templates/frontend/vite.config.ts").read_text()
    shared = re.search(r"const federationShared\s*=\s*\[(.*?)\]", config, re.S)
    remote = re.search(r"shared:\s*\[(.*?)\]", template, re.S)
    if not shared or not remote:
        raise ValueError(
            "Could not locate federation shared lists. Check both Vite configurations."
        )
    dependencies = set(re.findall(r'"([^"]+)"', remote[1]))
    for package in sorted(dependencies - set(re.findall(r'"([^"]+)"', shared[1]))):
        errors.append(f"Host no longer shares {package}")
    if errors:
        raise ValueError("\n".join(errors))
    print(
        f"Checked {len(declared)} declared slots, {len(sites)} with render sites, "
        f"and {len(dependencies)} shared packages."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path, nargs="?", default=SCAFFOLD / "care_fe")
    try:
        check(parser.parse_args().checkout)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"{exc}\n")
