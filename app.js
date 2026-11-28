import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getAuth,signInWithEmailAndPassword,onAuthStateChanged,signOut,signInAnonymously,createUserWithEmailAndPassword,updatePassword,reauthenticateWithCredential,EmailAuthProvider} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {getFirestore,doc,getDoc,getDocs,getDocsFromServer,collection,runTransaction,serverTimestamp,setDoc,query,where} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {getFunctions,httpsCallable} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js';
import {routeFields, validateRoute, routeStatus, openRouteEditor, previewRouteQr, exportDepotQr, sortRoutes, compareRouteNames, assertUniqueRouteName} from './route-tools.mjs?v=3.4';
import {returnsDriver, downloadReturnsCsv} from './returns-ui.mjs?v=3.4';
const config={apiKey:'AIzaSyBMVVHDypqDB-uErX7X5MHjtplKPRLGvzI',authDomain:'route-monitor-4c0aa.firebaseapp.com',projectId:'route-monitor-4c0aa',storageBucket:'route-monitor-4c0aa.firebasestorage.app',messagingSenderId:'321703546408',appId:'1:321703546408:web:6dbce14d598410b1706f1d'};
const app=initializeApp(config),db=getFirestore(app),auth=getAuth(app),secondary=getAuth(initializeApp(config,'account-creator'));
const manageUser=httpsCallable(getFunctions(app,'europe-west1'),'manageUser');
const returnsToken=new URLSearchParams(location.search).get('returns');
function returnsCall(name){const fn=httpsCallable(getFunctions(app,'europe-west1'),name);return async data=>{try{return (await fn(data)).data}catch(e){if(e.code==='functions/not-found')throw Error('Funkce vratek není dostupná. Nejdříve nasaďte Firebase Functions podle návodu v3.3.');throw e}}}
const ensureReturnQr=returnsCall('ensureReturnQr'),getReturnRoutes=returnsCall('getReturnRoutes'),recordReturn=returnsCall('recordReturn');
const root=document.querySelector('#app'),msg=document.querySelector('#msg'),token=new URLSearchParams(location.search).get('qr');
const el=(tag,text,parent=root)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e};
const btn=(text,fn,parent=root)=>{const b=el('button',text,parent);b.onclick=async()=>{b.disabled=true;msg.textContent='';try{await fn()}catch(e){msg.textContent=e.message}finally{b.disabled=false}};return b};
const input=(label,parent,type='text',value='')=>{const l=el('label',label+' ',parent),e=el('input','',l);e.type=type;e.value=value;return e};
const ref=(c,id)=>doc(db,c,id), list=async(c,...filters)=>(await getDocs(query(collection(db,c),...filters))).docs.map(d=>({id:d.id,...d.data()}));
const day=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const clock=t=>t?new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t.toDate()):'—';
const loginEmail=s=>s.trim().toLowerCase().includes('@')?s.trim().toLowerCase():s.trim().toLowerCase()+'@route-monitor.invalid';
let profile,view='overview',depot='',date=day(new Date()),timer,epoch=0;
async function driver(){root.className='mobile';root.replaceChildren();const q=(await getDoc(ref('qr',token))).data();if(!q?.enabled)throw Error('Neplatný QR kód');el('h2',q.name);const panel=el('section','');async function record(arrival,plate=''){await runTransaction(db,async tx=>{const state=ref('states',q.route),old=(await tx.get(state)).data();if(arrival&&q.disabledFrom&&day(new Date())>=q.disabledFrom)throw Error('Trasa je neaktivní.');if(arrival&&old?.active)throw Error('Nakládka již probíhá.');if(!arrival&&!old?.active)throw Error('Chybí příjezd.');const id=arrival?crypto.randomUUID():old.loading;if(arrival)tx.set(ref('loadings',id),{route:q.route,depot:q.depot,routeName:q.name,plannedArrival:q.plannedArrival,plannedDeparture:q.plannedDeparture,plate:plate.trim().toUpperCase(),arrival:serverTimestamp(),departure:null,active:true,token});else tx.update(ref('loadings',id),{departure:serverTimestamp(),active:false,token});tx.set(state,{active:arrival,loading:id,token});});panel.replaceChildren();el('h2',arrival?'Příjezd uložen':'Odjezd uložen',panel);btn('Zpět',driver,panel)}
btn('Příjezd',()=>{panel.replaceChildren();const spz=input('SPZ (nepovinná)',panel);spz.maxLength=20;btn('Potvrdit příjezd a SPZ',()=>record(true,spz.value),panel);btn('Zpět',driver,panel)},panel);btn('Odjezd',()=>record(false),panel)}
function login(){root.replaceChildren();const s=el('section',''),u=input('Přihlašovací jméno / e-mail',s),p=input('Heslo',s,'password');btn('Přihlásit',()=>signInWithEmailAndPassword(auth,loginEmail(u.value),p.value),s)}
function select(parent,items,value,change){const s=el('select','',parent);for(const [id,name] of items){const o=el('option',name,s);o.value=id} s.value=value;s.onchange=()=>change(s.value);return s}
async function saveRoute(id,r,old){
 validateRoute(r);
 const qr=old?.qr||crypto.randomUUID();
 await runTransaction(db,async tx=>{
  // Every route writer touches the target depot. Concurrent saves cause a retry,
  // which reruns the server query; two new clients cannot reserve the same name.
  const depotRef=ref('depots',r.depot),depotSnapshot=await tx.get(depotRef);
  if(!depotSnapshot.exists())throw Error('Depo již neexistuje. Obnovte stránku.');
  const current=(await tx.get(ref('routes',id))).data();
  if((old&&!current)||(!old&&current)||(current?.qr&&current.qr!==qr))throw Error('Trasa se mezitím změnila. Obnovte stránku.');
  if(depotSnapshot.data().archived&&(!current||current.depot!==r.depot))throw Error('Do archivovaného depa nelze vytvářet ani přesouvat trasy.');
  if(current&&(r.depot!==current.depot||(!current.archived&&r.archived)||(r.disabledFrom&&r.disabledFrom!==current.disabledFrom))&&(await tx.get(ref('states',id))).data()?.active)throw Error('Nejprve ukončete nakládku.');
  const candidates=(await getDocsFromServer(query(collection(db,'routes'),where('depot','==',r.depot)))).docs.map(d=>({id:d.id,...d.data()}));
  assertUniqueRouteName(r,candidates,id);
  tx.update(depotRef,{routeWriteRevision:crypto.randomUUID()});
  tx.set(ref('routes',id),{...r,qr});
  tx.set(ref('qr',qr),{name:r.name,route:id,depot:r.depot,plannedArrival:r.plannedArrival,plannedDeparture:r.plannedDeparture,enabled:!r.archived,disabledFrom:r.disabledFrom||'',kind:'both'});
  for(const k of ['arrival','departure'])if(current?.[k])tx.set(ref('qr',current[k]),{enabled:false},{merge:true});
 });
}
async function migrate(){const routes=await list('routes'),records=await list('loadings');const legacy=routes.filter(r=>!r.depot);if(!legacy.length&&!records.some(r=>!r.depot))return;const did='legacy-depot';await setDoc(ref('depots',did),{name:'Původní depo',archived:false},{merge:true});for(const r of legacy)await saveRoute(r.id,{name:r.name,depot:did,plannedArrival:'',plannedDeparture:'',archived:false},r);for(const r of records.filter(r=>!r.depot))await setDoc(ref('loadings',r.id),{depot:did,routeName:routes.find(x=>x.id===r.route)?.name||r.route,plannedArrival:'',plannedDeparture:''},{merge:true});}
async function admin(body,depots){
 btn('Převést data z v1',async()=>{if(confirm('Převést původní trasy a historii? Staré QR kódy přestanou fungovat.'))await migrate();await dashboard()},body);
 btn('Nové depo',async()=>{const name=prompt('Název depa');if(name?.trim())await setDoc(ref('depots',crypto.randomUUID()),{name:name.trim(),archived:false});await dashboard()},body);
 for(const d of depots){
  const s=el('section','',body);el('h2',d.name+(d.archived?' (archiv)':''),s);
  btn('Editovat depo',async()=>{const name=prompt('Název',d.name);if(name?.trim())await setDoc(ref('depots',d.id),{name:name.trim()},{merge:true});await dashboard()},s);
  const routes=sortRoutes(await list('routes',where('depot','==',d.id)));
  const returnsButton=btn('QR pro vratky',async()=>{const result=await ensureReturnQr({depot:d.id});await previewRouteQr({...d,name:result.depotName},{name:'Příjezd s vratkami',shift:'Vyberte trasu a potvrďte příjezd',qr:result.token,qrKind:'returns'})},s);
  returnsButton.disabled=Boolean(d.archived);
  const exportButton=btn('Export QR kódů',()=>exportDepotQr(d,routes),s);
  exportButton.disabled=routes.length===0;
  if(!routes.length)exportButton.title='Depo nemá žádné trasy.';
  btn(d.archived?'Obnovit depo':'Smazat depo (archivovat)',async()=>{if(!d.archived&&routes.some(r=>!r.archived))throw Error('Nejprve archivujte trasy.');await setDoc(ref('depots',d.id),{archived:!d.archived},{merge:true});await dashboard()},s);
  if(d.archived)continue;
  function editor(source,copy=false){openRouteEditor({source,copy,depotId:d.id,depots,onSave:async(id,fields,old)=>{await saveRoute(id||crypto.randomUUID(),fields,old);await dashboard()}})}
  btn('Nová trasa',()=>editor(),s);
  const scroll=el('div','',s);scroll.className='scroll';
  const table=el('table','',scroll);table.className='route-list';
  const head=el('tr','',el('thead','',table));
  for(const label of ['Trasa','Směna','Přistavení','Výjezd','Stav','Akce'])el('th',label,head);
  const tbody=el('tbody','',table);
  for(const r of routes){
   const row=el('tr','',tbody);
   el('th',r.name,row).scope='row';
   for(const text of [r.shift||'—',r.plannedArrival||'—',r.plannedDeparture||'—',routeStatus(r)])el('td',text,row);
   const actions=el('td','',row);actions.className='route-actions';
   btn('Editovat',()=>editor(r),actions);
   btn('Kopírovat',()=>editor(r,true),actions);
   btn('Zobrazit náhled QR',()=>previewRouteQr(d,r),actions);
   btn(r.archived?'Obnovit':'Smazat (archivovat)',async()=>{await saveRoute(r.id,{...routeFields(r),archived:!r.archived},r);await dashboard()},actions);
   if(!r.archived)btn(r.disabledFrom?'Zrušit deaktivaci':'Deaktivovat od data',async()=>{
    const value=r.disabledFrom?'':prompt('Neaktivní od (RRRR-MM-DD)',day(new Date()));
    if(value===null)return;
    await saveRoute(r.id,{...routeFields(r),disabledFrom:value},r);await dashboard();
   },actions);
  }
 }
}
async function users(body,depots){const s=el('section','',body);el('h2','Nový uživatel',s);const name=input('Jméno',s),login=input('Přihlašovací jméno',s),pw=input('Heslo',s,'password');function rights(parent,selected=[]){return depots.filter(d=>!d.archived).map(d=>{const l=el('label',d.name+' ',parent),c=el('input','',l);c.type='checkbox';c.checked=selected.includes(d.id);return [d.id,c]})}const checks=rights(s);btn('Vytvořit dispečera',async()=>{if(!name.value.trim()||!login.value.trim()||pw.value.length<6)throw Error('Vyplňte jméno, login a heslo (min. 6 znaků).');const cred=await createUserWithEmailAndPassword(secondary,loginEmail(login.value),pw.value);try{await setDoc(ref('users',cred.user.uid),{name:name.value.trim(),login:login.value.trim(),role:'dispatcher',depots:checks.filter(x=>x[1].checked).map(x=>x[0])})}finally{await signOut(secondary)}await dashboard()},s);for(const u of await list('users')){if(u.id===auth.currentUser.uid)continue;const f=el('section','',body);el('h3',u.name||u.login||u.id,f);const c=rights(f,u.depots||[]);btn('Změnit heslo',async()=>{const password=prompt('Nové heslo (min. 6 znaků)');if(password===null)return;await manageUser({uid:u.id,action:'password',password});msg.textContent='Heslo změněno'},f);btn('Smazat uživatele',async()=>{if(!confirm('Trvale smazat účet?'))return;await manageUser({uid:u.id,action:'delete'});await dashboard()},f);btn('Uložit oprávnění',async()=>{await setDoc(ref('users',u.id),{depots:c.filter(x=>x[1].checked).map(x=>x[0])},{merge:true});msg.textContent='Uloženo'},f)}}
async function dashboard(){clearTimeout(timer);const generation=++epoch;root.className='';root.replaceChildren();profile=(await getDoc(ref('users',auth.currentUser.uid))).data();if(!['admin','dispatcher'].includes(profile?.role)){el('p','Bez oprávnění');btn('Odhlásit',()=>signOut(auth));return}const isAdmin=profile.role==='admin';const depots=isAdmin?await list('depots'):(await Promise.all((profile.depots||[]).map(async id=>{const d=await getDoc(ref('depots',id));return d.exists()?{id,...d.data()}:null}))).filter(Boolean);if(generation!==epoch)return;const nav=el('nav','');for(const [v,t] of [['overview','Přehled'],['returns','Vratky'],['settings','Nastavení'],...(isAdmin?[['admin','Depa a trasy'],['users','Uživatelé']]:[])])btn(t,()=>{view=v;return dashboard()},nav);btn('Odhlásit',()=>signOut(auth),nav);const body=el('section','');if(view==='returns')return returnsOverview(body,depots,generation);if(view==='admin')return admin(body,depots);if(view==='users')return users(body,depots);if(view==='settings'){if(isAdmin){await reportingSettings(body);const i=input('Interval (s)',body,'number',(await getDoc(ref('settings','global'))).data()?.refresh||60);btn('Uložit interval',async()=>{if(!Number.isInteger(+i.value)||+i.value<15||+i.value>3600)throw Error('Rozsah 15–3600 s');await setDoc(ref('settings','global'),{refresh:+i.value});msg.textContent='Uloženo'},body);}const old=input('Současné heslo',body,'password'),pw=input('Nové heslo',body,'password');btn('Změnit heslo',async()=>{await reauthenticateWithCredential(auth.currentUser,EmailAuthProvider.credential(auth.currentUser.email,old.value));await updatePassword(auth.currentUser,pw.value);old.value=pw.value='';msg.textContent='Heslo změněno'},body);return}
const available=depots.filter(d=>!d.archived||date!==day(new Date()));if(!available.some(d=>d.id===depot))depot=available[0]?.id||'';select(body,available.map(d=>[d.id,d.name]),depot,v=>{depot=v;dashboard().catch(error)});const dt=input('Datum',body,'date',date);dt.onchange=()=>{date=dt.value;dashboard().catch(error)};const content=el('div','',body);if(!depot){el('p','Žádné dostupné depo.',content);return}let busy=false;async function refresh(){if(busy)return;busy=true;try{const [routes,records]=await Promise.all([list('routes',where('depot','==',depot)),list('loadings',where('depot','==',depot))]);if(generation!==epoch)return;content.replaceChildren();el('p','Aktualizováno '+new Date().toLocaleTimeString('cs-CZ'),content);const selected=records.filter(r=>r.arrival&&day(r.arrival.toDate())===date).sort((a,b)=>a.arrival.toMillis()-b.arrival.toMillis());const rows=selected.filter(x=>{const r=routes.find(y=>y.id===x.route);return !r?.disabledFrom||date<r.disabledFrom}).map(r=>[routes.find(x=>x.id===r.route),r]);for(const r of routes.filter(r=>!r.archived&&(!r.disabledFrom||date<r.disabledFrom)&&!selected.some(x=>x.route===r.id)))rows.push([r,null]);const headers=['Trasa','SPZ','Plán příjezdu','Příjezd','Odchylka','Plán výjezdu','Odjezd','Odchylka','Stav'];const table=el('table','',el('div','',content));table.parentElement.className='scroll';const h=el('tr','',table);headers.forEach(x=>el('th',x,h));function delta(t,p,base){if(!t||!p)return '—';const [hh,mm]=p.split(':').map(Number),[ah,am]=clock(t).split(':').map(Number);const days=Math.round((Date.parse(day(t.toDate()))-Date.parse(base))/86400000);const n=days*1440+ah*60+am-hh*60-mm;return (n>0?'+':'')+n+' min'}const data=rows.map(([r,x])=>{const a=x?x.plannedArrival:r.plannedArrival,b=x?x.plannedDeparture:r.plannedDeparture;const base=x?day(x.arrival.toDate()):date;const endBase=a&&b&&b<a?new Date(Date.parse(base)+86400000).toISOString().slice(0,10):base;return [x?.routeName||r?.name||x?.route,x?.plate||'—',a||'—',clock(x?.arrival),delta(x?.arrival,a,base),b||'—',clock(x?.departure),delta(x?.departure,b,endBase),x?(x.active?'Nakládka':'Ukončeno'):'Čeká']}).sort((a,b)=>compareRouteNames(a[0],b[0]));for(const row of data){const tr=el('tr','',table);const now=new Date(),today=day(now),hm=new Intl.DateTimeFormat('cs-CZ',{timeZone:'Europe/Prague',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);const passed=(p,d)=>p!=='—'&&(d<today||(d===today&&p<hm));const endDate=row[2]!=='—'&&row[5]<row[2]?new Date(Date.parse(date)+86400000).toISOString().slice(0,10):date;const late=row[4].startsWith('+')||row[7].startsWith('+')||(row[3]==='—'&&passed(row[2],date))||(row[6]==='—'&&passed(row[5],endDate));tr.className=late?'late':row[8]==='Čeká'?'waiting':row[8]==='Nakládka'?'loading':row[5]==='—'?'unplanned':'done';if(late)row[8]+=' · Zpoždění';row.forEach((x,i)=>{const td=el('td',x,tr);if([4,7].includes(i)&&x!=='—')td.style.color=x.startsWith('+')?'#b42318':'#16713b'})}btn('Export CSV',()=>{const csv='\ufeff'+[headers,...data].map(r=>r.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv]));a.download='route-monitor-'+date+'.csv';a.click();URL.revokeObjectURL(a.href)},content)}finally{busy=false}}async function cycle(){await refresh();if(generation!==epoch)return;const seconds=(await getDoc(ref('settings','global'))).data()?.refresh||60;if(generation===epoch)timer=setTimeout(()=>cycle().catch(error),Math.max(15,Math.min(3600,seconds))*1000)}await cycle()}
async function reportingSettings(body){
 const section=el('section','',body);el('h2','Denní report e-mailem přes Gmail',section);
 el('p','Každý den v 8:00 (Praha), aktuální den od 00:00 do 08:00. Samostatný souhrn za každé depo, včetně počtu vratek. Bez upozornění na jednotlivé vratky.',section);
 const settings=(await getDoc(ref('settings','gmailReporting'))).data()||{};
 const enabled=input('Zapnout denní souhrny e-mailem',section,'checkbox');enabled.checked=settings.enabled===true;
 const plates=input('Zahrnout SPZ do reportu',section,'checkbox');plates.checked=settings.includePlates===true;
 el('p','Zapínejte až po nastavení Gmailu a příjemců na serveru. Heslo se do aplikace nevkládá. Uložením nastavení se vypne původní Teams odesílání.',section);
 btn('Uložit nastavení reportu',async()=>{await setDoc(ref('settings','reporting'),{enabled:false},{merge:true});await setDoc(ref('settings','gmailReporting'),{enabled:enabled.checked,includePlates:plates.checked,period:'today',timeZone:'Europe/Prague',time:'08:00'});msg.textContent='Nastavení uloženo. Odesílání vyžaduje nasazenou serverovou funkci a serverové nastavení Gmailu.'},section);
}
async function returnsOverview(body,depots,generation){
 el('h2','Evidence příjezdů s vratkami',body);
 if(!depots.some(d=>d.id===depot))depot=depots[0]?.id||'';
 const depotLabel=el('label','Depo ',body);
 select(depotLabel,depots.map(d=>[d.id,d.name+(d.archived?' (archiv)':'')]),depot,v=>{depot=v;dashboard().catch(error)});
 const dt=input('Datum',body,'date',date);dt.onchange=()=>{date=dt.value;dashboard().catch(error)};
 const content=el('div','',body);
 if(!depot){el('p','Žádné dostupné depo.',content);return}
 async function cycle(){
  const records=(await list('returns',where('depot','==',depot))).filter(record=>record.arrival&&day(record.arrival.toDate())===date)
   .sort((a,b)=>compareRouteNames(a.routeName,b.routeName)||a.arrival.toMillis()-b.arrival.toMillis());
  if(generation!==epoch)return;
  content.replaceChildren();
  el('p','Počet příjezdů s vratkami: '+records.length,content);
  const scroll=el('div','',content);scroll.className='scroll';
  const table=el('table','',scroll),head=el('tr','',table);
  for(const label of ['Trasa','Směna','Příjezd s vratkami'])el('th',label,head);
  for(const record of records){const row=el('tr','',table);for(const text of [record.routeName,record.shift||'—',clock(record.arrival)])el('td',text,row)}
  if(!records.length)el('p','Pro vybrané datum nejsou zaznamenané příjezdy s vratkami.',content);
  btn('Export vratek CSV',()=>downloadReturnsCsv(records,date,clock),content);
  el('small','Aktualizováno '+new Date().toLocaleTimeString('cs-CZ'),content);
  const seconds=(await getDoc(ref('settings','global'))).data()?.refresh||60;
  if(generation===epoch)timer=setTimeout(()=>cycle().catch(error),Math.max(15,Math.min(3600,seconds))*1000);
 }
 await cycle();
}
function error(e){msg.textContent=e.message}onAuthStateChanged(auth,async u=>{clearTimeout(timer);++epoch;try{if(token||returnsToken){if(!u){await signInAnonymously(auth);return}if(returnsToken)await returnsDriver({root,token:returnsToken,getRoutes:getReturnRoutes,recordReturn});else await driver()}else if(!u||u.isAnonymous)login();else {date=day(new Date());view='overview';await dashboard()}}catch(e){error(e)}});
