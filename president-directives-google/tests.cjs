const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const C=require('../president-directives/dist/core.js');
let tests=0;
function test(name,fn){fn();tests++;console.log('PASS '+name);}
function environment(){
 const sheets=new Map();let id=1;const flags={email:'owner@example.com',effective:'owner@example.com',fail:false,lock:true};
 function add(name){const s={name,id:id++,rows:[],max:1000,getName(){return name;},getSheetId(){return this.id;},getLastRow(){return this.rows.length;},getMaxRows(){return this.max;},getMaxColumns(){return 26;},getRange(r,c,n=1,m=1){return {getValue:()=>s.rows[r-1]?.[c-1]||'',getValues:()=>Array.from({length:n},(_,i)=>Array.from({length:m},(_,j)=>s.rows[r-1+i]?.[c-1+j]??'')),setValues(v){v.forEach((x,i)=>s.rows[r-1+i]=x);return this;},setBackground(){return this;},setFontColor(){return this;},setFontWeight(){return this;},setNote(){return this;}};},setFrozenRows(){},setColumnWidths(){},setColumnWidth(){},hideSheet(){}};sheets.set(name,s);return s;}
 const book={getSheetByName:n=>sheets.get(n),insertSheet:add,setSpreadsheetTimeZone(){}};
 const context=vm.createContext({console,Intl,Date,JSON,Math,Set,Map,Number,String,Array,Object,Error,
 CONFIG:{spreadsheetId:'fake-test-id',ownerEmail:'owner@example.com',allowedEmails:['staff@example.com']},
 Session:{getActiveUser:()=>({getEmail:()=>flags.email}),getEffectiveUser:()=>({getEmail:()=>flags.effective})},
 LockService:{getScriptLock:()=>({tryLock:()=>flags.lock,releaseLock(){}})},
 SpreadsheetApp:{openById:()=>book},
 Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,v)=>crypto.createHash('sha256').update(v).digest(),base64Encode:v=>Buffer.from(v).toString('base64')},
 Sheets:{Spreadsheets:{batchUpdate({requests}){
  if(flags.fail)throw Error('simulated write failure');
  const get=id=>[...sheets.values()].find(s=>s.id===id);
  for(const req of requests){if(req.appendDimension){get(req.appendDimension.sheetId).max+=req.appendDimension.length;continue;}
   const op=req.updateCells||req.appendCells,s=get(op.range?.sheetId||op.sheetId);const values=op.rows.map(r=>r.values.map(c=>c.userEnteredValue?.stringValue??c.userEnteredValue?.numberValue??''));
   if(req.updateCells)s.rows=values;else s.rows.push(...values);
  }
 }}}
 });
 vm.runInContext(fs.readFileSync(__dirname+'/Core.gs','utf8')+'\n'+fs.readFileSync(__dirname+'/Code.gs','utf8'),context);
 context.setup();return {ctx:context,flags,sheets};
}
const env=environment(),{ctx,flags,sheets}=env;
function request(state,id='save-'+crypto.randomUUID()){return {state,expectedRevision:state.revision,requestId:id};}
test('초기 공용 저장소와 목록/이력 생성',()=>{assert.equal(ctx.loadState().state.revision,0);assert.equal(sheets.size,3);});
test('허용되지 않은 계정 거부',()=>{flags.email=flags.effective='other@example.com';assert.throws(()=>ctx.loadState(),/허용 명단/);flags.email=flags.effective='owner@example.com';});
test('소유자 권한 실행 배포 거부',()=>{flags.email='staff@example.com';assert.throws(()=>ctx.loadState(),/사용자 권한/);flags.email='owner@example.com';});
let first;
test('정상 저장과 서버 확인된 수정자',()=>{let s=ctx.loadState().state;s.items.push(C.create({title:'가상 시험',content:'공개 자료 검토'}));first=request(s,'test-request');const r=ctx.saveState(first);assert.equal(r.state.revision,1);assert.equal(r.state.items[0].updatedBy,'owner@example.com');assert.equal(r.state.items[0].history[0].actor,'owner@example.com');});
test('동일 요청 재시도 중복 저장 방지',()=>{assert.equal(ctx.saveState(first).state.revision,1);assert.equal(sheets.get('저장이력').rows.length,3);});
test('오래된 자료로 덮어쓰기 거부',()=>{assert.throws(()=>ctx.saveState({...first,requestId:'new-request'}),/CONFLICT/);});
test('정상 직원 공동 조회/진행내용 추가',()=>{flags.email=flags.effective='staff@example.com';let s=ctx.loadState().state;s.items[0].logs.push({id:'log-test',at:new Date().toISOString(),content:'가상 진행내용',reply:'',nextAction:'',nextDate:''});const r=ctx.saveState(request(s));assert.equal(r.state.items[0].logs[0].actor,'staff@example.com');});
test('기존 진행이력 변조 거부',()=>{let s=ctx.loadState().state;s.items[0].logs[0].content='변조';assert.throws(()=>ctx.saveState(request(s)),/기존 이력/);});
test('일반 직원 영구 삭제 거부',()=>{let s=ctx.loadState().state;s.items=[];assert.throws(()=>ctx.saveState(request(s)),/관리자만/);});
test('잘못된 완료 처리 서버 검증',()=>{let s=ctx.loadState().state;s.items[0].status='완료';assert.throws(()=>ctx.saveState(request(s)),/완료 처리/);});
test('저장 실패 시 기존 자료 유지',()=>{let s=ctx.loadState().state;const before=JSON.stringify(s);s.items[0].title='실패해야 하는 수정';flags.fail=true;assert.throws(()=>ctx.saveState(request(s)),/simulated/);flags.fail=false;assert.equal(JSON.stringify(ctx.loadState().state),before);});
test('동시 잠금 획득 실패 시 저장 차단',()=>{const s=ctx.loadState().state;flags.lock=false;assert.throws(()=>ctx.saveState(request(s)),/다른 직원/);flags.lock=true;});
test('수식 모양 입력은 문자열로 저장',()=>{const cell=ctx.cell_('=IMPORTXML("https://example.com","//x")');assert.ok(cell.userEnteredValue.stringValue);assert.equal(cell.userEnteredValue.formulaValue,undefined);});
test('저장소 손상 검출',()=>{const s=sheets.get('_앱저장소'),old=s.rows[1][0];s.rows[1][0]+='x';assert.throws(()=>ctx.loadState(),/손상/);s.rows[1][0]=old;});
test('재설정 시 기존 자료 보존',()=>{flags.email=flags.effective='owner@example.com';const before=JSON.stringify(ctx.loadState().state);ctx.setup();assert.equal(JSON.stringify(ctx.loadState().state),before);});
test('대용량 기록 분할 후 왕복',()=>{let s=ctx.loadState().state;for(let i=0;i<6;i++)s.items.push(C.create({title:'가상 '+i,content:'공개'.repeat(5000)},s.items));const r=ctx.saveState(request(s));assert.ok(sheets.get('_앱저장소').rows.length>2);assert.equal(ctx.loadState().state.items.length,r.state.items.length);});
test('JSON 전송에서 빈 삭제일과 저장 메타데이터 보존',()=>{const s=JSON.parse(ctx.loadStateWire()).state;const r=JSON.parse(ctx.saveStateWire(JSON.stringify(request(s))));assert.equal(r.state.items[0].deletedAt,null);assert.equal(r.state.revision,s.revision+1);});
test('JSON 전송 경로도 비허용 계정 차단',()=>{flags.email=flags.effective='other@example.com';assert.throws(()=>ctx.loadStateWire(),/허용 명단/);assert.throws(()=>ctx.saveStateWire('{}'),/허용 명단/);flags.email=flags.effective='owner@example.com';});
test('실제 저장본에 클라이언트 스크립트 문법 오류 없음',()=>{new vm.Script(fs.readFileSync(__dirname+'/client.generated.js','utf8'));});
console.log(tests+' tests passed (mocked Google services; live Google connection not verified)');
