"""320x240 RGB565, big endian. Accept an already initialized machine.LCD."""
WIDTH = 320
BAND = 8
PANEL = WIDTH * 160 * 2
LINE = WIDTH * 40 * 2
GLYPH = 9 * 16 * 2
BG = b'\x10\xc5'
BAR = b'\x7e\x3f'
REST = b'\x42\x8c'


class Screen:
    def __init__(self, lcd, root='/sd/coastpod'):
        self.lcd = lcd
        with open(root + '/cues.txt') as f:
            self.cues = [int(line) for line in f if line.strip()]
        self.data = open(root + '/screen.bin', 'rb')
        self.digits = 4 * PANEL + (len(self.cues) + 5) * LINE
        self.last_track = self.last_line = self.last_second = self.last_bar = -1

    def write(self, data, x, y, width, height):
        if len(data) != width * height * 2:
            raise ValueError('SCREEN_DATA')
        if self.lcd.lcd_write(bytearray(data), x, y, x+width-1, y+height-1) == -1:
            raise ValueError('LCD_INIT')

    def band(self, offset, y, h):
        self.data.seek(offset)
        for row in range(y, y+h, BAND):
            self.write(self.data.read(WIDTH*BAND*2), 0, row, WIDTH, BAND)

    def clock(self, seconds, x):
        seconds = min(seconds, 5999)
        for c in '%02d:%02d' % (seconds//60, seconds%60):
            self.data.seek(self.digits + (10 if c == ':' else int(c)) * GLYPH)
            self.write(self.data.read(GLYPH), x, 216, 9, 16)
            x += 9

    def update(self, index, position, duration, mode):
        index = index if 0 <= index <= 2 else 3
        if index != self.last_track:
            self.band(index * PANEL, 0, 160)
            for y in range(200, 240, BAND):
                self.write(BG * (WIDTH*BAND), 0, y, WIDTH, BAND)
            self.last_track = index
            self.last_line = self.last_second = self.last_bar = -1
        if mode == 'paused':
            line = len(self.cues) + 3
        elif mode == 'idle':
            line = len(self.cues) + 4
        elif index == 0:
            line = 0
            while line+1 < len(self.cues) and self.cues[line+1] <= position:
                line += 1
        else:
            line = len(self.cues) + index - 1
        if self.last_line != line:
            self.band(PANEL*4 + line*LINE, 160, 40)
            self.last_line = line
        second = (position//1000, duration//1000)
        if second != self.last_second:
            self.clock(second[0], 15)
            self.clock(second[1], 260)
            self.last_second = second
        width = min(290, 290 * position // duration) if duration else 0
        if width != self.last_bar:
            self.write((BAR*width + REST*(290-width))*4, 15, 205, 290, 4)
            self.last_bar = width

    def close(self):
        self.data.close()
