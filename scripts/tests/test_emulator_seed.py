import glob
import json
import os
import re
import sqlite3
import sys
import tempfile
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from emulator_seed import DAILY, NEWSLETTERS, seed  # noqa: E402


def newest_schema():
    """The app's newest database schema, as Room wrote it down."""
    files = glob.glob(os.path.join(ROOT, "app", "schemas", "**", "*.json"), recursive=True)
    newest = max(files, key=lambda f: int(re.sub(r"\D", "", os.path.basename(f))))
    with open(newest, encoding="utf-8") as f:
        return json.load(f)["database"]["entities"]


class SeedTest(unittest.TestCase):
    def test_fills_the_apps_own_tables(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "library.db")
            db = sqlite3.connect(path)
            for table in newest_schema():
                db.execute(table["createSql"].replace("${TABLE_NAME}", table["tableName"]))
            db.commit()
            db.close()
            seed(path, 1_800_000_000_000)
            db = sqlite3.connect(path)
            unread = dict(db.execute("SELECT feedUrl, COUNT(*) FROM articles WHERE read = 0 GROUP BY feedUrl"))
            senders = dict(db.execute("SELECT author, COUNT(*) FROM articles WHERE author IS NOT NULL GROUP BY author"))
            db.close()
            self.assertEqual({NEWSLETTERS: 11, DAILY: 30}, unread)
            self.assertEqual({"Alpha News": 8, "Beta Post": 3}, senders)


if __name__ == "__main__":
    unittest.main()
