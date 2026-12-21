"""Stage release 2.0.0 without changing its network profiles or payloads."""

import argparse
import re
import shutil
import subprocess
from pathlib import Path

REVISION = "7c8937de28e0cf6534e565f2ee3820450018e7f0"
LAUNCH = re.compile(rb'^start "zapret: %~n0" /min ', re.MULTILINE)
SETUP = re.compile(rb"^call service\.bat (?:status_zapret|check_updates)\r?\n", re.MULTILINE)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("upstream", type=Path)
    options = parser.parse_args()
    upstream = options.upstream.resolve(strict=True)
    revision = subprocess.check_output(
        ["git", "-C", str(upstream), "rev-parse", "HEAD"], text=True
    ).strip()
    if revision != REVISION:
        raise SystemExit(f"Expected Flowseal 2.0.0 at {REVISION}")
    changes = subprocess.check_output(
        ["git", "-C", str(upstream), "status", "--porcelain"], text=True
    ).strip()
    if changes:
        raise SystemExit("The upstream checkout must be clean.")
    target = Path(__file__).resolve().parents[1] / "extra" / "zapret" / "flowseal"
    target.mkdir(parents=True, exist_ok=True)
    for folder in ("bin", "lists", "lua", "utils", ".service"):
        shutil.copytree(upstream / folder, target / folder, dirs_exist_ok=True)
    for filename in ("service.bat", "LICENSE.txt"):
        shutil.copy2(upstream / filename, target / filename)
    presets = sorted(upstream.glob("general*.bat"))
    for preset in presets:
        content = preset.read_bytes()
        cleaned, calls = SETUP.subn(b"", content)
        foreground, launches = LAUNCH.subn(b"", cleaned)
        if calls != 2 or launches != 1:
            raise SystemExit(f"Unexpected launcher layout: {preset.name}")
        (target / preset.name).write_bytes(foreground)
    print(f"Staged {len(presets)} Flowseal 2.0.0 profiles with foreground process ownership.")


if __name__ == "__main__":
    main()
