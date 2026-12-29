'use strict';
const intro=$('intro');
[...'Transcribe_it'].forEach((letter,i)=>{
  const glyph=document.createElement('span');
  glyph.textContent=letter;
  glyph.style.setProperty('--delay',(120+i*29)+'ms');
  glyph.style.setProperty('--size',[6,11,23,14,33,45,21,34,19,30,15,10,5][i]+'px');
  intro.append(glyph);
});
setTimeout(()=>intro.remove(),1150);
document.addEventListener('selectstart',e=>{if(e.target!==$('text'))e.preventDefault();});
$('github').onclick=()=>action('github');
const updateButton=$('updates');
let nextAction='check';
updateButton.onclick=()=>{
  if(nextAction!=='install'){
    updateButton.disabled=true;
    updateButton.textContent=nextAction==='check'?'Проверяю…':'Скачиваю…';
  }
  action(nextAction);
};
function releaseStatus(value){
  const [type,info]=value.split(':');
  updateButton.disabled=type==='progress';
  nextAction=type==='available'?'download':type==='ready'?'install':'check';
  updateButton.textContent=({
    available:'Скачать '+info, ready:'Установить '+info,progress:'Загрузка '+info+'%',
    latest:'Актуальная версия '+info,error:'Проверить ещё раз',failed:'Проверить ещё раз'
  })[type]||'Проверить обновления';
  const message={
    available:'Доступна новая версия '+info,
    latest:'Установлена последняя версия '+info,
    ready:'Версия '+info+' готова к установке',
    error:'Не удалось проверить обновления. Проверьте подключение к интернету.',
    failed:'Не удалось скачать обновление. Попробуйте ещё раз.'
  }[type];
  if(message)toast(message);
}


// Decorative envelope only. No recorder or audio permissions on the home screen.
(()=>{
  const home=$('home'), fx=$('titleDust'), lines=all('#home h1 b');
  let frame,delay,rows,epoch;
  const clear=()=>{
    cancelAnimationFrame(frame);
    clearTimeout(delay);
    lines.forEach(line=>line.style.clipPath='');
    fx.style.opacity='0';
  };
  const clamp=x=>Math.max(0,Math.min(1,x));
  function animate(now){
    if(home.hidden||motion.matches||document.hidden||dialog.open)return clear();
    const t=(now-epoch)/1000;
    if(t>=2.15){
      clear();
      delay=setTimeout(()=>{
        if(!motion.matches)lines.forEach(line=>line.animate([{opacity:1},{opacity:0}],{duration:240}));
        delay=setTimeout(()=>start(false),235);
      },2615);
      return;
    }
    const progress=clamp((t-.36)/1.35);
    const total=rows[0].width+rows[1].width;
    let visible=progress*total;
    lines.forEach((line,i)=>{
      const part=clamp(visible/rows[i].width);
      line.style.clipPath='inset(-12% '+(100-100*part)+'% -12% -4%)';
      visible-=rows[i].width;
    });
    const envelope=clamp(t*5)*clamp((2.15-t)*2.5);
    fx.style.opacity=envelope;
    fx.headline(t,rows,progress,envelope*(.79+.14*Math.sin(t*9)+.065*Math.cos(t*17)));
    frame=requestAnimationFrame(animate);
  }
  function start(initial){
    clear();
    if(home.hidden||motion.matches||document.hidden||dialog.open)return;
    const rect=home.getBoundingClientRect();
    rows=lines.map(line=>{
      const r=line.getBoundingClientRect();
      return {left:r.left-rect.left,top:r.top-rect.top,width:r.width,height:r.height};
    });
    fx.style.height=Math.ceil(rows[1].top+rows[1].height+8)+'px';
    if(initial)lines.forEach(line=>line.style.clipPath='inset(0 100% 0 0)');
    delay=setTimeout(()=>{
      epoch=performance.now();
      frame=requestAnimationFrame(animate);
    },initial?Math.max(0,900-performance.now()):0);
  }
  const restart=()=>start(false);
  const observer=new MutationObserver(restart);
  observer.observe(home,{attributes:true,attributeFilter:['hidden']});
  observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  motion.addEventListener('change',restart);
  document.addEventListener('visibilitychange',restart);
  window.addEventListener('resize',restart);
  document.fonts.ready.then(()=>start(true));
})();
