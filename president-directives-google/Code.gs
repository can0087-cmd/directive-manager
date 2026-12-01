'use strict';
const STORE_SHEET = '_앱저장소';
const VIEW_SHEET = '지시사항';
const AUDIT_SHEET = '저장이력';
const HEADERS = ['관리번호','지시사항','담당부서','담당자','진행상태','완료예정일','예상 시기','다음 확인일','최근 진행내용','수정일시','수정자','휴지통'];

function identity_() {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  const effective = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  const owner = CONFIG.ownerEmail.trim().toLowerCase();
  if (!owner || !CONFIG.spreadsheetId) throw new Error('관리자가 연결 설정을 완료해야 합니다.');
  if (!email || effective !== email) throw new Error('접속한 사용자 권한으로 실행하도록 배포해야 합니다. Google 계정으로 다시 로그인하세요.');
  const allowed = [owner].concat(CONFIG.allowedEmails.map(x => String(x).trim().toLowerCase()));
  if (!allowed.includes(email)) throw new Error('사용 허용 명단에 없는 계정입니다. 관리자에게 문의하세요.');
  return {email, isOwner: email === owner};
}
function doGet() {
  identity_();
  return HtmlService.createHtmlOutputFromFile('Index').setTitle('총장 지시사항 관리실').addMetaTag('viewport','width=device-width, initial-scale=1');
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw new Error('다른 직원이 저장 중입니다. 잠시 후 다시 시도하세요.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function book_() { return SpreadsheetApp.openById(CONFIG.spreadsheetId); }
function read_(book) {
  const sheet = book.getSheetByName(STORE_SHEET);
  if (!sheet || !sheet.getRange(1,1).getValue()) throw new Error('관리자가 최초 설정을 실행해야 합니다.');
  const rows = sheet.getRange(1,1,sheet.getLastRow(),1).getValues();
  const meta = JSON.parse(rows[0][0]);
  if (meta.format !== 1 || !Number.isSafeInteger(meta.parts) || meta.parts < 1 || meta.parts > 140) throw new Error('저장소 구조를 확인하세요.');
  const raw = rows.slice(1,meta.parts+1).map(r=>r[0]).join('');
  if (digest_(raw) !== meta.digest) throw new Error('저장 데이터가 변경되거나 손상되었습니다. 관리자에게 문의하세요.');
  return Directives.validate(JSON.parse(raw));
}
function digest_(raw) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,raw,Utilities.Charset.UTF_8));
}
function loadState() {
  const who = identity_();
  return locked_(() => ({state:read_(book_()),email:who.email,isOwner:who.isOwner}));
}
function loadStateWire() {
  return JSON.stringify(loadState());
}
function saveStateWire(raw) {
  identity_();
  if (typeof raw !== 'string' || raw.length > 5100000) throw new Error('저장 요청 크기 또는 형식을 확인하세요.');
  return JSON.stringify(saveState(JSON.parse(raw)));
}
function verifyChange_(old, next, who) {
  // Ordinary saves cannot rewrite already-recorded history. Owners may explicitly restore backups.
  for (const before of old.items) {
    const after = next.items.find(r=>r.id===before.id);
    if (!after) {
      if (!who.isOwner) throw new Error('영구 삭제와 전체 교체는 관리자만 할 수 있습니다. 휴지통 이동은 가능합니다.');
      continue;
    }
    if (!who.isOwner) for (const key of ['history','logs','deliveries']) {
      if (JSON.stringify(after[key].slice(0,before[key].length)) !== JSON.stringify(before[key])) throw new Error('기존 이력은 수정할 수 없습니다. 진행내용을 새로 추가하세요.');
    }
  }
}
function saveState(payload) {
  const who = identity_();
  if (!payload || typeof payload.requestId !== 'string' || !/^[A-Za-z0-9-]{1,120}$/.test(payload.requestId)) throw new Error('저장 요청을 확인하세요.');
  const next = Directives.validate(payload.state);
  if (JSON.stringify(next).length > 5000000) throw new Error('저장 용량이 5MB를 넘었습니다. 관리자에게 문의하세요.');
  return locked_(() => {
    const book = book_(), old = read_(book);
    // A retried request after a lost response must not create a second change.
    if (old.lastRequestId === payload.requestId && old.lastSavedBy === who.email) return {state:old,email:who.email,isOwner:who.isOwner};
    if (old.revision !== payload.expectedRevision) throw new Error('CONFLICT: 다른 직원이 먼저 저장했습니다. 입력내용을 복사해 보관한 뒤 창을 닫고 최신 자료를 불러오세요.');
    verifyChange_(old,next,who);
    const now = new Date().toISOString();
    next.revision = old.revision+1; next.savedAt=now; next.lastSavedBy=who.email; next.lastRequestId=payload.requestId;
    for (const r of next.items) {
      const before=old.items.find(x=>x.id===r.id);
      if (!before || JSON.stringify(before)!==JSON.stringify(r)) {
        r.updatedAt=now; r.updatedBy=who.email;
        if (!before) {r.createdAt=now; r.createdBy=who.email;}
        for (const key of ['history','logs','deliveries']) {
          const known=new Set((before?.[key]||[]).map(x=>x.id));
          r[key].forEach(x=>{if(!known.has(x.id)){x.actor=who.email;x.serverRecordedAt=now;}});
        }
      }
    }
    write_(book,next,who.email,payload.requestId);
    return {state:next,email:who.email,isOwner:who.isOwner};
  });
}
function cell_(value) {
  // stringValue keeps user input literal, including strings beginning with '='.
  if (typeof value==='number') return {userEnteredValue:{numberValue:value}};
  return {userEnteredValue:{stringValue:String(value??'')}};
}
function cellsRequest_(sheet, values, columns) {
  const rows=Math.max(values.length,sheet.getLastRow(),1);
  const requests=[];
  if(rows>sheet.getMaxRows()) requests.push({appendDimension:{sheetId:sheet.getSheetId(),dimension:'ROWS',length:rows-sheet.getMaxRows()}});
  if(columns>sheet.getMaxColumns()) requests.push({appendDimension:{sheetId:sheet.getSheetId(),dimension:'COLUMNS',length:columns-sheet.getMaxColumns()}});
  requests.push({updateCells:{range:{sheetId:sheet.getSheetId(),startRowIndex:0,endRowIndex:rows,startColumnIndex:0,endColumnIndex:columns},rows:values.map(row=>({values:row.map(cell_)})),fields:'userEnteredValue'}});
  return requests;
}
function write_(book,state,email,requestId) {
  const raw=JSON.stringify(state), parts=[];
  for(let i=0;i<raw.length;i+=40000) parts.push(raw.slice(i,i+40000));
  const storage=[[JSON.stringify({format:1,parts:parts.length,digest:digest_(raw)})],...parts.map(x=>[x])];
  const view=[HEADERS,...state.items.map(r=>[r.number,r.title,r.department,r.assignee,r.status,r.dueDate,r.dueNote,r.nextDate,r.logs.length?r.logs[r.logs.length-1].content:'',r.updatedAt,r.updatedBy||'',r.deletedAt?'휴지통':''])];
  const requests=[...cellsRequest_(book.getSheetByName(STORE_SHEET),storage,1),...cellsRequest_(book.getSheetByName(VIEW_SHEET),view,HEADERS.length)];
  requests.push({appendCells:{sheetId:book.getSheetByName(AUDIT_SHEET).getSheetId(),rows:[{values:[state.revision,state.savedAt||'',email,requestId,state.items.length].map(cell_)}],fields:'userEnteredValue'}});
  // Sheets batchUpdate applies the snapshot, list and save receipt atomically.
  Sheets.Spreadsheets.batchUpdate({requests},CONFIG.spreadsheetId);
}
function setup() {
  const who=identity_();
  if(!who.isOwner) throw new Error('최초 설정은 관리자만 실행할 수 있습니다.');
  return locked_(()=>{
    const book=book_();
    if(book.getSheetByName(STORE_SHEET)?.getRange(1,1).getValue()) return '이미 설정되어 있습니다. 기존 자료를 유지합니다.';
    const view=book.getSheetByName(VIEW_SHEET)||book.insertSheet(VIEW_SHEET);
    if(view.getLastRow()>1) throw new Error('새 빈 공용 양식을 사용하세요. 기존 데이터는 앱의 백업 복원 기능으로 옮깁니다.');
    const storage=book.getSheetByName(STORE_SHEET)||book.insertSheet(STORE_SHEET);
    const audit=book.getSheetByName(AUDIT_SHEET)||book.insertSheet(AUDIT_SHEET);
    audit.getRange(1,1,1,5).setValues([['저장 버전','저장일시','저장자','요청번호','항목 수']]);
    for(const s of [view,audit]) {s.setFrozenRows(1);s.getRange(1,1,1,s===view?12:5).setBackground('#102c38').setFontColor('#ffffff').setFontWeight('bold');s.setColumnWidths(1,s===view?12:5,150);}
    view.setColumnWidth(2,360);view.setColumnWidth(9,420);
    view.getRange(1,1).setNote('앱에서 저장한 목록을 보여줍니다. 변경은 웹앱에서 하세요. 이 표를 직접 고쳐도 앱에는 반영되지 않습니다.');
    storage.hideSheet();book.setSpreadsheetTimeZone('Asia/Seoul');
    write_(book,Directives.blank(),who.email,'initial-setup');
    return '공용 저장소 준비 완료';
  });
}
