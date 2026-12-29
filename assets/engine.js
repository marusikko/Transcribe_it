// Runs in a dedicated worker. All buffers come from the APK or its private PCM cache.
let api, model, file, first;
const decoder = new TextDecoder();
function stringAt(ptr) {
  const view = new Uint8Array(api.memory.buffer);
  return decoder.decode(view.subarray(ptr, view.indexOf(0, ptr)));
}
function allocate(bytes) {
  const ptr = api.tinyasr_alloc(bytes.length);
  new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes);
  return ptr;
}
function checked(call) {
  const err = api.tinyasr_alloc(512);
  try {
    new Uint8Array(api.memory.buffer)[err] = 0;
    const value = call(err);
    if (!value) throw Error(stringAt(err) || 'TinyASR');
    return value;
  } finally { api.tinyasr_dealloc(err, 512); }
}
async function initialize({wasm, pack, vad, para}) {
  api = (await WebAssembly.instantiate(wasm, {env:{now:()=>performance.now()/1000}})).instance.exports;
  const a = allocate(new Uint8Array(pack)), b = allocate(new Uint8Array(vad));
  model = checked(e => api.tinyasr_load(a, pack.byteLength, b, vad.byteLength, e, 512));
  api.tinyasr_dealloc(a, pack.byteLength);
  api.tinyasr_dealloc(b, vad.byteLength);
  const c = allocate(new Uint8Array(para));
  api.tinyasr_set_para(model, c, para.byteLength, 0, 0);
  api.tinyasr_dealloc(c, para.byteLength);
}
function start(lang) {
  const bytes = new TextEncoder().encode(lang + '\0'), l = allocate(bytes);
  file = checked(e => api.tinyasr_file_new(model, l, 4, e, 512));
  api.tinyasr_dealloc(l, bytes.length);
  first = true;
}
function recognize(buffer, last, words) {
  const samples = new Int16Array(buffer);
  const size = samples.length * 4, ptr = api.tinyasr_alloc(size);
  const pcm = new Float32Array(api.memory.buffer, ptr, samples.length);
  for (let i=0; i<samples.length; ++i) pcm[i] = samples[i] / 32768;
  api.tinyasr_file_push(file, ptr, samples.length);
  api.tinyasr_dealloc(ptr, size);
  let text = '';
  function drain() {
    for (let p; (p = api.tinyasr_file_next(file));) {
      for (const word of JSON.parse(stringAt(p))) {
        words.push(word);
        if (!first && !word.join && !word.text.startsWith('\n')) text += ' ';
        text += word.text;
        first = word.text.endsWith('\n');
      }
    }
  }
  drain();
  if (last) {
    api.tinyasr_file_finish(file);
    drain();
    api.tinyasr_file_free(file);
    file = 0;
  }
  return text;
}
self.onmessage = async ({data}) => {
  try {
    if (data.wasm) await initialize(data);
    if (data.lang) start(data.lang);
    const words = [];
    const text = data.pcm ? recognize(data.pcm, data.last, words) : '';
    self.postMessage({text,words});
  } catch (e) { self.postMessage({error:String(e)}); }
};
