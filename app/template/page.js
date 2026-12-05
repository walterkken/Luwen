(function(){
var b=document.getElementById('langAll'),B=document.body;
function lab(){b.textContent=B.classList.contains('lang-zh')?'全部切换为英文':'全部切换为中文'}
b.addEventListener('click',function(){B.classList.toggle('lang-zh');[].forEach.call(document.querySelectorAll('.flip'),function(e){e.classList.remove('flip')});lab()});
document.addEventListener('click',function(e){if(window.getSelection&&String(getSelection()).length)return;var t=e.target.closest('.txt');if(!t||e.target.closest('a'))return;t.classList.toggle('flip')});
lab();
var links=[].slice.call(document.querySelectorAll('.secnav a'));var secs=links.map(function(a){return document.getElementById(a.dataset.sec)}).filter(Boolean);function f(){var y=scrollY+90,c=secs[0];secs.forEach(function(s){if(s.offsetTop<=y)c=s});links.forEach(function(a){var on=c&&a.dataset.sec===c.id;a.classList.toggle('on',on);if(on)a.parentNode.scrollLeft=a.offsetLeft-40});var h=document.documentElement.scrollHeight-innerHeight,p=document.getElementById('prog');if(p)p.style.width=(h>0?scrollY/h*100:0)+'%'}addEventListener('scroll',f,{passive:true});f()})();