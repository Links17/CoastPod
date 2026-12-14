"""Run the board application with the clock, filesystem, UART and MP3 sink replaced."""
from pathlib import Path
import sys, types, unittest, base64, io, os

BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'quecpython'))

class Audio:
    def __init__(self, channel=2):
        assert channel==2
        self.blocks=[]
        self.stops=0
        self.fail=False
    def setVolume(self,n):
        self.level=n
        return 0
    def playStream(self,kind,block):
        assert kind==3
        if self.fail:return -1
        self.blocks.append(block)
        return 0
    def stopPlayStream(self):
        self.stops+=1
        return 0

clock=[0]
def advance(n): clock[0]+=n
def module(name,**values):
    m=types.ModuleType(name)
    vars(m).update(values)
    sys.modules[name]=m

module('audio',Audio=Audio)
module('uos',stat=os.stat)
module('utime',ticks_ms=lambda:clock[0],ticks_diff=lambda a,b:a-b,sleep_ms=advance)
module('ubinascii',a2b_base64=base64.b64decode)
import coastpod as cp

class Tests(unittest.TestCase):
    def setUp(self):
        clock[0]=0
        self.out=Audio()
        self.p=cp.Player(self.out,str(BASE/'media'))
        self.addCleanup(self.p.stop)

    def test_all_three_end(self):
        for i,name in enumerate(cp.SONGS):
            self.out.blocks=[]
            self.p.local(i)
            for _ in range(9000):
                advance(20)
                self.p.tick()
                if self.p.mode=='idle': break
            self.assertEqual(self.p.mode,'idle')
            self.assertEqual(b''.join(self.out.blocks),(BASE/'media'/(name+'.mp3')).read_bytes())
            self.assertLessEqual(max(map(len,self.out.blocks)),cp.BLOCK)

    def test_card_gesture_transport(self):
        self.p.local(0)
        advance(400)
        self.p.card_gesture('face')
        self.assertEqual(self.p.mode, 'paused')
        self.p.card_gesture('twice')
        self.assertEqual(self.p.mode, 'card')
        self.assertLessEqual(abs(400-self.p.pos()),36)
        self.p.card_gesture('left')
        self.assertEqual(self.p.song,2)
        self.p.card_gesture('right')
        self.assertEqual(self.p.song,0)
        self.p.card_gesture('twice')
        self.assertEqual(self.p.mode,'paused')

    def test_pause_seek(self):
        self.p.command('CP1 PLAY 0 0')
        advance(900)
        self.assertEqual(self.p.command('CP1 PAUSE'),'paused 900 0')
        advance(8000)
        self.p.command('CP1 RESUME')
        self.assertEqual(self.p.pos(),900)
        self.assertEqual(self.out.blocks[-1],(BASE/'media/coast.mp3').read_bytes()[3600:3600+cp.BLOCK])
        self.p.command('CP1 PLAY 1 21000')
        self.assertLessEqual(abs(self.p.pos()-21000),36)

    def test_serial(self):
        p=self.p
        data=(BASE/'media/coast.mp3').read_bytes()[:cp.BLOCK]
        self.assertEqual(p.command('CP1 HELLO'),'EC200U 1')
        p.command('CP1 VOL 4')
        self.assertEqual(self.out.level,4)
        p.command('CP1 BEGIN 0')
        for off in range(0,len(data),348):
            part=data[off:off+348]
            line='CP1 D %d %s'%(off,base64.b64encode(part).decode())
            self.assertLess(len(line),500)
            self.assertEqual(int(p.command(line)),off+len(part))
        self.assertEqual(p.command('CP1 SEND %d 2304'%len(data)),'usb 0 2304')
        self.assertEqual(self.out.blocks,[data])
        advance(8200)
        p.tick()
        self.assertEqual(self.out.stops,1)
        self.assertEqual(p.mode,'idle')

    def test_control_loop(self):
        class UART:
            UART3=3
            def __init__(self,*args):
                assert args==(3,115200,8,0,1,0)
                self.data=io.BytesIO(b'CP1 HELLO\nCP1 VOL 5\nCP1 BEGIN 0\nCP1 D 0 AQID\nCP1 SEND 3 32\nCP1 EXIT\n')
            def any(self):return 13
            def read(self,n):return self.data.read(n)
            def write(self,x):result.append(x.decode().strip())
            def close(self):result.append('closed')
        result=[]
        module('machine',UART=UART)
        cp.run(mount=False)
        self.assertEqual(result[0],'CP1 OK EC200U 1')
        self.assertEqual(result[-3:],['CP1 OK usb 0 32','CP1 OK idle 0 0','closed'])

    def test_reject(self):
        self.p.begin(0)
        for bad in ('CP1 D 9 QQ==','CP1 SEND 90 5','CP1 VOL 12','CP1 PLAY -1 0','CP1 INVALID','HELLO'):
            with self.assertRaises(ValueError):self.p.command(bad)
        self.out.fail=True
        with self.assertRaisesRegex(ValueError,'DECODER'):self.p.local(1)
        self.assertEqual(self.p.mode,'idle')

if __name__=='__main__':
    unittest.main()
