import importlib.util
from pathlib import Path
import tempfile
import unittest
import zipfile

TOOL = Path(__file__).parents[1] / "package-collection.py"
spec = importlib.util.spec_from_file_location("packager", TOOL)
packager = importlib.util.module_from_spec(spec)
spec.loader.exec_module(packager)

A = "CCBG-MUS-0001"
B = "CCBG-MUS-0002"
C = "CCBG-MUS-0003"


class PackagerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.site = self.root / "site"
        self.site.mkdir()
        self.private = self.root / "private"
        self.private.mkdir()
        self.catalog = {
            A: {"title": "Track One"},
            B: {"title": "Track / Two"},
            C: {"kind": "collection", "tracks": [B, A]},
        }
        for sku in (A, B):
            path = self.private / sku
            path.mkdir()
            (path / "master.mp3").write_bytes(sku.encode())

    def build(self, folder=None, inspect=lambda x: None):
        return packager.package(self.catalog, C, folder or self.private, self.site, inspect)

    def test_order_safe_names_and_bytes(self):
        with zipfile.ZipFile(self.build()) as archive:
            self.assertEqual(["01 - Track Two.mp3", "02 - Track One.mp3"], archive.namelist())
            self.assertEqual(B.encode(), archive.read("01 - Track Two.mp3"))

    def test_refuses_git_dirs_and_existing_outputs(self):
        with self.assertRaises(ValueError):
            self.build(self.site)
        (self.private / ".git").mkdir()
        (self.private / ".git" / "HEAD").write_text("ref: refs/heads/main")
        with self.assertRaises(ValueError):
            self.build()
        (self.private / ".git" / "HEAD").unlink()
        (self.private / ".git").rmdir()
        self.build()
        with self.assertRaises(FileExistsError):
            self.build()

    def test_refuses_symlink_masters(self):
        master = self.private / B / "master.mp3"
        master.unlink()
        master.symlink_to(self.private / A / "master.mp3")
        with self.assertRaisesRegex(ValueError, "Missing regular master"):
            self.build()

    def test_refuses_missing_repeated_or_nested_skus(self):
        for members in ([A, A], [A, C], [A, "CCBG-MUS-9999"]):
            self.catalog[C]["tracks"] = members
            with self.assertRaises(ValueError):
                self.build()

    def test_validates_each_mp3_before_creating_a_zip(self):
        count = []
        def validator(file):
            count.append(file)
            if len(count) == 2:
                raise ValueError("fixture refused")
        with self.assertRaisesRegex(ValueError, "fixture refused"):
            self.build(inspect=validator)
        self.assertFalse((self.private / C / "collection.zip").exists())


if __name__ == "__main__":
    unittest.main()
