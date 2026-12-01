const $ = id => document.getElementById(id);
const state = { threads: [], history: [], historyCursor: null, projects: [], groups: new Map(), expanded: new Set(JSON.parse(localStorage.getItem('codex-projects-expanded') || '[]')), projectId: localStorage.getItem('codex-selected-project') || '', search: '', selected: localStorage.getItem('codex-mobile-thread'), current: null, items: new Map(), itemTurns: new Map(), pending: new Map(), uploads: [], models: [], rt: new Map(), readVersion: 0, uploadCount: 0, sending: false, syncing: false };
state.settings={};state.sharedBackend={};state.hydrating=false;state.queuedEvents=[];
let events, toastTimer, renderFrame;
function toast(text) { $('toast').textContent = text; $('toast').classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 6000); }
async function api(route, { method = 'GET', data, headers = {}, raw } = {}) {
  return CodexRequest.json(route, { method, data, headers, raw });
}
function setConnection(online, text) { $('connection').textContent = text || (online ? '本机已连接' : '正在重连'); $('dot').classList.toggle('online', online); }
function toggleMenu(open) { $('sidebar').classList.toggle('open', open); $('scrim').classList.toggle('hidden', !open); }
function shownLogin(error = '') { events?.close(); $('app').classList.add('hidden'); $('login').classList.remove('hidden'); $('login-error').textContent = error; }
async function login(token) { await api('/api/login', { method: 'POST', data: { token } }); $('token').value = ''; await boot(); }
function upsertThread(thread) { state.threads = [thread, ...state.threads.filter(t => t.id !== thread.id)]; renderThreads(); }
function folderIcon(){const span=document.createElement('span');span.className='folder-icon';span.textContent='';span.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';return span;}
function threadRow(thread){
  const button=document.createElement('button');button.className='thread-row';button.classList.toggle('selected',thread.id===state.selected);button.title=thread.name||thread.preview||'新聊天';
  const title=document.createElement('strong');title.textContent=thread.name||thread.preview?.slice(0,70)||'新聊天';button.append(title);
  const rt=state.rt.get(thread.id);if(rt?.turnId){const busy=document.createElement('span');busy.className='thread-working';busy.setAttribute('aria-label','正在工作');button.append(busy);}
  button.onclick=()=>selectThread(thread.id).catch(e=>toast(e.message));return button;
}
function renderThreads(){
  const list=$('thread-list'),scroll=list.scrollTop;list.replaceChildren();
  if(state.search){const heading=document.createElement('div');heading.className='section-heading';heading.textContent='搜索结果';list.append(heading);for(const t of state.history)list.append(threadRow(t));}
  else{
    const heading=document.createElement('div');heading.className='section-heading';heading.textContent='项目';list.append(heading);
    for(const project of state.projects){
      const group=document.createElement('section');group.className='project-group';group.dataset.projectId=project.id;
      const header=document.createElement('div');header.className='project-header';header.classList.toggle('active-project',project.id===state.projectId);
      const select=document.createElement('button');select.className='project-button';select.setAttribute('aria-expanded',String(state.expanded.has(project.id)));select.setAttribute('aria-label','项目 '+project.name);select.append(folderIcon());const name=document.createElement('span');name.textContent=project.name;select.append(name);
      const caret=document.createElement('span');caret.className='project-caret';caret.textContent=state.expanded.has(project.id)?'⌄':'›';select.append(caret);
      select.onclick=()=>{state.projectId=project.id;localStorage.setItem('codex-selected-project',project.id);if(state.expanded.has(project.id))state.expanded.delete(project.id);else state.expanded.add(project.id);localStorage.setItem('codex-projects-expanded',JSON.stringify([...state.expanded]));renderThreads();if(state.expanded.has(project.id))loadProject(project.id).catch(e=>toast(e.message));};
      const add=document.createElement('button');add.className='project-add';add.textContent='＋';add.setAttribute('aria-label','在 '+project.name+' 新建聊天');add.onclick=()=>openNew(project.id);header.append(select,add);group.append(header);
      if(state.expanded.has(project.id)){
        const body=document.createElement('div');body.className='project-threads';const loaded=state.groups.get(project.id);
        const local=state.threads.filter(t=>t.projectId===project.id);const merged=new Map((loaded?.data||[]).map(t=>[t.id,t]));for(const t of local)merged.set(t.id,t);const visible=[...merged.values()].sort((a,b)=>b.updatedAt-a.updatedAt);
        if(!loaded&&!visible.length){const note=document.createElement('span');note.className='group-empty';note.textContent='正在读取聊天…';body.append(note);}
        else{for(const t of visible)body.append(threadRow(t));if(!visible.length){const note=document.createElement('span');note.className='group-empty';note.textContent='暂无聊天';body.append(note);}if(loaded?.nextCursor){const more=document.createElement('button');more.className='show-more';more.textContent='展开显示';more.onclick=()=>loadProject(project.id,true).catch(e=>toast(e.message));body.append(more);}}
        group.append(body);
      }list.append(group);
    }
    const other=document.createElement('div');other.className='section-heading';other.textContent='聊天';list.append(other);
    const recent=new Map(state.history.filter(t=>!t.uiProjectId).map(t=>[t.id,t]));for(const t of state.threads.filter(t=>!t.projectId))recent.set(t.id,t);
    for(const t of [...recent.values()].sort((a,b)=>b.updatedAt-a.updatedAt))list.append(threadRow(t));
  }
  $('more-history').classList.toggle('hidden',!state.historyCursor);list.scrollTop=scroll;
}
async function loadProject(id,more=false){
  if(!more&&state.groups.get(id)?.loading)return;
  const previous=state.groups.get(id);const cursor=more?previous?.nextCursor:null;
  if(previous)previous.loading=true;
  try{const result=await api('/api/projects/'+id+'/threads'+(cursor?'?cursor='+encodeURIComponent(cursor):''));state.groups.set(id,{...result,data:more?[...(previous?.data||[]),...result.data]:result.data});renderThreads();}
  finally{const group=state.groups.get(id);if(group)group.loading=false;}
}
async function loadHistory(more = false) {
  const params=new URLSearchParams();if(more&&state.historyCursor)params.set('cursor',state.historyCursor);if(state.search)params.set('q',state.search);
  const result = await api('/api/history' + (params.size?'?'+params.toString():''));
  state.history = more ? [...state.history, ...result.data] : result.data; state.historyCursor = result.nextCursor; renderThreads();
}
function richText(container, text = '', plain = false) {
  const body=document.createElement('div');
  if(plain){body.className='message-text';body.textContent=text;}
  else{body.className='markdown-body';body.innerHTML=CodexMarkdown.render(text);}
  container.append(body);
}
async function copyAnswer(text, successMessage='已复制回答'){
  if(window.isSecureContext&&navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);toast(successMessage);return;}catch{}}
  const field=document.createElement('textarea');field.className='clipboard-helper';field.value=text;field.setAttribute('readonly','');document.body.append(field);field.select();field.setSelectionRange(0,text.length);
  let copied=false;try{copied=document.execCommand('copy');}finally{field.remove();}
  toast(copied?successMessage:'浏览器未允许自动复制，请长按内容选择复制');
}
async function forkThread(turnId){
  const id=state.selected;if(!id)return;
  const result=await api('/api/threads/'+id+'/fork',{method:'POST',data:turnId?{turnId}:{}});
  upsertThread(result.thread);state.projectId=result.thread.projectId||'';
  if(state.projectId){state.expanded.add(state.projectId);await loadProject(state.projectId);}
  await selectThread(result.thread.id);toast(turnId?'已从这条回答创建分支':'已创建聊天分支');
}
function addImages(parent, content) {
  const images = document.createElement('div'); images.className = 'message-images';
  for (const input of content || []) {
    let src;
    if (input.type === 'localImage') { const match = input.path?.match(/(?:^|[\\/])([a-f0-9]{32})\.(?:jpg|png|webp|gif)$/); if(match) src='/api/images/'+match[1]; }
    if (input.type === 'image' && input.url?.startsWith('data:image/')) src = input.url;
    if (input.type === 'mobileImage' && /^\/api\/(?:history-)?images\//.test(input.url || '')) src = input.url;
    if (src) { const a = document.createElement('a');a.href=src;a.target='_blank';a.rel='noopener';const img=document.createElement('img');img.src=src;img.alt='上传的图片';img.loading='lazy';a.append(img);images.append(a); }
    else if (input.type === 'image' || input.type === 'localImage') { const note=document.createElement('span');note.className='small muted';note.textContent='[本机历史图片]';images.append(note); }
  }
  if(images.childNodes.length) parent.append(images);
}
function renderItem(item) {
  if (['userMessage','agentMessage','plan'].includes(item.type)) {
    const article = document.createElement('article'); article.className = 'message' + (item.type === 'userMessage' ? ' user' : '');article.dataset.itemId=item.id;
    const label=document.createElement('div');label.className='message-label';label.textContent=item.type==='plan'?'计划':'Codex';article.append(label);
    if(item.type==='userMessage') { richText(article,(item.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'),true);addImages(article,item.content); }
    else richText(article,item.text);
    if(item.type==='agentMessage'&&item.text){
      const actions=document.createElement('div');actions.className='answer-actions';
      const copy=document.createElement('button');copy.type='button';copy.setAttribute('aria-label','复制回答');copy.title='复制回答';copy.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4"/></svg>';copy.onclick=()=>copyAnswer(item.text);actions.append(copy);
      const turnId=state.itemTurns.get(item.id);if(turnId){const fork=document.createElement('button');fork.type='button';fork.textContent='Fork';fork.title='从这条回答创建分支';fork.setAttribute('aria-label','从这条回答 Fork');fork.onclick=()=>forkThread(turnId).catch(e=>toast(e.message));actions.append(fork);}
      article.append(actions);
    }
    return article;
  }
  if (item.type === 'reasoning') return null;
  const detail=document.createElement('details');detail.className='tool-item';detail.dataset.itemId=item.id;
  const title=document.createElement('summary');
  const titleMap={commandExecution:'执行命令',fileChange:'文件修改',mcpToolCall:'调用工具',webSearch:'网页搜索',imageView:'查看图片',dynamicToolCall:'工具调用',contextCompaction:'整理上下文'};
  let summary=titleMap[item.type]||item.type;
  if(item.command) summary+=' · '+item.command.slice(0,140);
  else if(item.tool) summary+=' · '+item.tool;
  else if(item.query) summary+=' · '+item.query;
  if(item.status) summary+=' · '+({completed:'完成',inProgress:'进行中',failed:'失败',declined:'已拒绝'}[item.status]||item.status);
  title.textContent=summary;detail.append(title);
  const output=item.aggregatedOutput || (item.changes?item.changes.map(c=>c.path+'\n'+(c.diff||'')).join('\n'):item.error?JSON.stringify(item.error):'');
  if(output){const pre=document.createElement('pre');pre.textContent=output;detail.append(pre);}
  return detail;
}
function renderMessages(forceBottom=false) {
  const box=$('messages'), nearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<140;
  const scroll=box.scrollTop, expanded=new Set([...box.querySelectorAll('details[open]')].map(x=>x.dataset.itemId));
  box.replaceChildren();
  if(state.current?.nextCursor) { const b=document.createElement('button');b.className='subtle older';b.textContent='加载更早的消息';b.onclick=loadOlder;box.append(b); }
  if(!state.items.size) { const empty=document.createElement('div');empty.className='welcome';const h=document.createElement('h1');h.textContent='开始一起工作';const p=document.createElement('p');p.textContent=state.current?'输入消息，或点 ＋ 添加图片。':'选择一个项目，开始新聊天。';empty.append(h,p);if(!state.current){const b=document.createElement('button');b.className='primary';b.textContent='新建聊天';b.onclick=()=>openNew();empty.append(b);}box.append(empty); }
  for(const item of state.items.values()){const el=renderItem(item);if(el){if(expanded.has(item.id))el.open=true;box.append(el);}}
  if(forceBottom||nearBottom) box.scrollTop=box.scrollHeight;else box.scrollTop=scroll;
}
function queueRender(){if(renderFrame)return;renderFrame=requestAnimationFrame(()=>{renderFrame=null;renderMessages();});}
$('messages').addEventListener('click',event=>{
  const button=event.target.closest('.copy-code');
  if(!button)return;
  const code=button.closest('.code-block')?.querySelector('pre code');
  if(code)copyAnswer(code.textContent,'已复制代码');
});
function statusControls(){
  const rt=state.rt.get(state.selected), busy=Boolean(rt?.turnId), waiting=[...state.pending.values()].some(p=>p.params?.threadId===state.selected);
  const blocked=state.current?.canContinue===false;
  $('run-status').textContent=waiting?'等待确认':busy?'正在工作':blocked?'待接入':'就绪';$('run-status').classList.toggle('running',busy||waiting);
  $('stop').classList.toggle('hidden',!busy);$('send').disabled=busy||state.sending||state.uploadCount>0||blocked;
  $('pick-image').disabled=busy||blocked;$('prompt').disabled=blocked;
  $('history-banner').classList.toggle('hidden',!blocked);
  $('fork-current').disabled=!state.current;
  $('prompt').placeholder=blocked?'等待原生桌面接入共用服务':'向 Codex 一起工作';
  $('current-model').disabled=!state.current||blocked;$('current-effort').disabled=!state.current||blocked;
}
function renderModelSettings(settings){
  const value=settings||state.settings[state.selected]||{model:state.current?.model||state.model};
  const modelControl=$('current-model');modelControl.replaceChildren();
  const choices=[...state.models];if(value.model&&!choices.some(m=>m.id===value.model))choices.push({id:value.model,name:value.model});
  for(const m of choices){const option=document.createElement('option');option.value=m.id;option.textContent=m.name;option.selected=m.id===value.model;modelControl.append(option);}
  renderEfforts(value.model,value.effort);
}
function renderEfforts(modelId,effort){
  const model=state.models.find(m=>m.id===modelId),control=$('current-effort');control.replaceChildren();
  const labels={none:'无',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最大',ultra:'Ultra'};
  for(const supported of model?.supportedReasoningEfforts||[]){const id=supported.reasoningEffort||supported.effort||supported;const option=document.createElement('option');option.value=id;option.textContent=labels[id]||id;option.selected=id===(effort||model.defaultReasoningEffort);control.append(option);}
}
async function updateModelSettings(modelChanged=false){
  if(!state.selected)return;const model=$('current-model').value;
  if(modelChanged)renderEfforts(model,null);
  const effort=$('current-effort').value;
  try{const result=await api('/api/threads/'+state.selected+'/settings',{method:'POST',data:{model,...(effort?{effort}:{})}});if(result.settings)state.settings[state.selected]=result.settings;renderModelSettings();toast(state.rt.get(state.selected)?.turnId?'选择已同步，下一轮使用':'模型选择已同步');}
  catch(e){renderModelSettings();toast(e.message);}
}
function afterCursor(id,cursor){if(!id||!cursor)return true;const a=id.split(':'),b=cursor.split(':');return a[0]!==b[0]||Number(a[1])>Number(b[1]);}
async function selectThread(id,{keepScroll=false}={}){
  if(state.uploads.length && state.selected!==id) { toast('图片仍保留在输入框，发送前请确认当前对话'); }
  const version=++state.readVersion;state.selected=id;state.hydrating=true;state.queuedEvents=[];localStorage.setItem('codex-mobile-thread',id);toggleMenu(false);renderThreads();
  let result;try{try{result=await api('/api/threads/'+id+'/attach',{method:'POST',data:{}});}catch(e){if(e.status!==409)throw e;result=await api('/api/threads/'+id);}}catch(e){if(version===state.readVersion){state.hydrating=false;for(const queued of state.queuedEvents)onRpc(queued.message,queued.eventId);state.queuedEvents=[];}throw e;}if(version!==state.readVersion)return;
  state.current={...result.thread,owned:result.owned,canContinue:result.canContinue,live:result.canContinue,nextCursor:result.nextCursor};if(!keepScroll){state.items=new Map();state.itemTurns=new Map();}
  state.sharedBackend=result.sharedBackend||state.sharedBackend;state.settings[id]=result.settings;
  state.projectId=result.thread.uiProjectId||'';if(state.projectId){state.expanded.add(state.projectId);localStorage.setItem('codex-selected-project',state.projectId);}
  for(const turn of result.thread.turns||[])for(const item of turn.items||[]){state.items.set(item.id,item);state.itemTurns.set(item.id,turn.id);}
  if(result.runtime){state.rt.set(id,result.runtime);for(const item of result.runtime.items||[])state.items.set(item.id,item);}
  $('thread-title').textContent=result.thread.name||result.thread.preview?.slice(0,55)||'新聊天';$('thread-detail').textContent=state.projects.find(p=>p.id===state.projectId)?.name||'本机';
  renderModelSettings(result.settings);
  $('sync-note').textContent='本机记录已同步 · '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});renderThreads();
  state.hydrating=false;const queued=state.queuedEvents;state.queuedEvents=[];for(const event of queued)if(afterCursor(event.eventId,result.eventCursor))onRpc(event.message,event.eventId);
  renderMessages(!keepScroll);renderRequests();statusControls();
}
async function loadOlder(){
  const id=state.selected,cursor=state.current.nextCursor;const result=await api('/api/threads/'+id+'?cursor='+encodeURIComponent(cursor)).catch(e=>{toast(e.message);return null;});if(!result||id!==state.selected)return;
  const older=new Map();for(const turn of result.thread.turns||[])for(const item of turn.items||[]){older.set(item.id,item);state.itemTurns.set(item.id,turn.id);}for(const [key,item]of state.items)older.set(key,item);state.items=older;state.current.nextCursor=result.nextCursor;renderMessages();
}
function projectRoots(){const project=state.projects.find(p=>p.id===$('project').value);$('cwd').replaceChildren();for(const root of project?.roots||[{path:state.defaultCwd}]){const opt=document.createElement('option');opt.value=root.path;opt.textContent=root.path;$('cwd').append(opt);}}
const newChatFlow=CodexNewChat.flow({
  create:async data=>(await api('/api/threads',{method:'POST',data})).thread,
  register:thread=>{upsertThread(thread);if(thread.projectId)state.expanded.add(thread.projectId);},
  select:selectThread
});
function openNew(projectId){ newChatFlow.reset();$('new-error').textContent='';$('project').replaceChildren();const none=document.createElement('option');none.value='';none.textContent='不加入项目';$('project').append(none);for(const project of state.projects){const opt=document.createElement('option');opt.value=project.id;opt.textContent=project.name;$('project').append(opt);}$('project').value=typeof projectId==='string'?projectId:state.projectId;projectRoots();$('model').replaceChildren();for(const model of state.models){const opt=document.createElement('option');opt.value=model.id;opt.textContent=model.name;opt.selected=model.id===state.model;$('model').append(opt);}toggleMenu(false);if(!$('new-dialog').open)$('new-dialog').showModal(); }
async function createThread(){const projectId=$('project').options.length?$('project').value:state.projectId;const project=state.projects.find(p=>p.id===projectId);const thread=await newChatFlow.run({projectId:projectId||null,cwd:$('cwd').value||project?.roots[0]?.path||state.defaultCwd,model:$('model').value||state.model});if(thread.projectId)loadProject(thread.projectId).catch(e=>toast(e.message));return thread;}
function renderAttachments(){const box=$('attachments');box.replaceChildren();for(const upload of state.uploads){const el=document.createElement('div');el.className='attachment'+(upload.loading?' loading':'');const img=document.createElement('img');img.src=upload.preview||upload.url;img.alt=upload.name;el.append(img);if(!upload.loading){const b=document.createElement('button');b.textContent='×';b.type='button';b.setAttribute('aria-label','移除 '+upload.name);b.onclick=()=>{state.uploads=state.uploads.filter(x=>x!==upload);if(upload.preview)URL.revokeObjectURL(upload.preview);renderAttachments();};el.append(b);}box.append(el);}$('upload-state').textContent=state.uploadCount?'上传中…':state.uploads.length?`${state.uploads.length} 张图片`:'';statusControls();}
async function normalizeImage(file){
  const source=URL.createObjectURL(file);try{const image=new Image();image.src=source;await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('无法读取这张图片，请从相册导出为 JPEG 后重试'));});
    const ratio=Math.min(1,3000/Math.max(image.naturalWidth,image.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const mime=file.type==='image/png'?'image/png':'image/jpeg';const blob=await new Promise(resolve=>canvas.toBlob(resolve,mime,.9));if(!blob)throw new Error('图片转换失败');if(blob.size>12*1024*1024)throw new Error('图片过大，请先压缩');return{blob,name:file.name.replace(/\.[^.]*$/,'')+(mime==='image/png'?'.png':'.jpg')};
  }finally{URL.revokeObjectURL(source);}
}
async function addFiles(files){
  for(const file of Array.from(files)){
    if(state.uploads.length>=6){toast('每次最多发送 6 张图片');break;}
    const holder={name:file.name,preview:URL.createObjectURL(file),loading:true};state.uploads.push(holder);state.uploadCount++;renderAttachments();
    try{const normalized=await normalizeImage(file);const result=await api('/api/uploads',{method:'POST',raw:normalized.blob,headers:{'Content-Type':normalized.blob.type,'X-File-Name':encodeURIComponent(normalized.name)}});Object.assign(holder,result,{loading:false});}
    catch(e){state.uploads=state.uploads.filter(x=>x!==holder);URL.revokeObjectURL(holder.preview);toast(e.message);}finally{state.uploadCount--;renderAttachments();}
  }
}
async function sendMessage(event){
  event.preventDefault();const text=$('prompt').value.trim(),images=state.uploads.map(x=>x.id);if((!text&&!images.length)||state.sending||state.uploadCount)return;
  state.sending=true;statusControls();const originalUploads=[...state.uploads];
  try{
    if(!state.current)await createThread();
    const requestId=typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    const result=await api('/api/threads/'+state.selected+'/turns',{method:'POST',data:{text,images,requestId}});
    upsertThread(result.thread);$('thread-title').textContent=result.thread.name;$('prompt').value='';resizePrompt();state.uploads=[];for(const upload of originalUploads)if(upload.preview)URL.revokeObjectURL(upload.preview);renderAttachments();
    // Recover complete items even if the HTTP response arrived after a very fast turn.
    await selectThread(state.selected);if(state.projectId)await loadProject(state.projectId);
  }catch(e){toast(e.message);}finally{state.sending=false;statusControls();}
}
function renderRequests(){
  const box=$('requests');box.replaceChildren();
  for(const [id,request]of state.pending){
    const p=request.params||{},form=document.createElement('form');form.className='request';const h=document.createElement('h3');h.textContent=p.threadId!==state.selected?'其他对话需要你处理':'Codex 需要你确认';form.append(h);
    if(p.threadId!==state.selected){const b=document.createElement('button');b.type='button';b.textContent='打开对应对话';b.onclick=()=>selectThread(p.threadId).catch(e=>toast(e.message));form.append(b);box.append(form);continue;}
    const answers={};
    if(request.method==='item/tool/requestUserInput'){
      for(const q of p.questions||[]){const field=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=q.question;field.append(legend);
        const custom=document.createElement('input');custom.placeholder='也可以直接输入回答';custom.type=q.isSecret?'password':'text';custom.setAttribute('aria-label',q.question);answers[q.id]={custom};
        for(const [index,opt]of(q.options||[]).entries()){const label=document.createElement('label');label.className='choice';const radio=document.createElement('input');radio.type='radio';radio.name=q.id;radio.value=opt.label;radio.checked=false;const text=document.createElement('span');text.textContent=opt.label;if(opt.description){const small=document.createElement('small');small.textContent=opt.description;text.append(small);}label.append(radio,text);field.append(label);}field.append(custom);form.append(field);}
    }else{const description=document.createElement('div');description.textContent=p.reason||p.message||request.method;form.append(description);const pre=document.createElement('pre');pre.textContent=p.command?`工作目录：${p.cwd||''}\n\n${p.command}`:JSON.stringify(p.permissions||p.requestedSchema||p,null,2);form.append(pre);if(p.additionalPermissions){const extra=document.createElement('pre');extra.textContent=JSON.stringify(p.additionalPermissions,null,2);form.append(extra);}}
    const actions=document.createElement('div');actions.className='request-actions';
    const respond=async data=>{for(const b of actions.children)b.disabled=true;try{await api('/api/requests/'+encodeURIComponent(id),{method:'POST',data});state.pending.delete(id);renderRequests();statusControls();}catch(e){toast(e.message);for(const b of actions.children)b.disabled=false;}};
    if(request.method==='item/tool/requestUserInput'){const b=document.createElement('button');b.type='submit';b.className='accept';b.textContent='提交回答';actions.append(b);form.onsubmit=e=>{e.preventDefault();const result={};for(const q of p.questions||[]){result[q.id]=answers[q.id].custom.value.trim()||[...form.querySelectorAll('input[type=radio]')].find(x=>x.name===q.id&&x.checked)?.value||'';}respond({answers:result});};}
    else{
      const supported=/^item\/(commandExecution|fileChange|permissions)\/requestApproval$/.test(request.method);
      const available=p.availableDecisions;
      if(supported&&(!Array.isArray(available)||available.includes('accept'))){const accept=document.createElement('button');accept.type='button';accept.className='accept';accept.textContent='允许这次操作';accept.onclick=()=>respond({decision:'accept'});actions.append(accept);}
      const decline=document.createElement('button');decline.type='button';decline.textContent=request.method==='item/tool/call'?'返回不支持的工具':'拒绝';decline.onclick=()=>respond({decision:'decline'});actions.append(decline);
    }
    form.append(actions);box.append(form);
  }
}
function applyRuntime(rt){state.rt.set(rt.threadId,rt);if(rt.threadId===state.selected){for(const item of rt.items||[])state.items.set(item.id,item);queueRender();}statusControls();}
function onRpc(message,eventId){
  const p=message.params||{};if(state.hydrating&&p.threadId===state.selected){state.queuedEvents.push({message,eventId});return;}if(message.id!==undefined){state.pending.set(String(message.id),message);renderRequests();statusControls();return;}
  if(message.method==='thread/settings/updated'){state.settings[p.threadId]=p.threadSettings;if(p.threadId===state.selected)renderModelSettings(p.threadSettings);}
  if(message.method==='serverRequest/resolved'){state.pending.delete(String(p.requestId));renderRequests();statusControls();}
  if(!p.threadId)return;
  const rt=state.rt.get(p.threadId)||{threadId:p.threadId,status:'idle',turnId:null};state.rt.set(p.threadId,rt);
  if(message.method==='turn/started'){rt.status='running';rt.turnId=p.turn.id;}
  if(message.method==='turn/completed'){rt.status=p.turn.status;rt.turnId=null;if(p.turn.error)toast(p.turn.error.message||'任务未能完成');for(const [key,r]of state.pending)if(r.params?.threadId===p.threadId)state.pending.delete(key);renderRequests();}
  if(p.threadId===state.selected){
    if(p.item?.id&&p.turnId)state.itemTurns.set(p.item.id,p.turnId);
    if(p.itemId&&p.turnId)state.itemTurns.set(p.itemId,p.turnId);
    if(message.method==='item/started'||message.method==='item/completed')state.items.set(p.item.id,p.item);
    if(message.method==='item/agentMessage/delta'){const item=state.items.get(p.itemId)||{id:p.itemId,type:'agentMessage',text:''};item.text+=p.delta;state.items.set(item.id,item);}
    if(message.method==='item/commandExecution/outputDelta'){const item=state.items.get(p.itemId);if(item)item.aggregatedOutput=((item.aggregatedOutput||'')+p.delta).slice(-200000);}
    if(['item/started','item/completed','item/agentMessage/delta','item/commandExecution/outputDelta'].includes(message.method))queueRender();
  }statusControls();
}
function connectEvents(){
  events?.close();events=new EventSource('/api/events');events.onopen=()=>setConnection(true);events.onerror=()=>setConnection(false);
  events.addEventListener('snapshot',event=>{const snapshot=JSON.parse(event.data);state.pending=new Map(snapshot.pending.map(p=>[String(p.id),p]));state.settings=snapshot.settings||state.settings;state.sharedBackend=snapshot.sharedBackend||state.sharedBackend;for(const rt of snapshot.runtime)applyRuntime(rt);setConnection(snapshot.online);renderRequests();statusControls();if(state.selected)selectThread(state.selected,{keepScroll:true}).catch(e=>toast(e.message));});
  events.addEventListener('rpc',event=>onRpc(JSON.parse(event.data),event.lastEventId));
  events.addEventListener('sharedBackend',event=>{state.sharedBackend=JSON.parse(event.data);if(state.selected)selectThread(state.selected,{keepScroll:true}).catch(e=>toast(e.message));});
  events.addEventListener('catalogChanged',()=>{loadHistory().catch(()=>{});if(state.projectId)loadProject(state.projectId).catch(()=>{});});
  events.addEventListener('answered',event=>{state.pending.delete(String(JSON.parse(event.data).id));renderRequests();statusControls();});
  events.addEventListener('connection',event=>{const c=JSON.parse(event.data);setConnection(c.online);if(!c.online)toast(c.error||'Codex 连接已断开，请点刷新重连');});
}
async function boot(){
  const result=await api('/api/state');Object.assign(state,{threads:result.threads,projects:result.projects||[],models:result.models,model:result.model,settings:result.settings||{},sharedBackend:result.sharedBackend||{},defaultCwd:result.defaultCwd});
  if(!state.projectId)state.projectId=state.projects.find(p=>p.roots.some(r=>r.path===state.defaultCwd))?.id||'';
  if(!state.expanded.size&&state.projectId)state.expanded.add(state.projectId);
  state.pending=new Map(result.pending.map(p=>[String(p.id),p]));for(const rt of result.runtime)state.rt.set(rt.threadId,rt);
  $('login').classList.add('hidden');$('app').classList.remove('hidden');setConnection(result.online);renderThreads();renderRequests();
  renderModelSettings({model:state.model});
  if(state.selected){try{await selectThread(state.selected);}catch{state.selected=null;state.current=null;state.items.clear();renderMessages();}}
  else renderMessages();connectEvents();statusControls();await Promise.all([loadHistory(),...[...state.expanded].filter(id=>state.projects.some(p=>p.id===id)).map(id=>loadProject(id))]);
}
function resizePrompt(){$('prompt').style.height='auto';$('prompt').style.height=Math.min($('prompt').scrollHeight,160)+'px';}
$('login-form').onsubmit=e=>{e.preventDefault();login($('token').value.trim()).catch(e=>$('login-error').textContent=e.message);};
for(const id of ['new-chat','welcome-new'])if($(id))$(id).onclick=()=>openNew();
$('cancel-new').onclick=()=>$('new-dialog').close();
$('new-form').onsubmit=async e=>{e.preventDefault();if($('create-chat').disabled)return;$('create-chat').disabled=true;$('create-chat').textContent='正在创建…';$('new-error').textContent='';try{await createThread();$('new-dialog').close();}catch(e){$('new-error').textContent=e.message;}finally{$('create-chat').disabled=false;$('create-chat').textContent='新建聊天';}};
$('open-menu').onclick=()=>toggleMenu(true);$('close-menu').onclick=() =>toggleMenu(false);$('scrim').onclick=()=>toggleMenu(false);
$('more-history').onclick=()=>loadHistory(true).catch(e=>toast(e.message));
let searchTimer;$('chat-search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.search=$('chat-search').value.trim();loadHistory().catch(e=>toast(e.message));},250);};
for(const id of ['fork-chat','fork-current'])if($(id))$(id).onclick=()=>forkThread().catch(e=>toast(e.message));
$('current-model').onchange=()=>updateModelSettings(true);$('current-effort').onchange=()=>updateModelSettings(false);
$('project').onchange=projectRoots;
$('pick-image').onclick=()=>$('image-input').click();$('image-input').onchange=async e=>{const files=Array.from(e.target.files);e.target.value='';await addFiles(files);};
$('composer').onsubmit=sendMessage;$('prompt').oninput=resizePrompt;
$('prompt').onpaste=e=>{const files=Array.from(e.clipboardData?.files||[]).filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();addFiles(files);}};
$('stop').onclick=()=>api('/api/threads/'+state.selected+'/interrupt',{method:'POST',data:{}}).catch(e=>toast(e.message));
$('refresh').onclick=()=>boot().catch(e=>e.status===401?shownLogin(e.message):toast(e.message));
$('logout').onclick=async()=>{await api('/api/logout',{method:'POST',data:{}});shownLogin();};
CodexViewport.install();
async function syncCurrent(){
  if(state.syncing||document.visibilityState!=='visible'||$('app').classList.contains('hidden')||!state.selected)return;
  state.syncing=true;const id=state.selected;
  if(state.current?.live&&events?.readyState===EventSource.OPEN){state.syncing=false;return;}
  try{const result=await api('/api/threads/'+id);if(state.selected!==id)return;let changed=false;
    for(const turn of result.thread.turns||[])for(const item of turn.items||[]){if(JSON.stringify(state.items.get(item.id))!==JSON.stringify(item)){state.items.set(item.id,item);changed=true;}state.itemTurns.set(item.id,turn.id);}
    if(result.runtime){state.rt.set(id,result.runtime);for(const item of result.runtime.items||[]){if(JSON.stringify(state.items.get(item.id))!==JSON.stringify(item)){state.items.set(item.id,item);changed=true;}}}
    if(changed)renderMessages();statusControls();setConnection(true);$('sync-note').textContent='本机记录已同步 · '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
  }catch(e){if(e.status===401)shownLogin(e.message);else setConnection(false,'同步暂不可用');}finally{state.syncing=false;}
}
setInterval(syncCurrent,5000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!$('app').classList.contains('hidden')){if(state.selected)selectThread(state.selected,{keepScroll:true}).catch(e=>toast(e.message));api('/api/projects').then(r=>{state.projects=r.data;renderThreads();}).catch(()=>{});}});
(async()=>{const token=new URLSearchParams(location.hash.slice(1)).get('token');if(token){history.replaceState(null,'',location.pathname);await login(token);}else await boot();})().catch(e=>shownLogin(e.status===401?'':e.message));
