export function textOffset(block, node, offset) {
  const range = document.createRange();
  range.selectNodeContents(block);
  range.setEnd(node,offset);
  return range.toString().length;
}

export function createMarks({app,enc,context,notify,jump}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'mark-editor';
  document.body.append(dialog);
  const action = document.createElement('button');
  action.className = 'button primary mark-selection';
  action.textContent = '高亮与标注';
  action.hidden = true;
  document.body.append(action);
  let items = [], key, selected;
  function load(id) {
    action.hidden = true;
    selected = null;
    key = 'bookhere.marks.' + id;
    try { items = JSON.parse(localStorage.getItem(key) || '[]'); }
    catch { items = []; }
  }
  function save(list) {
    try { localStorage.setItem(key,JSON.stringify(list)); }
    catch { notify('保存失败，请检查设备存储空间。'); return false; }
    items = list;
    paint();
    return true;
  }
  function format(block,i) {
    const text = block.text || '';
    const spans = (block.spans || []).map((s,index)=>({...s,index}));
    for (const m of items) {
      if (m.chapter !== context().index || !m.end || i<m.block || i>m.end.block) continue;
      spans.push({start:i===m.block ? m.offset : 0,end:i===m.end.block ? m.end.offset : text.length,mark:m});
    }
    if (!spans.length) return enc(text);
    const cuts = [...new Set([0,text.length,...spans.flatMap(s=>[s.start,s.end])])].sort((a,b)=>a-b);
    let html = '';
    for (let j=1;j<cuts.length;j++) {
      const start=cuts[j-1], end=cuts[j];
      let part=enc(text.slice(start,end));
      if (!part) continue;
      const active=spans.filter(s=>s.start<=start && s.end>=end);
      const note=active.find(s=>s.kind==='note');
      const mark=active.findLast(s=>s.mark)?.mark;
      if (active.some(s=>s.kind==='bold')) part='<strong>'+part+'</strong>';
      if (active.some(s=>s.kind==='italic')) part='<em>'+part+'</em>';
      if (note) part=`<button class="book-note" data-note="${note.index}" title="查看注释">${part}</button>`;
      else if (active.some(s=>s.kind==='sup')) part='<sup>'+part+'</sup>';
      else if (active.some(s=>s.kind==='sub')) part='<sub>'+part+'</sub>';
      if (mark) part=`<mark data-edit-mark="${enc(mark.id)}" data-color="${enc(mark.color)}">${part}</mark>`;
      html+=part;
    }
    return html;
  }
  function paint() {
    const {chapter}=context();
    app.querySelectorAll('.page-strip [data-block]:not(img)').forEach(el=>{
      const i=Number(el.dataset.block);
      if (chapter.blocks[i]) el.innerHTML=format(chapter.blocks[i],i);
    });
    const list=app.querySelector('.mark-list');
    if (list) list.innerHTML=entries();
  }
  function entries() {
    return items.slice().reverse().map(m=>`<div class="mark-row">
      <button data-jump-mark="${enc(m.id)}"><small>${m.end?'标注':'书签'}</small>
      <span class="mark-value">${enc(context().book.chapters[m.chapter]?.title)} · ${enc(m.quote.slice(0,72))}</span>
      <b class="mark-value">${enc(m.note)}</b></button>
      <button class="button" data-edit-mark="${enc(m.id)}">编辑</button></div>`).join('') || '<p class="help">选中正文即可高亮或写下想法。</p>';
  }
  function panel() {
    return `<button class="button primary" data-add-mark>添加当前位置书签</button><div class="mark-list">${entries()}</div>`;
  }
  function edit(item) {
    const existing=items.includes(item);
    dialog.innerHTML=`<form><h2>${item.end?'高亮与标注':'书签'}</h2>
      <blockquote class="mark-value">${enc(item.quote)}</blockquote>
      ${item.end ? '<div class="mark-colors">'+['gold','green','blue','pink'].map((color,i)=>
        `<label data-color="${color}"><input type="radio" name="color" value="${color}" ${color===item.color?'checked':''}>${['金黄','青绿','天蓝','粉红'][i]}</label>`).join('')+'</div>' : ''}
      <label class="field">我的笔记<textarea name="note" rows="4" maxlength="4000" placeholder="可留空">${enc(item.note)}</textarea></label>
      <div class="actions">${existing?'<button type="button" class="button danger" data-remove>删除</button>':''}
      <button class="button" type="button" data-cancel>取消</button><button class="button primary">保存</button></div></form>`;
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    const remove=dialog.querySelector('[data-remove]');
    if (remove) remove.onclick=()=>{if(save(items.filter(m=>m!==item))) dialog.close();};
    dialog.querySelector('form').onsubmit=e=>{
      e.preventDefault();
      const data=new FormData(e.target);
      const next={...item,note:data.get('note').trim(),color:data.get('color')};
      if (save(existing?items.map(m=>m===item?next:m):[...items,next])) dialog.close();
    };
    dialog.showModal();
  }
  app.addEventListener('click',async e=>{
    const target=e.target.closest('[data-note],[data-edit-mark],[data-jump-mark],[data-add-mark]');
    if (!target || (target.closest('.page-strip') && !window.getSelection().isCollapsed)) return;
    const {chapter,index,location}=context();
    const d=target.dataset;
    if (d.note!==undefined) {
      const span=chapter.blocks[target.closest('[data-block]').dataset.block].spans[d.note];
      dialog.innerHTML=`<h2>书内注释</h2><p class="mark-value">${enc(span.note)}</p><button class="button">关闭</button>`;
      dialog.querySelector('button').onclick=()=>dialog.close();
      dialog.showModal();
    } else if (d.editMark) edit(items.find(m=>m.id===d.editMark));
    else if (d.jumpMark) {
      try { await jump(items.find(m=>m.id===d.jumpMark)); } catch(error) {notify(error.message);}
    } else {
      const {block,offset}=location();
      const found=items.find(m=>!m.end && m.chapter===index && m.block===block && m.offset===offset);
      edit(found || {id:crypto.randomUUID(),chapter:index,block,offset,note:'',quote:chapter.blocks[block]?.text?.slice(offset,offset+90)||chapter.title});
    }
  });
  document.addEventListener('selectionchange',()=>{
    const sel=window.getSelection();
    action.hidden=true;
    if (!sel.rangeCount || sel.isCollapsed || dialog.open) return;
    const r=sel.getRangeAt(0);
    const point=(n,o)=>{
      const el=(n.nodeType===3?n.parentElement:n)?.closest?.('.page-strip [data-block]');
      return el && {block:Number(el.dataset.block),offset:textOffset(el,n,o)};
    };
    const start=point(r.startContainer,r.startOffset),end=point(r.endContainer,r.endOffset);
    if (!start || !end || !sel.toString().trim()) return;
    selected={...start,end,id:crypto.randomUUID(),chapter:context().index,quote:sel.toString().slice(0,500),note:'',color:'gold'};
    const box=r.getBoundingClientRect();
    action.style.left=Math.max(6,Math.min(innerWidth-128,box.left))+'px';
    action.style.top=Math.max(6,Math.min(innerHeight-50,box.top>100?box.top-48:box.bottom+6))+'px';
    action.hidden=false;
  });
  action.onpointerdown=e=>e.preventDefault();
  action.onclick=()=>{
    action.hidden=true;
    window.getSelection().removeAllRanges();
    edit(selected);
  };
  return {load,format,panel};
}

