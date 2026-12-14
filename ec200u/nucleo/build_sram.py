"""Build a freestanding ARM image. Does not connect to any devices."""
from pathlib import Path
import hashlib
import struct
import subprocess

HERE = Path(__file__).resolve().parent
ELF = 'coast-sram.elf'
BIN = 'coast-sram.bin'


def build():
    cover = (HERE / 'coast160.bin').read_bytes()
    strips = (HERE / 'lines.bin').read_bytes()
    if len(strips) != 19*(4+14*72):
        raise ValueError('Expected 19 packed lyrics')
    if len(cover) != 40960:
        raise ValueError('Expected 160 x 128 RGB565')
    subprocess.run(['arm-none-eabi-gcc', '-mcpu=cortex-m4', '-mthumb', '-Os',
                    '-ffreestanding', '-nostdlib', '-fno-unwind-tables',
                    '-Wall', '-Wextra', '-Werror', '-Wl,--build-id=none',
                    '-T', 'sram.ld', 'entry.S', 'sram.c', 'timeline.c', '-o', ELF], cwd=HERE, check=True)
    subprocess.run(['arm-none-eabi-objcopy', '-O', 'binary', ELF, BIN], cwd=HERE, check=True)
    data = (HERE / BIN).read_bytes()
    sp, pc = struct.unpack_from('<II', data)
    if not (sp == 0x20020000 and pc & 1 and 0x20000040 <= pc < 0x20000000+len(data)
            and len(data) <= 65536 and not len(data)%4 and data.count(cover) == data.count(strips) == 1):
        raise ValueError('Incorrect SRAM image or vectors')
    names = subprocess.check_output(['arm-none-eabi-nm', ELF], cwd=HERE, text=True)
    render_pc, = [s.split()[0] for s in names.splitlines() if s.endswith(' T render_frame')]
    (HERE / 'render.addr').write_text(render_pc + '\n')
    sha = hashlib.sha256(data).hexdigest()
    (HERE / 'coast-sram.sha256').write_text(sha + '  ' + BIN + '\n')
    print('SRAM', len(data), 'bytes', hex(pc), sha)


if __name__ == '__main__':
    build()
