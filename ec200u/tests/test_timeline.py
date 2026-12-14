"""Exercise the exact ARM rendering routine on the desktop. No USB or sound."""
from hashlib import sha256
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'nucleo'))
sys.path.insert(0, str(ROOT / 'display'))
import load_sram
try:
    from frames import Display
except ModuleNotFoundError as exc:
    if exc.name != 'unicorn':
        raise
    Display = None


class DemoFlag(unittest.TestCase):
    def test_select_silent_demo(self):
        data = (ROOT/'nucleo/coast-sram.bin').read_bytes()
        chip = Mock()
        chip.read32.side_effect = [0x463, 0x410fc241, load_sram.DONE]
        chip.read_memory_block8.side_effect = lambda a,n: data[a-load_sram.BASE:a-load_sram.BASE+n]
        load_sram.launch(chip, data, sha256(data).hexdigest(), 2, demo=True)
        chip.write32.assert_any_call(load_sram.MARKER + 4, 2)
        chip.resume.assert_called_once()


@unittest.skipIf(Display is None, 'Install unicorn 2 for ARM timeline tests')
class Timeline(unittest.TestCase):
    def setUp(self):
        self.display = Display()

    def test_all_cue_boundaries_and_wrap(self):
        stamps = list(map(int, (ROOT/'media/cues.txt').read_text().splitlines()))
        self.assertEqual(len(stamps), 19)
        for i, t in enumerate(stamps):
            before = self.display.frame(t-1)
            after = self.display.frame(t)
            self.assertEqual(before[0] & 255, i)
            self.assertEqual(after[0] & 255, i+1)
            self.assertNotEqual(before[1][20*320:109*320], after[1][20*320:109*320])
        self.assertEqual(self.display.frame(0), self.display.frame(107064))

    def test_cover_and_lyrics(self):
        cover = (ROOT/'nucleo/coast160.bin').read_bytes()
        small, a = self.display.frame(48000)
        large, b = self.display.frame(22100)
        self.assertEqual((small, large), (10, 0x105))
        self.assertEqual(a[:89*320], cover[:89*320])
        self.assertEqual(b[:20*320], cover[:20*320])
        self.assertNotEqual(b[20*320:89*320], a[20*320:89*320])
        self.assertEqual(a[110*320:110*320+14], b[110*320:110*320+14])
        self.assertNotEqual(a[110*320:111*320], b[110*320:111*320])
        self.assertNotEqual(a[117*320:], b[117*320:])

    def test_incremental_refresh_regions(self):
        old = (ROOT/'nucleo/coast160.bin').read_bytes()
        state = 0xffffffff
        for ms in range(0,107064,300):
            new, data = self.display.frame(ms)
            top = 20 if (state^new)&256 else 109 if state == new else 20 if new&256 else 89
            self.assertEqual(data[:top*320], old[:top*320], ms)
            old, state = data,new
