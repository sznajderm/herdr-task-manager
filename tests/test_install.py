"""Tests for install.sh. Each test installs into a temporary home folder."""
import os
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
INSTALL = ROOT / "install.sh"


def expected_links(app):
    """Maps each link install.sh should make to the repo file it points to."""
    links = {}
    for path in (ROOT / "mods").iterdir():
        links[app / "mods" / path.name] = path
    for path in (ROOT / "layouts").glob("*.json"):
        links[app / "layouts" / path.name] = path
    for path in (ROOT / "themes").glob("*.json"):
        links[app / "themes" / path.name] = path
    return links


class InstallTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = pathlib.Path(tmp.name)
        self.app = self.home / ".config" / "herdr-app"

    def install(self):
        env = {**os.environ, "HOME": str(self.home)}
        env.pop("HERDR_APP_HOME", None)
        result = subprocess.run([str(INSTALL)], env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result.stdout

    def assert_links(self):
        for link, target in expected_links(self.app).items():
            self.assertTrue(link.is_symlink(), f"{link} is not a link")
            self.assertEqual(os.path.realpath(link), os.path.realpath(target))

    def test_links_everything(self):
        self.install()
        self.assert_links()

    def test_second_run_changes_nothing(self):
        self.install()
        out = self.install()
        self.assertNotIn("linked", out)
        self.assertNotIn("backup", out)
        self.assertEqual(list(self.app.glob("backup-*")), [])
        self.assert_links()

    def test_moves_a_real_file_to_backup(self):
        (self.app / "layouts").mkdir(parents=True)
        (self.app / "layouts" / "tasks.json").write_text("{}")
        self.install()
        [backup] = self.app.glob("backup-*")
        self.assertEqual((backup / "layouts" / "tasks.json").read_text(), "{}")
        self.assert_links()

    def test_replaces_a_wrong_link(self):
        (self.app / "mods").mkdir(parents=True)
        (self.app / "mods" / "jira-cards").symlink_to(self.home)
        self.install()
        self.assertEqual(list(self.app.glob("backup-*")), [])
        self.assert_links()

    def test_unknown_option_fails(self):
        result = subprocess.run([str(INSTALL), "--nope"], capture_output=True, text=True,
                                env={**os.environ, "HOME": str(self.home)})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unknown option --nope", result.stderr)
        self.assertFalse(self.app.exists())


if __name__ == "__main__":
    unittest.main()
