/* Connects the app to the private Google Sheet, through a script that asks for the password.
   Gives the app the same small database interface it had before: doc, collection, set, delete, onSnapshot. */
{
const COLS=['entries','recurring','questions','todos','settings'];
const ls={get(k){try{return localStorage.getItem('maaser-'+k)}catch{return null}},set(k,v){try{v==null?localStorage.removeItem('maaser-'+k):localStorage.setItem('maaser-'+k,v)}catch{}}};
let url=ls.get('url'),tok=ls.get('tok'),docs=null,fresh=false,last=0,busy=0,seq=0,timer;const subs=new Set();
try{docs=tok&&JSON.parse(ls.get('data'))}catch{}
const setUrl=v=>{const m=/(AKfyc[\w-]{40,})/.exec(v||'');if(!m)return false;url='https://script.google.com/macros/s/'+m[1]+'/exec';ls.set('url',url);return true};
if(/^#connect=/.test(location.hash)){setUrl(location.hash);history.replaceState(null,'',location.pathname)}
async function call(a,d={}){
  const c=new AbortController(),t=setTimeout(()=>c.abort(),40000);let o;
  try{const r=await fetch(url,{method:'POST',body:JSON.stringify({...d,a,t:tok}),signal:c.signal,redirect:'follow',credentials:'omit'});o=await r.json()}
  catch{throw{code:'net'}}finally{clearTimeout(t)}
  if(o.ok)return o;if(o.err==='auth')showLogin();throw{code:o.err||'server'};
}
const fire=()=>{if(docs)for(const f of[...subs])f()};
const take=d=>{docs=d;fresh=true;last=Date.now();ls.set('data',JSON.stringify(d));fire()};
async function refresh(){
  if(!tok||!url||busy)return;clearTimeout(timer);const n=seq;
  try{const o=await call('all');if(n===seq&&!busy)take(o.docs)}
  catch(e){if(e.code!=='auth')timer=setTimeout(refresh,15000)}
}
/* Writes go one at a time; the screen changes only once the sheet has saved. */
let line=Promise.resolve();
const write=ops=>{seq++;busy++;const p=line.then(()=>call('ops',{ops})).then(o=>{busy--;take(o.docs)},e=>{busy--;throw e});line=p.catch(()=>{});return p};
const snap=(id,d)=>({id,exists:!!d,data:()=>{if(!d)return;const{id:_,...x}=d;return x},metadata:{fromCache:!fresh,hasPendingWrites:false}});
const sub=f=>{subs.add(f);if(docs)setTimeout(f);return()=>subs.delete(f)};
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(15)),b=>'abcdefghijklmnopqrstuvwxyz012345'[b&31]).join('');
const doc=path=>{const[c,id]=path.split('/');return{id,path,set:data=>write([{op:'set',path,data}]),delete:()=>write([{op:'delete',path}]),onSnapshot:cb=>sub(()=>cb(snap(id,(docs[c]||[]).find(x=>x.id===id))))}};
const collection=c=>({doc:id=>doc(c+'/'+(id||newId())),onSnapshot:cb=>sub(()=>cb({docs:(docs[c]||[]).map(d=>snap(d.id,d)),metadata:{fromCache:!fresh}}))});
const save=async({filename,data})=>{const a=document.createElement('a'),u=URL.createObjectURL(new Blob([data]));a.href=u;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)};
window.claude={use:async k=>k==='db'?{doc,collection}:k==='downloads'?{save}:null,
  extra:'<h2>This phone</h2><p class="muted">A backup file holds everything. Restoring adds back only what is missing.</p><div class="chips"><button data-x="backup">Save a backup</button><button data-x="restore">Restore a backup</button><button data-x="out">Sign out</button></div><input type="file" id="x-file" accept=".json,application/json" aria-label="Backup file" hidden><p id="x-msg" role="status"></p>'};
const say=m=>{const e=document.getElementById('x-msg');if(e)e.textContent=m};
async function restore(file){
  let b;try{b=JSON.parse(await file.text());if(b.app!=='maaser'||!COLS.every(c=>Array.isArray(b.docs[c])))throw 0}catch{return say('That isn’t a Maaser backup file.')}
  if(!fresh)return say('Still loading your records. Try again in a moment.');
  const ops=COLS.flatMap(c=>b.docs[c].filter(d=>d&&d.id&&!docs[c].some(x=>x.id===d.id)).map(({id,...data})=>({op:'set',path:c+'/'+id,data})));
  if(!ops.length)return say('Everything in that backup is already here.');
  say('Restoring…');
  try{for(let i=0;i<ops.length;i+=200)await write(ops.slice(i,i+200));say(ops.length+' records restored.')}catch{say('That didn’t finish. Try again; nothing will be doubled.')}
}
document.addEventListener('click',e=>{const x=e.target.closest('[data-x]')?.dataset.x;if(!x)return;
  if(x==='backup')fresh?save({filename:'Maaser backup.json',data:JSON.stringify({app:'maaser',docs})}):say('Still loading your records. Try again in a moment.');
  if(x==='restore')document.getElementById('x-file').click();
  if(x==='out'){call('logout').catch(()=>{});showLogin()}});
document.addEventListener('change',e=>{if(e.target.id==='x-file'&&e.target.files[0]){restore(e.target.files[0]);e.target.value=''}});
let shown=false;
function showLogin(){
  tok=null;docs=null;fresh=false;ls.set('tok',null);ls.set('data',null);if(shown)return;shown=true;
  document.getElementById('sheet')?.close?.();
  const d=document.createElement('div');d.id='login';
  d.innerHTML=`<form><h1>My Maaser</h1>${url?'':'<label>Connection link<input id="l-url" autocomplete="off" autocapitalize="off" spellcheck="false"></label>'}<label>Password<input id="l-pw" type="password" autocomplete="current-password"></label><p class="err" role="alert"></p><button class="btn">Sign in</button></form>`;
  document.body.append(d);
  d.firstChild.onsubmit=async ev=>{ev.preventDefault();const er=d.querySelector('.err'),b=d.querySelector('button'),u=d.querySelector('#l-url');er.textContent='';
    if(u&&!setUrl(u.value)){er.textContent='That link doesn’t look right.';return}
    b.disabled=true;b.textContent='Signing in…';
    try{const o=await call('login',{p:d.querySelector('#l-pw').value});tok=o.t;ls.set('tok',tok);take((await call('all')).docs);d.remove();shown=false}
    catch(x){er.textContent={wrong:'Wrong password.',locked:'Too many tries. Wait 15 minutes.',nopass:'The password in the script is missing or under 12 characters.',net:'Can’t connect. Check your internet and try again.'}[x.code]||'Something went wrong. Try again.'}
    b.disabled=false;b.textContent='Sign in'};
}
addEventListener('DOMContentLoaded',()=>{if(!tok||!url)showLogin();else refresh()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-last>30000)refresh()});
addEventListener('online',refresh);
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
}
