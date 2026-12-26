const db=firebase.database(),R=p=>db.ref(p),$=i=>document.getElementById(i);
const clean=s=>(s||'').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,20);
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const box=idbKeyval.createStore('chatapp','outbox');
const me=clean(prompt('Your name',localStorage.me||'khushi'))||'khushi';
const dm=u=>[me,u].sort().join('_');
let users={},groups={},statuses={},calls={},queue={},msgs={},tab='chats',filter='all';
let cid,peer,online=false,busy=false,unsub=[],tt,mode,cur,x,pc,stream,call;

(async()=>{
 await firebase.auth().signInAnonymously();
 localStorage.me=me;$('meName').textContent=me;
 R('users/'+me).set(true);
 for(const [k,v] of await idbKeyval.entries(box))queue[k]=v;
 R('users').on('value',s=>{users=s.val()||{};list()});
 R('groups').on('value',s=>{groups=s.val()||{};list();head();draw()});
 R('status').on('value',s=>{statuses=s.val()||{};list()});
 R('calls').on('value',s=>{calls=s.val()||{};list()});
 R('calls').orderByChild('to').equalTo(me).on('child_added',ring);
 R('.info/connected').on('value',s=>{online=s.val();$('meName').textContent=me+(online?'':' (offline)');flush()});
})();

/* lists */
const seen=new Set();
function watch(c){ // marks incoming messages as delivered
 if(seen.has(c))return;seen.add(c);
 R('msgs/'+c).limitToLast(50).on('child_added',s=>{const m=s.val();if(m.from!==me&&m.status==='sent')s.ref.update({status:'delivered'})});
}
const live=u=>Object.entries(statuses[u]||{}).filter(([,s])=>Date.now()-s.ts<864e5);
function list(){
 const row=(a,t,s)=>`<div class="row" data-a="${esc(a)}"><b>${esc(t)}</b><small>${esc(s)}</small></div>`;
 let h='';
 if(tab==='chats'){
  for(const u in users)if(u!==me){watch(dm(u));h+=row('u:'+u,u,'Tap to chat')}
  for(const [id,g] of Object.entries(groups))if(g.members?.[me]){watch(id);h+=row('g:'+id,'👥 '+g.name,Object.keys(g.members).join(', '))}
 }else if(tab==='status'){
  h=row('new:text','＋ Text status','')+row('new:media','＋ Photo or video status','');
  for(const u in statuses)if(live(u).length)h+=row('s:'+u,u===me?'My status':u,live(u).length+' update(s)');
 }else{
  h='<div class="row">'+['all','missed','incoming','outgoing'].map(f=>`<button data-a="f:${f}">${f}</button>`).join(' ')+'</div>';
  Object.values(calls).filter(c=>c.from===me||c.to===me)
  .filter(c=>filter==='all'||(filter==='outgoing'?c.from===me:c.to===me&&(filter==='incoming'||c.status==='missed')))
  .sort((a,b)=>b.ts-a.ts).forEach(c=>h+=row('',(c.from===me?'↗ '+c.to:'↙ '+c.from),`${new Date(c.ts).toLocaleString()} | ${c.type} | ${c.status} | ${c.duration||0}s`));
 }
 $('list').innerHTML=h;
}
$('list').onclick=e=>{
 const [k,v]=(e.target.closest('[data-a]')?.dataset.a||'').split(':');
 if(k==='u'||k==='g')openChat(k,v);
 if(k==='f'){filter=v;list()}
 if(k==='s')story(v,0);
 if(k==='new'){if(v==='media')pick('status');else{const t=prompt('Status text');if(t)post('text',t)}}
};
document.querySelector('nav').onclick=e=>{if(e.target.dataset.t){tab=e.target.dataset.t;list()}};
$('back').onclick=()=>document.body.classList.remove('chat');

