'use strict';
const C=Directives,$=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state,blocked=false,page='list',filters={query:'',status:'',department:'',priority:'',sort:'updated',hideDone:false,overdue:false},draftContext=null,modalDirty=false,lastFocus=null;
state=C.blank();blocked=true;
let cloudBusy=false,cloudConflict=false,cloudReady=false,cloudEmail='',cloudOwner=false,pendingSave=null;
function showStorageError(message){const el=$('#storage-error');el.hidden=false;el.textContent=message;}
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
function rpc(name,...args){return new Promise((resolve,reject)=>google.script.run.withSuccessHandler(value=>{try{resolve(JSON.parse(value));}catch(e){reject(e);}}).withFailureHandler(reject)[name+'Wire'](...args.map(value=>JSON.stringify(value))));}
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
function item(id){return state.items.find(r=>r.id===id);}
function active(){return state.items.filter(r=>!r.deletedAt);}
function badge(status){const cls={'미착수':'','진행 중':'blue','회신 대기':'orange','보류':'purple','완료':'green','취소':''}[status];return `<span class="badge ${cls}">${esc(status)}</span>`;}
function dueBadge(r){return `${C.overdue(r)?'<span class="badge red tiny">기한 경과</span>':''} ${C.followDue(r)?'<span class="badge orange tiny">다음 확인일 도래</span>':''}`;}
function options(values,selected,empty){return (empty!==undefined?`<option value="">${esc(empty)}</option>`:'')+values.map(v=>`<option value="${esc(v)}" ${selected===v?'selected':''}>${esc(v)}</option>`).join('');}
function head(title,desc,actions='',eyebrow='PRESIDENT’S OFFICE'){return `<div class="page-head"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p>${desc}</p></div><div class="actions">${actions}</div></div>`;}
function render(){
 $('#today').textContent=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(new Date());
 $('#trash-count').textContent=state.items.filter(r=>r.deletedAt).length;
 document.querySelectorAll('.nav[data-page]').forEach(b=>{b.classList.toggle('active',b.dataset.page===page);b.setAttribute('aria-current',b.dataset.page===page?'page':'false');});
 $('#view').innerHTML=page==='settings'?settingsPage():listPage(page==='trash');
}
function listPage(trash){
 const rows=C.filtered(state,{...filters,trash,hideDone:trash?false:filters.hideDone});const all=active();
 let html=head(trash?'휴지통':'총장 지시사항',trash?'삭제한 항목은 복구할 수 있습니다. 영구 삭제하면 되돌릴 수 없습니다.':'지시부터 완료까지, 놓치는 일 없이 한곳에서 관리하세요.',trash?`<button class="btn danger" data-action="purge-all" ${state.items.some(r=>r.deletedAt)?'':'disabled'}>휴지통 비우기</button>`:`<button class="btn secondary-action" data-action="backup">백업 내려받기</button><button class="btn primary" data-action="new"><span aria-hidden="true">＋</span> 새 지시사항</button>`);
 if(!trash){let stats=[['전체',all.length,''],...C.STATUSES.filter(s=>s!=='취소').map(s=>[s,all.filter(r=>r.status===s).length,s]),['기한 경과',all.filter(r=>C.overdue(r)).length,'overdue']];html+=`<div class="stats" aria-label="전체 지시사항 현황">${stats.map(([label,n,key])=>`<button class="stat ${key==='overdue'?'warn':''} ${(key==='overdue'?filters.overdue:key?filters.status===key:!filters.overdue&&!filters.status)?'active':''}" data-stat="${esc(key)}"><span>${label}</span><strong>${n}</strong></button>`).join('')}</div>`;}
 html+=`<div class="panel"><div class="panel-head"><h2>${trash?'삭제된 지시사항':'업무 목록'}<span class="count">${rows.length}건</span></h2>${!trash?`<label class="checkbox"><input type="checkbox" id="hide-done" ${filters.hideDone?'checked':''}>완료·취소 숨기기</label>`:''}</div>
 <div class="filters"><label class="sr-only" for="search">지시사항 검색</label><input id="search" class="search" type="search" placeholder="지시사항, 부서, 담당자 검색" value="${esc(filters.query)}"><select id="status-filter" aria-label="진행상태 필터">${options(C.STATUSES,filters.status,'전체 상태')}</select><select id="department-filter" aria-label="부서 필터">${options([...new Set([...state.departments,...state.items.map(r=>r.department).filter(Boolean)])].sort(),filters.department,'전체 부서')}</select><select id="priority-filter" aria-label="우선순위 필터">${options(C.PRIORITIES,filters.priority,'전체 중요도')}</select><select id="sort-filter" aria-label="정렬"><option value="updated" ${filters.sort==='updated'?'selected':''}>최근 수정순</option><option value="due" ${filters.sort==='due'?'selected':''}>완료예정일순</option></select><button class="btn ghost reset" data-action="reset-filter">초기화</button></div>`;
 if(rows.length){html+=`<div class="table-wrap"><table><thead><tr><th style="width:30%">지시사항</th><th>담당부서</th><th>진행상태</th><th>완료예정일</th><th>최근 진행내용</th><th>전달</th></tr></thead><tbody>${rows.map(r=>row(r,trash)).join('')}</tbody></table></div><div class="card-list">${rows.map(r=>card(r,trash)).join('')}</div>`;}
 else html+=`<div class="empty"><div class="empty-icon" aria-hidden="true">▤</div><h3>${trash?'휴지통이 비어 있습니다':all.length?'조건에 맞는 지시사항이 없습니다':'첫 지시사항을 등록해 보세요'}</h3><p>${trash?'삭제한 지시사항은 이곳에서 복구할 수 있습니다.':all.length?'검색어나 필터를 바꾸어 다시 확인해 주세요.':'키워드로 시작해도 괜찮습니다.<br>담당부서와 일정은 확인되는 대로 채워 넣으세요.'}</p><div class="actions">${!trash?all.length?'<button class="btn" data-action="reset-filter">필터 초기화</button>':'<button class="btn primary" data-action="new">새 지시사항 등록</button><button class="btn" data-action="sample">가상 예시로 살펴보기</button>':''}</div></div>`;
 html+=`<div class="list-foot"><span>${trash?'휴지통 항목도 전체 백업에 포함됩니다.':'작성한 내용은 공용 Google 스프레드시트에 저장됩니다.'}</span><span>${state.savedAt?'최근 저장 '+esc(C.time(state.savedAt)):'아직 저장된 항목 없음'}</span></div></div>`;
 if(!trash)html+=`<div class="below-note"><div><strong>문구 작성과 실제 전달은 따로 기록합니다.</strong><br>지시사항을 선택하면 부서에 보낼 문구를 만들고 진행 이력을 남길 수 있습니다.</div><button class="btn small" data-action="help">사용 안내</button></div>`;
 return html;
}
function taskInfo(r){return `<button class="task-title" data-detail="${r.id}">${r.demo?'<span class="badge orange tiny">가상 예시</span> ':''}${esc(r.title)}</button><div class="meta">${esc(r.number)} · 지시일 ${esc(r.instructionDate||'미입력')}</div>${r.priority!=='일반'?`<span class="badge ${r.priority==='긴급'?'red':'orange'} tiny">${r.priority}</span>`:''}`;}
function dueInfo(r,trash){return `<button class="date-edit" data-edit-date="${r.id}" ${trash?'disabled':''}>${esc(r.dueDate||r.dueNote||'일정 미정')}</button>${!r.dueDate&&r.dueNote?'<div class="meta">정확한 날짜 미정</div>':''}<div style="margin-top:7px">${dueBadge(r)}</div>`;}
function statusControl(r,trash){return trash?badge(r.status):`<select class="row-status" data-quick-status="${r.id}" aria-label="${esc(r.title)} 진행상태">${options(C.STATUSES,r.status)}</select>`;}
function row(r,trash){return `<tr><td>${taskInfo(r)}</td><td>${esc(r.department||'미지정')}<div class="meta">${esc(r.assignee)}</div></td><td>${statusControl(r,trash)}</td><td class="due-cell">${dueInfo(r,trash)}</td><td><div class="summary">${esc(r.logs.at(-1)?.content||'등록된 기록 없음')}</div></td><td>${trash?`<button class="btn small" data-restore="${r.id}">복구</button>`:r.deliveries.length?'<span class="badge green">전달 기록 있음</span>':'<span class="meta">미기록</span>'}</td></tr>`;}
function card(r,trash){return `<article class="mobile-card">${taskInfo(r)}<div class="card-line"><span>${esc(r.department||'담당부서 미지정')}</span>${statusControl(r,trash)}</div><div class="card-line">${dueInfo(r,trash)}${trash?`<button class="btn small" data-restore="${r.id}">복구</button>`:`<span class="meta">${r.deliveries.length?'전달 기록 있음':'전달 미기록'}</span>`}</div><div class="summary">${esc(r.logs.at(-1)?.content||'등록된 진행 기록 없음')}</div></article>`;}
function settingsPage(){return head('부서 설정 · 백업','데이터를 안전하게 보관하고, 자주 사용하는 부서를 관리하세요.','', 'YOUR WORKSPACE')+`
 <div class="grid-two"><section class="panel"><div class="panel-head"><h2>담당부서 목록</h2></div><div class="panel-body"><p class="help">실제 사용하는 부서명을 직접 추가하세요. 등록 화면에서도 직접 입력할 수 있습니다.</p><form id="department-form" class="actions"><label class="sr-only" for="new-department">추가할 부서명</label><input id="new-department" name="name" placeholder="부서명 입력" maxlength="100" required style="flex:1;min-width:140px"><button class="btn primary">추가</button></form><div class="chips">${state.departments.map((d,i)=>`<span class="chip">${esc(d)}<button data-dept-edit="${i}" aria-label="${esc(d)} 이름 수정">수정</button><button data-dept-remove="${i}" aria-label="${esc(d)} 목록에서 제거">×</button></span>`).join('')||'<p class="help">아직 등록한 부서가 없습니다.</p>'}</div></div></section>
 <section class="panel"><div class="panel-head"><h2>백업 · 복원</h2></div><div class="panel-body"><div class="data-row"><span>관리 중인 지시사항</span><strong>${active().length}건</strong></div><div class="data-row"><span>휴지통</span><strong>${state.items.filter(r=>r.deletedAt).length}건</strong></div><div class="data-row"><span>최근 저장</span><span>${state.savedAt?esc(C.time(state.savedAt)):'없음'}</span></div><p class="help">진행·변경·전달 이력과 부서 목록을 JSON 파일로 보관합니다. 다른 기기에서 이 파일을 복원할 수 있습니다.</p><div class="actions"><button class="btn primary" data-action="backup">전체 백업 내려받기</button><button class="btn" data-action="import">백업 파일 복원</button></div>${blocked?'<button class="btn danger" data-action="raw-backup" style="margin-top:12px">읽지 못한 원본 데이터 내려받기</button>':''}</div></section></div>
 <div class="note"><strong>저장 위치를 확인해 주세요.</strong><p>직원들이 같은 공용 자료를 사용합니다. 다른 직원의 변경은 최신 자료 불러오기를 누르면 반영됩니다. 수정 중 충돌하면 입력내용을 보관하고 다시 불러오세요. 영구 삭제와 전체 교체는 관리자만 가능합니다.</p></div><section class="panel"><div class="panel-body"><h3>전달문 작성 방식</h3><p class="help">현재는 입력한 내용과 문장 템플릿을 조합합니다. 외부 AI API를 호출하지 않으며, 카카오톡·문자를 자동 발송하지 않습니다.</p><div class="actions"><button class="btn" data-action="help">직원용 사용 안내</button><button class="btn" data-action="sample">가상 예시 추가</button></div><div class="danger-zone"><div><strong>전체 데이터 초기화</strong><p class="help">모든 지시사항·이력·부서 목록을 영구 삭제합니다. 먼저 백업하세요.</p></div><button class="btn danger" data-action="reset-all">전체 초기화</button></div></div></section>`;}
