"""Optional CoastPod peripherals. Sensors and microphone are off until requested."""
import utime
import ubinascii
import uos


def coord(value, sign):
    x = float(value)
    d = int(x // 100)
    minutes = x - d * 100
    if minutes < 0 or minutes >= 60 or d < 0:
        raise ValueError('NMEA')
    return (d + minutes / 60) * (-1 if sign in ('S', 'W') else 1)


def parse_fix(line):
    """Accept only a complete, checksummed RMC fix, in decimal degrees."""
    try:
        body, tail = line.strip().split('*')
        if not body.startswith('$') or len(tail) != 2:
            return None
        checksum = 0
        for char in body[1:]:
            checksum ^= ord(char)
        fields = body.split(',')
        if checksum != int(tail, 16) or fields[0] not in ('$GNRMC', '$GPRMC', '$BDRMC'):
            return None
        if fields[2] != 'A' or fields[4] not in ('N', 'S') or fields[6] not in ('W', 'E'):
            return None
        lat = coord(fields[3], fields[4])
        lon = coord(fields[5], fields[6])
        if abs(lat) <= 90 and abs(lon) <= 180:
            return (lat, lon)
    except (ValueError, IndexError, OverflowError):
        pass
    return None


class Location:
    def __init__(self):
        self.driver = None
        self.own = False
        self.pending = ''
        self.last = None
        self.initialized = False

    def start(self):
        import quecgnss
        self.last = utime.ticks_ms()
        if self.driver:
            return
        self.own = quecgnss.get_state() == 0
        if self.own:
            result = quecgnss.gnssEnable(1) if self.initialized else quecgnss.init()
            if result != 0:
                raise ValueError('GNSS_START')
            self.initialized = True
        self.driver = quecgnss

    def stop(self):
        if self.driver and self.own:
            self.driver.gnssEnable(0)
        self.driver = None
        self.pending = ''

    def read(self):
        if not self.driver:
            raise ValueError('GNSS_OFF')
        self.last = utime.ticks_ms()
        data = self.driver.read(2048)
        if not isinstance(data, tuple) or not data[0]:
            return 'WAIT'
        part = data[1]
        if not isinstance(part, str):
            try:
                part = part.decode()
            except UnicodeError:
                return 'WAIT'
        lines = (self.pending + part).split('\n')
        self.pending = lines.pop()[-160:]
        for line in reversed(lines):
            point = parse_fix(line)
            if point:
                return 'FIX %.6f %.6f' % point
        return 'WAIT'


class Gestures:
    def __init__(self):
        self.prev = None
        self.last = self.tap = self.down = None
        self.flipped = False

    def feed(self, x, y, z, now):
        old = self.prev
        self.prev = (x, y, z)
        if old is None:
            return None
        if z < -720:
            if self.down is None:
                self.down = now
        elif z > -380:
            self.down = None
            self.flipped = False
        if self.last is not None and utime.ticks_diff(now, self.last) < 1250:
            return None
        event = None
        if self.down is not None and not self.flipped and utime.ticks_diff(now, self.down) >= 450:
            self.flipped = True
            event = 'face'
        elif abs(x) > 1250 and abs(x-old[0]) > 480 and abs(x) > abs(z):
            event = 'right' if x > 0 else 'left'
        elif z-old[2] > 760 and z > 1420:
            gap = utime.ticks_diff(now, self.tap) if self.tap is not None else 999
            if 105 <= gap <= 480:
                event = 'twice'
            elif gap > 480:
                self.tap = now
        if event:
            self.last = now
            self.tap = None
        return event


class Motion:
    def __init__(self, bus):
        self.bus = bus
        self.address = None
        for addr in (0x18, 0x19):
            try:
                if self.read(addr, 0x0f, 1)[0] == 0x33:
                    self.address = addr
                    break
            except Exception:
                pass
        if self.address is None:
            raise ValueError('LIS_NOT_FOUND')
        self.saved = (self.read(self.address, 0x20, 1)[0], self.read(self.address, 0x23, 1)[0])
        try:
            self.write(0x23, 0x88)  # BDU, +/- 2g, 12-bit HR
            self.write(0x20, 0x47)  # 50 Hz, XYZ
        except Exception:
            self.close()
            raise
        self.detect = Gestures()
        self.event = '-'
        self.xyz = (0, 0, 0)
        self.sampled = self.polled = utime.ticks_ms()

    def read(self, address, reg, size):
        data = bytearray(size)
        if self.bus.read(address, bytearray([reg]), 1, data, size, 0) != 0:
            raise ValueError('LIS_READ')
        return data

    def write(self, reg, value):
        if self.bus.write(self.address, bytearray([reg]), 1, bytearray([value]), 1) != 0:
            raise ValueError('LIS_WRITE')

    def close(self):
        self.write(0x20, self.saved[0])
        self.write(0x23, self.saved[1])

    def sample(self, now):
        if utime.ticks_diff(now, self.sampled) < 20:
            return
        self.sampled = now
        buf = self.read(self.address, 0xa8, 6)
        values = []
        for i in (0, 2, 4):
            raw = buf[i] + buf[i+1]*256
            values.append((raw - 65536 if raw >= 32768 else raw) >> 4)
        self.xyz = tuple(values)
        event = self.detect.feed(values[0], values[1], values[2], now)
        if event:
            self.event = event

    def report(self):
        self.polled = utime.ticks_ms()
        result = '%d %d %d %s' % (self.xyz + (self.event,))
        self.event = '-'
        return result


class Recorder:
    def __init__(self):
        self.mic = None
        self.name = None
        self.started = None
        self.size = 0

    def start(self, key):
        import audio
        if len(key) != 7 or any(c not in '0123456789abcdef' for c in key):
            raise ValueError('REC_KEY')
        if self.name:
            raise ValueError('REC_PENDING')
        if not self.mic:
            self.mic = audio.Record(2)
        name = 'c' + key + '.wav'
        if self.mic.exists(name) or self.mic.isBusy():
            raise ValueError('REC_BUSY')
        if self.mic.start(name, 15) != 0:
            raise ValueError('REC_START')
        self.name = name
        self.started = utime.ticks_ms()
        self.size = 0
        return name

    def stop(self):
        if self.started is not None:
            if self.mic.isBusy() and self.mic.stop() != 0 and self.mic.isBusy():
                raise ValueError('REC_STOP')
            self.started = None

    def info(self):
        if not self.name:
            return 'NONE'
        if self.mic.isBusy():
            return 'BUSY'
        self.size = self.mic.getSize(self.name)
        if 0 <= self.size <= 44:
            # A zero-length capture is unusable. Leave the file in place but unblock the next take.
            self.name = None
            raise ValueError('REC_EMPTY')
        if self.size < 0:
            raise ValueError('REC_READ')
        return '%s %d' % (self.name, self.size)

    def read(self, offset):
        if not self.name or offset < 0 or offset >= self.size:
            raise ValueError('REC_RANGE')
        data = self.mic.getData(self.name, offset, min(330, self.size-offset))
        if not isinstance(data, (bytes, bytearray)) or not data:
            raise ValueError('REC_READ')
        return ubinascii.b2a_base64(bytes(data)).strip().decode()

    def commit(self, name, size, archive):
        if not self.name or self.name != name or self.size != size or size <= 44 or self.mic.isBusy():
            raise ValueError('REC_CONFIRM')
        if archive:
            # The user requested a second copy. Never overwrite an existing recording.
            root = '/sd/coastpod'
            if name in uos.listdir(root):
                raise ValueError('REC_EXISTS')
            with open(root + '/' + name, 'wb') as f:
                offset = 0
                while offset < size:
                    data = self.mic.getData(name, offset, min(2048, size-offset))
                    if not isinstance(data, (bytes, bytearray)) or not data:
                        raise ValueError('REC_READ')
                    f.write(data)
                    offset += len(data)
            if uos.stat(root + '/' + name)[6] != size:
                raise ValueError('TF_WRITE')
        if self.mic.Delete(name) != 0:
            raise ValueError('REC_KEEP')
        self.name = None
        self.size = 0
        return 'SAVED'


class Peripherals:
    def __init__(self, bus_id=0):
        self.bus_id = bus_id
        self.motion = None
        self.rec = Recorder()
        self.gps = Location()
        self.motion_error = False

    def off(self):
        motion = self.motion
        self.motion = None
        if motion:
            motion.close()

    def tick(self):
        now = utime.ticks_ms()
        if self.motion:
            try:
                if utime.ticks_diff(now, self.motion.polled) > 5500:
                    self.off()
                else:
                    self.motion.sample(now)
            except Exception:
                self.motion_error = True
                try:
                    self.off()
                except Exception:
                    pass
        if self.gps.driver and utime.ticks_diff(now, self.gps.last) > 6000:
            self.gps.stop()
        if self.rec.started is not None and utime.ticks_diff(now, self.rec.started) > 15500:
            self.rec.stop()

    def command(self, args):
        op = args[0]
        if op == 'REC':
            return self.rec.start(args[1])
        if op == 'DONE':
            self.rec.stop()
            return self.rec.info()
        if op == 'INFO':
            return self.rec.info()
        if op == 'READ':
            return self.rec.read(int(args[1]))
        if op == 'SAVE':
            if args[3] not in ('TF', 'LOCAL'):
                raise ValueError('REC_DESTINATION')
            return self.rec.commit(args[1], int(args[2]), args[3] == 'TF')
        if op == 'LOC':
            if args[1] == 'ON':
                self.gps.start()
            elif args[1] == 'OFF':
                self.gps.stop()
            else:
                return self.gps.read()
        elif op == 'MOTION':
            if args[1] == 'ON' and not self.motion:
                from machine import I2C
                self.motion = Motion(I2C(self.bus_id, I2C.STANDARD_MODE))
                self.motion_error = False
            elif args[1] == 'OFF':
                self.off()
            elif args[1] == 'GET':
                if not self.motion:
                    raise ValueError('LIS_READ' if self.motion_error else 'MOTION_OFF')
                return self.motion.report()
        elif op == 'CLOSE':
            self.close()
        else:
            raise ValueError('IO_COMMAND')
        return 'OK'

    def close(self):
        try:
            self.rec.stop()
        finally:
            try:
                self.gps.stop()
            finally:
                self.off()