/* chat and typing */
function openChat(kind,v){
 stopType();unsub.forEach(f=>f());
 peer=kind==='u'?v:null;cid=peer?dm(v):v;msgs={};$('sub').textContent='';
 const m=R('msgs/'+cid),t=R('typing/'+cid);
 const f=m.on('value',s=>{msgs=s.val()||{};draw()});
 const g=t.on('value',s=>{const w=Object.keys(s.val()||{}).filter(n=>n!==me);$('sub').textContent=w.length?w.join(', ')+' is typing…':''});
 unsub=[()=>m.off('value',f),()=>t.off('value',g)];
 document.body.classList.add('chat');head();draw();
}
function head(){
 if(!cid)return;
 const g=groups[cid],can=peer||(g?.members?.[me]&&(!g.adminOnly||g.admins?.[me]));
 $('title').textContent=(peer||g?.name||'')+(can?'':' (admins only)');
 $('act').hidden=!peer;$('info').hidden=!!peer;$('foot').hidden=!can;
}
function draw(){
 if(!cid)return;
 if(!peer&&!groups[cid]?.members?.[me]){$('msgs').textContent='You are not a member';return}
 const icon={pending:'🕓 pending',sent:'✓ sent',delivered:'✓✓ delivered',failed:'⚠ failed, tap to retry'};
 const local=Object.fromEntries(Object.entries(queue).filter(([,m])=>m.cid===cid));
 $('msgs').innerHTML=Object.entries({...local,...msgs}).sort((a,b)=>a[1].ts-b[1].ts).map(([id,m])=>`<div class="m ${m.from===me?'me':''}" data-id="${esc(id)}"><small>${esc(m.from)}</small>${m.file?`📄 ${esc(m.file.name)} <button>Open</button>`:esc(m.text)}<small>${new Date(m.ts).toLocaleTimeString()} ${m.from===me?icon[m.status]:''} ${m.progress?m.progress+'%':''}</small></div>`).join('');
 $('msgs').scrollTop=1e9;
}
function stopType(){clearTimeout(tt);if(cid)R(`typing/${cid}/${me}`).remove()}
$('txt').oninput=()=>{
 if(!online)return;
 const r=R(`typing/${cid}/${me}`);r.set(true);r.onDisconnect().remove();
 clearTimeout(tt);tt=setTimeout(stopType,2000);
};
function send(){const t=$('txt').value.trim();if(!t)return;$('txt').value='';stopType();enqueue({text:t})}
$('send').onclick=send;$('txt').onkeydown=e=>{if(e.key==='Enter')send()};

/* offline queue */
async function enqueue(extra){
 const id=R('msgs').push().key;
 queue[id]={cid,from:me,ts:Date.now(),status:'pending',...extra};
 await idbKeyval.set(id,queue[id],box);draw();flush();
}
async function flush(){
 if(busy||!online)return;busy=true;
 for(const id in queue){
  const q=queue[id];if(q.status!=='pending')continue;
  const {cid:c,data,progress,...m}=q,g=groups[c];
  try{
   if(g&&(!g.members?.[me]||g.adminOnly&&!g.admins?.[me]))throw 0;
   for(let i=0;data&&i<data.length;i+=2e5){
    await R(`files/${id}/${i/2e5}`).set(data.slice(i,i+2e5));
    q.progress=Math.min(99,Math.round((i+2e5)/data.length*100));draw();
   }
   await R(`msgs/${c}/${id}`).set({...m,status:'sent'});
   delete queue[id];await idbKeyval.del(id,box);
  }catch{q.status='failed';await idbKeyval.set(id,q,box)}
  draw();
 }
 busy=false;
 if(Object.values(queue).some(q=>q.status==='pending'))flush();
}

