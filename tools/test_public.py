#!/usr/bin/env python3
"""Checks run in a temporary repository without changing the caller's index."""

import hashlib
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

CHECK = Path(__file__).resolve().with_name("check_public.py")


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.repo = self.root / "sample"
        self.repo.mkdir()
        self.env = {k: v for k, v in os.environ.items() if not k.startswith(("GIT_", "PUBLIC_"))}
        self.git("init", "-q")
        self.manifest = self.repo / "tools/public-files.txt"
        self.manifest.parent.mkdir()
        self.manifest.write_text("tools/public-files.txt\nintro.md\n")
        self.doc = self.repo / "intro.md"
        self.doc.write_text("demo\n")
        self.git("add", "--", "tools/public-files.txt", "intro.md")

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.repo, env=self.env, check=True)

    def check(self, success, *args):
        result = subprocess.run([sys.executable, CHECK, *args], cwd=self.repo,
                                env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.assertEqual(result.returncode, 0 if success else 1, result.stdout)
        self.assertNotIn(b"local-only-marker", result.stdout)

    def test_only_index_is_scanned(self):
        self.doc.write_text("hidden" + "@" + "example.invalid")
        self.check(True)
        self.git("add", "intro.md")
        self.check(False)

    def test_external_terms_and_ref(self):
        tree = subprocess.check_output(["git", "write-tree"], cwd=self.repo, env=self.env).decode().strip()
        terms = self.root / "terms"
        terms.write_text("local-only-marker")
        self.env["PUBLIC_DENYLIST_FILE"] = str(terms)
        self.doc.write_text("LOCAL-ONLY-MARKER")
        self.git("add", "intro.md")
        self.check(False)
        self.check(True, "--ref", tree)

    def test_unlisted_file_and_symlink(self):
        extra = self.repo / "extra"
        extra.write_text("local-only-marker")
        self.git("add", "extra")
        self.check(False)
        extra.unlink()
        extra.symlink_to(self.doc)
        self.git("add", "extra")
        self.check(False)

    def test_changed_image(self):
        image = self.repo / "sample.png"
        image.write_bytes(b"\x00demo")
        digest = hashlib.sha256(image.read_bytes()).hexdigest()
        with self.manifest.open("a") as target:
            target.write("sample.png  " + digest + "\n")
        self.git("add", "tools/public-files.txt", "sample.png")
        self.check(True)
        image.write_bytes(b"\x00changed")
        self.git("add", "sample.png")
        self.check(False)


if __name__ == "__main__":
    unittest.main()
