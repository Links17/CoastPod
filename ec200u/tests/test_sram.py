"""Host tests. Unicorn runs the packaged ARM code with simulated GPIO and SysTick."""
import sys
import struct
import unittest
from pathlib import Path
from unittest.mock import Mock, call
from hashlib import sha256

ROOT = Path(__file__).resolve().parents[1]/'nucleo'
sys.path.insert(0, str(ROOT))
import load_sram as boot
try:
    import unicorn as u
    from unicorn.arm_const import UC_ARM_REG_SP
except ImportError:
    u = None

image = (ROOT/'coast-sram.bin').read_bytes()
digest = (ROOT/'coast-sram.sha256').read_text().split()[0]


class Loader(unittest.TestCase):
    def probe(self):
        adapter = Mock()
        adapter.read_dp.return_value = 0x2ba01477
        adapter.read_ap.return_value = 0x24770011
        return adapter

    def test_check_reads_only_identity_registers(self):
        adapter = self.probe()
        memory = adapter.get_memory_interface_for_ap.return_value
        memory.read32.side_effect = [0x463, 0x410fc241]
        boot.check_connection(adapter, 0)
        self.assertEqual(adapter.mock_calls, [
            call.open(), call.set_clock(480000), call.connect(),
            call.read_dp(0), call.read_ap(0xfc), call.get_memory_interface_for_ap(0),
            call.get_memory_interface_for_ap().read32(0xe0042000),
            call.get_memory_interface_for_ap().read32(0xe000ed00),
            call.disconnect(), call.close()])

    def test_check_missing_mem_ap_releases_probe(self):
        adapter = self.probe()
        adapter.get_memory_interface_for_ap.side_effect = RuntimeError('No device connected')
        with self.assertRaisesRegex(RuntimeError, 'No device connected'):
            boot.check_connection(adapter, 0)
        adapter.disconnect.assert_called_once()
        adapter.close.assert_called_once()
        adapter.reset.assert_not_called()
        adapter.write_ap.assert_not_called()

    def test_check_stops_before_memory_on_different_port(self):
        adapter = self.probe()
        adapter.read_ap.return_value = 0
        with self.assertRaisesRegex(RuntimeError, 'Unexpected debug port'):
            boot.check_connection(adapter, 0)
        adapter.get_memory_interface_for_ap.assert_not_called()
        adapter.close.assert_called_once()

    def test_refuse_bad_data_and_flash_pc(self):
        boot.validate(image, digest)
        with self.assertRaises(ValueError):
            boot.validate(image[:-4], digest)
        tampered = image[:4] + struct.pack('<I', 0x08000081) + image[8:]
        with self.assertRaises(ValueError):
            boot.validate(tampered, sha256(tampered).hexdigest())

    def test_wrong_chip_before_reset(self):
        chip = Mock()
        chip.read32.return_value = 0x414
        with self.assertRaises(RuntimeError):
            boot.launch(chip, image, digest, 2)
        chip.reset_and_halt.assert_not_called()
        chip.write_memory_block8.assert_not_called()

    def test_verify_each_chunk(self):
        chip = Mock()
        chip.read32.side_effect = [0x463, 0x410fc241]
        chip.read_memory_block8.return_value = [0]*2048
        with self.assertRaises(RuntimeError):
            boot.launch(chip, image, digest, 2)
        chip.resume.assert_not_called()

    def test_hold_then_show(self):
        chip = Mock()
        chip.read32.side_effect = [0x463, 0x410fc241, boot.DONE-1]
        chip.read_memory_block8.side_effect = lambda a,n: image[a-boot.BASE:a-boot.BASE+n]
        boot.launch(chip, image, digest, 2, hold=True)
        chip.write32.assert_any_call(boot.MARKER+4, 1)
        chip.read32.side_effect = [0x463,boot.BASE,boot.DONE-1,1,20,28,boot.DONE]
        boot.show_cover(chip)
        chip.write32.assert_called_with(boot.MARKER+4,0)
        chip.reset_and_halt.assert_called_once()

    def test_refuse_stale_bars(self):
        chip = Mock()
        chip.read32.side_effect = [0x463,boot.BASE,boot.DONE-1,1,20,20]
        with self.assertRaises(RuntimeError):
            boot.show_cover(chip)
        chip.write32.assert_not_called()

    def test_load_sram_only(self):
        chip = Mock()
        chip.read32.side_effect = [0x463, 0x410fc241, boot.DONE]
        chip.read_memory_block8.side_effect = lambda a,n: image[a-boot.BASE:a-boot.BASE+n]
        boot.launch(chip, image, digest, 2)
        for args, _ in chip.write_memory_block8.call_args_list:
            self.assertTrue(boot.BASE <= args[0] < args[0]+len(args[1]) <= boot.MARKER)
        chip.resume.assert_called_once()