function openModal(title,body,foot='',dirty=false){lastFocus=document.activeElement;$('#modal-content').innerHTML=`<div class="modal-head"><h2 id="modal-title">${title}</h2><button class="close" data-action="close" aria-label="닫기">×</button></div><div class="modal-body">${body}</div>${foot?`<div class="modal-foot">${foot}</div>`:''}`;modalDirty=dirty;if(!$('#modal').open)$('#modal').showModal();}
function closeModal(force=false){if(!force&&modalDirty&&!confirm('저장하지 않은 입력이 있습니다. 닫으시겠습니까?'))return;$('#modal').close();modalDirty=false;draftContext=null;lastFocus?.focus?.();}
function formField(name,label,value='',type='text',wide=false,extra=''){return `<div class="field ${wide?'wide':''}"><label for="f-${name}">${label}</label>${type==='textarea'?`<textarea id="f-${name}" name="${name}" maxlength="12000" ${extra}>${esc(value)}</textarea>`:`<input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${type==='text'?`maxlength="${name==='title'?300:12000}"`:''} ${extra}>`}</div>`;}
function editor(id=null,override={}){
 const r=id?item(id):{status:'미착수',priority:'일반'};if(!r)return;const v={...r,...override};
 const form=`<p class="help" style="margin-top:0">공개 가능한 지시사항만 입력하세요. 확인되지 않은 부서·일정은 비워 두어도 됩니다.</p><form id="edit-form" data-id="${id||''}"><div class="form-grid">
 ${formField('title','지시사항 제목 <span class="required">*</span>',v.title,'text',true,'required placeholder="예: 공개 행사 준비사항 검토"')}
 ${formField('content','지시내용 또는 핵심 키워드 <span class="required">*</span>',v.content,'textarea',true,'required placeholder="총장님께서 요청하신 내용을 적어주세요."')}
 ${formField('request','부서에 요청할 조치',v.request,'textarea',true,'placeholder="담당부서에서 해야 할 일을 구체적으로 입력하면 전달문에 반영됩니다."')}
 ${formField('instructionDate','지시일자',v.instructionDate,'date')}
 <div class="field"><label for="f-priority">우선순위</label><select name="priority" id="f-priority">${options(C.PRIORITIES,v.priority)}</select></div>
 <div class="section-label">담당 및 일정</div>
 ${formField('department','담당부서',v.department,'text',false,'list="departments" placeholder="선택 또는 직접 입력"')}
 <datalist id="departments">${state.departments.map(x=>`<option value="${esc(x)}"></option>`).join('')}</datalist>
 ${formField('assignee','담당자',v.assignee)}${formField('coDepartment','협조부서',v.coDepartment)}
 <div class="field"><label for="f-status">진행상태</label><select id="f-status" name="status">${options(C.STATUSES,v.status)}</select></div>
 ${formField('dueDate','완료예정일',v.dueDate,'date')}${formField('dueNote','예상 완료 시기 메모',v.dueNote,'text',false,'placeholder="예: 12월 중 / 협의 후 확정"')}
 ${formField('nextDate','다음 확인일',v.nextDate,'date')}${formField('changeReason','일정·상태 변경 사유','','text',false,'placeholder="변경 시 입력 (선택)"')}
 <div class="field wide" id="reason-field" ${['보류','취소'].includes(v.status)?'':'hidden'}><label for="f-reason">보류·취소 사유</label><textarea name="reason" id="f-reason">${esc(v.reason)}</textarea></div>
 <div class="field" id="complete-date-field" ${v.status==='완료'?'':'hidden'}><label for="f-completedDate">실제 완료일 <span class="required">*</span></label><input type="date" max="${C.today()}" id="f-completedDate" name="completedDate" value="${esc(v.completedDate)}" ${v.status==='완료'?'required':''}></div>
 <div class="field wide" id="result-field" ${v.status==='완료'?'':'hidden'}><label for="f-result">처리 결과 <span class="required">*</span></label><textarea id="f-result" name="result" maxlength="12000" ${v.status==='완료'?'required':''}>${esc(v.result)}</textarea></div>
 ${!id?formField('initialProgress','최근 진행내용 (선택)','','textarea',true):''}
 ${formField('remarks','비고',v.remarks,'textarea',true)}</div><p id="form-error" class="form-error" role="alert"></p></form>`;
 openModal(id?'지시사항 수정':'새 지시사항 등록',form,`<button class="btn" data-action="close">취소</button><button class="btn primary" type="submit" form="edit-form">${id?'변경사항 저장':'등록하기'}</button>`);$('#f-title').focus();
}
async function submitEditor(form){
 const values=Object.fromEntries(new FormData(form)),id=form.dataset.id;try{
  let next=structuredClone(state);let r;
  if(values.status!=='완료'){values.completedDate='';values.result='';}
  if(!['보류','취소'].includes(values.status))values.reason='';
  if(id){const index=next.items.findIndex(r=>r.id===id);r=C.update(next.items[index],values,values.changeReason);next.items[index]=r;}
  else{r=C.create(values,next.items);if(values.initialProgress?.trim())r.logs.push({id:C.uuid(),at:r.createdAt,content:values.initialProgress.trim(),reply:'',nextAction:'',nextDate:r.nextDate});next.items.push(r);}
  if(await persist(next)){closeModal(true);toast(id?'변경사항을 저장했습니다.':'지시사항을 등록했습니다.');if(id)detail(id);}
 }catch(e){$('#form-error').textContent=e.message;}
}
function detail(id,tab='progress'){
 const r=item(id);if(!r)return;const latest=r.logs.at(-1);
 let html=`<div class="actions">${badge(r.status)}${r.demo?'<span class="badge orange">가상 예시</span>':''}${dueBadge(r)}<span class="meta">${esc(r.number)}</span></div><h3 class="detail-title">${esc(r.title)}</h3><div class="details">${[['지시일자',r.instructionDate||'미입력'],['담당부서',r.department||'미지정'],['담당자',r.assignee||'미지정'],['협조부서',r.coDepartment||'없음'],['완료예정일',r.dueDate||'일정 미정'],['예상 시기',r.dueNote||'미입력'],['다음 확인일',r.nextDate||'미입력'],['우선순위',r.priority]].map(([a,b])=>`<div><div class="label">${a}</div><div class="value">${esc(b)}</div></div>`).join('')}</div><div class="detail-content">${esc(r.content)}</div>${r.request?`<h3>부서에 요청할 조치</h3><p class="detail-content">${esc(r.request)}</p>`:''}${r.reason&&['보류','취소'].includes(r.status)?`<div class="note warning"><strong>${r.status} 사유</strong><p>${esc(r.reason)}</p></div>`:''}${r.status==='완료'?`<div class="note"><strong>완료일 ${esc(r.completedDate)}</strong><p style="white-space:pre-wrap">${esc(r.result)}</p></div>`:''}${r.remarks?`<div class="help" style="white-space:pre-wrap">비고: ${esc(r.remarks)}</div>`:''}
 <div class="divider"></div><div class="tabs" role="tablist">${[['progress','진행 기록',r.logs.length],['history','변경 이력',r.history.length],['delivery','전달 기록',r.deliveries.length]].map(([key,label,n])=>`<button class="tab ${tab===key?'active':''}" role="tab" aria-selected="${tab===key}" data-detail-tab="${key}" data-id="${id}">${label} ${n}</button>`).join('')}</div>`;
 if(tab==='progress')html+=`<div class="section-head"><p class="help">기록은 추가한 순서대로 누적됩니다.</p>${!r.deletedAt?`<button class="btn small" data-log="${id}">진행내용 추가</button>`:''}</div>${r.logs.length?`<ul class="timeline">${[...r.logs].reverse().map(l=>`<li><small>${esc(C.time(l.at))} · ${esc(l.actor||'기존 기록')}</small><p>${esc(l.content)}</p>${l.reply?`<p><strong>부서 회신</strong> ${esc(l.reply)}</p>`:''}${l.nextAction?`<p><strong>다음 조치</strong> ${esc(l.nextAction)}</p>`:''}${l.nextDate?`<p>다음 확인일: ${esc(l.nextDate)}</p>`:''}</li>`).join('')}</ul>`:'<p class="help">아직 등록된 진행 기록이 없습니다. 확인한 내용을 직접 기록해 주세요.</p>'}`;
 if(tab==='history')html+=`<ul class="timeline">${[...r.history].reverse().map(h=>`<li><h4>${esc(h.event)}</h4><small>${esc(C.time(h.at))} · ${esc(h.actor||'기존 기록')}</small><p>${esc(h.detail)}</p></li>`).join('')}</ul>`;
 if(tab==='delivery')html+=`<div class="section-head"><p class="help">직원이 실제 전달 후 수동으로 남긴 기록입니다.</p>${!r.deletedAt?`<button class="btn small" data-delivery="${id}">실제 전달 기록</button>`:''}</div>${r.deliveries.length?`<ul class="timeline">${[...r.deliveries].reverse().map(d=>`<li><h4>${esc(d.method)}</h4><p>${esc(C.time(d.at))} 전달</p><small>기록 시각 ${esc(C.time(d.recordedAt))}</small></li>`).join('')}</ul>`:'<p class="help">전달 기록이 없습니다. 문구 복사만으로 전달 완료가 되지 않습니다.</p>'}`;
 html+=`<div class="meta">등록 ${esc(C.time(r.createdAt))} · 최근 수정 ${esc(C.time(r.updatedAt))}</div>`;
 openModal('지시사항 상세',html,r.deletedAt?`<button class="btn danger" data-purge="${id}">영구 삭제</button><button class="btn primary" data-restore="${id}">복구</button>`:`<button class="btn danger" data-delete="${id}">휴지통으로</button><button class="btn" data-edit="${id}">수정</button><button class="btn primary" data-message="${id}">전달문 만들기</button>`);
}
function logEditor(id){openModal('진행내용 추가',`<form id="log-form" data-id="${id}"><div class="form-grid">${formField('content','진행내용 <span class="required">*</span>','','textarea',true,'required')}${formField('reply','부서 회신 요약','','textarea',true,'placeholder="실제 확인한 회신만 입력하세요."')}${formField('nextAction','다음 조치','','textarea',true)}${formField('nextDate','다음 확인일',item(id).nextDate,'date')}</div><p class="help">현재 한국시간으로 기록됩니다. 기존 기록은 유지됩니다.</p><p class="form-error" id="form-error" role="alert"></p></form>`,`<button class="btn" data-detail="${id}">돌아가기</button><button class="btn primary" type="submit" form="log-form">기록 추가</button>`);}
function messageEditor(id){
 const r=item(id);draftContext={id};openModal('부서 전달문 작성',`<div class="note" style="margin-top:0">입력 내용을 문장 템플릿에 맞춰 정리합니다. 실제 발송 전 내용과 기한을 확인하세요.</div><div class="form-grid"><div class="field"><label for="message-type">전달문 유형</label><select id="message-type">${options(C.TYPES,C.TYPES[0])}</select></div>${formField('replyBy','회신 요청일 (완료예정일과 별도)','','date')}<div class="field wide"><label class="checkbox"><input type="checkbox" id="include-source">‘총장님 지시사항’ 표현 포함</label></div><div class="field wide" id="supplement-field" hidden><label for="supplement">구체적인 보완 요청사항</label><textarea id="supplement" maxlength="12000"></textarea></div></div><div class="actions" style="margin:18px 0"><button class="btn" data-action="generate-message">입력값으로 문구 만들기</button>${r.draft?'<button class="btn" data-action="load-draft">저장한 문구 불러오기</button>':''}</div><div id="message-notice" class="note warning" hidden></div><label class="field" for="message-draft">전달문 초안 · 직접 수정 가능</label><textarea id="message-draft" class="draft" maxlength="12000">${esc(C.message(r))}</textarea><div class="help">복사는 발송이 아닙니다. 실제 전달 완료 기록은 별도로 남겨주세요.</div><p id="form-error" class="form-error" role="alert"></p>`,`<button class="btn" data-detail="${id}">상세로</button><button class="btn" data-action="save-draft">문구 저장</button><button class="btn primary" data-action="copy-message">문구 복사</button><button class="btn" data-delivery="${id}">실제 전달 기록</button>`);messageNotice();}
