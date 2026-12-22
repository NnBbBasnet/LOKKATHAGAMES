'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  const randomBelow=n=>{
    const limit=Math.floor(4294967296/n)*n, buf=new Uint32Array(1);
    do{crypto.getRandomValues(buf);}while(buf[0]>=limit);
    return buf[0]%n;
  };
  function shuffle(items){
    const a=items.slice();
    for(let i=a.length-1;i>0;i--){
      const j=randomBelow(i+1);
      [a[i],a[j]]=[a[j],a[i]];
    }
    return a;
  }
  function deal(){
    const cards=shuffle(LokKathaCards).slice(0,8);
    return {cards:shuffle(cards),spots:shuffle(cards.slice(0,4))};
  }
  // Expose the pure deal helper for the local distribution test.
  window.FillDeal=deal;
  let muted=false, audio=null;
  function sound(kind){
    if(muted)return;
    try{
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(!Audio)return;
      if(!audio)audio=new Audio();
      if(audio.state==='suspended')audio.resume().catch(()=>{});
      const notes={pick:[440],drop:[370],correct:[523,659,784],wrong:[330,294],win:[523,659,784,1047]}[kind];
      notes.forEach((hz,i)=>{
        const t=audio.currentTime+i*.075, osc=audio.createOscillator(), gain=audio.createGain();
        osc.type='sine';osc.frequency.value=hz;
        gain.gain.setValueAtTime(0,t);
        gain.gain.linearRampToValueAtTime(.035,t+.012);
        gain.gain.exponentialRampToValueAtTime(.0001,t+.15);
        osc.connect(gain);gain.connect(audio.destination);
        osc.onended=()=>{osc.disconnect();gain.disconnect();};
        osc.start(t);osc.stop(t+.16);
      });
    }catch(_){ /* Audio is optional on unsupported devices. */ }
  }
  let selected=null, active=null, found=0, ghost=null, suppressClick=false;
  let frame=0, hovered=null;
  const SESSION_ROUNDS=5;
  let roundNumber=1, advancing=false, advanceTimer=0;
  let language='en', lastMessage='', lastKind='';
  const byFile=new Map(LokKathaCards.map(c=>[c.file,c]));
  const nepali={
    'Choose a picture, then its label.':'पहिले तस्बिर र त्यसपछि त्यसको नाम छान्नुहोस्।',
    'Now choose its label.':'अब यसको नाम छान्नुहोस्।',
    'Choose a label for the picture.':'तस्बिरको नाम छान्नुहोस्।',
    'Choose a picture first.':'पहिले तस्बिर छान्नुहोस्।',
    '✗ Try again':'✗ फेरि प्रयास गर्नुहोस्',
    '✓ Correct!':'✓ सही!',
    'Round complete! Next round starting…':'चरण पूरा भयो! अर्को चरण सुरु हुँदैछ…'
  };
  const wrongTimers=new WeakMap();
  const image=file=>'../1x/'+encodeURIComponent(file);
  function say(text,kind=''){
    lastMessage=text;lastKind=kind;
    $('feedback').textContent=language==='ne'?(nepali[text]||text):text;
    $('feedback').className='feedback '+kind;
  }
  function labelSpot(label,item){
    label.lang=language;label.textContent=item[language];
    label.classList.toggle('long-label',item[language].split(' ').some(word=>word.length>8));
  }
  function select(card){
    if(card.disabled||advancing)return;
    if(selected)selected.classList.remove('selected');
    selected=card;card.classList.add('selected');sound('pick');
    document.querySelectorAll('.spot:not(:disabled)').forEach(s=>s.classList.add('ready'));
    say('Now choose its label.');
  }
  function clearSelection(){
    if(selected)selected.classList.remove('selected');
    selected=null;
    document.querySelectorAll('.spot').forEach(s=>s.classList.remove('ready','over'));
  }
  function removeGhost(){
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(ghost){ghost.remove();ghost=null;}
    document.querySelectorAll('.ghost').forEach(g=>g.remove());
    document.querySelectorAll('.drag-source').forEach(c=>c.classList.remove('drag-source'));
    if(hovered)hovered.classList.remove('over');
    hovered=null;
  }
  function returnGhost(card){
    if(!ghost)return;
    const g=ghost;ghost=null;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(hovered)hovered.classList.remove('over');
    hovered=null;
    if(reduced()){g.remove();card.classList.remove('drag-source');return;}
    const from=g.getBoundingClientRect(), to=card.getBoundingClientRect();
    const move=(x,y)=>'translate3d('+x+'px,'+y+'px,0)';
    const anim=g.animate([{transform:move(from.left,from.top)},{transform:move(to.left,to.top)}],
      {duration:240,easing:'cubic-bezier(.2,.75,.25,1)',fill:'forwards'});
    anim.finished.catch(()=>{}).finally(()=>{
      g.remove();
      if(active?.card!==card||!active.drag)card.classList.remove('drag-source');
    });
  }
  function place(card,spot){
    if(advancing)return;
    clearSelection();
    if(!spot||spot.disabled){
      sound('drop');say('Choose a label for the picture.');returnGhost(card);return;
    }
    sound('drop');
    if(card.dataset.file!==spot.dataset.file){
      clearTimeout(wrongTimers.get(spot));
      spot.classList.remove('wrong');void spot.offsetWidth;spot.classList.add('wrong');
      wrongTimers.set(spot,setTimeout(()=>spot.classList.remove('wrong'),650));
      say('✗ Try again','wrong-feedback');sound('wrong');returnGhost(card);return;
    }
    clearTimeout(wrongTimers.get(spot));spot.classList.remove('wrong');
    removeGhost();card.classList.remove('drag-source');card.classList.add('used');card.disabled=true;
    spot.classList.add('correct');spot.disabled=true;
    const img=document.createElement('img');img.className='matched-picture';
    img.src=image(card.dataset.file);img.alt='';
    const tick=document.createElement('span');tick.className='tick';tick.textContent='✓';
    spot.prepend(img);spot.append(tick);
    found++;say('✓ Correct!','correct-feedback');sound('correct');
    if(found===4){
      sound('win');celebrate();
      if(roundNumber<SESSION_ROUNDS){
        advancing=true;
        say('Round complete! Next round starting…','correct-feedback');
        advanceTimer=setTimeout(()=>{
          advanceTimer=0;roundNumber++;round();
          document.querySelector('.picture-card').focus({preventScroll:true});
        },1200);
      }else{
        updateWin();$('win').showModal();$('again').focus();
      }
    }else{
      const next=document.querySelector('.picture-card:not(:disabled)');
      if(next)next.focus({preventScroll:true});
    }
  }
  function celebrate(){
    if(reduced())return;
    const layer=$('confetti');layer.replaceChildren();
    const colors=['#d8a32a','#238348','#df6545','#348b98'];
    for(let i=0;i<30;i++){
      const p=document.createElement('i');p.className='confetti';
      p.style.setProperty('--x',((i*37)%100)+'%');
      p.style.setProperty('--color',colors[i%colors.length]);layer.append(p);
    }
    layer.lastElementChild.addEventListener('animationend',()=>layer.replaceChildren(),{once:true});
  }
  function bindCard(card){
    card.addEventListener('click',e=>{
      if(active)return;
      if(suppressClick&&e.detail!==0){suppressClick=false;return;}
      suppressClick=false;
      select(card);
    });
    card.addEventListener('pointerdown',e=>{
      if(active||advancing||card.disabled||e.button!==0)return;
      removeGhost();
      suppressClick=false;
      const rect=card.getBoundingClientRect();
      active={id:e.pointerId,card,x:e.clientX,y:e.clientY,drag:false,
        width:rect.width,height:rect.height,offsetX:e.clientX-rect.left,offsetY:e.clientY-rect.top};
      card.setPointerCapture(e.pointerId);
    });
  }
  // Paint the latest pointer position once per display frame. The ghost uses
  // transforms so moving it does not recalculate the card layout.
  const translate=(x,y)=>'translate3d('+x+'px,'+y+'px,0)';
  function paintDrag(){
    frame=0;
    if(!active?.drag||!ghost)return;
    const spot=document.elementFromPoint(active.lastX,active.lastY)?.closest('.spot');
    const next=spot&&!spot.disabled?spot:null;
    if(next!==hovered){
      if(hovered)hovered.classList.remove('over');
      hovered=next;
      if(hovered)hovered.classList.add('over');
    }
    ghost.style.transform=translate(active.lastX-active.offsetX,active.lastY-active.offsetY);
  }
  document.addEventListener('pointermove',e=>{
      if(!active||active.id!==e.pointerId)return;
      active.lastX=e.clientX;active.lastY=e.clientY;
      if(!active.drag&&Math.hypot(e.clientX-active.x,e.clientY-active.y)>8){
        active.drag=true;suppressClick=true;clearSelection();sound('pick');
        ghost=document.createElement('div');ghost.className='ghost';
        ghost.style.width=active.width+'px';ghost.style.height=active.height+'px';
        ghost.style.transform=translate(active.x-active.offsetX,active.y-active.offsetY);
        const img=active.card.querySelector('img').cloneNode();ghost.append(img);
        active.card.classList.add('drag-source');document.body.append(ghost);
      }
      if(active.drag&&!frame)frame=requestAnimationFrame(paintDrag);
    });
    document.addEventListener('pointerup',e=>{
      if(!active||active.id!==e.pointerId)return;
      const card=active.card;
      const drag=active.drag;
      // Some browsers send a zero coordinate on a captured pointer release.
      const x=e.clientX===0&&e.clientY===0&&active.lastX!==undefined?active.lastX:e.clientX;
      const y=e.clientX===0&&e.clientY===0&&active.lastY!==undefined?active.lastY:e.clientY;
      if(frame){cancelAnimationFrame(frame);frame=0;}
      if(drag&&ghost)ghost.style.transform=translate(x-active.offsetX,y-active.offsetY);
      active=null;
      if(hovered)hovered.classList.remove('over');
      hovered=null;
      if(drag){
        const spot=document.elementFromPoint(x,y)?.closest('.spot');
        place(card,spot);
      }
    });
    const cancel=e=>{
      if(!active||active.id!==e.pointerId)return;
      active=null;removeGhost();clearSelection();suppressClick=true;
    };
    document.addEventListener('pointercancel',cancel);
    // Keep tracking on the document if a browser releases pointer capture.
    window.addEventListener('blur',()=>{if(active)cancel({pointerId:active.id});});
  function layout(){
    if($('play').hidden)return;
    const arena=document.querySelector('.arena'), box=arena.getBoundingClientRect();
    const gap=Math.max(4,Math.min(12,box.width/90));
    const portrait=matchMedia('(orientation: portrait)').matches;
    // Both the targets and the cards use the same width and 2:3 height.
    const width=Math.max(1,Math.floor(portrait
      ?Math.min((box.width-3*gap)/4,(box.height-3*gap)/6)
      :Math.min((box.width-5*gap)/6,(box.height-gap)/3)));
    arena.style.setProperty('--cw',width+'px');
    arena.style.setProperty('--ch',width*1.5+'px');
    arena.style.setProperty('--gap',gap+'px');
  }
  function round(){
    clearTimeout(advanceTimer);advanceTimer=0;advancing=false;
    active=null;removeGhost();clearSelection();found=0;suppressClick=false;
    updateRoundStatus();
    $('confetti').replaceChildren();$('spots').replaceChildren();$('cards').replaceChildren();
    const result=deal();
    result.spots.forEach(item=>{
      const b=document.createElement('button');b.className='spot';b.dataset.file=item.file;
      const label=document.createElement('span');label.className='label';
      labelSpot(label,item);b.append(label);
      b.onclick=()=>{if(advancing)return;if(selected)place(selected,b);else say('Choose a picture first.');};
      $('spots').append(b);
    });
    result.cards.forEach(item=>{
      const b=document.createElement('button');b.className='picture-card';b.dataset.file=item.file;
      b.setAttribute('aria-label',item[language]);
      const img=document.createElement('img');img.src=image(item.file);img.alt='';img.draggable=false;
      b.append(img);bindCard(b);$('cards').append(b);
    });
    say('Choose a picture, then its label.');layout();
  }
  function muteLabel(){
    $('mute').textContent=language==='ne'?(muted?'आवाज खोल्नुहोस्':'आवाज बन्द'):(muted?'Unmute':'Mute');
    $('mute').setAttribute('aria-pressed',String(muted));
  }
  $('mute').onclick=()=>{
    muted=!muted;muteLabel();
  };
  function setLanguage(value){
    if(active){active=null;suppressClick=true;removeGhost();}
    clearSelection();
    language=value==='ne'?'ne':'en';
    $('language').value=language;
    document.documentElement.lang=language;
    const ui=language==='ne'
      ?{fillTitle:'खाली ठाउँ भर्नुहोस्',homeLink:'गृहपृष्ठ',winTitle:'स्याबास!',winText:'चारै तस्बिर सही छन्।',again:'फेरि खेल्नुहोस्',winHome:'गृहपृष्ठ'}
      :{fillTitle:'Fill in the Blanks',homeLink:'Home',winTitle:'Wonderful!',winText:'All four pictures are correct.',again:'Play Again',winHome:'Home'};
    Object.entries(ui).forEach(([id,text])=>{$(id).textContent=text;});
    muteLabel();
    updateRoundStatus();updateWin();
    document.querySelectorAll('.spot').forEach(spot=>{
      const label=spot.querySelector('.label');
      labelSpot(label,byFile.get(spot.dataset.file));
    });
    document.querySelectorAll('.picture-card').forEach(card=>{
      card.setAttribute('aria-label',byFile.get(card.dataset.file)[language]);
    });
    say(lastMessage,lastKind);
  }
  function updateRoundStatus(){
    $('roundStatus').textContent=language==='ne'
      ?'चरण '+roundNumber+' / '+SESSION_ROUNDS:'Round '+roundNumber+' / '+SESSION_ROUNDS;
  }
  function updateWin(){
    const last=roundNumber===SESSION_ROUNDS, ne=language==='ne';
    $('winTitle').textContent=last?(ne?'सत्र पूरा भयो!':'Session complete!'):(ne?'स्याबास!':'Round complete!');
    $('winText').textContent=last?(ne?'पाँचै चरण पूरा भए।':'You completed all five rounds.'):(ne?'चारै तस्बिर सही छन्।':'All four pictures are correct.');
    $('again').textContent=last?(ne?'फेरि खेल्नुहोस्':'Play Again'):(ne?'अर्को चरण':'Next round');
    $('winHome').textContent=ne?'गृहपृष्ठ':'Home';
  }
  $('language').onchange=()=>setLanguage($('language').value);
  $('startSession').onclick=()=>{$('welcome').hidden=true;$('chooseLanguage').hidden=false;document.querySelector('[data-language="en"]').focus();};
  $('backStart').onclick=()=>{$('chooseLanguage').hidden=true;$('welcome').hidden=false;$('startSession').focus();};
  document.querySelectorAll('[data-language]').forEach(b=>b.onclick=()=>{
    setLanguage(b.dataset.language);
    $('chooseLanguage').hidden=true;$('play').hidden=false;
    roundNumber=1;round();document.querySelector('.picture-card').focus({preventScroll:true});
  });
  $('again').onclick=()=>{
    $('win').close();
    roundNumber=1;
    round();document.querySelector('.picture-card').focus({preventScroll:true});
  };
  $('win').addEventListener('cancel',e=>e.preventDefault());
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      if(active){active=null;suppressClick=true;}
      clearSelection();removeGhost();
    }
  });
  // Only a viewport change cancels a drag. The card area can also resize
  // when feedback wraps, and that should not interrupt a pointer.
  let viewport=[innerWidth,innerHeight];
  window.addEventListener('resize',()=>{
    if(viewport[0]===innerWidth&&viewport[1]===innerHeight)return;
    viewport=[innerWidth,innerHeight];
    if(active){active=null;clearSelection();suppressClick=true;}
    removeGhost();
  });
  new ResizeObserver(layout).observe(document.querySelector('.arena'));
})();
