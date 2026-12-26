#!/usr/bin/env python3
"""Build structured English GitHub release notes independently of localized app news."""
from __future__ import annotations
import argparse
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
VERSION_RE = re.compile(r"\d+\.\d+\.\d+")
ARABIC = re.compile(r"[\u0600-\u06ff\u0750-\u077f\u0870-\u089f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]")
MARKER = "<!-- yallastudy-release-notes-en:v2:"


def release_content(version, root=ROOT):
    if not VERSION_RE.fullmatch(version):
        raise ValueError(f"Invalid release version: {version}")
    path = root / "release-notes" / f"v{version}.md"
    if not path.is_file():
        raise ValueError(f"No English release notes for v{version}. Add {path.name} in release-notes/")
    content = path.read_text(encoding="utf-8").strip()
    if not content.startswith("## ") or not re.search(r"(?m)^- .+", content):
        raise ValueError(f"{path.name} must contain structured release notes")
    if ARABIC.search(content):
        raise ValueError(f"{path.name} must be in English; keep localized news in the app")
    return content


def build_notes(version, channel, *, root=ROOT, repo="", run_id="", run_number="", sha="", historical=False):
    if channel not in ("official", "preview"):
        raise ValueError("Invalid channel")
    preview = channel == "preview"
    output = [f"{MARKER}v{version}:{channel} -->", f"# YallaStudy v{version}" + (" — Pre-release" if preview else ""), release_content(version, root)]
    if preview:
        output += ["## Installation and testing",
                   "- This is a standalone test APK (`com.study.corner.preview`), not an automatic update to the official app.\n"
                   "- Keep the official app installed. Export a backup and import it into YallaStudy Test to try your existing data.\n"
                   "- The CI debug signing key may vary between builds; back up preview data before replacing the test app.\n"
                   "- Published after source checks and APK build verification. Real-device testing is required before official release."]
    else:
        output += ["## Updating",
                   "- Export a backup of your data before updating.\n"
                   "- Download the attached official APK and install it as an update if Android accepts the signature. Do not uninstall your current app if installation fails."]
    if not historical and repo and run_id:
        meta = f"- [Build and test results](https://github.com/{repo}/actions/runs/{run_id})"
        if run_number:
            meta += f" · Build #{run_number}"
        if sha:
            meta += f"\n- [Source commit](https://github.com/{repo}/commit/{sha})"
        output += ["## Build and verification", meta]
    return "\n\n".join(output).strip() + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", required=True)
    parser.add_argument("--channel", choices=("official", "preview"), required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.write_text(build_notes(args.version, args.channel,
        repo=os.getenv("GITHUB_REPOSITORY", ""), run_id=os.getenv("GITHUB_RUN_ID", ""),
        run_number=os.getenv("GITHUB_RUN_NUMBER", ""), sha=os.getenv("GITHUB_SHA", "")), encoding="utf-8")


if __name__ == "__main__":
    main()