function messageNotice(){const r=item(draftContext.id);let notes=[];if(!r.department)notes.push('담당부서 미지정');if(!r.request)notes.push('요청할 조치를 확인해 주세요');if(!r.dueDate&&!r.dueNote)notes.push('완료 일정 미정');if($('#message-type').value===C.TYPES[3]&&!C.overdue(r))notes.push('현재 기한 경과 상태가 아니므로 기한 경과 표현을 넣지 않습니다');const e=$('#message-notice');e.hidden=!notes.length;e.textContent=notes.join(' · ');}
function generateMessage(){const opts={type:$('#message-type').value,source:$('#include-source').checked,replyBy:$('#f-replyBy').value,supplement:$('#supplement').value.trim()};if(opts.type===C.TYPES[4]&&!opts.supplement){$('#form-error').textContent='보완 요청사항을 입력하세요.';return;}if(modalDirty&&!confirm('현재 편집한 문구를 새 문구로 바꾸시겠습니까?'))return;$('#message-draft').value=C.message(item(draftContext.id),opts);$('#form-error').textContent='';modalDirty=true;messageNotice();}
async function copyMessage(){const t=$('#message-draft').value;if(!t.trim())return toast('복사할 문구가 없습니다.');if(/확인 필요|\[.*?미입력.*?\]/.test(t)&&!confirm('내부 확인용 표시가 남아 있습니다. 내용을 확인하셨나요? 그대로 복사하시겠습니까?'))return;try{await navigator.clipboard.writeText(t);toast('문구를 복사했습니다. 실제 전달은 별도로 진행하세요.');}catch{$('#message-draft').focus();$('#message-draft').select();toast('자동 복사를 사용할 수 없습니다. 선택한 문구를 직접 복사하세요.');}}
function localNow(){return C.today()+'T'+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());}
function deliveryEditor(id){openModal('실제 전달 기록',`<div class="note warning" style="margin-top:0">실제 카카오톡·문자 등을 보낸 뒤 기록하세요. 이 앱은 발송 여부를 확인하지 않습니다.</div><form id="delivery-form" data-id="${id}"><div class="form-grid">${formField('at','실제 전달일시 (한국시간)',localNow(),'datetime-local',false,'required')}<div class="field"><label for="delivery-method">전달 수단</label><select id="delivery-method" name="method">${options(['카카오톡','문자','전화','대면','기타'],'카카오톡')}</select></div></div><p class="form-error" id="form-error" role="alert"></p></form>`,`<button class="btn" data-detail="${id}">취소</button><button class="btn primary" type="submit" form="delivery-form">전달 기록 저장</button>`);}
function dueEditor(id){const r=item(id);openModal('완료예정일 변경',`<p class="help">${esc(r.title)}</p><form id="due-form" data-id="${id}"><div class="form-grid">${formField('dueDate','완료예정일',r.dueDate,'date')}${formField('dueNote','예상 시기 메모',r.dueNote)}${formField('changeReason','변경 사유','','textarea',true)}</div><p class="form-error" id="form-error" role="alert"></p></form>`,`<button class="btn" data-action="close">취소</button><button class="btn primary" form="due-form">저장</button>`);}
function download(name,text,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function backup(){if(!cloudReady)return toast('설정의 ‘원본 데이터 내려받기’를 이용하세요.');download('총장지시사항_백업_'+C.today()+'.json',JSON.stringify(state,null,2));toast('백업 파일 내려받기를 시작했습니다. 저장 위치를 확인하세요.');}
let pendingImport=null;
async function importFile(file){if(!file)return;try{if(file.size>5*1024*1024)throw Error('5MB 이하의 백업 파일을 선택하세요.');const parsed=JSON.parse(await file.text());pendingImport=C.validate(parsed);const data=pendingImport;let m=blocked?null:C.merge(state,data);openModal('백업 파일 확인',`<p class="help">파일: ${esc(file.name)}</p><div class="details"><div><div class="label">지시사항 (휴지통 포함)</div><div class="value">${data.items.length}건</div></div><div><div class="label">부서 목록</div><div class="value">${data.departments.length}개</div></div><div><div class="label">백업 데이터 저장시각</div><div class="value">${data.savedAt?esc(C.time(data.savedAt)):'기록 없음'}</div></div></div><p class="help">앞부분 미리보기</p><ul class="help">${data.items.slice(0,5).map(r=>`<li>${esc(r.number)} · ${esc(r.title)} ${r.deletedAt?'(휴지통)':''}</li>`).join('')||'<li>지시사항 없음</li>'}</ul><div class="field"><label for="import-mode">복원 방식</label><select id="import-mode">${blocked?'':'<option value="merge">병합 · 현재 데이터 유지, 새 항목만 추가</option>'}<option value="replace">교체 · 현재 데이터를 백업 내용으로 바꾸기</option></select></div>${m?`<div class="note">병합 시 ${m.added}건 추가 · 동일 ID ${m.skipped}건은 현재 내용 유지 · 관리번호 충돌 ${m.renumbered}건은 새 번호 부여</div>`:''}<div class="note warning">교체하면 현재 데이터는 제거됩니다. 복원 전에 현재 데이터를 백업하세요. 파일의 내용을 검토한 후 적용해 주세요.</div>`,`<button class="btn" data-action="cancel-import">취소</button><button class="btn" data-action="backup">현재 데이터 백업</button><button class="btn primary" data-action="apply-import">선택한 방식으로 복원</button>`);}catch(e){pendingImport=null;toast('복원하지 않았습니다. '+e.message);}finally{$('#import-file').value='';}}
async function applyImport(){if(!pendingImport)return;const replace=$('#import-mode').value==='replace';if(replace&&!confirm('현재 지시사항·이력·부서 목록을 선택한 백업으로 교체합니다. 계속하시겠습니까?'))return;
 try{let next=replace?structuredClone(pendingImport):C.merge(state,pendingImport).data;let ok;
  if(blocked)throw Error('공용 저장소에 먼저 연결하세요.');ok=await persist(next);
  if(ok){pendingImport=null;closeModal(true);toast('백업을 복원했습니다.');}
 }catch(e){toast('복원하지 않았습니다. '+e.message);}
}
async function sample(){if(!confirm('가상 예시 3건을 현재 목록에 추가합니다. 실제 업무 실적과 구분해서 사용하세요.'))return;const date=C.today();const prev=new Date(date+'T03:00:00Z');prev.setUTCDate(prev.getUTCDate()-1);const yesterday=C.today(prev);
 const saved=await transaction(d=>{const examples=[{title:'[가상 예시] 공개 행사 준비사항 검토',content:'공개 행사 안내 내용을 검토하고 준비사항을 정리해 주세요.',department:'예시 부서 A',request:'행사 준비항목과 확인이 필요한 사항을 정리해 주세요.',status:'진행 중',dueDate:date},{title:'[가상 예시] 안내문 표현 보완',content:'공개 안내문에서 이해하기 어려운 표현을 정리해 주세요.',department:'예시 부서 B',status:'회신 대기',dueDate:yesterday,priority:'중요'},{title:'[가상 예시] 공개자료 목록 확인',content:'공개자료 목록의 최신 여부를 확인해 주세요.',dueNote:'협의 후 확정'}];for(const v of examples){const r=C.create(v,d.items);r.demo=true;d.items.push(r);}});if(saved)toast('가상 예시를 추가했습니다. 실제 실적이 아닙니다.');}
async function removeItem(id){if(!confirm('이 지시사항을 휴지통으로 이동할까요? 나중에 복구할 수 있습니다.'))return;if(await transaction(d=>{const r=d.items.find(r=>r.id===id),now=new Date().toISOString();r.deletedAt=now;r.updatedAt=now;r.history.push(C.history('휴지통 이동','직원이 휴지통으로 이동했습니다.',now));})){closeModal(true);toast('휴지통으로 이동했습니다.');}}
async function restoreItem(id){if(await transaction(d=>{const r=d.items.find(r=>r.id===id);r.deletedAt=null;r.updatedAt=new Date().toISOString();r.history.push(C.history('복구','휴지통에서 복구했습니다.'));})){closeModal(true);toast('지시사항을 복구했습니다.');}}
async function purge(id){if(!confirm('지시사항과 모든 이력을 영구 삭제합니다. 복구할 수 없습니다. 삭제할까요?'))return;if(await transaction(d=>{d.items=d.items.filter(r=>r.id!==id);})){closeModal(true);toast('영구 삭제했습니다.');}}
function help(){openModal('사용 안내',`<h3>1. 지시사항을 등록하세요.</h3><p class="help">제목과 지시내용만 있으면 시작할 수 있습니다. 담당부서와 지시일자·일정은 확인된 값만 입력하세요.</p><h3 style="margin-top:24px">2. 진행상태와 기한을 확인하세요.</h3><p class="help">목록에서 상태와 완료예정일을 바꿀 수 있습니다. 상세화면에서는 진행내용·부서 회신·다음 조치를 기록합니다. 완료 처리에는 실제 완료일과 결과가 필요합니다.</p><h3 style="margin-top:24px">3. 전달문을 검토하고 직접 보내세요.</h3><p class="help">상세화면의 ‘전달문 만들기’에서 유형을 고른 뒤 문구를 만들고 수정·복사하세요. 문구 생성은 템플릿 방식이며, 외부 AI나 자동 발송을 사용하지 않습니다. 실제 발송 후 ‘실제 전달 기록’을 별도로 남깁니다.</p><h3 style="margin-top:24px">4. 정기적으로 백업하세요.</h3><p class="help">부서 설정·백업에서 전체 JSON 파일을 내려받으세요. 새 기기에서는 같은 Google 계정으로 접속해 공용 자료를 불러오세요. 병합은 같은 ID의 기존 항목을 유지하며, 교체는 백업 내용으로 전체를 바꿉니다.</p><div class="note warning">공용 Google 스프레드시트에 저장됩니다. 다른 직원의 변경은 최신 자료 불러오기로 확인하세요. 시트 표를 직접 수정하지 말고 이 앱에서 변경해 주세요.</div><p class="help">화면과 날짜 판정은 한국시간 기준입니다. 자료의 공개 가능 여부와 지시내용의 정확성은 직원이 확인해야 합니다.</p>`,`<button class="btn primary" data-action="close">확인</button>`);}
function deptEdit(index){const old=state.departments[index];openModal('부서명 수정',`<form id="dept-edit-form" data-index="${index}"><div class="field"><label for="dept-name">부서명</label><input id="dept-name" name="name" value="${esc(old)}" maxlength="100" required></div><p class="help">선택 목록의 이름만 바꿉니다. 기존 지시사항에 기록된 부서는 그대로 유지합니다.</p><p class="form-error" id="form-error"></p></form>`,`<button class="btn" data-action="close">취소</button><button class="btn primary" form="dept-edit-form">저장</button>`);}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button,a.brand');if(!b)return;
 if(b.dataset.action==='refresh-cloud'){await refreshShared();return;}
 if(cloudBusy){toast('저장 또는 불러오기가 끝날 때까지 기다려 주세요.');return;}
 if(!cloudReady&&b.dataset.action!=='help'){toast('공용 저장소 연결 후 이용하세요.');return;}
 if(b.matches('a.brand')){e.preventDefault();page='list';render();return;}
 if(b.dataset.page){page=b.dataset.page;filters={query:'',status:'',department:'',priority:'',sort:'updated',hideDone:false,overdue:false};render();return;}
 if(b.hasAttribute('data-stat')){filters.status=b.dataset.stat==='overdue'?'':b.dataset.stat;filters.overdue=b.dataset.stat==='overdue';filters.hideDone=false;render();return;}
 if(b.dataset.detail){if(modalDirty&&!confirm('저장하지 않은 변경을 버리고 상세화면으로 이동할까요?'))return;detail(b.dataset.detail);draftContext=null;return;}
 if(b.dataset.detailTab){detail(b.dataset.id,b.dataset.detailTab);return;}
 if(b.dataset.edit){editor(b.dataset.edit);return;}
 if(b.dataset.editDate){dueEditor(b.dataset.editDate);return;}
 if(b.dataset.message){messageEditor(b.dataset.message);return;}
 if(b.dataset.log){logEditor(b.dataset.log);return;}
 if(b.dataset.delivery){if(modalDirty&&!confirm('저장하지 않은 문구 변경을 버리고 전달 기록 화면으로 이동할까요?'))return;deliveryEditor(b.dataset.delivery);draftContext=null;return;}
 if(b.dataset.delete){removeItem(b.dataset.delete);return;}
 if(b.dataset.restore){restoreItem(b.dataset.restore);return;}
 if(b.dataset.purge){purge(b.dataset.purge);return;}
 if(b.hasAttribute('data-dept-edit')){deptEdit(Number(b.dataset.deptEdit));return;}
 if(b.hasAttribute('data-dept-remove')){const index=Number(b.dataset.deptRemove);if(confirm('선택 목록에서 이 부서를 제거할까요? 기존 지시사항의 부서명은 유지됩니다.'))await transaction(d=>d.departments.splice(index,1));return;}
 switch(b.dataset.action){
 case'new':editor();break;case'close':closeModal();break;case'help':help();break;case'backup':backup();break;
 case'raw-backup':toast('관리자에게 공용 저장소 확인을 요청하세요.');break;
 case'reset-filter':filters={query:'',status:'',department:'',priority:'',sort:'updated',hideDone:false,overdue:false};render();break;
 case'generate-message':generateMessage();break;case'copy-message':copyMessage();break;
 case'load-draft':if(!modalDirty||confirm('편집 중인 문구를 저장된 문구로 바꿀까요?')){$('#message-draft').value=item(draftContext.id).draft;modalDirty=false;}break;
 case'save-draft':{const id=draftContext.id,text=$('#message-draft').value;if(await transaction(d=>{const r=d.items.find(r=>r.id===id);r.draft=text;r.updatedAt=new Date().toISOString();r.history.push(C.history('전달문 초안 저장','전달문을 저장했습니다. 실제 전달 기록과는 별개입니다.'));})){modalDirty=false;toast('전달문 초안을 저장했습니다.');}break;}
 case'import':$('#import-file').click();break;case'cancel-import':pendingImport=null;closeModal(true);break;case'apply-import':applyImport();break;case'sample':sample();break;
 case'purge-all':if(confirm('휴지통의 모든 지시사항과 이력을 영구 삭제합니다. 계속할까요?'))await transaction(d=>{d.items=d.items.filter(r=>!r.deletedAt);});break;
 case'reset-all':if(prompt('모든 데이터가 영구 삭제됩니다. 백업을 확인한 뒤 아래에 “전체 삭제”를 입력하세요.')==='전체 삭제'){if(await transaction(d=>{d.items=[];d.departments=[];}))toast('전체 데이터를 초기화했습니다.');}break;
 }
});
document.addEventListener('input',e=>{
 if(e.target.id==='search'){const pos=e.target.selectionStart;filters.query=e.target.value;render();$('#search').focus();try{$('#search').setSelectionRange(pos,pos);}catch{}return;}
 if(e.target.closest('#modal'))modalDirty=true;
});
document.addEventListener('change',async e=>{
 const el=e.target;if(cloudBusy||!cloudReady)return;const map={'status-filter':'status','department-filter':'department','priority-filter':'priority','sort-filter':'sort'};
 if(map[el.id]){filters[map[el.id]]=el.value;if(el.id==='status-filter')filters.overdue=false;render();}
 if(el.id==='hide-done'){filters.hideDone=el.checked;render();}
 if(el.dataset.quickStatus){const id=el.dataset.quickStatus,value=el.value;if(value==='완료'||value==='보류'||value==='취소'){el.value=item(id).status;editor(id,{status:value});}else await transaction(d=>{const i=d.items.findIndex(r=>r.id===id);d.items[i]=C.update(d.items[i],{status:value});});}
 if(el.id==='f-status'){const complete=el.value==='완료';$('#complete-date-field').hidden=!complete;$('#result-field').hidden=!complete;$('#f-completedDate').required=complete;$('#f-result').required=complete;$('#reason-field').hidden=!['보류','취소'].includes(el.value);}
 if(el.id==='message-type'){$('#supplement-field').hidden=el.value!==C.TYPES[4];messageNotice();}
 if(el.id==='import-file')importFile(el.files[0]);
});
document.addEventListener('submit',async e=>{
 e.preventDefault();if(cloudBusy||!cloudReady)return;const form=e.target,values=Object.fromEntries(new FormData(form));
 if(form.id==='edit-form')return submitEditor(form);
 try{
 if(form.id==='department-form'){const name=values.name.trim();if(!name)return;if(state.departments.includes(name))return toast('이미 등록된 부서입니다.');await transaction(d=>d.departments.push(name));}
 if(form.id==='dept-edit-form'){const name=values.name.trim(),index=Number(form.dataset.index);if(!name)throw Error('부서명을 입력하세요.');if(state.departments.some((x,i)=>i!==index&&x===name))throw Error('이미 등록된 부서입니다.');if(await transaction(d=>d.departments[index]=name))closeModal(true);}
 if(form.id==='log-form'){if(!values.content.trim())throw Error('진행내용을 입력하세요.');const id=form.dataset.id;if(await transaction(d=>{const r=d.items.find(r=>r.id===id),now=new Date().toISOString();r.logs.push({id:C.uuid(),at:now,content:values.content.trim(),reply:values.reply.trim(),nextAction:values.nextAction.trim(),nextDate:values.nextDate});if(r.nextDate!==values.nextDate)r.history.push(C.history('다음 확인일 변경',(r.nextDate||'미정')+' → '+(values.nextDate||'미정'),now));r.nextDate=values.nextDate;r.updatedAt=now;r.history.push(C.history('진행 기록 추가','확인된 진행내용을 추가했습니다.',now));})){modalDirty=false;detail(id);toast('진행내용을 추가했습니다.');}}
 if(form.id==='due-form'){const id=form.dataset.id;if(await transaction(d=>{const i=d.items.findIndex(r=>r.id===id);d.items[i]=C.update(d.items[i],values,values.changeReason);})){closeModal(true);toast('일정 변경을 기록했습니다.');}}
 if(form.id==='delivery-form'){const at=new Date(values.at+':00+09:00');if(isNaN(at)||at>new Date())throw Error('실제 전달일시는 현재 또는 과거 시각으로 입력하세요.');const id=form.dataset.id;if(await transaction(d=>{const r=d.items.find(r=>r.id===id),now=new Date().toISOString();r.deliveries.push({id:C.uuid(),at:at.toISOString(),method:values.method,recordedAt:now});r.updatedAt=now;r.history.push(C.history('실제 전달 기록',values.method+' 전달을 직원이 기록했습니다.',now));})){modalDirty=false;detail(id,'delivery');toast('실제 전달 기록을 저장했습니다.');}}
 }catch(err){if($('#form-error'))$('#form-error').textContent=err.message;else toast(err.message);}
});
$('#modal').addEventListener('cancel',e=>{e.preventDefault();closeModal();});
window.addEventListener('beforeunload',e=>{if(modalDirty||cloudBusy){e.preventDefault();e.returnValue='';}});
render();
refreshShared();
