// Pack 19 antialiased 4-bit lyric strips and their timecodes for the SRAM image.
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const root = path.join(__dirname, '../..');
const lines = fs.readFileSync(path.join(root,'assets/coast.lrc'),'utf8').trim().split(/\r?\n/).map(s=>{
  const [,m,t,text] = s.match(/^\[(\d+):([0-9.]+)\](.+)$/);
  return [Math.round((Number(m)*60+Number(t))*1000), text];
});
if (lines.length !== 19 || lines.some(([ms],i)=>ms>=107064 || ms <= (lines[i-1]?.[0]??0)))
  throw Error('Expected 19 increasing cue points below 107064 ms');
(async()=>{
  const b = await chromium.launch({channel:'chrome',headless:true});
  try {
    const p = await b.newPage();
    const masks=await p.evaluate(lines=>{
      const canvas=document.createElement('canvas');
      canvas.width=144;canvas.height=14;
      const g=canvas.getContext('2d',{willReadFrequently:true});
      g.font='600 12px "PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
      g.textAlign='center';g.textBaseline='middle';g.fillStyle='white';
      return lines.map(([,text])=>{
        g.clearRect(0,0,144,14);
        g.fillText(text,72,7.15,142);
        const rgba=g.getImageData(0,0,144,14).data;
        let out='';
        for(let i=3;i<rgba.length;i+=8)out+=String.fromCharCode((rgba[i]&240)|(rgba[i+4]>>4));
        return btoa(out);
      });
    },lines);
    const stamps=Buffer.alloc(lines.length*4);
    lines.forEach(([ms],i)=>stamps.writeUInt32LE(ms,i*4));
    fs.writeFileSync(path.join(root,'ec200u/nucleo/lines.bin'),Buffer.concat([stamps,...masks.map(x=>Buffer.from(x,'base64'))]));
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
