"""Run the packaged Cortex-M4 drawing code locally. Output 160x128 RGB565 big-endian."""
from pathlib import Path
import argparse
from hashlib import sha256
import sys

import unicorn as u
from unicorn.arm_const import UC_ARM_REG_SP, UC_ARM_REG_LR, UC_ARM_REG_R0

ROOT = Path(__file__).resolve().parents[1] / 'nucleo'
BASE = 0x20000000
FRAME = BASE + 0x11000
RETURN = BASE + 0x10f00


class Display:
    def __init__(self):
        binary = (ROOT/'coast-sram.bin').read_bytes()
        if sha256(binary).hexdigest() != (ROOT/'coast-sram.sha256').read_text().split()[0]:
            raise ValueError('Check the SRAM binary digest')
        # The renderer address is recorded at build time. No debugger or probe is needed.
        pc = int((ROOT/'render.addr').read_text(), 16)
        if not BASE + 64 <= pc < BASE + len(binary):
            raise ValueError('Invalid renderer address')
        self.entry = pc | 1
        self.cpu = u.Uc(u.UC_ARCH_ARM, u.UC_MODE_MCLASS | u.UC_MODE_THUMB)
        self.cpu.mem_map(BASE, 0x20000)
        self.cpu.mem_write(BASE, binary)
        self.cpu.mem_protect(BASE, 0x10000, u.UC_PROT_READ | u.UC_PROT_EXEC)

    def frame(self, ms):
        cpu = self.cpu
        cpu.reg_write(UC_ARM_REG_SP, BASE + 0x20000)
        cpu.reg_write(UC_ARM_REG_LR, RETURN | 1)
        cpu.reg_write(UC_ARM_REG_R0, ms)
        cpu.emu_start(self.entry, RETURN, count=2000000)
        from unicorn.arm_const import UC_ARM_REG_PC
        if cpu.reg_read(UC_ARM_REG_PC) != RETURN:
            raise RuntimeError('Frame did not complete')
        return cpu.reg_read(UC_ARM_REG_R0), bytes(cpu.mem_read(FRAME, 40960))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--start-ms', type=int, default=0)
    parser.add_argument('--step-ms', type=int, default=150)
    parser.add_argument('--count', type=int, default=1)
    args = parser.parse_args()
    display = Display()
    for i in range(args.count):
        _, data = display.frame(args.start_ms + i * args.step_ms)
        sys.stdout.buffer.write(data)
