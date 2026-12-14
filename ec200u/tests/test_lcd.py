import os, sys, unittest
from pathlib import Path
base = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(base/'quecpython'))
from coastlcd import Screen

class Panel:
    def __init__(self):
        self.image=bytearray(320*240*2)
        self.writes=0
    def lcd_write(self,data,x,y,right,bottom):
        assert 0<=x<=right<320 and 0<=y<=bottom<240
        assert type(data)==bytearray and len(data)<=5120
        w=(right-x+1)*2
        assert len(data)==w*(bottom-y+1)
        for row in range(y,bottom+1):
            i=(row-y)*w
            pos=row*640+x*2
            self.image[pos:pos+w]=data[i:i+w]
        self.writes+=1
        return 0

class DisplayTest(unittest.TestCase):
    def test_draw(self):
        lcd=Panel()
        s=Screen(lcd,str(base/'media'))
        self.addCleanup(s.close)
        s.update(0,48000,107064,'card')
        self.assertEqual(s.last_line,9)
        self.assertEqual(s.last_bar,130)
        if os.getenv('CP_LCD_RAW'):
            Path(os.environ['CP_LCD_RAW']).write_bytes(lcd.image)
        count=lcd.writes
        s.update(0,48001,107064,'card')
        self.assertEqual(lcd.writes,count)
        s.update(0,53000,107064,'card')
        self.assertEqual(s.last_line,10)
        s.update(0,53000,107064,'paused')
        self.assertEqual(s.last_line,22)
        for track in (1,2,-1):
            s.update(track,0,123000,'usb')
            self.assertEqual(s.last_track,track if track>=0 else 3)
        s.update(-1,0,0,'idle')
        self.assertEqual(s.last_line,23)

if __name__=='__main__':unittest.main()
