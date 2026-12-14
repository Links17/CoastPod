"""CoastPod for QuecPython EC200U. No pins or files are modified on import.
Copy this file to /usr, then run: from usr import coastpod; coastpod.run()
"""
import audio
import utime
import uos
import ubinascii

# Prepared SD files are MPEG-2 Layer III 16 kHz / 32 kbps with no bit reservoir.
# Each independent frame lasts 36 ms and has 144 bytes.
SONGS = ('coast', 'summer', 'night')
FRAME = 144
FRAME_MS = 36
BLOCK = FRAME * 64
LIMIT = 12288
MOUNT = None


def mount_card():
    global MOUNT
    try:
        uos.stat('/sd/coastpod/coast.mp3')
        return True
    except OSError:
        pass
    try:
        MOUNT = uos.VfsSd('sd_fs')
        uos.mount(MOUNT, '/sd')
        return True
    except Exception:
        return False


class Player:
    def __init__(self, speaker, root='/sd/coastpod', bus_id=0):
        self.out = speaker
        self.io = None
        self.bus_id = bus_id
        self.fmt = 3
        self.root = root
        self.mode = 'idle'
        self.fp = None
        self.cache = bytearray()
        self.length = 0
        self.song = -1
        self.start_at = 0
        self.anchor = None
        self.until = 0
        self.end = 0
        self.last_rx = utime.ticks_ms()
        self.volume(3)

    def volume(self, level):
        if not 0 <= level <= 11 or self.out.setVolume(level) != 0:
            raise ValueError('VOLUME')

    def pos(self):
        if self.anchor is None:
            return self.start_at
        return min(self.until, self.start_at + max(0, utime.ticks_diff(utime.ticks_ms(), self.anchor)))

    def stop(self):
        started = self.anchor is not None
        self.anchor = None
        self.start_at = self.until = self.end = 0
        self.mode = 'idle'
        self.cache = bytearray()
        if self.fp:
            self.fp.close()
            self.fp = None
        if started:
            self.out.stopPlayStream()

    def _send(self, block, end_ms):
        if self.out.playStream(self.fmt, block) != 0:
            self.stop()
            raise ValueError('DECODER')
        if self.anchor is None:
            self.anchor = utime.ticks_ms()
        self.until = end_ms

    def local(self, index, ms=0):
        if index < 0 or index >= len(SONGS) or ms < 0:
            raise ValueError('TRACK')
        self.stop()
        path = self.root + '/' + SONGS[index] + '.mp3'
        try:
            size = uos.stat(path)[6]
            self.fp = open(path, 'rb')
        except OSError:
            raise ValueError('NO_FILE')
        frames = size // FRAME
        if not frames or size % FRAME or self.fp.read(3) != b'\xff\xf3\x48':
            self.stop()
            raise ValueError('CARD_FORMAT')
        frame = min(ms // FRAME_MS, frames - 1)
        self.song = index
        self.fp.seek(frame * FRAME)
        self.start_at = self.until = frame * FRAME_MS
        self.end = self.length = frames * FRAME_MS
        self.fmt = 3
        self.mode = 'card'
        self.tick()

    def pause(self):
        if self.mode != 'card':
            raise ValueError('STATE')
        position = self.pos()
        self.stop()
        self.mode = 'paused'
        self.start_at = position

    def begin(self, ms, index=-1, length=0, fmt=3):
        if fmt not in (2, 3):
            raise ValueError("FORMAT")
        self.fmt = fmt
        if not 0 <= ms <= 86400000:
            raise ValueError('POSITION')
        self.stop()
        self.mode = 'usb'
        self.song = index
        self.length = length
        self.start_at = self.until = ms

    def tick(self):
        if self.io:
            self.io.tick()
        if self.mode == 'usb':
            if utime.ticks_diff(utime.ticks_ms(), self.last_rx) > 8000:
                self.stop()
            return
        if self.mode != 'card':
            return
        if self.pos() >= self.end:
            self.stop()
            return
        if self.until < self.end and self.until - self.pos() < 650:
            block = self.fp.read(BLOCK)
            if not block or len(block) % FRAME:
                self.stop()
                raise ValueError('CARD_READ')
            self._send(block, self.until + len(block) // FRAME * FRAME_MS)

    def card_gesture(self, event):
        # Without USB there is no browser library. A double tap acts as play/pause.
        if event in ('left', 'right'):
            direction = 1 if event == 'right' else -1
            self.local((self.song + direction) % len(SONGS))
        elif event == 'twice' and self.mode == 'paused':
            self.local(self.song, self.start_at)
        elif event in ('face', 'twice') and self.mode == 'card':
            self.pause()

    def command(self, line):
        # Only the fixed CP1 protocol is accepted. Never interpret input as code or paths.
        parts = line.split()
        if len(parts) < 2 or parts[0] != 'CP1':
            raise ValueError('PROTO')
        op = parts[1]
        if op == 'IO':
            try:
                if not self.io:
                    from usr.coastio import Peripherals
                    self.io = Peripherals(self.bus_id)
                if parts[2] == 'REC':
                    self.stop()
                return self.io.command(parts[2:])
            except Exception as exc:
                # Report an optional device failure without cancelling the USB decoder.
                return 'IOERR ' + str(exc).replace('\n', ' ').replace('\r', ' ')[:55]
        if op in ('D', 'BEGIN', 'SEND'):
            self.last_rx = utime.ticks_ms()
        if op in ('BEGIN', 'PLAY', 'RESUME') and self.io and self.io.rec.started is not None:
            raise ValueError('MIC_ACTIVE')
        if op == 'HELLO':
            return 'EC200U 1'
        if op == 'PLAY':
            self.local(int(parts[2]), int(parts[3]))
        elif op == 'PAUSE':
            self.pause()
        elif op == 'RESUME':
            if self.mode != 'paused':
                raise ValueError('STATE')
            self.local(self.song, self.start_at)
        elif op == 'VOL':
            self.volume(int(parts[2]))
        elif op == 'BEGIN':
            self.begin(int(parts[2]), int(parts[3]) if len(parts)>3 else -1,
                       int(parts[4]) if len(parts)>4 else 0, int(parts[5]) if len(parts)>5 else 3)
        elif op == 'D':
            if self.mode != 'usb' or int(parts[2]) != len(self.cache):
                raise ValueError('OFFSET')
            data = ubinascii.a2b_base64(parts[3].encode())
            if not data or len(data) > 348 or len(self.cache) + len(data) > LIMIT:
                raise ValueError('BLOCK')
            self.cache.extend(data)
            return str(len(self.cache))
        elif op == 'SEND':
            end_ms = int(parts[3])
            if (self.mode != 'usb' or not self.cache or int(parts[2]) != len(self.cache)
                    or end_ms <= self.until):
                raise ValueError('SIZE')
            block = bytes(self.cache)
            self.cache = bytearray()
            self._send(block, end_ms)
        elif op in ('STOP', 'EXIT'):
            self.stop()
        elif op != 'STATUS':
            raise ValueError('COMMAND')
        return '%s %d %d' % (self.mode, self.pos(), self.until)


def run(autoplay=False, control=True, mount=None, lcd=None, bus_id=0, gestures=False):
    """Use USB CDC UART3, or play the SD album once without any attached computer."""
    if gestures and control:
        raise ValueError('Use control=False for standalone gestures')
    if mount or (mount is None and (autoplay or not control or lcd is not None)):
        mount_card()
    screen = None
    if lcd is not None:
        from usr.coastlcd import Screen
        screen = Screen(lcd)
    player = Player(audio.Audio(2), bus_id=bus_id)
    uart = None
    try:
        if control:
            from machine import UART
            uart = UART(UART.UART3, 115200, 8, 0, 1, 0)
        if gestures:
            from usr.coastio import Peripherals
            player.io = Peripherals(bus_id)
            player.io.command(['MOTION', 'ON'])
        if autoplay or not control:
            player.local(0)
        serial_buf = b''
        auto = autoplay or not control
        while True:
            try:
                player.tick()
                if gestures and player.io.motion:
                    sensor = player.io.motion
                    # Standalone mode has no host polling the watchdog.
                    sensor.polled = utime.ticks_ms()
                    if sensor.event != '-':
                        event = sensor.event
                        sensor.event = '-'
                        player.card_gesture(event)
                if auto and player.mode == 'idle':
                    if player.song + 1 < len(SONGS):
                        player.local(player.song + 1)
                    elif not control:
                        return
                    else:
                        auto = False
                if screen is not None and (player.anchor is not None or player.mode in ('idle', 'paused') and player.song >= 0):
                    screen.update(player.song, player.pos(), player.length, player.mode)
                n = uart.any() if uart else 0
                if n:
                    serial_buf += uart.read(min(n, 512)) or b''
                    while b'\n' in serial_buf:
                        raw, serial_buf = serial_buf.split(b'\n', 1)
                        if not raw.strip():
                            continue
                        line = raw.decode().strip()
                        if len(line) > 500:
                            raise ValueError('LINE')
                        if line.startswith(('CP1 PLAY ', 'CP1 BEGIN ', 'CP1 STOP', 'CP1 IO REC ')):
                            auto = False
                        reply = player.command(line)
                        if screen is not None and player.mode in ('idle', 'paused') and line != 'CP1 HELLO':
                            screen.update(player.song, player.pos(), player.length, player.mode)
                        uart.write(('CP1 OK ' + reply + '\r\n').encode())
                        if line == 'CP1 EXIT':
                            return
                    if len(serial_buf) > 512:
                        raise ValueError('LINE')
                else:
                    utime.sleep_ms(2 if control else 20)
            except Exception as exc:
                if not uart:
                    raise
                serial_buf = b''
                auto = False
                player.stop()
                reason = str(exc).replace('\n', ' ').replace('\r', ' ')[:48]
                uart.write(('CP1 ERR ' + reason + '\r\n').encode())
    finally:
        player.stop()
        if uart:
            uart.close()
        if player.io:
            player.io.close()
        if screen is not None:
            try:
                screen.update(player.song, 0, player.length, 'idle')
            finally:
                screen.close()
