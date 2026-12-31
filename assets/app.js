'use strict';
const $ = id => document.getElementById(id);
const one = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const action = (name, value='') => Phone.action(name,String(value));
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const night = matchMedia('(prefers-color-scheme: dark)');
const languages = {ru:'Русский',en:'English',uk:'Українська'};
const options = Object.assign({lang:'ru',theme:'auto',haptics:true,animate:true,archive:false,remember:true,speed:1},
  JSON.parse(localStorage.getItem('options') || '{}'));
const persist = () => localStorage.setItem('options',JSON.stringify(options));
const vibrate = (kind='') => { if (options.haptics) action('haptic',kind); };
let screenName = 'home', note = null, timer, recording, run;
const dialog = one('dialog'), dust = $('dust'), progress = one('progress');
const time = s => [Math.floor(s/60),Math.floor(s%60)].map(n=>String(n).padStart(2,'0')).join(':');
function toast(message) {
  clearTimeout(timer);
  const host=dialog.open?dialog:document.body;
  if($('toast').parentNode!==host)host.append($('toast'));
  $('toast').textContent = message;
  $('toast').classList.add('visible');
  timer = setTimeout(()=>$('toast').classList.remove('visible'),3500);
}
function show(id) {
  if (dialog.open) dialog.close();
  screenName=id;
  all('section').forEach(section=>section.hidden=section.id!==id);
  window.scrollTo(0,0);
  if (id!=='home') $(id).querySelector('h1').focus({preventScroll:true});
  else $('mic').focus({preventScroll:true});
}
function applyTheme() {
  const dark = options.theme==='auto' ? (typeof Phone.isDark==='function' ? Phone.isDark() : night.matches) : options.theme==='dark';
  document.documentElement.classList.toggle('dark',dark);
  for(const component of [dust,$('titleDust')]){
    component.setAttribute('theme',dark?'dark':'light');
    component.setAttribute('accent-color',dark?'#fafafa':'#303030');
  }
  all('[data-theme]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.theme===options.theme)));
  action('theme',dark?'dark':'light');
}
function language() {
  all('.lang, #language span').forEach(el=>el.textContent=languages[options.lang]);
}
function sheet(id, title) {
  all('dialog > div').forEach(el=>el.hidden=el.id!==id);
  $('sheetTitle').textContent=title;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  $('dismiss').focus();
}
function ask(title,description,label,yes) {
  one('#confirm p').textContent=description;
  $('no').hidden=true;
  $('yes').textContent=label;
  $('yes').onclick=()=>{dialog.close();yes();};
  sheet('confirm',title);
}
function historyItems() { return JSON.parse(localStorage.getItem('history')||'[]'); }
const removedDrafts=new Set();
function removeDraft(id,keep=false){
  removedDrafts.add(id);
  action(keep?'keepAudio':'dropDraft',id);
}
function recover(){
  if(!Phone.drafts)return [];
  const drafts=[];
  for(const d of JSON.parse(Phone.drafts())){
    if(removedDrafts.has(d.id))continue;
    const item={id:d.id,text:d.text,duration:d.bytes/32000,lang:d.lang,saved:true,audio:false};
    if(d.offset===d.bytes&&d.text.trim()){
      item.audio=!!(d.mic&&d.archive&&!d.missing);
      const old=historyItems();
      if(old.some(x=>x.id===item.id)||storeHistory([item,...old])){
        removeDraft(d.id,item.audio);
        continue;
      }
    }
    drafts.push({...item,draft:true,...d,percent:Math.floor(d.offset*100/d.bytes)});
  }
  return drafts;
}
function storeHistory(items) {
  try {
    const next=items.slice(0,50);
    const removed=historyItems().filter(x=>x.audio&&!next.some(y=>y.id===x.id&&y.audio));
    localStorage.setItem('history',JSON.stringify(next));
    removed.forEach(x=>action('erase',x.id));
    return true;
  }
  catch(e) {
    if(note && !historyItems().some(x=>x.id===note.id) && note.audio) {
      action('erase',note.id);note.audio=false;$('audioRow').hidden=true;
    }
    toast('История заполнена. Сохраните результат в TXT.');
  }
}
function remember() {
  if(!note || !note.saved) return;
  const items = historyItems().filter(x=>x.id!==note.id);
  if(note.text.trim()||note.audio) items.unshift(note);
  return storeHistory(items);
}
function review(item) {
  note=item;
  one('#result h1').textContent=item.draft?'Черновик · '+item.percent+'%':'Готово.';
  $('resume').hidden=!item.draft||item.missing||item.offset>=item.bytes;
  $('audioRow').hidden=!note.audio;
  if(note.audio)loadSaved(note);
  $('text').readOnly=!!note.draft;
  $('result').insertBefore($('text'),one('#result footer'));
  $('text').value=note.text;
  $('duration').textContent=languages[note.lang]+' · '+time(note.duration);
  show('result');
  $('text').scrollTop=0;
}
function swipeEntry(row,button,remove) {
  let drag=null, suppressClick=false;
  button.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    suppressClick=false;
    drag={x:e.clientX,y:e.clientY,id:e.pointerId,armed:false};
  });
  button.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const dx=drag.x-e.clientX;
    if(!suppressClick){
      if(Math.abs(e.clientY-drag.y)>Math.max(7,dx)){drag=null;return;}
      if(dx<7)return;
      suppressClick=true;
      button.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
    }
    const threshold=Math.min(84,row.clientWidth*.26);
    const shift=Math.max(0,Math.min(dx,threshold+22));
    const strength=Math.min(1,shift/threshold);
    row.style.setProperty('--shift',shift+'px');
    row.style.setProperty('--danger',strength);
    if(!drag.armed&&strength===1)vibrate('tick');
    drag.armed=strength===1;
  });
  function release(e) {
    if(!drag||drag.id!==e.pointerId)return;
    const confirm=drag.armed&&e.type==='pointerup';
    drag=null;
    row.classList.remove('dragging');
    row.style.removeProperty('--shift');
    row.style.removeProperty('--danger');
    if(confirm)remove();
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,release);
  button.addEventListener('click',e=>{
    if(suppressClick&&e.detail){e.stopImmediatePropagation();e.preventDefault();}
    suppressClick=false;
  },true);
}
function historyList() {
  const drafts=recover();
  const box=one('#history .list'), items=[...drafts,...historyItems().filter(x=>!drafts.some(d=>d.id===x.id))].sort((a,b)=>b.id-a.id);
  box.replaceChildren();
  $('clearHistory').hidden=!items.length;
  $('clearHistory').onclick=()=>{
    const count=items.length;
    const noun=count%10===1&&count!==11?'запись':count%10>=2&&count%10<=4&&(count<12||count>14)?'записи':'записей';
    ask('Удалить все записи?',`В истории ${count} ${noun}. Удалятся все расшифровки и сохранённый в приложении звук. Исходные файлы останутся на телефоне.\n\nЭто действие нельзя отменить.`,'Удалить всё',()=>{
      drafts.forEach(d=>removeDraft(d.id));
      storeHistory([]);
      note=null;
      $('text').value='';
      dust.resetText();
      historyList();
    });
    $('no').hidden=false;
    $('no').onclick=historyList;
    $('no').focus();
  };
  if(!items.length) {
    const p=document.createElement('p');
    p.textContent=options.remember?'Здесь появятся последние расшифровки.':'Сохранение истории выключено в настройках.';
    box.append(p);
  }
  for(const item of items) {
    const row=document.createElement('div'), open=document.createElement('button'), del=document.createElement('button');
    row.className='entry';
    const title=document.createElement('span'), info=document.createElement('small');
    title.textContent=(item.draft?'Черновик '+item.percent+'% · ':'')+(item.audio?'▷  ':'')+(item.text.slice(0,90)||'Запись');
    info.textContent=new Date(item.id).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+time(item.duration);
    if(item.draft)info.textContent=item.missing?'Аудио недоступно':time(item.offset/32000)+' из '+time(item.duration)+' · '+languages[item.lang];
    open.append(title,info);
    open.onclick=()=>review(item);
    del.className='round';
    del.setAttribute('aria-label','Удалить расшифровку');
    del.innerHTML='<svg><use href="#bin"/></svg>';
    del.onclick=()=>{
      ask('Удалить запись?',(item.audio||item.draft)?'Текст и аудио будут удалены без возможности восстановления.':'Текст будет удалён из истории без возможности восстановления.','Удалить',()=>{
      if(item.draft)removeDraft(item.id);
      storeHistory(historyItems().filter(x=>x.id!==item.id));
      historyList();
      });
      $('no').hidden=false;
      $('no').onclick=historyList;
    };
    swipeEntry(row,open,del.onclick);
    row.append(open,del);box.append(row);
  }
  sheet('history','История');
}
all('[data-open]').forEach(button=>button.onclick=()=>{
  const id=button.dataset.open;
  if(id==='history') return historyList();
  if(id==='languages') {
    const list=one('#languages .list');
    list.replaceChildren();
    for(const [code,label] of Object.entries(languages)) {
      const b=document.createElement('button');
      b.textContent=label;
      b.setAttribute('aria-pressed',String(code===options.lang));
      b.onclick=()=>{options.lang=code;persist();language();dialog.close();};
      list.append(b);
    }
  }
  sheet(id,id==='languages'?'Язык записи':'Настройки');
});
$('dismiss').onclick=()=>dialog.close();
dialog.onclick=e=>{ if(e.target===dialog && e.clientY<dialog.getBoundingClientRect().top) dialog.close(); };
document.addEventListener('click',event=>{if(event.target.closest('button')) vibrate();},true);
all('[data-theme]').forEach(b=>b.onclick=()=>{options.theme=b.dataset.theme;persist();applyTheme();});
for(const key of ['haptics','animate','remember','archive']) {
  $(key).checked=options[key];
  $(key).onchange=()=>{options[key]=$(key).checked;vibrate();persist();syncArchive();};
}
$('speed').value=options.speed;
$('rate').textContent=options.speed+'×';
$('speed').oninput=()=>{options.speed=Number($('speed').value);$('rate').textContent=options.speed+'×';vibrate('tick');persist();};
function syncArchive(){$('draftHint').hidden=!options.remember;$('archive').disabled=!options.remember;}
syncArchive();
$('recorder').onclick=()=>action('recorder');
$('mic').onclick=()=>action('mic');
$('file').onclick=()=>action('pick');
$('text').oninput=()=>{note.text=$('text').value;remember();};
$('copyText').onclick=()=>note.text.trim()?action('copy',note.text):toast('Текст пуст');
$('save').onclick=()=>note.text.trim()?action('save',note.text):toast('Текст пуст');
$('back').onclick=()=>goBack();
$('discard').onclick=()=>goBack();
$('cancel').onclick=()=>goBack();
function goBack() {
  if(dialog.open) dialog.close();
  else if(screenName==='trim'){quiet();cancel();show('home');}
  else if(screenName==='result') {
    quiet();
    if(!note.saved && note.text.trim()) ask('Закрыть текст?','История выключена. Несохранённый текст будет потерян.','Закрыть',()=>show('home'));
    else show('home');
  } else if(screenName==='record' || screenName==='work') {
    if(run && run.done) {skip();return true;}
    if(run?.checkpoint){
      ask('Приостановить?', 'Текст и аудио сохранятся в истории. Вы сможете продолжить с последнего обработанного фрагмента.', 'Приостановить',()=>{cancel();show('home');});
      return true;
    }
    ask('Отменить?',screenName==='record'?'Аудиозапись будет удалена.':'Обработка остановится, текст не сохранится.','Да, отменить',()=>{cancel();show('home');});
  } else return false;
  return true;
}
window.goBack=goBack;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!dialog.open) goBack();
  if(e.code==='Space' && !dialog.open && !e.repeat && !e.target.closest('button,textarea,input')) {
    if(screenName==='home'||screenName==='record') {
      e.preventDefault();$(screenName==='home'?'mic':'stop').click();
    }
  }
});

