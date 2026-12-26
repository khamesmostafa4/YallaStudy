#!/usr/bin/env python3
"""Build version-specific Arabic release notes from tracked Markdown or NEWS."""
from __future__ import annotations
import argparse
import ast
import os
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
VERSION_RE = re.compile(r"\d+\.\d+\.\d+")
MARKER = "<!-- yallastudy-release-notes:"
NEWS_RE = re.compile(r"const\s+NEWS\s*=\s*(\[.*?\]);\s*function\s+showNews\(", re.S)


def app_news(root=ROOT):
    html = (root / "app/src/main/assets/index.html").read_text(encoding="utf-8")
    found = NEWS_RE.search(html)
    if not found:
        raise ValueError("NEWS array is missing")
    rows = ast.literal_eval(found.group(1))
    result = {}
    for version, items in rows:
        if not VERSION_RE.fullmatch(version) or version in result or not isinstance(items, list) or not items or not all(isinstance(x, str) and x.strip() for x in items):
            raise ValueError("Invalid or duplicate NEWS version")
        result[version] = items
    return result


def release_content(version, root=ROOT):
    if not VERSION_RE.fullmatch(version):
        raise ValueError(f"Invalid release version: {version}")
    path = root / "release-notes" / f"v{version}.md"
    if path.is_file():
        content = path.read_text(encoding="utf-8").strip()
        if content and content.startswith("## "):
            return content
        raise ValueError(f"{path.name} must contain structured release notes")
    items = app_news(root).get(version)
    if not items:
        raise ValueError(f"No notes for v{version}. Add a NEWS entry or release-notes/v{version}.md")
    return "## أبرز ما في التحديث\n\n" + "\n".join(f"- {item}" for item in items)


def build_notes(version, channel, *, root=ROOT, repo="", run_id="", run_number="", sha="", historical=False):
    if channel not in ("official", "preview"):
        raise ValueError("Invalid channel")
    body = release_content(version, root)
    preview = channel == "preview"
    output = [f"{MARKER}v{version}:{channel} -->", f"# YallaStudy v{version}" + (" — نسخة تجريبية" if preview else ""), body]
    if preview:
        output += ["## التثبيت والتجربة",
                   "- هذه نسخة اختبار مستقلة باستخدام Package: `com.study.corner.preview`، وليست تحديثًا تلقائيًا للتطبيق الرسمي.\n"
                   "- احتفظ بالتطبيق الرسمي، واعمل نسخة احتياطية ثم استوردها داخل نسخة الاختبار.\n"
                   "- مفتاح توقيع Debug قد يختلف بين مرات البناء؛ احفظ بيانات الـPreview قبل استبدالها.\n"
                   "- نُشرت بعد اجتياز فحوصات المصدر وبناء APK؛ يلزم اختبار المزايا على هاتف فعلي قبل الاعتماد."]
    else:
        output += ["## طريقة التحديث",
                   "- احتفظ بنسخة احتياطية من بياناتك قبل التحديث.\n"
                   "- نزّل ملف APK المرفق بالإصدار الرسمي. ثبّته كتحديث عند توافق توقيع النسخة الحالية؛ لا تحذف النسخة الحالية إذا رفض الهاتف التثبيت."]
    if not historical and repo and run_id:
        meta = f"- [نتائج البناء والاختبارات](https://github.com/{repo}/actions/runs/{run_id})"
        if run_number:
            meta += f" · بناء #{run_number}"
        if sha:
            meta += f"\n- [الكود المستخدم في البناء](https://github.com/{repo}/commit/{sha})"
        output += ["## البناء والتحقق", meta]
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
