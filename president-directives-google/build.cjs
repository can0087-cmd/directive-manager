const fs=require('node:fs'),path=require('node:path');
const dir=__dirname, source=path.join(dir,'..','president-directives','dist');
const read=n=>fs.readFileSync(path.join(source,n),'utf8');
let core=read('core.js');
const serverCore=core.replaceAll('structuredClone(', 'clone_(').replace('})(globalThis);','})(globalThis);');
fs.writeFileSync(path.join(dir,'Core.gs'),'function clone_(v){return JSON.parse(JSON.stringify(v));}\n'+serverCore);
let app=read('app.js');
const start=app.indexOf('try{state=C.read(localStorage);');
const end=app.indexOf('function showStorageError',start);
app=app.slice(0,start)+`state=C.blank();blocked=true;\nlet cloudBusy=false,cloudConflict=false,cloudReady=false,cloudEmail='',cloudOwner=false,pendingSave=null;\n`+app.slice(end);
const pstart=app.indexOf('function persist('),pend=app.indexOf('function item(',pstart);
app=app.slice(0,pstart)+`function rpc(name,...args){return new Promise((resolve,reject)=>google.script.run.withSuccessHandler(value=>{try{resolve(JSON.parse(value));}catch(e){reject(e);}}).withFailureHandler(reject)[name+'Wire'](...args.map(value=>JSON.stringify(value))));}
function cloudLabel(text){$('#cloud-status').textContent=text;}
async function refreshShared(){
 if(cloudBusy)return;if($('#modal').open){toast('입력 중인 내용을 보관하고 창을 닫은 뒤 최신 자료를 불러오세요.');return;}
 cloudBusy=true;document.body.classList.add('cloud-busy');cloudLabel('자료 불러오는 중');
 try{const result=await rpc('loadState');state=C.validate(result.state);cloudEmail=result.email;cloudOwner=result.isOwner;cloudReady=true;blocked=false;cloudConflict=false;pendingSave=null;$('#storage-error').hidden=true;render();cloudLabel('공용 저장소 연결됨 · '+cloudEmail);}
 catch(e){blocked=true;showStorageError('공용 자료를 불러오지 못했습니다. '+e.message);cloudLabel('연결 확인 필요');}
 finally{cloudBusy=false;document.body.classList.remove('cloud-busy');}
}
async function persist(next){
 if(blocked||cloudConflict){toast('입력내용을 보관하고 창을 닫은 뒤 최신 자료를 불러오세요.');return false;}
 if(cloudBusy)return false;
 cloudBusy=true;document.body.classList.add('cloud-busy');cloudLabel('공용 시트에 저장 중');
 const proposed=JSON.stringify(next);
 const retry=pendingSave&&pendingSave.expectedRevision===state.revision&&pendingSave.proposed===proposed;
 const request=retry?pendingSave:{state:next,expectedRevision:state.revision,requestId:C.uuid(),proposed};pendingSave=request;
 try{const result=await rpc('saveState',{state:request.state,expectedRevision:request.expectedRevision,requestId:request.requestId});state=C.validate(result.state);pendingSave=null;$('#storage-error').hidden=true;render();cloudLabel('공용 시트 저장 완료 · '+cloudEmail);return true;}
 catch(e){cloudConflict=String(e.message).includes('CONFLICT:');showStorageError('저장을 확인하지 못했습니다. 입력내용은 화면에 남아 있습니다. '+e.message);cloudLabel(cloudConflict?'다른 직원의 변경 확인 필요':'저장 확인 필요');return false;}
 finally{cloudBusy=false;document.body.classList.remove('cloud-busy');}
}
async function transaction(fn){let next=structuredClone(state);try{fn(next);return await persist(next);}catch(e){toast(e.message);return false;}}
`+app.slice(pend);
// Every mutation awaits the server before closing an editor or showing success.
app=app.replace(/(?<!function )\btransaction\(/g,'await transaction(').replace(/(?<!function )\bpersist\(/g,'await persist(').replaceAll('await await ','await ');
for(const name of ['submitEditor','applyImport','sample','removeItem','restoreItem','purge']) app=app.replace('function '+name+'(','async function '+name+'(');
app=app.replace("document.addEventListener('click',e=>{","document.addEventListener('click',async e=>{").replace("document.addEventListener('change',e=>{","document.addEventListener('change',async e=>{").replace("document.addEventListener('submit',e=>{","document.addEventListener('submit',async e=>{");
app=app.replace("const b=e.target.closest('button,a.brand');if(!b)return;","const b=e.target.closest('button,a.brand');if(!b)return;\n if(b.dataset.action==='refresh-cloud'){await refreshShared();return;}\n if(cloudBusy){toast('저장 또는 불러오기가 끝날 때까지 기다려 주세요.');return;}\n if(!cloudReady&&b.dataset.action!=='help'){toast('공용 저장소 연결 후 이용하세요.');return;}");
app=app.replace("e.preventDefault();const form=e.target,values=Object.fromEntries(new FormData(form));","e.preventDefault();if(cloudBusy||!cloudReady)return;const form=e.target,values=Object.fromEntries(new FormData(form));");
app=app.replace("const el=e.target;const map=","const el=e.target;if(cloudBusy||!cloudReady)return;const map=");
app=app.replace('else ok=await persist(next);','else ok=await persist(next);');
// A failed initial read never authorizes replacing a shared database.
const blockedStart=app.indexOf('  if(blocked){const raw=JSON.stringify');
const blockedEnd=app.indexOf('\n  if(ok)',blockedStart);
app=app.slice(0,blockedStart)+"  if(blocked)throw Error('공용 저장소에 먼저 연결하세요.');ok=await persist(next);"+app.slice(blockedEnd);
app=app.replace("case'raw-backup':download('읽기오류_원본데이터_'+C.today()+'.txt',localStorage.getItem(C.key)||'','text/plain');break;","case'raw-backup':toast('관리자에게 공용 저장소 확인을 요청하세요.');break;");
app=app.replace("새 기기에서는 백업 파일을 복원해야 합니다.","새 기기에서는 같은 Google 계정으로 접속해 공용 자료를 불러오세요.");
app=app.replaceAll('작성한 내용은 이 기기·브라우저에 저장됩니다.','작성한 내용은 공용 Google 스프레드시트에 저장됩니다.');
app=app.replace('이 주소를 연 기기·브라우저에만 저장됩니다. PC와 휴대전화, 다른 브라우저, 다른 사이트 주소 사이에 자동 동기화되지 않습니다. 브라우저 데이터 삭제 또는 시크릿 모드 종료로 데이터가 사라질 수 있으니 정기적으로 백업하세요.','직원들이 같은 공용 자료를 사용합니다. 다른 직원의 변경은 최신 자료 불러오기를 누르면 반영됩니다. 수정 중 충돌하면 입력내용을 보관하고 다시 불러오세요. 영구 삭제와 전체 교체는 관리자만 가능합니다.');
app=app.replace('각 기기·브라우저·주소별로 독립 저장됩니다. 공유 목록과 자동 동기화는 지원하지 않습니다. 브라우저 데이터를 지우기 전 꼭 백업하세요.','공용 Google 스프레드시트에 저장됩니다. 다른 직원의 변경은 최신 자료 불러오기로 확인하세요. 시트 표를 직접 수정하지 말고 이 앱에서 변경해 주세요.');
app=app.replace("<small>${esc(C.time(h.at))}</small>","<small>${esc(C.time(h.at))} · ${esc(h.actor||'기존 기록')}</small>");
app=app.replace("<small>${esc(C.time(l.at))}</small>","<small>${esc(C.time(l.at))} · ${esc(l.actor||'기존 기록')}</small>");
app=app.replace("function backup(){if(blocked)","function backup(){if(!cloudReady)");
// Sample notifications must also wait for an acknowledged save.
app=app.replace('await transaction(d=>{const examples=', 'const saved=await transaction(d=>{const examples=').replace("}});toast('가상 예시를 추가했습니다.","}});if(saved)toast('가상 예시를 추가했습니다.");
const storageListener=app.indexOf("window.addEventListener('storage'");
app=app.slice(0,storageListener)+"render();\nrefreshShared();\n";
app=app.replace("if(modalDirty){e.preventDefault();e.returnValue='';}","if(modalDirty||cloudBusy){e.preventDefault();e.returnValue='';}");
// Reject an unexpected leftover browser storage path at build time.
if(app.includes('localStorage'))throw Error('Local storage reference remains');
new (require('node:vm').Script)(app);
fs.writeFileSync(path.join(dir,'client.generated.js'),app);
let html=read('index.html').replace(/<link rel="icon"[^>]*>/,'').replace('<link rel="stylesheet" href="style.css">','<style>'+read('style.css')+'\n.cloud-busy{cursor:progress}.cloud-busy button,.cloud-busy input,.cloud-busy select,.cloud-busy textarea{pointer-events:none}#cloud-status{font-size:13px;overflow-wrap:anywhere}</style>');
html=html.replace(/<script src="core.js" defer><\/script><script src="app.js" defer><\/script>/,'<base target="_top">');
html=html.replace('이 브라우저에 저장','Google 공용 저장소').replace('첫 버전 · 개인별 독립 관리','직원 공동 관리').replace('기기·브라우저 간 자동 동기화는 제공하지 않습니다.','Google 계정별 접근 권한을 확인합니다.');
html=html.replace('<section class="workspace" id="view"></section>','<div class="workspace" style="padding-bottom:0"><div class="actions"><button class="btn" data-action="refresh-cloud">최신 자료 불러오기</button><span id="cloud-status" role="status">Google 연결 준비 중</span></div></div><section class="workspace" id="view"></section>');
html=html.replace('</body>','<script>'+core+'\n'+app+'</script></body>');
fs.writeFileSync(path.join(dir,'Index.html'),html);
console.log('Apps Script client and shared validation generated.');
