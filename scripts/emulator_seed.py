"""Fills the app's database for the emulator tests (scripts/emulator-flows.sh): one feed with 30
unread articles, and a newsletter feed with 8 from Alpha News and 3 from Beta Post, so lists can be
checked without an account or a website.

  python3 scripts/emulator_seed.py LIBRARY.DB   the app's database, copied while the app is stopped

Standard library only: it runs on the GitHub Actions runner next to the emulator.
"""

import sqlite3
import sys
import time

NEWSLETTERS = "https://feeds.example.com/newsletters/abcdefghijkl/" + "0" * 32
DAILY = "https://daily.example.com/feed"
MINUTE = 60_000


def seed(path, now):
    """Adds the feeds and their articles, the newest first in number; [now] in milliseconds."""
    db = sqlite3.connect(path)
    try:
        for position, (url, title) in enumerate([(NEWSLETTERS, "Newsletters"), (DAILY, "Daily Feed")]):
            db.execute("INSERT OR REPLACE INTO feeds (url, position, title, renamed, tags) VALUES (?, ?, ?, 0, '[]')", (url, position, title))

        def add(feed, name, number, author=None, site=None, every=60):
            article = f"{name.split()[0].lower()}-{number}"
            title = f"{name} {number}"
            db.execute(
                "INSERT OR REPLACE INTO articles (key, feedUrl, articleId, title, link, author, html, publishedAt, fetchedAt, read, authorUrl)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
                (f"{feed} {article}", feed, article, title, f"https://daily.example.com/{article}", author, f"<p>Text of {title}.</p>", now - number * every * MINUTE, now, site),
            )

        for n in range(1, 9):
            add(NEWSLETTERS, "Alpha issue", n, "Alpha News", "https://alpha.example.org")
        for n in range(1, 4):
            add(NEWSLETTERS, "Beta issue", n, "Beta Post", "https://beta.example.net")
        for n in range(1, 31):
            add(DAILY, "Daily item", n, every=90)
        db.commit()
        # Everything in the one file: the app gets it back without its -wal file.
        db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        db.execute("PRAGMA journal_mode = DELETE")
    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    seed(sys.argv[1], int(time.time() * 1000))
