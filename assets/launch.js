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
$('phoneMode').onclick=()=>sheet('callOptions','Разговор');
for(const id of ['mixed','calls'])$(id).onclick=()=>{dialog.close();action(id);};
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
    latest:'Актуальная версия '+info,error:'Проверить ещё раз'
  })[type]||'Проверить обновления';
  if(type==='error')toast('Не удалось получить обновление. Проверьте сеть или откройте GitHub.');
}