@unittest.skipIf(u is None, 'Install unicorn 2 to run the compiled firmware in an emulator')
class EmulatedDisplay(unittest.TestCase):
    def test_arm_pixels(self):
        m = u.Uc(u.UC_ARCH_ARM, u.UC_MODE_THUMB | u.UC_MODE_MCLASS)
        m.mem_map(boot.BASE, 0x20000)
        m.mem_map(0x40020000, 0x4000)
        m.mem_map(0xe000e000, 4096)
        m.mem_write(boot.BASE, image)
        m.reg_write(UC_ARM_REG_SP, boot.STACK)
        stages, transactions = [], []
        cs, dc, bit, byte, length = 1, 1, 0, 0, 0
        chunk = bytearray()

        def tick(uc, access, addr, size, value, extra):
            uc.mem_write(addr, struct.pack('<I', 0x10005))

        def write(uc, access, addr, size, value, extra):
            nonlocal cs, dc, bit, byte, length
            if addr == boot.MARKER:
                stages.append(value)
                if value == boot.DONE or value == 0x4350ffff:
                    uc.emu_stop()
            elif addr == 0x40020c18:
                cs = 1 if value == 1 << 14 else 0
                if cs and chunk:
                    self.assertEqual(length, 0)
                    transactions.append(bytes(chunk))
                    chunk.clear()
            elif addr == 0x40021418:
                dc = 1 if value == 1 << 12 else 0
            elif addr == 0x40020018:
                if value == 128 or value == 0x800000:
                    bit = int(value == 128)
                elif value == 32:
                    if cs or dc != int(bool(chunk)):
                        raise AssertionError('CS/DC invalid at SCK rising edge')
                    byte = byte*2 + bit
                    length += 1
                    if length == 8:
                        chunk.append(byte)
                        byte = length = 0

        m.hook_add(u.UC_HOOK_MEM_READ, tick, begin=0xe000e010, end=0xe000e010)
        for addr in [boot.MARKER, 0x40020c18, 0x40021418, 0x40020018]:
            m.hook_add(u.UC_HOOK_MEM_WRITE, write, begin=addr, end=addr)
        m.emu_start(boot.validate(image,digest), boot.BASE+len(image), count=80000000)
        self.assertEqual(stages, list(range(0x43500001, 0x43500005)))
        self.assertIn(b'\x36\xc0', transactions)
        self.assertEqual(transactions[-3:-1],[b'\x2a\x00\x02\x00\x81',b'\x2b\x00\x01\x00\xa0'])
        self.assertEqual(transactions[-4], b'\x2c'+b'\xf8\x00'*(53*128)+b'\x07\xe0'*(54*128)+b'\x00\x1f'*(53*128))
        last = transactions[-1]
        self.assertEqual(last[0], 0x2c)
        self.assertEqual(len(last), 40961)
        actual = bytearray(40960)
        for idx in range(20480):
            x, scan = divmod(idx, 128)
            offset = 2 * (x+(127-scan)*160)
            actual[offset:offset+2] = last[1+2*idx:3+2*idx]
        self.assertEqual(actual, (ROOT/'coast160.bin').read_bytes())
