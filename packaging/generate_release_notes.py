#!/usr/bin/env python3
"""Extract release-notes.json and concise Markdown body from package.json."""

from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = "n2geek/FlowDL"
SITE_URL = "https://n2geek.github.io/FlowDL/"


def abs_image_url(path: str, tag: str) -> str:
    p = (path or "").strip()
    if not p:
        return ""
    if p.startswith("http://") or p.startswith("https://"):
        return p
    return f"https://raw.githubusercontent.com/{REPO}/{tag}/ui/{p.lstrip('/')}"


def main() -> None:
    tag = sys.argv[1] if len(sys.argv) > 1 else ""
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("release-meta")
    out_dir.mkdir(parents=True, exist_ok=True)

    pkg = json.loads(Path("package.json").read_text(encoding="utf-8"))
    version = str(pkg.get("version", "2.1.0")).lstrip("vV")
    if not tag:
        tag = f"v{version}"

    rn = dict(pkg.get("releaseNotes") or {})
    rn["version"] = version
    if rn.get("heroImage"):
        rn["heroImage"] = abs_image_url(rn["heroImage"], tag)

    highlights = []
    for h in rn.get("highlights") or []:
        item = dict(h)
        if item.get("image"):
            item["image"] = abs_image_url(item["image"], tag)
        highlights.append(item)
    rn["highlights"] = highlights

    (out_dir / "release-notes.json").write_text(
        json.dumps(rn, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    lines: list[str] = []
    title = rn.get("title") or f"FlowDL v{version}"
    lines.append(f"## {title}")
    if rn.get("subtitle"):
        lines.append("")
        lines.append(rn["subtitle"])
    if rn.get("heroImage"):
        lines.append("")
        lines.append(f"![{title}]({rn['heroImage']})")

    if highlights:
        lines.append("")
        for h in highlights:
            tag_label = f"[{h.get('tag')}] " if h.get("tag") else ""
            lines.append(f"- **{tag_label}{h.get('title', '')}** : {h.get('description', '')}")
            if h.get("image"):
                lines.append("")
                lines.append(f"  ![{h.get('title', '')}]({h['image']})")

    imps = rn.get("improvements") or []
    if imps:
        lines.append("")
        lines.append("### Améliorations")
        for item in imps:
            lines.append(f"- {item}")

    fixes = rn.get("fixes") or []
    if fixes:
        lines.append("")
        lines.append("### Corrections")
        for item in fixes:
            lines.append(f"- {item}")

    lines.extend(
        [
            "",
            "### Téléchargements",
            f"Guide et téléchargement rapide : {SITE_URL}",
            "",
            "| Plateforme | Fichier |",
            "| --- | --- |",
            "| macOS Apple Silicon (M1 à M4) | `FlowDL-macOS-arm64.dmg` |",
            "| macOS Intel (dernière version : v2.2.1) | [FlowDL-macOS-x64.dmg](https://github.com/n2geek/FlowDL/releases/download/v2.2.1/FlowDL-macOS-x64.dmg) |",
            "| Windows 10 / 11 | `FlowDL_Setup_x64.exe` |",
            "| Windows portable | `FlowDL-Windows-x64-portable.zip` |",
        ]
    )

    (out_dir / "release-body.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Generated release-notes.json and release-body.md for {tag} (v{version})")


if __name__ == "__main__":
    main()
