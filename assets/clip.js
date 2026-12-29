'use strict';
const stamp=ms=>time(ms/1000)+'.'+Math.floor(ms%1000/100);
let playId=0, savedTrack;
function currentTrack(){return screenName==='trim'?clip:savedTrack;}
function quiet(send=true) {
  ++playId;
  if(send)action('quiet');
  playing=false;
  $('listen').textContent=clip&&clip.pos>clip.lo?'Продолжить':'Прослушать';
  $('replay').classList.remove('playing');
  $('replay').setAttribute('aria-label','Воспроизвести');
  if(!send && ['trim','result'].includes(screenName)&&currentTrack()) {
    position(currentTrack().lo);
    $('listen').textContent='Прослушать';
  }
}
function position(ms) {
  const track=currentTrack();
  if(!track)return;
  track.pos=Math.min(track.hi,Math.max(track.lo,ms));
  const trim=screenName==='trim';
  const seek=trim?$('seek'):$('savedSeek');
  seek.value=track.pos;
  seek.setAttribute('aria-valuetext',stamp(track.pos));
  $(trim?'playTime':'currentTime').textContent=stamp(track.pos);
  $(trim?'bars':'savedBars').style.setProperty('--pos',(track.pos/track.duration*100)+'%');
}
function paintBars(el,peaks){
  const max=Math.max(150,...peaks);
  el.replaceChildren(...peaks.map(v=>{
    const bar=document.createElement('b');
    const level=Math.max(0,(v-45)/max);
    bar.style.height=level<.016?'2px':(4+88*Math.pow(level,.7))+'%';
    return bar;
  }));
}
function loadSaved(item){
  const duration=Math.ceil(item.duration*1000);
  savedTrack={duration,lo:0,hi:duration,pos:0};
  $('savedSeek').max=duration;
  $('savedSeek').value=0;
  $('currentTime').textContent=stamp(0);
  $('totalTime').textContent=stamp(duration);
  $('savedBars').style.setProperty('--pos','0%');
  paintBars($('savedBars'),new Array(108).fill(0));
  action('peaks',item.id);
}
function openClip(bytes,peaks) {
  cancelAnimationFrame(run.frame);
  run=null;
  const duration=Math.floor(bytes/32);
  clip={duration,bytes,lo:0,hi:duration,pos:0};
  $('seek').max=duration;
  paintBars($('bars'),peaks);
  show('trim');
  bounds();
}
function play(){
  const track=currentTrack();
  if(track.pos>=track.hi)position(track.lo);
  playing=true;
  const trim=screenName==='trim';
  if(trim)$('listen').textContent='Пауза';
  else {
    $('replay').classList.add('playing');
    $('replay').setAttribute('aria-label','Пауза');
  }
  action('listen',[trim?0:note.id,track.pos,track.hi,++playId].join(','));
}
for(const slider of [$('seek'),$('savedSeek')]){
  let resume=false;
  slider.onpointerdown=()=>{
    resume=playing;
    if(playing)quiet();
  };
  slider.oninput=()=>{
    const active=playing;
    if(active)quiet();
    position(+slider.value);
    if(active)play();
  };
  slider.onpointerup=()=>{if(resume)play();resume=false;};
  slider.onpointercancel=()=>{resume=false;};
}
function bounds(){
  const {lo,hi,duration}=clip;
  for(const [id,value] of [['leftHandle',lo],['rightHandle',hi]]) {
    const handle=$(id);
    handle.style.left=value/duration*100+'%';
    handle.setAttribute('aria-valuemin',id==='leftHandle'?0:lo+100);
    handle.setAttribute('aria-valuemax',id==='rightHandle'?duration:hi-100);
    handle.setAttribute('aria-valuenow',value);
    handle.setAttribute('aria-valuetext',stamp(value));
  }
  $('bounds').style.left=100*lo/duration+'%';
  $('bounds').style.right=100*(1-hi/duration)+'%';
  $('fromLabel').textContent=stamp(lo);
  $('toLabel').textContent=stamp(hi);
  $('selection').textContent='Выбрано '+stamp(hi-lo);
  const bars=$('bars').children;
  for(let i=0;i<bars.length;i++){
    const ms=(i+.5)*duration/bars.length;
    bars[i].style.opacity=(ms<lo||ms>hi)?'.18':'1';
  }
  position(clip.pos);
}
function adjust(side,ms){
  const before=clip[side];
  if(side==='lo')clip.lo=Math.max(0,Math.min(ms,clip.hi-100));
  else clip.hi=Math.min(clip.duration,Math.max(ms,clip.lo+100));
  clip.pos=side==='lo'?clip.lo:Math.max(clip.lo,clip.hi-3000);
  if(Math.floor(before/1000)!==Math.floor(clip[side]/1000))vibrate('tick');
  bounds();
}
const msAt=e=>{
  const box=$('wave').getBoundingClientRect();
  return Math.round((e.clientX-box.left)*clip.duration/box.width);
};
for(const [id,side] of [['leftHandle','lo'],['rightHandle','hi']]){
  const el=$(id);
  el.onpointerdown=e=>{
    e.stopPropagation();
    quiet();el.setPointerCapture(e.pointerId);
    const offset=msAt(e)-clip[side];
    el.onpointermove=event=>{if(el.hasPointerCapture(event.pointerId))adjust(side,msAt(event)-offset);};
  };
  el.onkeydown=e=>{
    if(!['ArrowRight','ArrowLeft'].includes(e.key))return;
    e.preventDefault();quiet();adjust(side,clip[side]+(e.key==='ArrowRight'?100:-100));
  };
}
$('reset').onclick=()=>{quiet();clip.lo=clip.pos=0;clip.hi=clip.duration;bounds();$('listen').textContent='Прослушать';};
$('listen').onclick=$('replay').onclick=()=>playing?quiet():play();
$('trimBack').onclick=goBack;
$('apply').onclick=()=>{
  quiet();
  const end=clip.hi===clip.duration?clip.bytes:clip.hi*32;
  prepare('Подготовка фрагмента');
  transcribe(end-clip.lo*32,clip.lo*32);
};
$('erase').onclick=()=>{
  quiet();
  ask('Удалить аудио?','Текст останется в истории.','Удалить звук',()=>{
    note.audio=false;
    $('audioRow').hidden=true;
    remember();
    toast('Аудиозапись удалена');
  });
};
