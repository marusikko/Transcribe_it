'use strict';
async function decodeAudio(r,{bytes,base,lang,offset:resume=0},emit) {
  const get=async name=>{
    const response=await fetch(name,{signal:r.abort.signal,cache:'no-store'});
    if(!response.ok)throw Error(name);
    return response.arrayBuffer();
  };

  const blob=new Blob([await get('engine.js')],{type:'application/javascript'});
  const url=URL.createObjectURL(blob);
  if(r.abort.signal.aborted){URL.revokeObjectURL(url);return;}
  r.worker=new Worker(url);
  URL.revokeObjectURL(url);
  const call=(data,transfer=[])=>new Promise((resolve,reject)=>{
    r.worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
    r.worker.onerror=e=>reject(Error(e.message));
    r.worker.postMessage(data,transfer);
  });
  const [wasm,pack,vad,para]=await Promise.all(['tinyasr.wasm','en-ru-uk.tzf.gz','silero_vad.onnx.gz','tinypar.tpar.gz'].map(get));
  await call({wasm,pack,vad,para,lang},[wasm,pack,vad,para]);
  // TinyASR buffers unfinished words. Replay the current window silently to
  // rebuild that context; only new blocks can reach the durable transcript.
  const windowSize=300*32000;
  let segmentHasText=false;
  let segment=resume-resume%windowSize;
  for(let offset=segment;offset<bytes && !r.abort.signal.aborted;) {
    let pcm=await get('pcm?offset='+(base+offset));
    if(pcm.byteLength>bytes-offset)pcm=pcm.slice(0,bytes-offset);
    if(!pcm.byteLength)throw Error('Empty PCM');
    offset+=pcm.byteLength;
    const levels=[];
    {
      const s=new Int16Array(pcm);
      for(let i=0;i<s.length;i+=640) {
        let sum=0;
        const n=Math.min(640,s.length-i);
        for(let j=i;j<i+n;j++)sum+=s[j]*s[j];
        levels.push(Math.sqrt(sum/n)/32768);
      }
    }
    const end=offset>=bytes||offset%windowSize===0;
    let {text,words}=await call({pcm,last:end},[pcm]);
    if(segment&&text&&!segmentHasText)text=' '+text;
    if(text)segmentHasText=true;
    for(const word of words){
      word.start+=segment/32000;
      word.end+=segment/32000;
    }
    if(end&&offset<bytes){
      await call({lang});
      segment=offset;
      segmentHasText=false;
    }
    if(r.abort.signal.aborted)return;

    if(offset<=resume)continue;
    emit({offset,text,words,levels,percent:Math.floor(100*offset/bytes)});
  }
}
