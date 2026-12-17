// Static program only. All text and original values stay in the document.
export const readingActions=`(()=>{
  const get=id=>document.getElementById(id);
  const all=selector=>Array.from(document.querySelectorAll(selector));
  const nav=document.querySelector('nav');
  const menu=get('chapters');
  const filter=get('priority');
  const situations=get('situation');
  const details=all('main details');
  const steps=all('.check input');
  const announce=get('progress');
  let target;
  function go(el) {
    if(!el)return;
    if(target)target.classList.remove('reading-target');
    target=el;
    if(el.matches('details'))el.open=true;
    el.classList.add('reading-target');
    const focus=el.matches('details')?el.querySelector('summary'):el;
    focus.focus({preventScroll:true});
    el.scrollIntoView({block:'start'});
  }
  function priority(value) {
    if(filter&&filter.value!==value){
      filter.value=value;
      filter.dispatchEvent(new Event('change'));
    }
  }
  if(nav&&menu){
    const narrow=matchMedia('(max-width:800px)');
    const collapse=closed=>{
      nav.classList.toggle('folded',closed);
      menu.setAttribute('aria-expanded',String(!closed));
    };
    collapse(narrow.matches);
    narrow.addEventListener('change',()=>collapse(narrow.matches));
    menu.onclick=()=>collapse(!nav.classList.contains('folded'));
    nav.addEventListener('click',event=>{
      const link=event.target.closest('a');
      if(!link||!narrow.matches)return;
      event.preventDefault();
      event.stopImmediatePropagation();
      collapse(true);
      go(get(link.hash.slice(1)));
    },true);
  }
  if(situations)situations.onchange=()=>{
    const item=get(situations.value);
    if(!item)return;
    priority('');
    go(item);
    situations.value='';
  };
  if(filter){
    const restore=get('restore-filter');
    const place=()=>{
      restore.hidden=!filter.value||filter.getBoundingClientRect().bottom>0;
    };
    filter.addEventListener('change',()=>{
      const item=details.find(el=>!el.hidden);
      if(filter.value){
        const name=filter.selectedOptions[0].textContent;
        restore.querySelector('span').textContent=(filter.value==='other'?name:name+'优先级')+' · '+get('matches').textContent;
        if(item&&item.getBoundingClientRect().top>innerHeight*.8)go(item);
      }
      place();
    });
    restore.querySelector('button').onclick=()=>{
      priority('');
      go(details[0]);
    };
    window.addEventListener('scroll',place,{passive:true});
    window.addEventListener('resize',place);
  }
  all('header a[href^="#"]').forEach(link=>{
    link.onclick=event=>{
      event.preventDefault();
      if(link.hasAttribute('data-priority'))priority(link.dataset.priority);
      if(link.id==='next-step'&&steps.length){
        go(steps.find(input=>!input.checked)||steps[0]);
      }else go(get(link.hash.slice(1)));
    };
  });
  if(steps.length){
    const reset=get('reset');
    const undo=get('undo');
    const next=get('next-step');
    let snapshot=[];
    const remaining=()=>steps.filter(input=>!input.checked);
    function update(){
      const todo=remaining().length;
      const label=todo===0?'查看已勾选步骤':todo===steps.length?'开始核对':'继续核对';
      if(next)next.textContent=label;
      if(announce){
        announce.querySelector('progress').value=steps.length-todo;
        announce.querySelector('output').textContent='已勾选 '+(steps.length-todo)+' / '+steps.length;
        announce.querySelector('button').textContent=todo?'定位未勾选':'回到步骤';
      }
    }
    if(announce){
      announce.querySelector('button').onclick=()=>go(remaining()[0]||steps[0]);
      const place=()=>announce.hidden=get('counter').getBoundingClientRect().bottom>0;
      window.addEventListener('scroll',place,{passive:true});
      window.addEventListener('resize',place);
      place();
    }
    steps.forEach(input=>input.addEventListener('change',()=>{
      undo.hidden=true;
      snapshot=[];
      update();
    }));
    reset.addEventListener('click',()=>{
      snapshot=steps.filter(input=>input.checked);
      undo.hidden=!snapshot.length;
    },true);
    reset.addEventListener('click',update);
    undo.onclick=()=>{
      snapshot.forEach(input=>input.checked=true);
      steps[0].dispatchEvent(new Event('change'));
      reset.focus({preventScroll:true});
    };
    update();
  }
})();`;
