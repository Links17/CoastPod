"""Produce a self-contained HTML edition, with no runtime dependency on a server."""
from base64 import b64encode
from pathlib import Path
import mimetypes
import re
import json

base = Path(__file__).resolve().parent
assets = base / "assets"
lrc = (assets / "coast.lrc").read_text().rstrip()
(assets / "lyrics.js").write_text("window.coastLyrics = " + json.dumps(lrc,ensure_ascii=False) + ";\n")

def inline(text):
    for item in assets.iterdir():
        key = 'assets/' + item.name
        if key not in text or item.suffix in ('.js', '.lrc'):
            continue
        kind = mimetypes.guess_type(key)[0]
        data = b64encode(item.read_bytes()).decode('ascii')
        text = text.replace(key, f'data:{kind};base64,{data}')
    return text

html = (base / "index.html").read_text()
css = inline((base / 'style.css').read_text())
html = inline(html.replace('<link href="style.css" rel="stylesheet">','<style>\n'+css+'\n</style>'))
scripts = []
for name in re.findall(r'<script src="([^"]+)" defer></script>',html):
    html = html.replace('<script src="'+name+'" defer></script>', '')
    script = (base/name).read_text()
    if name == 'player.js':
        script = inline(script)
    if name.startswith('vendor/'):
        script = '/*\n'+(base/'vendor/jsmediatags-LICENSE.txt').read_text()+'\n*/\n'+script
    scripts.append('<script>\n'+script.replace('</script',r'<\/script')+'\n</script>')
html=html.replace('</body>', '\n'.join(scripts)+'\n</body>')
target = base/'CoastPod.html'
target.write_text(html)
print(f'{target.name}  {target.stat().st_size / (1024**2):.1f} MiB')