const compress = rms=>Math.min(1,Math.sqrt(Math.max(0,rms-.002)*8));
const canvas=one('canvas'), ctx=canvas.getContext('2d');
function startRecord() {
  recording={samples:0,levels:new Float32Array(20),paused:false,frame:0};
  show('record');
  setPaused(false);
  one('time').textContent='00:00';
  drawOrb();
}
function setPaused(paused) {
  if(!recording)return;
  recording.paused=paused;
  $('recordTitle').textContent=paused?'На паузе':'Идёт запись';
  one('#pause span').textContent=paused?'Продолжить':'Пауза';
  $('pause').classList.toggle('paused',paused);
  if(!paused)drawOrb();
}
function drawOrb() {
  const rec=recording;
  if(!rec)return;
  cancelAnimationFrame(rec.frame);
  const w=canvas.clientWidth, scale=Math.min(2,devicePixelRatio);
  if(canvas.width!==Math.round(w*scale)||canvas.height!==canvas.width) {
    canvas.width=canvas.height=Math.round(w*scale);
  }
  ctx.setTransform(scale,0,0,scale,0,0);
  ctx.clearRect(0,0,w,w);
  ctx.strokeStyle=getComputedStyle(orb).color;ctx.lineCap='round';ctx.lineWidth=Math.max(2,w*.008);
  const t=motion.matches?0:(performance.now()-rec.tick)/40 || 0;
  for(let i=-18;i<=18;i++) {
    const x=(i+18.5)*w/37, j=Math.abs(i);
    const v=rec.levels[j]+(rec.levels[j?j-1:0]-rec.levels[j])*Math.min(1,t);
    const h=w*(.022+v*.235*Math.exp(-j*j/65));
    ctx.beginPath();ctx.moveTo(x,w/2-h);ctx.lineTo(x,w/2+h);ctx.stroke();
  }
  if(!rec.paused && !motion.matches)rec.frame=requestAnimationFrame(drawOrb);
}
$('pause').onclick=()=>{if(recording){setPaused(!recording.paused);action('pause',recording.paused?1:0);}};
$('stop').onclick=()=>{action('stop');endRecord();prepare('Завершаю запись');};
function endRecord() {
  if(recording) cancelAnimationFrame(recording.frame);
  recording=null;
}
function cancel() {
  endRecord();
  if(run) {
    run.abort.abort();
    if(run.worker) run.worker.terminate();
    cancelAnimationFrame(run.frame);
    run=null;
  }
  action('clear');
}
function fail(message) {cancel();show('home');toast(message);}
let inBackground=false;
function updateStatus(label,percent) {
  if(typeof Phone.isDark!=='function' && run?.processing && percent!=null)action('percent',percent);
  $('status').textContent=label;
  $('percent').textContent=percent==null?'':percent+'%';
  progress.value=percent||0;
}
function prepare(label) {
  run={abort:new AbortController(),frame:0,text:'',queue:[],done:false,levels:[],seconds:0,level:0,
    skip:!options.animate||motion.matches,started:performance.now()};
  $('stage').textContent='Распознаю';
  $('partial').append($('text'));
  $('text').value='';
  $('text').readOnly=true;
  dust.resetText();
  $('partial').hidden=!run.skip;
  $('skip').hidden=dust.hidden=run.skip;
  updateStatus(label);
  show('work');
  if(!run.skip) drawDust(performance.now());
}
function skip() {
  if(!run)return;
  run.skip=true;
  cancelAnimationFrame(run.frame);
  $('skip').hidden=dust.hidden=true;
  $('partial').hidden=false;
  $('text').value=run.text;
  $('text').scrollTop=$('text').scrollHeight;
  $('stage').focus();
  if(run.done)finish();
}
// Keep the full transcript for export. The moving caption uses short runs of
// words with source timestamps, excluding long pauses between utterances.
function enqueue(r, words) {
  let part=null;
  for(const w of words) {
    if(!w.text.trim()){part=null;continue;}
    if(!part || part.text.length+w.text.length>110 || w.start-part.end>1.3) {
      part={text:'',start:w.start,end:w.end,words:[]};
      r.queue.push(part);
    }
    part.text+=(part.text&&!w.join?' ':'')+w.text;
    part.end=w.end;
    part.words.push({start:w.start,end:w.end,at:part.text.length});
    if(/[.!?…]$/.test(w.text))part=null;
  }
}
function captionProgress(part,pos) {
  let count=0;
  for(const w of part.words) {
    if(pos<w.start)break;
    if(pos<w.end) {
      count+=(w.at-count)*(pos-w.start)/(w.end-w.start);
      break;
    }
    count=w.at;
  }
  return count/part.text.length;
}
$('skip').onclick=skip;
motion.addEventListener('change',()=>{if(motion.matches)skip();if(recording)drawOrb();});
night.addEventListener('change',applyTheme);
function drawDust(now) {
  const r=run;
  if(!r||r.skip)return;
  r.frame=requestAnimationFrame(drawDust);
  if(now-r.last<30)return;
  const dt=Math.min(.1,(now-(r.last||now))/1000);
  r.last=now;
  const clock=(now-r.started)/1000;
  if(!r.chunk && r.queue.length) {
    r.chunk=r.queue.shift();
    r.release=clock;
    r.period=Math.max(.45,(r.chunk.end-r.chunk.start)/(1.25*options.speed));
  }
  const elapsed=r.chunk?clock-r.release:0;
  const fraction=r.chunk?Math.max(0,Math.min(1,(elapsed-.27)/r.period)):1;
  const pos=r.chunk?r.chunk.start+(r.chunk.end-r.chunk.start)*fraction:clock;
  const p=r.chunk&&fraction<1?captionProgress(r.chunk,pos):1;
  const samples=r.levels;
  const index=Math.floor(pos*25);
  const rms=Math.max(samples[index-1]||0,samples[index]||0,samples[index+1]||0);
  const value=compress(rms);
  r.accent=Math.max((value-r.level)*2.7,(r.accent||0)*Math.exp(-dt/.115));
  r.level+=(value-r.level)*(1-Math.exp(-dt/(value>r.level ? .032 : .14)));
  dust.render({text:r.chunk?r.chunk.text:r.hasText?'':'Слушаю…',waiting:!r.chunk&&!r.hasText,seconds:clock,
    progress:p,flightTime:elapsed||0,rate:r.chunk?1/r.period:0,level:r.level,
    pull:r.chunk?Math.min(1,(1-p)*7):0,accent:r.accent,playing:true,action:''});
  if(r.chunk && elapsed>r.period+.52) {
    dust.settle();
    r.hasText=true;
    r.chunk=null;
  }
  if(r.done&&!r.chunk&&!r.queue.length)finish();
}
function finish() {
  const r=run;
  if(!r)return;
  cancelAnimationFrame(r.frame);
  run=null;
  if(dialog.open)dialog.close();
  vibrate();
  const id=r.id||Date.now(),audio=Boolean(r.mic&&r.archive&&r.remember);
  if(audio&&!r.checkpoint)action('archive',id);
  action('clear');
  const top=$('text').scrollTop;
  review({id,text:r.text.trim(),duration:r.duration,lang:r.lang,saved:r.remember,audio});
  $('text').scrollTop=top;
  if(remember()&&r.checkpoint)removeDraft(id,audio);
}
$('resume').onclick=()=>{
  const d=note;
  quiet();
  prepare('Восстанавливаю контекст');
  run.mic=d.mic;
  run.text=d.text;
  skip();
  transcribe(d.bytes,d.base,d);
};
async function transcribe(bytes,base=0,d=null) {
  const r=run;
  if(!r)return;
  r.duration=bytes/32000;
  r.processing=true;
  if(inBackground)skip();
  const params={bytes,base,id:d?.id??Date.now(),lang:d?.lang??options.lang,
    remember:d?true:options.remember,archive:d?.archive??options.archive,resume:!!d,offset:d?.offset??0};
  Object.assign(r,params,{checkpoint:!!Phone.drafts&&params.remember});
  one('#work .lang').textContent=languages[r.lang];
  $('cancel').setAttribute('aria-label',r.checkpoint?'Приостановить расшифровку':'Отменить распознавание');
  if(d)updateStatus('Восстанавливаю контекст · '+time(d.offset/32000),d.percent);
  if(!d)updateStatus('Подготовка TinyASR');
  if(typeof Phone.isDark==='function')return action('processing',JSON.stringify(params));
  try {
    await decodeAudio(r,params,p=>appendPiece(r,p));
    r.worker?.terminate();
    if(run===r)completed(r);
  } catch(e) {if(run===r)fail(String(e));}
}
function appendPiece(r,{text,words,levels,percent}){
  if(!r.skip&&!inBackground)r.levels.push(...levels);
  updateStatus('Аудио · '+time(r.duration), percent);
  r.text+=text;
  if(r.skip) {
    const el=$('text'), pin=el.scrollTop+el.clientHeight>=el.scrollHeight-20;
    el.value+=text;
    if(pin)el.scrollTop=el.scrollHeight;
  } else if(!inBackground)enqueue(r,words);

}
function completed(r){
    if(!r.text.trim()&&r.checkpoint)removeDraft(r.id);
    if(!r.text.trim())return fail('Речь не найдена. Проверьте язык и громкость записи.');
    r.done=true;
    action("processed");
    if(r.skip||inBackground)return finish();
    $('stage').textContent='Готово.';
    updateStatus('Показываю текст',100);

}
function receive(type,value) {
  switch(type) {
    case 'piece':if(run?.processing)appendPiece(run,JSON.parse(value));break;
    case 'complete':if(run?.processing)completed(run);break;
    case 'background':
      inBackground=value==='1';
      if(inBackground&&run?.processing)skip();
      break;
    case 'theme':applyTheme();break;
    case 'record':startRecord();break;
    case 'pause':setPaused(true);break;
    case 'level':
      if(recording&&!recording.paused) {
        const [rms,n]=value.split(',').map(Number);
        const rec=recording;
        rec.samples=n;rec.tick=performance.now();
        rec.levels.copyWithin(1,0);rec.levels[0]=compress(rms);
        one('time').textContent=time(n/16000);
        if(motion.matches && Math.floor(n/640)%5===0)drawOrb();
      }
      break;
    case 'decode':prepare('Извлекаю звук');break;
    case 'progress':if(run)updateStatus('Извлекаю звук',Number(value));break;
    case 'update':releaseStatus(value);break;
    case 'quick':quiet();endRecord();if(!run)prepare('Подготовка записи');
    case 'ready':if(run){run.mic=true;transcribe(Number(value));}break;
    case 'trim':if(run)openClip(...JSON.parse(value));break;
    case 'ended':if(!value||Number(value)===playId)quiet(false);break;
    case 'position':{
      const [id,ms]=value.split(',').map(Number);
      if(playing&&id===playId)position(ms);
      break;
    }
    case 'peaks':{
      const [id,data]=JSON.parse(value);
      if(note&&note.id===id&&screenName==='result')paintBars($('savedBars'),data);
      break;
    }
    case 'lost':
      if(note&&note.id===+value){note.audio=false;$('audioRow').hidden=true;remember();}
      toast('Не удалось сохранить аудио');break;
    case 'toast':toast(value);break;
    case 'error':fail(value);break;
  }
}
window.receive=receive;
language();applyTheme();
let clip,playing=false;
recover();
action('loaded');

