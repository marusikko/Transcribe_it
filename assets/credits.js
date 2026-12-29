'use strict';
$('supportButton').onclick=()=>sheet('support','Поддержать автора');
$('returnPrefs').onclick=()=>{
  sheet('prefs','Настройки');
  $('supportButton').focus();
};
all('[data-provider]').forEach(button=>{
  button.onclick=()=>action('support',button.dataset.provider);
});

// A short packet of glyphs sweeps through each line, leaving readable type behind.
const creditLines=all('#credits .glyphs').map(line=>{
  const letters=Array.from(line.textContent,char=>{
    const span=document.createElement('span');
    span.textContent=char;
    return {span,char};
  });
  line.replaceChildren(...letters.map(x=>x.span));
  return letters;
});
const marks='.:+*#%:';
let creditTimer=0,creditStart=0;
function paintCredits(ms){
  creditLines.forEach((letters,row)=>{
    const cursor=(ms%6100-row*2050)/98;
    letters.forEach(({span,char},i)=>{
      if(char===' ')return;
      const age=cursor-i;
      const flash=age>=0&&age<1.2;
      const glyph=flash?marks[(i+Math.floor(age*4))%marks.length]:char;
      if(span.textContent!==glyph)span.textContent=glyph;
      span.classList.toggle('spark',flash);
      span.classList.toggle('lit',age>=0&&age<3.6);
    });
  });
}
function syncCredits(){
  const show=dialog.open&&!$('prefs').hidden&&!document.hidden&&!motion.matches;
  if(show&&!creditTimer){
    creditStart=performance.now();
    creditTimer=setInterval(()=>paintCredits(performance.now()-creditStart),60);
  }else if(!show&&creditTimer){
    clearInterval(creditTimer);
    creditTimer=0;
    paintCredits(5800);
  }
}
new MutationObserver(syncCredits).observe(dialog,{attributes:true,subtree:true,attributeFilter:['hidden','open']});
motion.addEventListener('change',syncCredits);
document.addEventListener('visibilitychange',syncCredits);
