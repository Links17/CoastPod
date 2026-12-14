// Web Serial test double only. Never included in the player.
'use strict';
class TestPort {
  constructor(kind) {
    this.kind = kind;
    this.log = [];
    this.files = [];
    this.usb = [];
    this.playing = false;
    this.free = 1000000;
    this.rx = 0;
    this.mode = 'idle';
    this.short = false;
  }
  async open() {
    this.readable = new ReadableStream({ start: (ctrl) => (this.ctrl = ctrl) });
    this.writable = new WritableStream({ write: (bytes) => this.receive(bytes) });
  }
  async close() {
    this.closed = true;
  }
  send(data) {
    const b = new TextEncoder().encode(data);
    this.ctrl.enqueue(b.slice(0, 1));
    if (b.length > 1) this.ctrl.enqueue(b.slice(1));
  }
  receive(bytes) {
    if (this.rx) {
      if (bytes.length > 1024 || bytes.length > this.rx) throw Error('Packet length');
      this.file.set(bytes, this.file.length - this.rx);
      this.rx -= bytes.length;
      if (this.rx === 0) {
        const xor = [0, 0];
        for (let i = 0; i < this.file.length; i++) xor[i % 2] ^= this.file[i];
        const c = (xor[0] * 256 + xor[1]) ^ (this.badCRC ? 1 : 0);
        this.send('A\r\n+QFUPL: ' + this.file.length + ',' + c.toString(16) + '\r\n\r\nOK\r\n');
      } else this.send('A');
      return;
    }
    const line = new TextDecoder().decode(bytes).trim();
    if (!line.startsWith('CP1 D')) this.log.push(line);
    if (this.kind === 'qp') {
      const [prefix, op, a, b] = line.split(' ');
      if (prefix !== 'CP1' || bytes.length > 512) throw Error('Invalid frame');
      if (op === 'HELLO') return this.send('CP1 OK EC200U 1\r\n');
      if (op === 'BEGIN') {
        this.mode = 'usb';
        this.pending = [];
      }
      if (op === 'STOP') this.mode = 'idle';
      if (op === 'D') {
        if (this.pending.length !== Number(a)) throw Error('bad offset');
        for (const ch of atob(b)) this.pending.push(ch.charCodeAt(0));
        return this.send('CP1 OK ' + (this.pending.length - (this.short ? 1 : 0)) + '\n');
      }
      if (op === 'SEND') {
        if (this.pending.length !== Number(a)) throw Error('bad block size');
        this.usb.push(this.pending);
        this.pending = [];
      }
      return this.send('CP1 OK ' + this.mode + ' 0 0\r\n');
    }
    const ok = (v = '') => this.send(line + '\r\n' + v + '\r\nOK\r\n');
    if (line === 'ATI') return ok(this.wrong ? 'other' : 'Quectel\r\nEC200UCN');
    if (line === 'AT+QAUDPLAY?') return ok('+QAUDPLAY: ' + Number(this.playing));
    if (line === 'AT+QFLDS="UFS"') return ok('+QFLDS: ' + this.free + ',1000000');
    if (/^AT\+QFUPL="UFS:CP[0-9A-F]{6}\.MP3",\d+,60,1$/.test(line)) {
      this.rx = +line.split(',')[1];
      this.file = new Uint8Array(this.rx);
      this.files.push(line.split('"')[1]);
      return this.send('\r\nCONNECT\r\n');
    }
    if (line.startsWith('AT+QFDEL=')) {
      if (this.files.pop() !== line.split('"')[1]) throw Error('not owned');
      return ok();
    }
    if (/^AT\+QAUDPLAY="/.test(line)) {
      if (this.files.at(-1) !== line.split('"')[1]) throw Error('not uploaded');
      this.playing = true;
    }
    if (line === 'AT+QAUDSTOP') this.playing = false;
    ok();
  }
}
globalThis.TestPort = TestPort;

// The observed 2c7c:0901 configuration has an ECM interface and a dedicated AT interface.
// Full-size bulk packets need a short packet to finish each USB write on this unit.
class TestUSB extends TestPort {
  constructor() {
    super('at');
    this.vendorId = 0x2c7c;
    this.productId = 0x0901;
    this.free = 636008;
    this.staged = [];
    this.incoming = [];
    this.configuration = {
      interfaces: [
        {
          interfaceNumber: 2,
          alternate: {
            interfaceClass: 255,
            endpoints: [
              { type: 'bulk', direction: 'in', endpointNumber: 4, packetSize: 512 },
              { type: 'bulk', direction: 'out', endpointNumber: 2, packetSize: 512 },
            ],
          },
        },
      ],
    };
  }
  async open() {
    this.opened = true;
  }
  async claimInterface(n) {
    if (n !== 2) throw Error('wrong USB interface');
    this.claimed = true;
  }
  async releaseInterface(n) {
    if (n !== 2) throw Error('wrong interface');
    this.claimed = false;
  }
  async close() {
    this.opened = false;
    this.closed = true;
  }
  send(text) {
    this.incoming.push(...new TextEncoder().encode(text));
  }
  async transferIn(ep, n) {
    if (ep !== 4 || !this.claimed || !this.incoming.length) throw Error('no USB data');
    return { status: 'ok', data: new DataView(Uint8Array.from(this.incoming.splice(0, n)).buffer) };
  }
  async transferOut(ep, bytes) {
    if (ep !== 2 || !this.claimed || bytes.length % 512 === 0) throw Error('invalid bulk packet');
    this.staged.push(...bytes);
    if (this.staged.length >= Math.min(1024, this.rx)) {
      this.receive(Uint8Array.from(this.staged));
      this.staged = [];
    }
    return { status: 'ok', bytesWritten: bytes.length };
  }
}
globalThis.TestUSB = TestUSB;
