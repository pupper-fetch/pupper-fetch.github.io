#!/usr/bin/env python3
"""Checks the site before a push: run `python3 tools/check_site.py` from the repo root.

Fails when index.html is missing, a local src/href/poster does not exist, a file is over budget,
a looping video lacks muted+playsinline (no autoplay on iPhones), a video with controls would
download on page load (no preload="none"), a video has no poster, or a section is missing.
"""
import os
import subprocess
import sys
from html.parser import HTMLParser
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SECTIONS = {"fsm", "perception", "pickup", "locomotion", "videos"}
MB = 1024 * 1024
MAX_FILE = 50 * MB          # GitHub warns above 50 MB
MAX_FULL_VIDEO = 20 * MB
MAX_LOOP = 5 * MB
MAX_SITE = 100 * MB


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs, self.ids, self.videos = [], set(), []
        self._video = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            self.ids.add(a["id"])
        for key in ("src", "href", "poster"):
            if a.get(key):
                self.refs.append(a[key])
        if tag == "video":
            self._video = {"attrs": a, "sources": [a["src"]] if a.get("src") else []}
            self.videos.append(self._video)
        elif tag == "source" and self._video is not None and a.get("src"):
            self._video["sources"].append(a["src"])

    def handle_endtag(self, tag):
        if tag == "video":
            self._video = None


def exists_exact(path):
    """True only if every path component matches on disk with the same case (Pages is case-sensitive)."""
    rel = os.path.relpath(path, ROOT)
    cur = ROOT
    for part in rel.split(os.sep):
        if part not in os.listdir(cur):
            return False
        cur = os.path.join(cur, part)
    return os.path.isfile(cur)


def has_audio(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries",
                          "stream=index", "-of", "csv=p=0", path], capture_output=True, text=True)
    return bool(out.stdout.strip())


def local_path(ref):
    u = urlparse(ref)
    if u.scheme or ref.startswith(("#", "//", "mailto:")):
        return None
    return os.path.join(ROOT, u.path.lstrip("/"))


def main():
    errors = []
    index = os.path.join(ROOT, "index.html")
    if not os.path.exists(index):
        print("FAIL: index.html missing")
        return 1
    page = Page()
    with open(index, encoding="utf-8") as f:
        page.feed(f.read())

    for ref in page.refs:
        p = local_path(ref)
        if p and not exists_exact(p):
            errors.append(f"missing file (or wrong case): {ref}")
        if ref.startswith("#") and len(ref) > 1 and ref[1:] not in page.ids:
            errors.append(f"link to missing id: {ref}")

    if page.videos and "static/js/loops.js" not in page.refs:
        errors.append("static/js/loops.js not included (pause buttons, reduced motion)")

    for missing in sorted(SECTIONS - page.ids):
        errors.append(f"missing section id: {missing}")

    for v in page.videos:
        a, name = v["attrs"], (v["sources"] or ["<no source>"])[0]
        if not v["sources"]:
            errors.append("video without a source")
        if not a.get("poster"):
            errors.append(f"video without poster: {name}")
        loop = "autoplay" in a
        if loop and not ("muted" in a and "playsinline" in a):
            errors.append(f"autoplay video needs muted + playsinline: {name}")
        if "controls" in a and a.get("preload") != "none":
            errors.append(f'video with controls needs preload="none": {name}')
        if loop and "data-loop" not in a:
            errors.append(f"autoplay video needs data-loop (pause button + reduced motion): {name}")
        if not loop and not a.get("aria-label"):
            errors.append(f"video needs aria-label: {name}")
        budget = MAX_LOOP if loop else MAX_FULL_VIDEO
        for s in v["sources"]:
            p = local_path(s)
            if p and os.path.exists(p) and has_audio(p):
                errors.append(f"{s}: has an audio track (strip it: the page never needs sound)")
            if p and os.path.exists(p) and os.path.getsize(p) > budget:
                errors.append(f"{s}: {os.path.getsize(p) / MB:.1f} MB > {budget / MB:.0f} MB")

    total = 0
    for d, dirs, files in os.walk(ROOT):
        dirs[:] = [x for x in dirs if not x.startswith(".")]
        for fn in files:
            size = os.path.getsize(os.path.join(d, fn))
            total += size
            if size > MAX_FILE:
                errors.append(f"{os.path.relpath(os.path.join(d, fn), ROOT)} over 50 MB")
    if total > MAX_SITE:
        errors.append(f"site is {total / MB:.0f} MB > {MAX_SITE / MB:.0f} MB")

    for e in errors:
        print("FAIL:", e)
    print(f"{'FAIL' if errors else 'PASS'}: {len(page.refs)} refs, {len(page.videos)} videos, "
          f"site {total / MB:.1f} MB")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
