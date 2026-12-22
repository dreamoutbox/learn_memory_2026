(function(){
  const sizeOf = t => ({int:4,char:1,float:4,double:8,ptr:8,frame:0}[t]);
  const STACK0=0x7ffd2000, HEAP0=0x55a1b000;
  const GODBOLT_API_BASE = 'https://godbolt.org/api/compiler';
  const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
  const COMPILE_FILTERS = {
    intel: true,
    demangle: true,
    directives: true,
    commentOnly: true,
    labels: true,
    trim: true,
    libraryCode: false,
    binary: false,
  };
  let stackTop=STACK0, heapTop=HEAP0, uid=0;
  let history=[]; // {type:'add'|'free', item?, id?, line, asm}
  let step=0, selected=null, currentType='int', memUnit='B', location='stack', playTimer=null;
  const asmCache = new Map();
  let activeCompileController = null;
  let lastCompileKey = '';

  const $=s=>document.querySelector(s);
  const vval=$('#vval'), vtarget=$('#vtarget'), vparent=$('#vparent'),
        targetField=$('#targetField'), valField=$('#valField'), parentField=$('#parentField'),
        locStack=$('#locStack'), locHeap=$('#locHeap'), errMsg=$('#errMsg'),
        asmBar=$('#asmBar'), compilerSel=$('#compilerSel'), optSel=$('#optSel'),
        compileBtn=$('#compileBtn'), asmStatus=$('#asmStatus'), codeBox=$('#codeBox');
  const hex=n=>'0x'+n.toString(16);
  const stripAnsi=text=>text.replace(ANSI_ESCAPE_RE, '');

  function currentTab(){
    return document.querySelector('.tabBtn[aria-pressed="true"]').dataset.tab;
  }

  function setAsmStatus(message, isError=false){
    asmStatus.textContent = message;
    asmStatus.classList.toggle('err', isError);
  }

  function makeCompileKey(source, compilerId, optLevel){
    return `${compilerId}|${optLevel}|${source}`;
  }

  function formatCompileResponse(result){
    const stderrLines = (result.stderr || []).map(item => stripAnsi(item.text)).filter(Boolean);
    if(result.code !== 0){
      const output = stderrLines.length ? stderrLines.join('\n') : `Compiler exited with code ${result.code}`;
      return { text: output, isError: true, status: `Compile error (exit ${result.code})` };
    }
    const asmLines = (result.asm || []).map(line => line.text);
    const timeNote = typeof result.execTime === 'number' ? ` in ${result.execTime} ms` : '';
    const warningNote = stderrLines.length ? ` · ${stderrLines.length} stderr line(s)` : '';
    return {
      text: asmLines.join('\n') || '; (empty assembly output)',
      isError: false,
      status: `${compilerSel.selectedOptions[0].text} (${optSel.value})${timeNote}${warningNote}`,
    };
  }

  async function compileWithExplorer(force=false){
    const source = codeBox.dataset.code || '';
    const compilerId = compilerSel.value;
    const optLevel = optSel.value;
    const key = makeCompileKey(source, compilerId, optLevel);

    if(!force && asmCache.has(key)){
      const cached = asmCache.get(key);
      lastCompileKey = key;
      if(currentTab() === 'asm') codeBox.textContent = cached.text;
      setAsmStatus(cached.status, cached.isError);
      return;
    }

    if(activeCompileController) activeCompileController.abort();
    const controller = new AbortController();
    activeCompileController = controller;
    lastCompileKey = key;
    compileBtn.disabled = true;
    setAsmStatus('Compiling via godbolt.org…');

    try{
      const response = await fetch(`${GODBOLT_API_BASE}/${compilerId}/compile`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          source,
          lang: 'c',
          options: {
            userArguments: `${optLevel} -Wall`,
            filters: COMPILE_FILTERS,
          },
          allowStoreCodeDebug: false,
        }),
        signal: controller.signal,
      });
      if(!response.ok){
        throw new Error(`HTTP ${response.status}`);
      }
      const result = await response.json();
      const formatted = formatCompileResponse(result);
      asmCache.set(key, formatted);
      if(currentTab() === 'asm' && lastCompileKey === key){
        codeBox.textContent = formatted.text;
        setAsmStatus(formatted.status, formatted.isError);
      }
    } catch(err){
      if(err.name === 'AbortError') return;
      if(currentTab() === 'asm' && lastCompileKey === key){
        codeBox.textContent = codeBox.dataset.asm || '; (no instructions yet)';
        setAsmStatus(`Compiler Explorer unavailable (${err.message}); showing illustrative pseudo-asm.`, true);
      }
    } finally {
      if(activeCompileController === controller){
        activeCompileController = null;
        compileBtn.disabled = false;
      }
    }
  }

  function renderCodePane(){
    const tab = currentTab();
    asmBar.hidden = tab !== 'asm';
    if(tab === 'code'){
      codeBox.textContent = codeBox.dataset.code || '';
      return;
    }
    const key = makeCompileKey(codeBox.dataset.code || '', compilerSel.value, optSel.value);
    if(asmCache.has(key)){
      const cached = asmCache.get(key);
      lastCompileKey = key;
      codeBox.textContent = cached.text;
      setAsmStatus(cached.status, cached.isError);
      return;
    }
    if(lastCompileKey !== key){
      codeBox.textContent = codeBox.dataset.asm || '; (no instructions yet)';
      compileWithExplorer();
      return;
    }
    codeBox.textContent = codeBox.dataset.asm || '; (no instructions yet)';
  }

  function computeItems(n){
    const its=[];
    for(let i=0;i<n;i++){
      const a=history[i];
      if(a.type==='add') its.push(Object.assign({},a.item,{freed:false,dangling:false}));
      else if(a.type==='free'){ const t=its.find(x=>x.id===a.id); if(t){t.freed=true; its.forEach(p=>{if(p.targetId===a.id)p.dangling=true;});} }
    }
    return its;
  }

  function pushAdd(item,line,asm){ history.push({type:'add',item,line,asm}); step=history.length; render(); }
  function pushFree(id,line,asm){ history.push({type:'free',id,line,asm}); step=history.length; render(); }

  document.querySelectorAll('#typeSeg button').forEach(b=>b.addEventListener('click',()=>{
    currentType=b.dataset.type;
    document.querySelectorAll('#typeSeg button').forEach(x=>x.setAttribute('aria-pressed',x===b));
    updateFieldVisibility();
  }));
  document.querySelectorAll('#unitSeg button').forEach(b=>b.addEventListener('click',()=>{
    memUnit=b.dataset.unit;
    document.querySelectorAll('#unitSeg button').forEach(x=>x.setAttribute('aria-pressed',x===b));
    updateMemTotal();
  }));
  locStack.addEventListener('click',()=>setLoc('stack'));
  locHeap.addEventListener('click',()=>setLoc('heap'));
  function setLoc(l){ location=l; locStack.setAttribute('aria-pressed',l==='stack'); locHeap.setAttribute('aria-pressed',l==='heap'); updateFieldVisibility(); }

  function updateFieldVisibility(){
    const latest=computeItems(history.length);
    const targets=latest.filter(i=>!i.freed && i.type!=='ptr' && i.type!=='frame');
    vtarget.innerHTML=targets.map(i=>`<option value="${i.id}">${i.name} (${i.location}) @ ${hex(i.addr)}</option>`).join('');
    targetField.style.display=(currentType==='ptr' && targets.length)?'block':'none';
    valField.style.display=(currentType==='ptr'||currentType==='frame')?'none':'block';
    const frames=latest.filter(i=>!i.freed && i.type==='frame' && i.location===location);
    vparent.innerHTML='<option value="">— none —</option>'+frames.map(f=>`<option value="${f.id}">${f.name}</option>`).join('');
    parentField.style.display=(currentType!=='frame' && frames.length)?'block':'none';
  }

  function rowHTML(it,live){
    const cls=['block',it.location]; if(it.freed)cls.push('freed'); if(it.dangling)cls.push('dangling'); if(selected===it.id)cls.push('selected');
    const h=Math.min(140,26+it.size*3);
    const valueTxt=it.freed?'—':it.display;
    return `<button type="button" class="${cls.join(' ')}" data-id="${it.id}" style="min-height:${h}px">
      <div class="bi"><div class="name">${it.name} <span class="meta">${it.type}${it.freed?' · freed':''}</span></div><div class="val mono">${valueTxt}</div></div>
      <div class="addrcell"><div class="addr mono">${hex(it.addr)}<br>${it.size}B</div>
      ${(it.location==='heap' && !it.freed && live)?`<span class="freebtn" data-free="${it.id}">free()</span>`:''}</div>
    </button>`;
  }
  function renderGroup(list,live){
    return list.map(it=>{
      if(it.type==='frame'){
        const children=itemsGlobal.filter(c=>c.parentFrame===it.id);
        return `<div class="frameBox ${it.location}"><div class="frameLabel">${it.name} <span class="tag">frame · ${it.location}</span></div>${children.length?children.map(c=>rowHTML(c,live)).join(''):'<div class="empty">empty frame</div>'}</div>`;
      }
      return rowHTML(it,live);
    }).join('');
  }

  let itemsGlobal=[];
  function render(){
    const items=computeItems(step); itemsGlobal=items;
    const live = step===history.length;
    $('#scrubNote').style.display = live?'none':'block';
    const stackTopLvl=items.filter(i=>i.location==='stack' && i.parentFrame==null);
    const heapTopLvl=items.filter(i=>i.location==='heap' && i.parentFrame==null).slice().reverse();
    $('#stackRows').innerHTML=stackTopLvl.length?renderGroup(stackTopLvl,live):'<div class="empty">no stack variables yet</div>';
    $('#heapRows').innerHTML=heapTopLvl.length?renderGroup(heapTopLvl,live):'<div class="empty">no heap allocations yet</div>';
    document.querySelectorAll('.block').forEach(b=>b.addEventListener('click',e=>{
      if(e.target.dataset.free){ freeByUi(parseInt(e.target.dataset.free)); return; }
      const id=parseInt(b.dataset.id); selected=(selected===id)?null:id; render();
    }));

    const danglers=items.filter(i=>i.dangling);
    const warn=$('#danglingWarn');
    if(danglers.length){ warn.textContent=`⚠ ${danglers.map(d=>d.name).join(', ')} now point into freed memory — dereferencing is undefined behavior.`; warn.classList.add('show'); }
    else warn.classList.remove('show');

    $('#textSeg').textContent = items.filter(i=>i.type==='frame').length
      ? items.filter(i=>i.type==='frame').map(f=>f.name+'()').join(', ') : 'no functions declared yet';
    $('#rodataSeg').textContent = items.filter(i=>i.type==='string').length
      ? items.filter(i=>i.type==='string').map(i=>i.display).join('  ') : 'no string literals yet';

    $('#stepLabel').textContent = `${step} / ${history.length}`;
    $('#stepRow').innerHTML = history.map((_,i)=>`<button class="stepBtn" data-step="${i+1}" ${step===i+1?'aria-current="true"':''}>${i+1}</button>`).join('')
      + `<button class="stepBtn" data-step="0" ${step===0?'aria-current="true"':''}>0</button>`;
    // reorder 0 first
    const row=$('#stepRow'); if(row.lastChild && row.firstChild!==row.lastChild) row.insertBefore(row.lastChild,row.firstChild);
    row.querySelectorAll('.stepBtn').forEach(b=>b.addEventListener('click',()=>{ step=parseInt(b.dataset.step); render(); }));
    $('#btnPlay').textContent = playTimer ? '⏸ Pause' : '▶ Play';

    const codeLines = history.slice(0,step).map(a=>a.line);
    codeBox.dataset.code = `#include <stdlib.h>\n#include <string.h>\n\nint main(void) {\n` + codeLines.map(l=>'    '+l).join('\n') + `\n    return 0;\n}`;
    const asmLines = history.slice(0,step).map(a=>a.asm);
    codeBox.dataset.asm = asmLines.join('\n') || '; (no instructions yet)';
    renderCodePane();

    updateFieldVisibility();
    updateMemTotal();
    drawArrows(items);
  }

  function updateMemTotal(){
    const items=computeItems(step);
    const bytes=items.filter(i=>i.type!=='frame' && !i.freed).reduce((s,i)=>s+i.size,0);
    let val,unit;
    if(memUnit==='bit'){val=bytes*8;unit='bit';} else if(memUnit==='B'){val=bytes;unit='B';}
    else if(memUnit==='KB'){val=bytes/1024;unit='KB';} else {val=bytes/1024/1024;unit='MB';}
    const disp=(memUnit==='B'||memUnit==='bit')?Math.round(val):val.toFixed(3);
    $('#memTotal').textContent=`${disp} ${unit}`;
  }

  function freeByUi(id){
    if(step!==history.length) return;
    const latest=computeItems(history.length);
    const it=latest.find(i=>i.id===id); if(!it||it.freed) return;
    pushFree(id, `free(${it.name});`, `call free                       ; free(${it.name})`);
  }

  function drawArrows(items){
    const svg=$('#ptrSvg'), wrap=$('#rectWrap');
    svg.querySelectorAll('path.ptr').forEach(p=>p.remove());
    const wrapRect=wrap.getBoundingClientRect();
    items.filter(i=>i.type==='ptr' && i.targetId!=null).forEach((p,idx)=>{
      const target=items.find(i=>i.id===p.targetId); if(!target||target.freed) return;
      const srcEl=document.querySelector(`.block[data-id="${p.id}"]`), tgtEl=document.querySelector(`.block[data-id="${target.id}"]`);
      if(!srcEl||!tgtEl) return;
      const sR=srcEl.getBoundingClientRect(), tR=tgtEl.getBoundingClientRect();
      const sy=sR.top+sR.height/2-wrapRect.top, ty=tR.top+tR.height/2-wrapRect.top;
      const busX=6+(idx%3)*5, edgeX=24;
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      path.setAttribute('class','ptr'); path.setAttribute('d',`M ${edgeX} ${sy} H ${busX} V ${ty} H ${edgeX-2}`); path.setAttribute('fill','none');
      const active=selected===p.id||selected===target.id;
      path.setAttribute('stroke',active?'var(--accent)':'var(--muted)');
      path.setAttribute('stroke-width',active?'2.4':'1.4');
      path.setAttribute('opacity',selected&&!active?'0.25':'1');
      path.setAttribute('marker-end','url(#arrow)');
      svg.appendChild(path);
    });
  }

  function declare(name,type,rawValue,loc,targetName,parentName){
    const latest=computeItems(history.length);
    let display='',size=0,targetId=null,line='',asm='',parentFrame=null;
    if(parentName){ const f=latest.find(i=>i.name===parentName && i.type==='frame'); if(f) parentFrame=f.id; }
    const id=uid++;
    if(type==='frame'){
      display=null; size=0; line=`// -- function ${name}() declared (${loc} frame) --`; asm=`; -- frame ${name} (${loc}) --`;
    } else if(type==='ptr'){
      const t=latest.find(i=>i.name===targetName);
      if(!t){ throw new Error('no target'); }
      targetId=t.id; display=hex(t.addr); size=sizeOf('ptr');
      // Heap vars and string literals are already pointer/array expressions in C.
      const ptrType = t.type === 'string' ? 'char' : t.type;
      const rhs = (t.location === 'heap' || t.type === 'string') ? t.name : `&${t.name}`;
      line=`${ptrType} *${name} = ${rhs};`;
      asm=`lea rax, [${hex(t.addr)}]               ; ${name} = ${rhs}`;
    } else if(type==='string'){
      const raw=rawValue||'hi'; display=`"${raw}"`; size=raw.length+1;
      line= loc==='heap' ? `char *${name} = strdup("${raw}");` : `char ${name}[] = "${raw}";`;
      asm=`; "${raw}" -> .rodata\nlea rax, [rodata_str]           ; ${name}`;
    } else {
      const raw=(rawValue||'').trim();
      display= raw===''? (type==='char'?"'\\0'":'0') : raw; size=sizeOf(type);
      if(loc==='stack'){ line=`${type} ${name} = ${display};`; asm=`mov dword [rbp-0x${(uid*4).toString(16)}], ${display}   ; ${name}`; }
      else { line=`${type} *${name} = malloc(sizeof(${type})); *${name} = ${display};`; asm=`call malloc                     ; ${name} (heap, ${size}B)`; }
    }
    const addr = type==='frame' ? (loc==='stack'?stackTop:heapTop)
      : (loc==='stack' ? (stackTop-=size, stackTop) : (()=>{const a=heapTop; heapTop+=size; return a;})());
    pushAdd({id,name,type,display,addr,size,location:loc,targetId,parentFrame}, line, asm);
  }

  $('#addBtn').addEventListener('click',()=>{
    errMsg.textContent='';
    const name=$('#vname').value.trim(), type=currentType;
    if(!name){ errMsg.textContent='Give the variable a name.'; return; }
    if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)){ errMsg.textContent='Not a valid C identifier.'; return; }
    const latest=computeItems(history.length);
    if(latest.some(i=>i.name===name && !i.freed)){ errMsg.textContent='That name is already in use.'; return; }
    let targetName=null;
    if(type==='ptr'){
      const opts=latest.filter(i=>!i.freed && i.type!=='ptr' && i.type!=='frame');
      if(!opts.length){ errMsg.textContent='Declare a non-pointer variable first to point to.'; return; }
      const t=opts.find(i=>i.id===parseInt(vtarget.value)); targetName = t ? t.name : opts[0].name;
    }
    const parentName = vparent.value ? (latest.find(i=>i.id===parseInt(vparent.value))||{}).name : null;
    declare(name,type,vval.value,location,targetName,parentName);
    $('#vname').value=''; vval.value='';
  });

  $('#resetBtn').addEventListener('click',()=>{
    history=[]; step=0; stackTop=STACK0; heapTop=HEAP0; uid=0; selected=null; clearInterval(playTimer); playTimer=null; render();
  });

  $('#btnPrev').addEventListener('click',()=>{ step=Math.max(0,step-1); render(); });
  $('#btnNext').addEventListener('click',()=>{ step=Math.min(history.length,step+1); render(); });
  $('#btnReset').addEventListener('click',()=>{ step=0; render(); });
  $('#btnPlay').addEventListener('click',()=>{
    if(playTimer){ clearInterval(playTimer); playTimer=null; render(); return; }
    if(step>=history.length) step=0;
    playTimer=setInterval(()=>{ step++; if(step>=history.length){ step=history.length; clearInterval(playTimer); playTimer=null; } render(); },900);
    render();
  });

  document.querySelectorAll('.tabBtn').forEach(b=>b.addEventListener('click',()=>{
    document.querySelectorAll('.tabBtn').forEach(x=>x.setAttribute('aria-pressed',x===b));
    renderCodePane();
  }));
  compilerSel.addEventListener('change', ()=>{ if(currentTab()==='asm') renderCodePane(); });
  optSel.addEventListener('change', ()=>{ if(currentTab()==='asm') renderCodePane(); });
  compileBtn.addEventListener('click', ()=>compileWithExplorer(true));

  $('#loadExampleBtn').addEventListener('click',()=>{
    const key=$('#exampleSel').value; if(!key) return;
    history=[]; step=0; stackTop=STACK0; heapTop=HEAP0; uid=0; selected=null; clearInterval(playTimer); playTimer=null;
    if(key==='dangling'){
      declare('hx','int','99','heap');
      declare('p','ptr',null,'stack','hx');
      const latest=computeItems(history.length); const hx=latest.find(i=>i.name==='hx');
      pushFree(hx.id, 'free(hx);', 'call free                       ; free(hx)');
    } else if(key==='rodata'){
      declare('msg','string','hello world','stack');
      declare('hmsg','string','on the heap','heap');
    }
  });

  window.addEventListener('resize',()=>drawArrows(computeItems(step)));
  render();
})();
