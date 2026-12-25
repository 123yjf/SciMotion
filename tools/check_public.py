#!/usr/bin/env python3
"""Review the Git index or a named tree. Never log matched content or unknown paths."""

import argparse
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

MANIFEST = "tools/public-files.txt"
RULES = {
    "local path": r"(?i)(?:/(?:users|home|volumes|private/var/folders)/|[a-z]:[\\/]users[\\/])[^/\s\\]+",
    "email": r"(?i)\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b",
    "private key": r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----",
    "token": r"\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-)[A-Za-z0-9_-]{16,}",
    "private URL": r"(?i)https?://(?:[^\s/?]+@|[^\s]*[?&](?:token|key|signature|x-amz-signature|sig)=)",
    "internal address": r"(?<![\d.])(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.(?:\d{1,3}\.){1,2}\d{1,3}(?![\d.])",
}
SENSITIVE_PATH = re.compile(
    r"(^|/)(?:\.env(?:\..*)?|\.npmrc|\.git|\.ssh|\.codex|node_modules|"
    r"id_(?:rsa|ed25519)|credentials(?:\..*)?|.*\.(?:p12|pfx|pem|key|kdbx|dat|latents|wav|mp4|mobileprovision))($|/)",
    re.IGNORECASE,
)
BINARY_TYPES = {".png", ".gif", ".jpg", ".jpeg", ".webp", ".ico"}


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL)


def normalized(text):
    return unicodedata.normalize("NFKC", text).casefold()


def denylist():
    filename = os.getenv("PUBLIC_DENYLIST_FILE")
    if not filename:
        return []
    path = Path(filename).resolve(strict=True)
    if Path.cwd() in path.parents or path == Path.cwd():
        raise ValueError("must be external")
    terms = [normalized(t.strip()) for t in path.read_text(encoding="utf-8").splitlines() if t.strip()]
    if not terms:
        raise ValueError("empty denylist")
    return terms


def read_manifest(data):
    approved = {}
    for line in data.decode("utf-8").splitlines():
        if line.startswith("#") or not line:
            continue
        name, sep, digest = line.partition("  ")
        if not name or name in approved or (sep and not re.fullmatch("[0-9a-f]{64}", digest)):
            raise ValueError("invalid entry")
        approved[name] = digest
    return approved


def review(ref):
    terms = denylist()
    tree = (git("rev-parse", "--verify", "--end-of-options", ref + "^{tree}") if ref
            else git("write-tree")).strip().decode("ascii")
    files = {}
    for row in git("ls-tree", "-rz", tree).split(b"\0"):
        if not row:
            continue
        meta, raw = row.split(b"\t", 1)
        mode, kind, oid = meta.split()
        if mode not in (b"100644", b"100755") or kind != b"blob":
            raise ValueError("non-regular entry")
        files[raw.decode("utf-8")] = oid.decode("ascii")
    approved = read_manifest(git("cat-file", "blob", files[MANIFEST]))
    if approved.keys() != files.keys():
        print("Manifest mismatch. Unlisted: %d. Missing: %d." %
              (len(files.keys() - approved.keys()), len(approved.keys() - files.keys())))
        return 1
    failures = 0
    for i, (name, digest) in enumerate(approved.items(), 1):
        def fail(reason):
            nonlocal failures
            failures += 1
            print("Blocked manifest entry %d: %s" % (i, reason))

        data = git("cat-file", "blob", files[name])
        if SENSITIVE_PATH.search(name) or any(ord(c) < 32 for c in name):
            fail("sensitive filename")
        content = name
        if digest:
            if Path(name).suffix.lower() not in BINARY_TYPES or hashlib.sha256(data).hexdigest() != digest:
                fail("unapproved binary or changed digest")
        elif b"\0" in data or Path(name).suffix.lower() in BINARY_TYPES:
            fail("unexpected binary")
        else:
            content += "\n" + data.decode("utf-8")
        for reason, pattern in RULES.items():
            if re.search(pattern, content):
                fail(reason)
        if terms:
            folded = normalized(content)
            if any(term in folded for term in terms):
                fail("private term")
    print("Reviewed %d files, %d pinned assets. Local denylist %s. Findings: %d." %
          (len(files), sum(bool(d) for d in approved.values()), "on" if terms else "off", failures))
    return int(bool(failures))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", help="Git revision to check instead of the index")
    try:
        os.chdir(git("rev-parse", "--show-toplevel").decode().rstrip("\n"))
        sys.exit(review(parser.parse_args().ref))
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError):
        sys.exit("Cannot verify snapshot. Check Git tree, regular files, UTF-8, manifest and external denylist.")
