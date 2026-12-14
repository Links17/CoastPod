"""Opt-in, temporary display-only program for one NUCLEO-F413ZH ST-LINK.

No connection by default. --probe counts ST-LINK adapters. --check tests SWD
and reads identification registers without resetting the MCU. --run stops
the running firmware, resets the MCU, verifies a RAM-only download, and starts it.
No application flash reads, erase, programming, unprotect or mass unlock.
"""
from pathlib import Path
from hashlib import sha256
import argparse
import struct
import tempfile
import time

HERE = Path(__file__).resolve().parent
BASE = 0x20000000
MARKER = BASE + 0x10000
STACK = BASE + 0x20000
DONE = 0x43500004


def validate(data, expected):
    if not 64 < len(data) <= MARKER - BASE or len(data) % 4:
        raise ValueError('Bad SRAM image size')
    if sha256(data).hexdigest() != expected:
        raise ValueError('Image digest does not match the build')
    sp, *vectors = struct.unpack_from('<16I', data)
    if sp != STACK or any(not (v & 1 and BASE+64 <= v < BASE+len(data)) for v in vectors):
        raise ValueError('Invalid stack or vector outside SRAM image')
    return vectors[0]


def check_chip(target):
    if (target.read32(0xe0042000) & 0xfff) != 0x463:
        raise RuntimeError('Expected STM32F413/423 family ID 0x463. Stopping before reset.')
    if (target.read32(0xe000ed00) >> 4) & 0xfff != 0xc24:
        raise RuntimeError('Expected Cortex-M4')


def check_connection(probe, ap_address):
    """Only open the probe. Avoid full target discovery, reset, halt and memory writes."""
    probe.open()
    try:
        probe.set_clock(480000)
        probe.connect()
        try:
            dp = probe.read_dp(0)
            print(f'SWD DPIDR = {dp:#010x}', flush=True)
            ap = probe.read_ap(0xfc)
            print(f'AP0 IDR = {ap:#010x}', flush=True)
            if (dp, ap) != (0x2ba01477, 0x24770011):
                raise RuntimeError('Unexpected debug port or access port for this board.')
            print('Checking STM32 device ID and CPU ID via MEM-AP...', flush=True)
            memory = probe.get_memory_interface_for_ap(ap_address)
            if memory is None:
                raise RuntimeError('No MEM-AP interface on AP0.')
            check_chip(memory)
            print('STM32F413/423 (0x463), Cortex-M4 confirmed. No program loaded.')
        finally:
            probe.disconnect()
    finally:
        probe.close()


def launch(target, data, digest, hw_reset, hold=False, demo=False):
    entry = validate(data, digest)
    check_chip(target)
    target.reset_and_halt(hw_reset)
    for n in range(0, len(data), 2048):
        payload = data[n:n+2048]
        target.write_memory_block8(BASE+n, list(payload))
        if bytes(target.read_memory_block8(BASE+n, len(payload))) != payload:
            raise RuntimeError('SRAM readback mismatch. Reset the board to restore the original program.')
    target.write32(MARKER, 0)
    target.write32(MARKER + 4, 2 if demo else int(hold))
    target.write32(0xe000ed08, BASE)
    for name, value in [('msp', STACK), ('psp', STACK), ('control', 0),
                        ('xpsr', 0x01000000), ('pc', entry)]:
        target.write_core_register(name, value)
    target.resume()
    print('SRAM readback passed. Waiting for display transfers...')
    wait_display(target, hold)


def show_cover(target):
    if (target.read32(0xe0042000) & 0xfff) != 0x463 or target.read32(0xe000ed08) != BASE:
        raise RuntimeError('Not the running SRAM test')
    if target.read32(MARKER) != DONE - 1 or target.read32(MARKER + 4) != 1:
        raise RuntimeError('Color bars must be active')
    beat = target.read32(MARKER + 8)
    time.sleep(0.15)
    if target.read32(MARKER + 8) == beat:
        raise RuntimeError('No heartbeat from LCD test')
    target.write32(MARKER + 4, 0)
    wait_display(target, False)


def wait_display(target, hold):
    deadline = time.monotonic() + 12
    last = None
    while time.monotonic() < deadline:
        status = target.read32(MARKER)
        if status != last:
            print('Display stage', hex(status), flush=True)
            last = status
        if hold and status == DONE - 1:
            print('Test pattern sent. Use --show to advance to the cover.')
            return
        if status == DONE:
            print('Initial cover transfer finished. Confirm the physical LCD visually.')
            return
        if status == 0x4350ffff:
            raise RuntimeError('MCU exception during display test')
        time.sleep(0.1)
    raise RuntimeError('Display transfer not confirmed. Reset to restore the original firmware.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--probe', action='store_true')
    mode.add_argument('--check', action='store_true', help='Check SWD and chip IDs without resetting or loading')
    mode.add_argument('--run', action='store_true')
    mode.add_argument('--demo', action='store_true', help='Show a silent lyric timeline in SRAM')
    mode.add_argument('--bars',action='store_true',help='Start in SRAM, leave color bars on screen')
    mode.add_argument('--show',action='store_true',help='Advance a running color-bar test without reset')
    args = parser.parse_args()
    data = (HERE/'coast-sram.bin').read_bytes()
    digest = (HERE/'coast-sram.sha256').read_text().split()[0]
    print('Verified image', len(data), 'bytes, entry', hex(validate(data, digest)))
    if not (args.probe or args.check or args.demo or args.run or args.bars or args.show):
        return
    from pyocd.core.exceptions import Error as ProbeError
    from pyocd.core.session import Session
    from pyocd.core.target import Target
    from pyocd.probe.stlink_probe import StlinkProbe
    probes = StlinkProbe.get_all_connected_probes()
    print('ST-LINK count:', len(probes))
    if args.probe:
        return
    if len(probes) != 1:
        raise SystemExit('Connect exactly one NUCLEO-F413ZH via its ST-LINK USB port.')
    with tempfile.TemporaryDirectory() as temp:
        options = dict(target_override='cortex_m', connect_mode='attach', no_config=True,
                       project_dir=temp, auto_unlock=False, resume_on_disconnect=False,
                       frequency=1000000)
        try:
            if args.check:
                from pyocd.coresight.ap import APv1Address
                session = Session(probes[0], auto_open=False, options=options)
                check_connection(session.probe, APv1Address(0))
                return
            with Session(probes[0], options=options) as session:
                if args.show:
                    show_cover(session.target)
                else:
                    launch(session.target, data, digest, Target.ResetType.HARDWARE, args.bars, args.demo)
        except ProbeError as e:
            if args.check:
                raise SystemExit('SWD identity check failed. No reset or download requested. ' + str(e)) from e
            raise SystemExit('ST-LINK could not confirm the transfer. Check target power and SWD. ' + str(e)) from e
        except RuntimeError as e:
            raise SystemExit(str(e)) from e


if __name__ == '__main__':
    main()
