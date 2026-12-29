const fs = require('node:fs'), z = require('node:zlib'), assert = require('node:assert/strict');
let reply;
global.self = {postMessage: m => {reply = m}};
require('../assets/engine.js');
function read(name) {
  const b = fs.readFileSync('assets/' + name);
  return new Uint8Array(name.endsWith('.gz') ? z.gunzipSync(b) : b).buffer;
}
async function send(data) {
  await self.onmessage({data});
  assert.ok(!reply.error,reply.error);
  return reply.text;
}
(async () => {
  await send({wasm:read('tinyasr.wasm'),pack:read('en-ru-uk.tzf.gz'),vad:read('silero_vad.onnx.gz'),para:read('tinypar.tpar.gz')});
  for (const lang of ['en','uk','ru']) {
    await send({lang});
    assert.equal(await send({pcm:new ArrayBuffer(64000),last:true}), '');
  }
  if (process.argv[2]) {
    const wav = fs.readFileSync(process.argv[2]);
    assert.equal(wav.readUInt32LE(24),16000);
    const start = wav.indexOf('data')+8, end=start+wav.readUInt32LE(start-4);
    await send({lang:'ru'});
    let result='';
    for (let i=start;i<end;i+=80000) {
      result += await send({pcm:new Uint8Array(wav.subarray(i,Math.min(end,i+80000))).buffer,last:i+80000>=end});
    }
    console.log(result);
    assert.match(result,/погода/i);
    assert.match(result,/интернет/i);
  }
  console.log('TinyASR OK');
})();
