#!/usr/bin/env python3
"""Organize releases without deleting any release assets, tags, or stable builds."""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import os
import re
import subprocess
from release_notes import ARABIC, MARKER, build_notes

STABLE = re.compile(r"v(\d+\.\d+\.\d+)")
PREVIEW = re.compile(r"v(\d+\.\d+\.\d+)-preview\.(\d+)")
ARCHIVE_MARKER = "<!-- yallastudy-archived-preview -->"


def official(r):
    return bool(STABLE.fullmatch(r.get("tag_name", "")) and not r.get("draft") and not r.get("prerelease"))


def preview(r):
    m = PREVIEW.fullmatch(r.get("tag_name", ""))
    # Only our automatically generated preview release format, never a
    # signing-migration or other custom pre-release.
    if not m or r.get("draft") or not r.get("prerelease"):
        return None
    names = [a.get("name") for a in r.get("assets", [])]
    if names != [f"YallaStudy-Test-{m[1]}.apk"]:
        return None
    return m[1], int(m[2])


def planned_archives(releases):
    stable = {STABLE.fullmatch(r["tag_name"])[1] for r in releases if official(r) and
              any(a.get("name", "").endswith(".apk") for a in r.get("assets", []))}
    groups = {}
    for r in releases:
        p = preview(r)
        if p:
            groups.setdefault(p[0], []).append((p[1], r))
    result = []
    for version, entries in groups.items():
        entries.sort(key=lambda x: x[0], reverse=True)
        # Keep latest test build of each unreleased version. Once a matching
        # official APK is published all its previews are redundant.
        for run, r in entries if version in stable else entries[1:]:
            result.append(r)
    return result


def history_rows():
    return json.loads((Path(__file__).resolve().parents[1] / "release-notes/history.en.json").read_text(encoding="utf-8"))


def reviewed_translation(r):
    """Translate only an exact, reviewed historical body; never overwrite unknown text."""
    history = history_rows()
    old = r.get("body") or ""
    if not ARABIC.search(old + (r.get("name") or "")):
        return None
    row = history.get(r["tag_name"])
    if not row or row["original_body_sha256"] != hashlib.sha256(old.encode()).hexdigest():
        raise ValueError(f"Unreviewed non-English release notes for {r['tag_name']}; review and translate before updating.")
    if ARABIC.search(row["name"] + row["body"]):
        raise ValueError(f"Historical translation is not English for {r['tag_name']}")
    return {"name": row["name"], "body": row["body"]}


def preserved_notes(r):
    tag = r["tag_name"]
    match = STABLE.fullmatch(tag)
    if not official(r) or not match:
        return None
    translated = reviewed_translation(r)
    if translated:
        return translated
    if MARKER in (r.get("body") or ""):
        return None
    try:
        new = build_notes(match[1], "official", historical=True)
    except ValueError:
        return None
    old = (r.get("body") or "").strip()
    if old:
        new += "\n<details>\n<summary>Previous changelog (preserved)</summary>\n\n" + old + "\n\n</details>\n"
    return {"name": f"YallaStudy {tag}", "body": new}


def retained_preview_notes(r):
    info = preview(r)
    if not info:
        return None
    translated = reviewed_translation(r)
    if translated:
        return {**translated, "make_latest": "false"}
    if MARKER in (r.get("body") or ""):
        return None
    version, run = info
    try:
        new = build_notes(version, "preview", historical=True)
    except ValueError:
        return None
    old = (r.get("body") or "").strip()
    if old:
        new += "\n<details>\n<summary>Previous notes (preserved)</summary>\n\n" + old + "\n\n</details>\n"
    return {"name": f"YallaStudy v{version} · Preview #{run}", "body": new, "make_latest": "false"}


def archive_patch(r):
    translated = reviewed_translation(r)
    old = (translated or {}).get("body", r.get("body") or "")
    body = old if ARCHIVE_MARKER in old else ARCHIVE_MARKER + "\n> Superseded test build — archived as a draft to preserve its files. Use the latest published test build.\n\n" + old
    return {"draft": True, "prerelease": True, "make_latest": "false",
            "name": f"Archived · {r['tag_name']}", "body": body}