/* files */
function pick(m){mode=m;$('file').value='';$('file').click()}
$('clip').onclick=()=>pick('chat');
$('file').onchange=()=>{
 const f=$('file').files[0];if(!f)return;
 const ok=mode==='chat'?/\.(pdf|docx|jpe?g|png|gif|webp|mp4|webm)$/i:/\.(jpe?g|png|gif|webp|mp4|webm)$/i;
 if(!ok.test(f.name)||f.size>5e6)return alert('Allowed: '+(mode==='chat'?'PDF, DOCX, ':'')+'image or video, up to 5 MB');
 const r=new FileReader();
 r.onload=()=>mode==='chat'?enqueue({file:{name:f.name,size:f.size},data:r.result}):post(f.type.startsWith('video')?'video':'image',r.result);
 r.readAsDataURL(f);
};
$('msgs').onclick=async e=>{
 const id=e.target.closest('.m')?.dataset.id;if(!id)return;
 const q=queue[id];
 if(q?.status==='failed'){q.status='pending';draw();return flush()}
 if(e.target.tagName!=='BUTTON')return;
 const f=(msgs[id]||q).file,n=f.name.toLowerCase();
 const url=q?.data||Object.values((await R('files/'+id).get()).val()||{}).join('');
 if(!url.startsWith('data:'))return;
 let b=await(await fetch(url)).blob();
 if(n.endsWith('.pdf'))b=new Blob([b],{type:'application/pdf'});
 const u=URL.createObjectURL(b);
 const view=/\.(jpe?g|png|gif|webp)$/.test(n)?`<img src="${u}">`:/\.(mp4|webm)$/.test(n)?`<video src="${u}" controls></video>`:n.endsWith('.pdf')?`<iframe src="${u}"></iframe>`:'<p>No preview for DOCX</p>';
 show(view+`<p><a href="${u}" download="${esc(f.name)}">Download</a></p>`);
};

/* status */
function show(h){$('dlg').innerHTML=h+'<p><button data-x>Close</button></p>';if(!$('dlg').open)$('dlg').showModal()}
const post=(type,data)=>R('status/'+me).push({type,data,ts:Date.now()});
function story(u,i){
 const a=live(u);i=Math.max(i,0);
 if(i>=a.length)return $('dlg').close();
 const [k,s]=a[i];cur={u,i};
 if(u!==me&&!s.seen?.[me])R(`status/${u}/${k}/seen/${me}`).set(Date.now());
 const src=s.data.startsWith('data:')?esc(s.data):'';
 show(`<p>${esc(u)} ${i+1}/${a.length}</p>`+(s.type==='text'?`<h2>${esc(s.data)}</h2>`:s.type==='video'?`<video src="${src}" controls autoplay></video>`:`<img src="${src}">`)+(u===me?`<p>Seen by: ${esc(Object.keys(s.seen||{}).join(', ')||'no one yet')}</p>`:'')+'<p><button data-n="-1">‹</button> <button data-n="1">›</button></p>');
}
$('dlg').ontouchstart=e=>x=e.touches[0].clientX;
$('dlg').ontouchend=e=>{const d=e.changedTouches[0].clientX-x;if(cur&&Math.abs(d)>50)story(cur.u,cur.i+(d<0?1:-1))};
$('dlg').onclose=()=>{cur=null;$('dlg').innerHTML=''};

/* groups */
$('grp').onclick=()=>{
 const name=prompt('Group name');if(!name)return;
 const members={[me]:true};
 (prompt('Members (names, comma separated)')||'').split(',').map(clean).filter(Boolean).forEach(n=>members[n]=true);
 R('groups/g'+R('groups').push().key).set({name,members,admins:{[me]:true},adminOnly:false});
};
function panel(){
 const g=groups[cid],ad=g.admins?.[me];
 show(`<h3>${esc(g.name)}</h3>`+Object.keys(g.members||{}).map(n=>`<p>${esc(n)} ${g.admins?.[n]?'(admin)':''} ${ad&&n!==me?`<button data-g="adm:${esc(n)}">Toggle admin</button> <button data-g="del:${esc(n)}">Remove</button>`:''}</p>`).join('')+(ad?`<p><button data-g="add">Add member</button> <button data-g="only">Admins only: ${g.adminOnly?'ON':'OFF'}</button></p>`:''));
}
$('info').onclick=panel;
$('dlg').onclick=async e=>{
 const d=e.target.dataset;
 if('x' in d)$('dlg').close();
 if(d.n)story(cur.u,cur.i+Number(d.n));
 if(d.g){
  const [a,n]=d.g.split(':'),g=R('groups/'+cid),v=groups[cid];
  if(a==='add'){const m=clean(prompt('Name'));if(m)await g.child('members/'+m).set(true)}
  if(a==='del')await g.update({['members/'+n]:null,['admins/'+n]:null});
  if(a==='adm')await g.child('admins/'+n).set(v.admins?.[n]?null:true);
  if(a==='only')await g.child('adminOnly').set(!v.adminOnly);
  panel();
 }
};

