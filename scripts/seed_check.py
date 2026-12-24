"""Throwaway: fills the debug app's database with feeds and newsletters, and reads back what is read."""
import re, sqlite3, sys, time
import xml.etree.ElementTree as ET
cmd, db = sys.argv[1], sys.argv[2]
c = sqlite3.connect(db)
NL = "https://feeds.example.com/newsletters/abcdefghijkl/" + "0" * 32
DAILY = "https://daily.example.com/feed"
if cmd == "seed":
    now = int(time.time() * 1000)
    for i, (url, title) in enumerate([(NL, "Newsletters"), (DAILY, "Daily Feed")]):
        c.execute("insert or replace into feeds(url,position,title,siteUrl,folderId,iconUrl,renamed,tags) values(?,?,?,?,?,?,0,'[]')", (url, i, title, None, None, None))
    def add(feed, id_, title, author, site, at):
        c.execute("insert or replace into articles(key,feedUrl,articleId,title,link,author,html,publishedAt,fetchedAt,read,imageUrl,authorUrl) values(?,?,?,?,?,?,?,?,?,0,NULL,?)",
                  (feed + " " + id_, feed, id_, title, "https://daily.example.com/" + id_, author, "<p>Text of " + title + "</p>", at, now, site))
    for i in range(8): add(NL, f"a{i}", f"Alpha issue {i+1}", "Alpha News", "https://alpha.example.org", now - (i + 1) * 3600_000)
    for i in range(3): add(NL, f"b{i}", f"Beta issue {i+1}", "Beta Post", "https://beta.example.net", now - (i + 1) * 3500_000)
    for i in range(30): add(DAILY, f"d{i:02}", f"Daily item {i+1:02}", None, None, now - (i + 1) * 5400_000)
    c.commit()
    c.execute("pragma wal_checkpoint(truncate)"); c.execute("pragma journal_mode=delete")
else:  # passed UI.XML: read are exactly the ones above the first one on screen
    order = [t for t, in c.execute("select title from articles where feedUrl=? order by publishedAt desc", (DAILY,))]
    read = [t for t, in c.execute("select title from articles where read=1 order by publishedAt desc")]
    seen = []
    for n in ET.parse(sys.argv[3]).getroot().iter("node"):
        for m in re.findall(r"Daily item \d\d", n.get("text", "") + " " + n.get("content-desc", "")):
            if m not in seen: seen.append(m)
    first = order.index(seen[0]) if seen else -1
    print(f"on screen {seen}; stored read {read}")
    # The first one uiautomator lists may be just gone under the header: allow that one.
    sys.exit(0 if seen and read and read in (order[:first], order[:first + 1]) else 1)
c.close()