def call_gh(args, body=None):
    result = subprocess.run(["gh", "api", *args, *(["--input", "-"] if body is not None else [])],
        input=json.dumps(body, ensure_ascii=False) if body is not None else None,
        capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


def get_releases(repo):
    pages = call_gh(["--paginate", "--slurp", f"repos/{repo}/releases?per_page=100"])
    return [r for page in pages for r in page]


def show_list(label, releases):
    published = [r for r in releases if not r.get("draft")]
    drafts = [r for r in releases if r.get("draft")]
    print(f"{label}: {len(published)} published, {len(drafts)} drafts", flush=True)
    for r in published:
        print(f"  {'PREVIEW' if r.get('prerelease') else 'OFFICIAL'} {r['tag_name']} | {r.get('name', '')!r} | {len(r.get('assets', []))} assets", flush=True)


def draft_tag_repair(repo, r):
    """Reassociate an archived draft with its verified existing tag, never create/delete tags."""
    tag = r.get("tag_name", "")
    if not (r.get("draft") and tag.startswith("untagged-") and ARCHIVE_MARKER in (r.get("body") or "")):
        return None
    match = re.fullmatch(r"Archived · (v\d+\.\d+\.\d+-preview\.\d+)", r.get("name") or "")
    if not match:
        return None
    expected = match[1]
    historical = history_rows().get(expected)
    if not historical or historical.get("release_id") != r["id"] or set(historical.get("asset_ids", [])) != {a["id"] for a in r.get("assets", [])}:
        return None
    ref = call_gh([f"repos/{repo}/git/ref/tags/{expected}"])
    if ref.get("ref") != f"refs/tags/{expected}":
        raise ValueError(f"Existing tag could not be verified: {expected}")
    return {"tag_name": expected, "draft": True, "prerelease": True, "make_latest": "false"}


def apply_patch(repo, r, patch):
    # GitHub can reset a draft to an internal untagged reference if the tag
    # is omitted from a draft metadata update. Explicitly retain the tag.
    expected_tag = patch.get("tag_name", r["tag_name"])
    if r.get("draft") or patch.get("draft"):
        patch = {**patch, "tag_name": expected_tag}
    changed = call_gh(["--method", "PATCH", f"repos/{repo}/releases/{int(r['id'])}"], patch)
    assert changed["tag_name"] == expected_tag, "Tag unexpectedly changed"
    assert {a["id"] for a in changed.get("assets", [])} == {a["id"] for a in r.get("assets", [])}, "Asset set unexpectedly changed"
    return changed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=os.getenv("GITHUB_REPOSITORY"))
    parser.add_argument("--apply", action="store_true", help="Apply reversible archive and notes changes")
    args = parser.parse_args()
    if not args.repo or not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", args.repo):
        parser.error("Valid repository required")
    releases = get_releases(args.repo)
    show_list("BEFORE", releases)
    try:
        latest = call_gh([f"repos/{args.repo}/releases/latest"])
        latest_id = latest.get("id")
    except subprocess.CalledProcessError:
        latest_id = None
    failures, updated, archived = [], [], []
    archive = planned_archives(releases)
    archive_ids = {r["id"] for r in archive}
    for r in releases:
        if r["id"] in archive_ids:
            continue
        try:
            patch = (draft_tag_repair(args.repo, r) or reviewed_translation(r) if r.get("draft") and ARCHIVE_MARKER in (r.get("body") or "")
                     else preserved_notes(r) or retained_preview_notes(r))
        except ValueError as error:
            failures.append(r["tag_name"])
            print(f"::warning::{error}", flush=True)
            continue
        if not patch:
            continue
        # Preserve the repository's current latest designation. If the API
        # has no known latest, avoid modifying the designation altogether.
        if official(r) and latest_id is not None:
            patch["make_latest"] = "true" if r["id"] == latest_id else "false"
        print(f"NOTES {r['tag_name']}", flush=True)
        if args.apply:
            try:
                apply_patch(args.repo, r, patch)
                updated.append(r["tag_name"])
            except (AssertionError, ValueError, subprocess.CalledProcessError) as error:
                failures.append(r["tag_name"])
                print(f"::warning::Could not update {r['tag_name']}: {getattr(error, 'stderr', None) or error}", flush=True)
    for r in archive:
        tag = r["tag_name"]
        if r.get("immutable"):
            print(f"::warning::Immutable preview {tag} kept published; not deleting anything.", flush=True)
            failures.append(tag)
            continue
        print(f"ARCHIVE {tag} (preserve assets and tag)", flush=True)
        if args.apply:
            try:
                change = apply_patch(args.repo, r, archive_patch(r))
                if not change.get("draft"):
                    raise AssertionError("Release was not archived")
                archived.append(tag)
            except (AssertionError, ValueError, subprocess.CalledProcessError) as error:
                failures.append(tag)
                print(f"::warning::Could not archive {tag}: {getattr(error, 'stderr', None) or error}", flush=True)
    if args.apply:
        remaining = get_releases(args.repo)
        show_list("AFTER", remaining)
        for r in remaining:
            if (official(r) or preview(r) or (r.get("draft") and ARCHIVE_MARKER in (r.get("body") or ""))) and ARABIC.search((r.get("name") or "") + (r.get("body") or "")):
                if r["tag_name"] not in failures:
                    failures.append(r["tag_name"])
                print(f"::warning::Non-English metadata remains for {r['tag_name']}", flush=True)
        print(f"SUMMARY: {len(updated)} release descriptions organized, {len(archived)} previews archived, {len(failures)} failed. No tags or assets deleted.", flush=True)
        if failures:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