/* calls (WebRTC) */
async function media(type){
 stream=await navigator.mediaDevices.getUserMedia({audio:true,video:type==='video'});
 $('local').srcObject=stream;
 pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
 stream.getTracks().forEach(t=>pc.addTrack(t,stream));
 pc.ontrack=e=>$('remote').srcObject=e.streams[0];
}
function ui(t,incoming){$('callText').textContent=t;$('accept').hidden=!incoming;if(!$('callBox').open)$('callBox').showModal()}
const ice=(ref,side)=>ref.child(side).on('child_added',s=>pc?.addIceCandidate(s.val()).catch(()=>{}));
function follow(ref){
 ref.on('value',async s=>{
  const c=s.val();if(!c||call?.ref!==ref)return;
  if(c.ended)return close();
  if(c.answer&&c.from===me&&!call.at){
   call.at=Date.now();ui('Connected');
   ref.onDisconnect().update({status:'completed',ended:true});
   await pc.setRemoteDescription(c.answer);ice(ref,'b');
  }
 });
}
async function startCall(type){
 if(call||!online)return;
 const ref=R('calls').push(),to=peer;call={ref};
 try{await media(type)}catch{close();return alert('Allow camera/microphone access')}
 pc.onicecandidate=e=>e.candidate&&ref.child('a').push(e.candidate.toJSON());
 const o=await pc.createOffer();await pc.setLocalDescription(o);
 await ref.update({from:me,to,type,ts:Date.now(),status:'ringing',offer:{type:o.type,sdp:o.sdp}});
 ref.onDisconnect().update({status:'missed',ended:true});
 ui('Calling '+to+'…');follow(ref);
 setTimeout(()=>{if(call?.ref===ref&&!call.at)finish('missed')},30000);
}
function ring(s){
 const c=s.val();if(call||c.status!=='ringing'||Date.now()-c.ts>60000)return;
 const ref=s.ref;call={ref,c,incoming:true};ui(`Incoming ${c.type} call from ${c.from}`,true);follow(ref);
}
$('accept').onclick=async()=>{
 const {ref,c}=call;$('accept').hidden=true;
 try{await media(c.type)}catch{return finish('declined')}
 if(call?.ref!==ref)return close();
 pc.onicecandidate=e=>e.candidate&&ref.child('b').push(e.candidate.toJSON());
 await pc.setRemoteDescription(c.offer);ice(ref,'a');
 const a=await pc.createAnswer();await pc.setLocalDescription(a);
 call.at=Date.now();ui('Connected');
 ref.onDisconnect().update({status:'completed',ended:true});
 ref.update({answer:{type:a.type,sdp:a.sdp},status:'answered'});
};
function close(){
 if(call){const r=call.ref;r.off();r.child('a').off();r.child('b').off();r.onDisconnect().cancel()}
 stream?.getTracks().forEach(t=>t.stop());pc?.close();pc=stream=call=null;
 $('remote').srcObject=$('local').srcObject=null;$('callBox').close();
}
function finish(status){
 if(!call)return;
 const r=call.ref,duration=call.at?Math.round((Date.now()-call.at)/1000):0;
 close();r.update({status,duration,ended:true});
}
$('end').onclick=()=>finish(call?.at?'completed':call?.incoming?'declined':'missed');
$('callBox').oncancel=e=>e.preventDefault();
$('voice').onclick=()=>startCall('audio');$('vid').onclick=()=>startCall('video');
