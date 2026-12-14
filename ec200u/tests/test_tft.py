"""Reconstruct TFT SPI writes in RAM. Do not import a serial or USB driver."""
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base/'nucleo'))
sys.path.insert(0, str(base/'quecpython'))
import coast_tft
from coastlcd import Screen


class TFTBus:
    def __init__(self):
        self.selected = False
        self.data = False
        self.writing = False
        self.windows = []
        self.ops = []
        self.frame = bytearray(160*128*2)

    def cs(self, value):
        if value and self.writing:
            assert self.y == self.bottom+1 and self.x == self.left, 'CS released early'
            self.writing = False
        self.selected = not value

    def dc(self, value):
        self.data = value

    def write(self, v):
        assert self.selected
        if not self.data:
            self.ops.append(v[0])
            if v[0] == 0x2c:
                self.x, self.y = self.left, self.top
                self.writing = True
                self.windows.append((self.left,self.top,self.right,self.bottom))
        elif self.ops[-1] == 0x36:
            self.scan = v[0]
        elif self.ops[-1] == 0x2a:
            self.left, self.right = v[1], v[3]
        elif self.ops[-1] == 0x2b:
            self.top, self.bottom = v[1], v[3]
        elif self.ops[-1] == 0x2c:
            for i in range(0, len(v), 2):
                assert self.y <= self.bottom
                if 2 <= self.x <= 129 and 1 <= self.y <= 160:
                    pos = 2 * ((129-self.x)*160+self.y-1)
                    self.frame[pos:pos+2] = v[i:i+2]
                self.x += 1
                if self.x > self.right:
                    self.x, self.y = self.left, self.y+1


class SmallDisplay(unittest.TestCase):
    def setUp(self):
        original = coast_tft.time
        self.addCleanup(setattr, coast_tft, 'time', original)
        coast_tft.time = SimpleNamespace(sleep_ms=lambda n: None, sleep_us=lambda n: None)
        self.bus = TFTBus()
        self.lcd = coast_tft.TFT(self.bus, self.bus.cs, self.bus.dc)

    def test_rgb_and_scan_order(self):
        self.lcd.bars()
        self.assertEqual(self.bus.scan, 0xc0)
        self.assertEqual(self.bus.windows, [(0,0,131,161),(2,1,129,160)])
        row = b'\xf8\x00'*53 + b'\x07\xe0'*54 + b'\x00\x1f'*53
        self.assertEqual(self.bus.frame, row*128)
        self.assertFalse(self.bus.selected)

    def test_static_picture(self):
        path = base / 'nucleo/coast160.bin'
        self.lcd.picture(str(path))
        self.assertEqual(self.bus.frame, path.read_bytes())
        self.assertEqual(self.bus.ops[:2], [0x01, 0x11])
        self.assertIn(0x29, self.bus.ops)
        self.assertFalse(self.bus.selected)

    def test_scaled_display(self):
        screen = Screen(self.lcd, str(base/'media'))
        self.addCleanup(screen.close)
        screen.update(0, 48000, 107064, 'card')
        first = self.bus.frame[:]
        self.assertGreater(len(set(first)), 100)
        screen.update(0, 53500, 107064, 'card')
        self.assertEqual(first[:84*320], self.bus.frame[:84*320])
        self.assertNotEqual(first[84*320:104*320], self.bus.frame[84*320:104*320])
        self.assertNotEqual(first[104*320:], self.bus.frame[104*320:])
        self.assertFalse(self.bus.selected)
