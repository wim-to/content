import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from emulator_ui import field, find, pref, report, texts  # noqa: E402

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "emulator_ui.py")

SCREEN = """<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" content-desc="" clickable="false" bounds="[0,0][1080,2400]">
    <node index="0" text="Hello!" content-desc="" clickable="false" bounds="[400,900][680,1000]" />
    <node index="1" text="Tapped 3 times" content-desc="" clickable="false" bounds="[380,1100][700,1160]" />
    <node index="2" text="Tap me" content-desc="" clickable="true" bounds="[300,1200][520,1320]" />
    <node index="3" text="" content-desc="Settings" clickable="true" bounds="[960,100][1060,200]" />
    <node index="4" text="Hidden" content-desc="" clickable="true" bounds="[0,0][0,0]" />
  </node>
</hierarchy>
"""


def entry(key, value):
    k = key.encode()
    v = value.encode()
    inner = b"\x2a" + bytes([len(v)]) + v
    body = b"\x0a" + bytes([len(k)]) + k + b"\x12" + bytes([len(inner)]) + inner
    return b"\x0a" + bytes([len(body)]) + body


class FindTest(unittest.TestCase):
    def test_text_or_description_ignoring_case(self):
        self.assertEqual(find(SCREEN, "tap me"), (410, 1260))
        self.assertEqual(find(SCREEN, "Settings"), (1010, 150))

    def test_contains_and_missing(self):
        self.assertEqual(find(SCREEN, "3 times", contains=True), (540, 1130))
        self.assertIsNone(find(SCREEN, "3 times"))
        self.assertIsNone(find(SCREEN, "Reset"))

    def test_nodes_without_size_are_not_visible(self):
        self.assertIsNone(find(SCREEN, "Hidden"))

    def test_texts(self):
        self.assertEqual(texts(SCREEN)[:3], ["Hello!", "Tapped 3 times", "Tap me"])


FORM = """<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="Words" class="android.widget.TextView" bounds="[100,500][400,560]" />
  <node index="1" text="" class="android.widget.EditText" bounds="[100,600][980,740]" />
  <node index="2" text="Hidden" class="android.widget.EditText" bounds="[0,0][0,0]" />
</hierarchy>
"""


class FieldTest(unittest.TestCase):
    def test_first_visible_text_field(self):
        self.assertEqual(field(FORM), (540, 670))

    def test_none_without_a_text_field(self):
        self.assertIsNone(field(SCREEN))


class PrefTest(unittest.TestCase):
    def test_reads_string_values(self):
        data = entry("onboarded", "1") + entry("theme", "dark") + entry("language", "nl")
        self.assertEqual(pref(data, "theme"), "dark")
        self.assertEqual(pref(data, "language"), "nl")
        self.assertEqual(pref(data, "onboarded"), "1")
        self.assertIsNone(pref(data, "missing"))


class ReportTest(unittest.TestCase):
    def test_table(self):
        md = report("OK\tcounter\ttap\tTapped 1 time\tcounter-tap.png\nFAIL\tdark\topen\tnot on screen: Hello!\t\n")
        self.assertIn("1 of 2 checks passed.", md)
        self.assertIn("| ✅ | counter | tap | Tapped 1 time | [counter-tap.png](shots/counter-tap.png) |", md)
        self.assertIn("| ❌ | dark | open | not on screen: Hello! |  |", md)

    def test_pipes_are_escaped(self):
        self.assertIn("a \\| b", report("OK\tf\ts\ta | b\t\n"))

    def test_empty(self):
        self.assertIn("No checks ran.", report(""))


class CommandLineTest(unittest.TestCase):
    def run_script(self, *args):
        return subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True)

    def test_find_top_and_bottom_take_the_highest_and_lowest_match(self):
        screen = (
            '<hierarchy><node class="v" text="Alpha News" content-desc="" bounds="[0,1000][100,1040]"/>'
            '<node class="v" text="Alpha News" content-desc="" bounds="[0,500][100,540]"/></hierarchy>'
        )
        self.assertEqual(find(screen, "Alpha News"), (50, 1020))
        self.assertEqual(find(screen, "Alpha News", top=True), (50, 520))
        self.assertEqual(find(screen, "Alpha News", bottom=True), (50, 1020))

    def test_find_prints_the_centre_or_fails(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "ui.xml")
            with open(path, "w", encoding="utf-8") as f:
                f.write(SCREEN)
            hit = self.run_script("find", path, "Tap me")
            self.assertEqual((hit.returncode, hit.stdout.strip()), (0, "410 1260"))
            self.assertEqual(self.run_script("find", path, "Reset").returncode, 1)

    def test_field_prints_the_centre_or_fails(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "ui.xml")
            with open(path, "w", encoding="utf-8") as f:
                f.write(FORM)
            hit = self.run_script("field", path)
            self.assertEqual((hit.returncode, hit.stdout.strip()), (0, "540 670"))
            with open(path, "w", encoding="utf-8") as f:
                f.write(SCREEN)
            self.assertEqual(self.run_script("field", path).returncode, 1)

    def test_unknown_command_shows_help(self):
        result = self.run_script("nonsense")
        self.assertEqual(result.returncode, 2)
        self.assertIn("Commands", result.stderr)


if __name__ == "__main__":
    unittest.main()
