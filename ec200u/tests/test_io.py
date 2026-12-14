"""QuecPython driver tests with synthetic NMEA, a register bus, and an in-memory microphone."""
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace
import base64
import importlib.util
import os
import struct
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1] / 'quecpython'


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def rmc(body):
    checksum = 0
    for ch in body:
        checksum ^= ord(ch)
    return '$%s*%02X' % (body, checksum)


class FakeBus:
    def __init__(self, identity=0x33):
        self.regs = {0x0f: identity, 0x20: 7, 0x23: 0x10}
        self.writes = []
        self.sample = (0, 0, 1000)

    def read(self, addr, reg, reglen, data, count, delay):
        assert reglen == 1 and delay == 0 and len(data) == count
        if addr != 0x19:
            return -1
        if reg[0] == 0xa8:
            data[:] = struct.pack('<hhh', *(v << 4 for v in self.sample))
        else:
            data[0] = self.regs[reg[0]]
        return 0

    def write(self, addr, reg, reglen, data, count):
        assert addr == 0x19 and reglen == count == 1
        self.writes.append((reg[0], data[0]))
        self.regs[reg[0]] = data[0]
        return 0


class Mic:
    def __init__(self):
        self.files = {}
        self.active = False
        self.wav = b'RIFF' + bytes(range(256)) * 11

    def exists(self, name):
        return name in self.files

    def isBusy(self):
        return self.active

    def start(self, name, seconds):
        assert name.endswith('.wav') and seconds == 15 and name not in self.files
        self.files[name] = self.wav
        self.active = True
        return 0

    def stop(self):
        self.active = False
        return 0

    def getData(self, name, pos, n):
        return bytearray(self.files[name][pos:pos+n])

    def getSize(self, name):
        return len(self.files[name])

    def Delete(self, name):
        del self.files[name]
        return 0


