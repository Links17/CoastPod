"""Build the independent EC200U Web Serial remote. Requires Python 3.10+ and ffmpeg."""
from pathlib import Path
import subprocess
import sys
import json
import base64
import mimetypes
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MEDIA = HERE / 'media'
MEDIA.mkdir(exist_ok=True)
names = ('coast', 'summer', 'night')

def convert(source, target, kbps=32):
    subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-i',str(source),'-map','0:a:0',
                    '-map_metadata','-1','-vn','-ac','1','-ar','16000','-b:a',str(kbps)+'k',
                    '-c:a','libmp3lame','-reservoir','0','-write_xing','0','-id3v2_version','0',
                    '-f','mp3',str(target)],check=True)
    data=target.read_bytes()
    frame, header = {32: (144, b'\xff\xf3\x48'), 24: (108, b'\xff\xf3\x38')}[kbps]
    if not data or len(data)%frame or any(data[i:i+3]!=header for i in range(0,len(data),frame)):
        raise ValueError('Unexpected MP3 frame: '+str(target))
    if b'+++' in data:
        raise ValueError('AT escape sequence in '+str(target))

def inline(text):
    for f in (ROOT/'assets').iterdir():
        key='assets/'+f.name
        if key not in text or f.suffix in ('.js','.lrc'):
            continue
        name='summer-usb.mp3' if f.name=='summer.mp3' else f.name
        data=(MEDIA/name if f.suffix=='.mp3' else f).read_bytes()
        text=text.replace(key,'data:'+mimetypes.guess_type(f.name)[0]+';base64,'+base64.b64encode(data).decode())
    return text

def build():
    for name in names:
        target=MEDIA/(name+'.mp3')
        if '--encode' in sys.argv or not target.exists():
            convert(ROOT/'assets'/target.name,target)
    # Preserve 32 kbps / 144-byte TF frames. The USB copy needs to fit the measured free UFS.
    small=MEDIA/'summer-usb.mp3'
    if '--encode' in sys.argv or not small.exists():
        convert(ROOT/'assets/summer.mp3',small,24)
    (MEDIA/'demo.mp3').write_bytes((MEDIA/'coast.mp3').read_bytes()[:144*510])
    html=(ROOT/'index.html').read_text()
    css=(ROOT/'style.css').read_text()+'\n'+(HERE/'device.css').read_text()
    html=html.replace('<body>','<body>\n'+(HERE/'device.html').read_text())
    html=html.replace('<title>CoastPod · 随身听</title>','<title>CoastPod · EC200U</title>')
    html=html.replace('播放 / 暂停','播放 / 暂停或停止')
    html=html.replace('进度条可快进。','进度条可快进。AT 模式下暂停键是停止键，不能跳转，列表播放结束后需手动换歌。')
    html=html.replace('<link href="style.css" rel="stylesheet">','<style>'+css+'</style>')
    html=inline(html)
    html=re.sub(r'<script src="[^"]+" defer></script>','',html)
    scripts=[
        '/*\n'+(ROOT/'vendor/jsmediatags-LICENSE.txt').read_text()+'\n*/\n'+(ROOT/'vendor/jsmediatags.min.js').read_text(),
        'window.coastLyrics='+json.dumps((ROOT/'assets/coast.lrc').read_text())+';',
        (HERE/'bridge.js').read_text(),
        (HERE/'output.js').read_text(),
        inline((ROOT/'player.js').read_text()), (ROOT/'media.js').read_text(), (ROOT/'apps.js').read_text()]
    body='\n'.join('<script>\n'+s.replace('</script',r'<\/script')+'\n</script>' for s in scripts)
    target=HERE/'CoastPod-EC200U.html'
    target.write_text(html.replace('</body>',body+'\n</body>'))
    print(target.name, target.stat().st_size)
    if '--kit' in sys.argv:
        import zipfile
        with zipfile.ZipFile(HERE/'EC200U-kit.zip','w',zipfile.ZIP_DEFLATED) as z:
            z.write(target,target.name)
            for name in names:
                z.write(MEDIA/(name+'.mp3'),'TF/coastpod/'+name+'.mp3')
            z.write(HERE/'quecpython/coastpod.py','usr/coastpod.py')
            z.write(HERE/'quecpython/coastio.py','usr/coastio.py')
            z.write(HERE/'quecpython/coastlcd.py','usr/coastlcd.py')
            for resource in ('screen.bin','cues.txt'):
                z.write(MEDIA/resource,'TF/coastpod/'+resource)
            z.write(HERE/'README.md','README.md')
            z.writestr('CREDITS.md', (ROOT/'PLAYER.md').read_text().replace('(ec200u/README.md)', '(README.md)'))
            z.write(HERE/'LCD.png','LCD.png')
            z.write(HERE/'Preview.png','Preview.png')
            for f in ('README.md', 'coast_tft.py', 'coast160.bin', 'coast160.png',
                      'load_sram.py', 'coast-sram.bin', 'coast-sram.sha256', 'coast-sram.elf',
                      'sram.c', 'timeline.c', 'lines.bin', 'render.addr', 'sram.ld', 'entry.S', 'build_sram.py'):
                z.write(HERE/'nucleo'/f,'nucleo/'+f)
            z.write(HERE/'quecpython/coastlcd.py','nucleo/coastlcd.py')
            z.write(MEDIA/'demo.mp3','demo.mp3')
if __name__=='__main__':
    build()
