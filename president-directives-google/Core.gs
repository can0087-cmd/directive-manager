function clone_(v){return JSON.parse(JSON.stringify(v));}
(function(root){
'use strict';
const STATUSES=['미착수','진행 중','회신 대기','보류','완료','취소'];
const PRIORITIES=['일반','중요','긴급'];
const TYPES=['최초 업무 요청','진행상황 확인','완료예정일 확인','기한 경과 후 진행 확인','보완 요청','총장 보고용 진행현황 요약'];
const APP='president-directives';
const fields=['title','content','instructionDate','department','coDepartment','assignee','priority','status','dueDate','dueNote','nextDate','request','remarks','reason','completedDate','result'];
const labels={title:'제목',content:'지시내용',instructionDate:'지시일자',department:'담당부서',coDepartment:'협조부서',assignee:'담당자',priority:'우선순위',status:'진행상태',dueDate:'완료예정일',dueNote:'예상 시기',nextDate:'다음 확인일',request:'부서에 요청할 조치',remarks:'비고',reason:'보류·취소 사유',completedDate:'실제 완료일',result:'처리 결과'};
const key='cwnu-directives-v1';
function today(value=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));}
function time(value=new Date()){return new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));}
function uuid(){return globalThis.crypto?.randomUUID?.()||('id-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
function blank(){return {app:APP,version:1,revision:0,savedAt:null,departments:[],items:[]};}
function done(r){return r.status==='완료'||r.status==='취소';}
function overdue(r,date=today()){return !r.deletedAt&&!done(r)&&!!r.dueDate&&r.dueDate<date;}
function followDue(r,date=today()){return !r.deletedAt&&!done(r)&&!!r.nextDate&&r.nextDate<=date;}
function recordNumber(items,date=today()){let p='DIR-'+date.replaceAll('-','')+'-';let n=1;const used=new Set(items.map(r=>r.number));while(used.has(p+String(n).padStart(3,'0')))n++;return p+String(n).padStart(3,'0');}
function history(event,detail,at=new Date().toISOString()){return {id:uuid(),at,event,detail};}
function create(values,items=[],now=new Date().toISOString()){
 let r={id:uuid(),number:recordNumber(items,today(now)),createdAt:now,updatedAt:now,deletedAt:null,demo:false,logs:[],deliveries:[],history:[],draft:''};
 fields.forEach(f=>r[f]=String(values[f]||'').trim());r.priority=r.priority||'일반';r.status=r.status||'미착수';
 r.history.push(history('지시사항 등록','새 지시사항을 등록했습니다.',now));validateRecord(r);return r;
}
function update(old,values,changeReason='',now=new Date().toISOString()){
 const r=clone_(old);const changes=[];
 fields.forEach(f=>{if(Object.hasOwn(values,f)){const v=String(values[f]||'').trim();if(r[f]!==v){changes.push(labels[f]+': '+(r[f]||'미입력')+' → '+(v||'미입력'));r[f]=v;}}});
 if(old.status==='완료'&&r.status!=='완료'){
  changes.push('이전 완료 기록 보존: '+old.completedDate+' / '+old.result);r.completedDate='';r.result='';
 }
 if(changes.length){r.updatedAt=now;r.history.push(history('항목 변경',changes.join('\n')+(changeReason.trim()?'\n변경 사유: '+changeReason.trim():''),now));}
 validateRecord(r);return r;
}
function dateValid(v){if(v==='')return true;if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===v;}
function string(v,name,max=12000,empty=true){if(typeof v!=='string'||v.length>max||(!empty&&!v.trim()))throw Error(name+' 값이 올바르지 않습니다.');return v;}
function iso(v,name){if(typeof v!=='string'||v.length>40||!/^\d{4}-\d{2}-\d{2}T/.test(v)||!Number.isFinite(Date.parse(v)))throw Error(name+' 시각이 올바르지 않습니다.');}
function list(v,name,max=10000){if(!Array.isArray(v)||v.length>max)throw Error(name+' 목록 형식 또는 개수를 확인하세요.');}
function validateRecord(r){
 if(!r||typeof r!=='object')throw Error('지시사항 형식이 올바르지 않습니다.');
 string(r.id,'식별자',120,false);if(!/^[A-Za-z0-9-]+$/.test(r.id))throw Error('식별자 형식이 올바르지 않습니다.');string(r.number,'관리번호',100,false);if(!/^DIR-[A-Za-z0-9-]+$/.test(r.number))throw Error('관리번호 형식이 올바르지 않습니다.');
 fields.forEach(f=>string(r[f],labels[f],f==='title'?300:12000));if(!r.title.trim()||!r.content.trim())throw Error('제목과 지시내용을 입력하세요.');
 if(!STATUSES.includes(r.status)||!PRIORITIES.includes(r.priority))throw Error('진행상태 또는 우선순위가 올바르지 않습니다.');
 ['instructionDate','dueDate','nextDate','completedDate'].forEach(f=>{if(!dateValid(r[f]))throw Error(labels[f]+' 날짜가 올바르지 않습니다.');});
 if(r.status==='완료'&&(!r.completedDate||!r.result.trim()))throw Error('완료 처리 시 실제 완료일과 처리 결과를 입력하세요.');
 if(r.completedDate&&r.completedDate>today())throw Error('실제 완료일은 미래 날짜로 입력할 수 없습니다.');
 iso(r.createdAt,'등록');iso(r.updatedAt,'수정');if(r.deletedAt!==null)iso(r.deletedAt,'삭제');
 if(typeof r.demo!=='boolean')throw Error('예시 여부가 올바르지 않습니다.');string(r.draft,'전달문');
 list(r.history,'변경 이력');list(r.logs,'진행 기록');list(r.deliveries,'전달 기록');
 r.history.forEach(h=>{string(h.id,'이력 ID',120,false);iso(h.at,'이력');string(h.event,'이력 제목',300,false);string(h.detail,'이력 내용',100000);});
 r.logs.forEach(l=>{string(l.id,'진행 ID',120,false);iso(l.at,'진행');['content','reply','nextAction','nextDate'].forEach(f=>string(l[f],'진행 기록'));if(!l.content.trim()||!dateValid(l.nextDate))throw Error('진행내용 또는 다음 확인일을 확인하세요.');});
 r.deliveries.forEach(d=>{string(d.id,'전달 ID',120,false);string(d.method,'전달 수단',100,false);iso(d.at,'전달');iso(d.recordedAt,'기록');});
 return r;
}
function validate(data){
 if(!data||data.app!==APP||data.version!==1)throw Error('이 앱의 버전 1 백업 파일이 아닙니다.');
 if(!Number.isSafeInteger(data.revision)||data.revision<0)throw Error('저장 버전이 올바르지 않습니다.');
 if(data.savedAt!==null)iso(data.savedAt,'저장');
 list(data.departments,'부서',300);data.departments.forEach(d=>string(d,'부서명',100,false));if(new Set(data.departments).size!==data.departments.length)throw Error('중복된 부서명이 있습니다.');
 list(data.items,'지시사항',2000);const ids=new Set(),numbers=new Set();
 data.items.forEach(r=>{validateRecord(r);if(ids.has(r.id)||numbers.has(r.number))throw Error('백업 파일 안에 중복된 식별자 또는 관리번호가 있습니다.');ids.add(r.id);numbers.add(r.number);});
 return clone_(data);
}
function merge(current,incoming){
 validate(current);validate(incoming);const result=clone_(current);let skipped=0,renumbered=0,added=0;
 const ids=new Set(result.items.map(r=>r.id));
 incoming.items.forEach(x=>{if(ids.has(x.id)){skipped++;return;}const r=clone_(x);if(result.items.some(y=>y.number===r.number)){const old=r.number;r.number=recordNumber(result.items);r.history.push(history('병합 시 관리번호 변경',old+' → '+r.number));renumbered++;}ids.add(r.id);result.items.push(r);added++;});
 result.departments=[...new Set([...result.departments,...incoming.departments])];validate(result);return {data:result,skipped,renumbered,added};
}
function read(storage){const raw=storage.getItem(key);return raw===null?blank():validate(JSON.parse(raw));}
function save(storage,data,expectedRevision){
 validate(data);const current=read(storage);if(current.revision!==expectedRevision)throw Error('다른 창에서 변경된 내용이 있습니다. 새로고침 후 다시 시도하세요.');
 const next=clone_(data);next.revision=expectedRevision+1;next.savedAt=new Date().toISOString();
 storage.setItem(key,JSON.stringify(next));return next;
}
function filtered(data,options={},date=today()){
 const q=(options.query||'').toLocaleLowerCase();
 let rows=data.items.filter(r=>options.trash?!!r.deletedAt:!r.deletedAt).filter(r=>!options.hideDone||!done(r)).filter(r=>!options.status||r.status===options.status).filter(r=>!options.department||r.department===options.department).filter(r=>!options.priority||r.priority===options.priority).filter(r=>!options.overdue||overdue(r,date)).filter(r=>!q||[r.title,r.content,r.department,r.assignee,r.number].join(' ').toLocaleLowerCase().includes(q));
 return rows.sort(options.sort==='due'?(a,b)=>(a.dueDate||'9999').localeCompare(b.dueDate||'9999')||b.updatedAt.localeCompare(a.updatedAt):(a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
function message(r,opts={}){
 const kind=opts.type||TYPES[0], intro=opts.source?'총장님 지시사항과 관련하여 요청드립니다.':'관련 업무 검토 요청드립니다.';
 const to=r.assignee?`${r.assignee}님, 안녕하세요.`:r.department?`${r.department} 담당자님, 안녕하세요.`:'안녕하세요.';
 const body=`[${r.title}]\n${to}\n${intro}\n\n${r.content}`;
 const action=r.request?`\n\n요청사항: ${r.request}`:'';
 const due=r.dueDate?`\n현재 관리 중인 완료예정일은 ${r.dueDate}입니다. 일정 가능 여부도 함께 확인 부탁드립니다.`:r.dueNote?`\n예상 완료 시기는 ‘${r.dueNote}’로 기록되어 있습니다. 구체적인 완료 가능 일정을 확인 부탁드립니다.`:'\n완료 가능한 일정을 함께 알려주시면 감사하겠습니다.';
 const reply=opts.replyBy?`\n회신 요청일: ${opts.replyBy}`:'';
 const latest=r.logs.at(-1);
 if(kind===TYPES[5])return `[총장 보고용 진행현황]\n관리번호: ${r.number}\n지시사항: ${r.title}\n내용: ${r.content}\n담당부서: ${r.department||'확인 필요'}\n진행상태: ${r.status}\n완료예정일: ${r.dueDate||r.dueNote||'일정 미정'}\n최근 진행내용: ${latest?.content||'등록된 진행 기록 없음'}\n부서 회신: ${latest?.reply||'등록된 회신 없음'}\n다음 조치: ${latest?.nextAction||'확인 필요'}${r.status==='완료'?`\n실제 완료일: ${r.completedDate}\n처리 결과: ${r.result}`:''}`;
 let text=body;
 if(kind===TYPES[0])text+=action+due+'\n검토 후 진행 계획을 회신 부탁드립니다.';
 if(kind===TYPES[1])text+='\n\n현재 진행상황과 남은 조치사항을 확인하여 회신 부탁드립니다.'+due;
 if(kind===TYPES[2])text+='\n\n본 업무의 완료 가능한 일정을 확인 부탁드립니다.'+(r.dueDate?'\n현재 관리 중인 완료예정일은 '+r.dueDate+'입니다. 변동이 있다면 알려주시기 바랍니다.':'');
 if(kind===TYPES[3])text+='\n\n'+(overdue(r)?`현재 관리 중인 완료예정일(${r.dueDate})이 경과하여 진행상황을 확인하고자 합니다.`:'진행상황을 확인하고자 합니다.')+'\n현재 진행상황과 조정이 필요한 완료예정일을 알려주시기 바랍니다.';
 if(kind===TYPES[4])text+='\n\n'+(opts.supplement?'다음 사항의 보완을 요청드립니다.\n'+opts.supplement:'보완이 필요한 사항은 별도로 확인 후 안내드리겠습니다.');
 return text+reply+'\n\n감사합니다.';
}
const api={STATUSES,PRIORITIES,TYPES,APP,fields,labels,key,today,time,uuid,blank,done,overdue,followDue,recordNumber,history,create,update,dateValid,validate,validateRecord,merge,read,save,filtered,message};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.Directives=api;
})(globalThis);