class PeripheralsTest(unittest.TestCase):
    def setUp(self):
        self.now = 0
        self.mic = Mic()
        self.bus = FakeBus()
        self.calls = []
        self.gps = SimpleNamespace(get_state=lambda: 0, init=lambda: self.calls.append('init') or 0,
                                   gnssEnable=lambda x: self.calls.append(x) or 0)

        def i2c(bus, mode):
            self.assertEqual((bus, mode), (0, 0))
            return self.bus
        i2c.STANDARD_MODE = 0
        modules = patch.dict(sys.modules, {
            'audio': SimpleNamespace(Record=lambda n: self.mic if n == 2 else None),
            'machine': SimpleNamespace(I2C=i2c),
            'utime': SimpleNamespace(ticks_ms=lambda: self.now, ticks_diff=lambda a, b: a - b),
            'ubinascii': SimpleNamespace(b2a_base64=base64.b64encode, a2b_base64=base64.b64decode),
            'uos': SimpleNamespace(stat=os.stat, listdir=os.listdir),
            'quecgnss': self.gps,
        })
        modules.start()
        self.addCleanup(modules.stop)
        self.mod = load('coastio')
        sys.modules['usr.coastio'] = self.mod
        self.io = self.mod.Peripherals()

    def test_valid_and_invalid_fixes(self):
        parse = self.mod.parse_fix
        body = 'GNRMC,162310,A,3115.000,S,12130.000,W,0,0,020226,,,A'
        self.assertEqual(parse(rmc(body)), (-31.25, -121.5))
        for line in [rmc(body).replace('3115', '3114'), rmc(body.replace(',A,', ',V,')),
                     rmc(body.replace('3115', '3160')), rmc(body.replace('12130', '18130')),
                     rmc(body.replace(',S,', ',Q,')), rmc('GNRMC,0'), '']:
            self.assertIsNone(parse(line))
        data = [b'noise\r\n' + rmc(body)[:17].encode(), (rmc(body)[17:] + '\r\n').encode()]
        self.gps.read = lambda n: (len(data[0]), data.pop(0))
        self.io.command(['LOC', 'ON'])
        self.assertEqual(self.io.command(['LOC', 'GET']), 'WAIT')
        self.assertEqual(self.io.command(['LOC', 'GET']), 'FIX -31.250000 -121.500000')
        self.now = 6010
        self.io.tick()
        self.assertEqual(self.calls, ['init', 0])
        self.gps.get_state = lambda: 1
        self.io.command(['LOC', 'ON'])
        self.io.close()
        self.assertEqual(self.calls, ['init', 0])  # leave a previously enabled GNSS running

    def test_check_identity_before_write(self):
        bus = FakeBus(0x00)
        with self.assertRaisesRegex(ValueError, 'LIS_NOT_FOUND'):
            self.mod.Motion(bus)
        self.assertEqual(bus.writes, [])

    def test_signed_axis_gesture_and_watchdog(self):
        self.io.command(['MOTION', 'ON'])
        self.now = 25
        self.io.tick()
        self.bus.sample = (-1400, 3, 985)
        self.now = 50
        self.io.tick()
        self.assertEqual(self.io.command(['MOTION', 'GET']), '-1400 3 985 left')
        self.assertTrue(self.io.command(['MOTION', 'GET']).endswith(' -'))
        self.now += 5600
        self.io.tick()
        self.assertIsNone(self.io.motion)
        self.assertEqual(self.bus.writes[-2:], [(0x20, 7), (0x23, 0x10)])

    def test_gestures(self):
        feed = self.mod.Gestures().feed
        self.assertIsNone(feed(0, 0, 990, 0))
        self.assertEqual(feed(1500, 0, 890, 20), 'right')
        self.assertIsNone(feed(-1500, 0, 900, 50))
        for z, ms in [(980, 1400), (1800, 1430), (880, 1470)]:
            self.assertIsNone(feed(0, 0, z, ms))
        self.assertEqual(feed(0, 0, 1900, 1650), 'twice')
        self.assertIsNone(feed(0, 0, -999, 3000))
        self.assertEqual(feed(0, 0, -999, 3500), 'face')
        self.assertIsNone(feed(0, 0, -999, 5700))

    def test_record_retrieve_commit(self):
        cmd = lambda v: self.io.command(v.split())
        self.assertEqual(cmd('INFO'), 'NONE')
        with self.assertRaises(ValueError):
            cmd('REC ../file')
        name = cmd('REC 00000aa')
        self.assertEqual(cmd('INFO'), 'BUSY')
        self.now = 15501
        self.io.tick()
        info = cmd('INFO')
        size = len(self.mic.wav)
        self.assertEqual(info, name + ' ' + str(size))
        self.assertFalse(self.mic.active)
        data = b''.join(base64.b64decode(cmd('READ %d' % i)) for i in range(0, size, 330))
        self.assertEqual(data, self.mic.wav)
        for line in ('READ -1', 'REC 00000ab', 'SAVE '+name+' 55 LOCAL', 'SAVE other '+str(size)+' LOCAL'):
            with self.assertRaises(ValueError):
                cmd(line)
            self.assertIn(name, self.mic.files)
        self.assertEqual(cmd('SAVE '+info+' LOCAL'), 'SAVED')
        self.assertNotIn(name, self.mic.files)

    def test_archive_ownership(self):
        from builtins import open as real_open
        with tempfile.TemporaryDirectory() as temp:
            location = Path(temp)
            name = self.io.rec.start('abc1234')
            self.io.rec.stop()
            self.io.rec.info()
            self.mod.uos.listdir = lambda p: os.listdir(location)
            self.mod.uos.stat = lambda p: os.stat(location / Path(p).name)
            self.mod.open = lambda p, mode: real_open(location / Path(p).name, mode)
            (location / name).write_bytes(b'keep')
            with self.assertRaisesRegex(ValueError, 'REC_EXISTS'):
                self.io.rec.commit(name, len(self.mic.wav), True)
            self.assertEqual((location / name).read_bytes(), b'keep')
            self.assertIn(name, self.mic.files)
            (location / name).unlink()
            self.io.rec.commit(name, len(self.mic.wav), True)
            self.assertEqual((location / name).read_bytes(), self.mic.wav)
            self.assertNotIn(name, self.mic.files)

    def test_decoder_exclusion_and_optional_failure(self):
        formats = []
        speaker = SimpleNamespace(setVolume=lambda n: 0, stopPlayStream=lambda: 0,
                                  playStream=lambda kind, data: formats.append(kind) or 0)
        player = load('coastpod').Player(speaker)
        cmd = lambda line: player.command('CP1 ' + line)
        cmd('BEGIN 0 -1 0 2')
        cmd('D 0 AQID')
        cmd('SEND 3 100')
        self.assertEqual(formats, [2])
        self.bus.regs[0x0f] = 0
        self.assertEqual(cmd('IO MOTION ON'), 'IOERR LIS_NOT_FOUND')
        self.assertEqual(player.mode, 'usb')
        cmd('IO REC 1234567')
        self.assertEqual(player.mode, 'idle')
        with self.assertRaisesRegex(ValueError, 'MIC_ACTIVE'):
            cmd('BEGIN 0')
        cmd('IO DONE')
        cmd('BEGIN 0')
        self.assertEqual(player.fmt, 3)
        cmd('IO CLOSE')
        self.assertFalse(self.mic.active)
