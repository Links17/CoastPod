"""ST7735 native scan for a NUCLEO-F413ZH + 1.8 inch TFT Shield.

Importing this module does not touch any pins. See the separate SRAM image if
the STM32 has no MicroPython runtime. EC200U J401 cannot drive the TFT.
"""
import time


class TFT:
    def __init__(self, spi, cs, dc, x_offset=2, y_offset=1, bgr=False, flip=False):
        self.spi = spi
        self.cs = cs
        self.dc = dc
        self.x0, self.y0 = x_offset, y_offset
        self.cs(1)
        time.sleep_ms(160)
        self.command(0x01)
        time.sleep_ms(160)
        self.command(0x11)
        time.sleep_ms(160)
        self.command(0x3a, b'\x05')
        self.command(0x36, bytes([(0 if flip else 0xc0) | (8 if bgr else 0)]))
        self.command(0x13)
        self._window(0, 0, 131, 161)
        dark = b'\x10\xc5' * (132 * 3)
        self._start(0x2c)
        try:
            for _ in range(54):
                self.spi.write(dark)
        finally:
            self._end()
        self.command(0x29)
        time.sleep_ms(100)

    def _start(self, op):
        self.dc(0)
        self.cs(0)
        try:
            time.sleep_us(2)
            self.spi.write(bytes([op]))
            time.sleep_us(2)
            self.dc(1)
            time.sleep_us(2)
        except Exception:
            self.cs(1)
            raise

    def _end(self):
        # SPI.write is synchronous. Keep CS low through the last clock edge.
        time.sleep_us(4)
        self.cs(1)
        time.sleep_us(2)

    def command(self, op, data=None):
        self._start(op)
        try:
            if data:
                self.spi.write(data)
        finally:
            self._end()

    def _window(self, x, y, right, bottom):
        if not (0 <= x <= right < 132 and 0 <= y <= bottom < 162):
            raise ValueError('TFT_BOUNDS')
        self.command(0x2a, bytes([0, x, 0, right]))
        self.command(0x2b, bytes([0, y, 0, bottom]))

    def rect(self, pixels, x, y, w, h, step=1):
        """Transpose horizontal pixels into portrait controller memory without swapping RGB bytes."""
        if not (w > 0 and h > 0 and 0 <= x <= 160-w and 0 <= y <= 128-h):
            raise ValueError('TFT_RECT')
        self._window(self.x0+128-y-h, self.y0+x, self.x0+127-y, self.y0+x+w-1)
        buf, offset, stride = pixels
        column = bytearray(h*2)
        self._start(0x2c)
        try:
            for col in range(w):
                pos = offset + 2*(col*step + (h-1)*stride)
                for k in range(0, len(column), 2):
                    column[k] = buf[pos]
                    column[k+1] = buf[pos+1]
                    pos -= 2*stride
                self.spi.write(column)
        finally:
            self._end()

    def bars(self):
        self._window(self.x0, self.y0, self.x0+127, self.y0+159)
        self._start(0x2c)
        try:
            for rgb, count in ((b'\xf8\x00', 53), (b'\x07\xe0', 54), (b'\x00\x1f', 53)):
                column = rgb * 128
                for _ in range(count):
                    self.spi.write(column)
        finally:
            self._end()

    def picture(self, path='coast160.bin'):
        with open(path, 'rb') as f:
            raw = f.read(40961)
        if len(raw) != 40960:
            raise ValueError('PICTURE_SIZE')
        self.rect((raw, 0, 160), 0, 0, 160, 128)

    def lcd_write(self, data, x, y, x2, y2):
        """Adapt 320x240 coastlcd.Screen strips and odd-width clock glyphs to the shield."""
        w, h = x2-x+1, y2-y+1
        if w < 1 or h < 1 or len(data) != w*h*2:
            raise ValueError('PIXELS')
        left, top, right, bottom = (x+1)//2, (y+1)//2, x2//2, y2//2
        if left <= right and top <= bottom:
            offset = 2*((top*2-y)*w + (left*2-x))
            self.rect((data, offset, w*2), left, top+4, right-left+1, bottom-top+1, 2)
        return 0


def shield(**options):
    """SPI1 on PA5/PA7, PF12 for DC, PD14 for CS. Use only on the matching STM32."""
    from machine import Pin, SPI
    cs = Pin('D14', Pin.OUT, value=1)
    dc = Pin('F12', Pin.OUT, value=1)
    spi = SPI(1, baudrate=2000000, polarity=0, phase=0)
    return TFT(spi, cs, dc, **options)


def preview(path='coast160.bin', **options):
    lcd = shield(**options)
    lcd.bars()
    time.sleep_ms(1700)
    lcd.picture(path)
    return lcd
