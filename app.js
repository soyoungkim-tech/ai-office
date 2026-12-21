// AI 사무실 앱 — 접속 정보는 이 기기의 localStorage에만 저장 (저장소에 넣지 않음)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cfg = { get url(){return localStorage.getItem('aio_url')||''}, get key(){return localStorage.getItem('aio_key')||''} };
let DB = { tasks: [], reports: [], staff: [], routines: [], messages: [], events: [], sources: [], ai: false };
let chatWith = '';

function toast(msg){ const t=$('#toast'); t.textContent=msg; t.hidden=false; clearTimeout(t._h); t._h=setTimeout(()=>t.hidden=true,2400); }

async function api(action, data){
  if(!cfg.url || !cfg.key){ openSettings(); throw new Error('설정에서 서버 주소와 접속키를 넣어주세요'); }
  const res = await fetch(cfg.url, { method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
    body: JSON.stringify({ key: cfg.key, action, data }) });
  const j = await res.json();
  if(!j.ok) throw new Error(j.error || '서버 오류');
  return j.data;
}
async function run(fn){ try{ await fn(); }catch(e){ toast(e.message); } }

/* ---------- 탭 ---------- */
const TITLES = {office:'사무실',chat:'메신저',work:'업무',approve:'결재',cal:'일정'};
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on',x===b));
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on',x.id==='tab-'+b.dataset.tab));
  $('#title').textContent = TITLES[b.dataset.tab];
  if(b.dataset.tab==='chat' && chatWith) run(()=>openChat(chatWith));
});

/* ---------- 데이터 ---------- */
async function load(){
  DB = await api('list');
  render();
}
const byNew = (a,b) => String(b.ID).localeCompare(String(a.ID));
const taskOf = id => DB.tasks.find(t=>t.ID===id) || {};

function render(){
  const pending = DB.reports.filter(r=>r.결재상태==='대기').sort(byNew);
  const approved = DB.reports.filter(r=>r.결재상태==='승인').sort(byNew);
  const past = DB.reports.filter(r=>!['대기','승인'].includes(r.결재상태)).sort(byNew).slice(0,30);

  $('#cntPending').textContent = pending.length;
  $('#cntDoing').textContent = DB.tasks.filter(t=>['지시됨','수정요청','처리중','처리실패'].includes(t.상태)).length;
  $('#cntToRun').textContent = approved.length;
  $('#badge').hidden = !pending.length; $('#badge').textContent = pending.length;

  renderChat();
  renderCal();

  $('#selStaff').innerHTML = $('#selRoutineStaff').innerHTML = DB.staff.map(s=>`<option>${esc(s.이름)}</option>`).join('');
  $('#selSourceStaff').innerHTML = ['전체', ...DB.staff.map(s=>s.이름)].map(n=>`<option>${esc(n)}</option>`).join('');
  $('#sourceList').innerHTML = (DB.sources||[]).map(s=>{ const on = String(s.사용).toUpperCase()!=='N'; return `<li>
    <div class="top"><span class="t">${esc(s.자료명)}</span><span class="tag ${on?'승인':'off'}">${on?'사용':'끔'}</span></div>
    <div class="m">${esc(s.담당직원)}${s.탭?' · 탭 '+esc(s.탭):''}</div>
    <div class="acts"><button class="sm" data-source="${esc(s.ID)}" data-use="${on?'N':'Y'}">${on?'끄기':'켜기'}</button></div></li>`;}).join('') || '<p class="empty" style="padding:12px 0">연결된 자료가 없어요</p>';
  $('#routineList').innerHTML = (DB.routines||[]).map(r=>{ const on = String(r.사용).toUpperCase()==='Y'; return `<li>
    <div class="top"><span class="t">${esc(r.업무명)}</span><span class="tag ${on?'승인':'off'}">${on?'켜짐':'꺼짐'}</span></div>
    <div class="m">${esc(r.주기)} ${esc(r.시간)} · ${esc(r.담당직원)}</div>
    <div class="acts"><button class="sm" data-routine="${esc(r.ID)}" data-use="${on?'N':'Y'}">${on?'끄기':'켜기'}</button></div></li>`;}).join('') || '<p class="empty">정기업무가 없어요</p>';
  $('#staffList').innerHTML = DB.staff.map(s=>{
    const mine = DB.tasks.filter(t=>t.담당직원===s.이름 && t.상태!=='완료' && t.상태!=='반려').length;
    return `<li><div class="top"><span class="t">${esc(s.이름)} · ${esc(s.역할)}</span><span class="tag">${mine}건</span></div>
      <div class="m">${esc(s.담당업무)} · ${esc(s.앱)}</div></li>`;}).join('') || '<p class="empty">직원 탭이 비어 있어요</p>';

  $('#taskList').innerHTML = [...DB.tasks].sort(byNew).slice(0,50).map(t=>`<li>
    <div class="top"><span class="t">${esc(t.제목)}</span><span class="tag ${esc(t.상태)}">${esc(t.상태)}</span></div>
    <div class="m">${esc(t.ID)} · ${esc(t.담당직원)}${t.기한?' · 기한 '+esc(t.기한):''}</div>
    ${['지시됨','수정요청','처리실패'].includes(t.상태)?`<div class="acts">${DB.ai?`<button class="sm" data-ai="${esc(t.ID)}">AI 지금 처리</button>`:''}<button class="sm" data-copy-task="${esc(t.ID)}">지시문 복사</button></div>`:''}
  </li>`).join('') || '<p class="empty">아직 업무가 없어요</p>';

  const li = (r, acts) => `<li>
    <div class="top"><span class="t">${esc(r.제목)}</span><span class="tag ${esc(r.결재상태)}">${esc(r.결재상태)}</span></div>
    <div class="m">${esc(r.작성직원)} · ${esc(taskOf(r.업무ID).제목||r.업무ID)} · ${esc(r.작성일시)}</div>
    ${r.결재의견?`<div class="m">의견: ${esc(r.결재의견)}</div>`:''}
    ${r.실행결과?`<div class="m">실행결과: ${esc(r.실행결과)}</div>`:''}
    <div class="acts">${acts}</div></li>`;
  $('#pendingList').innerHTML = pending.map(r=>li(r,`<button class="sm" data-open="${esc(r.ID)}">열어서 결재</button>`)).join('') || '<p class="empty">결재할 보고가 없어요</p>';
  $('#approvedList').innerHTML = approved.map(r=>li(r,
    `<button class="sm" data-copy-run="${esc(r.ID)}">실행 지시문 복사</button><button class="sm" data-done="${esc(r.ID)}">실행 완료 기록</button>`)).join('') || '<p class="empty">없음</p>';
  $('#doneList').innerHTML = past.map(r=>li(r, r.결재상태==='수정요청'?`<button class="sm" data-copy-fix="${esc(r.ID)}">수정 요청문 복사</button>`:'')).join('') || '<p class="empty">없음</p>';
}

/* ---------- 업무 지시 ---------- */
$('#taskForm').onsubmit = e => { e.preventDefault(); run(async()=>{
  const d = Object.fromEntries(new FormData(e.target));
  const r = await api('addTask', d);
  e.target.reset(); toast('지시 완료 · ' + r.id);
  await load();
  copy(taskText(taskOf(r.id)), '지시문을 복사했어요. Claude 앱에 붙여넣으세요');
});};

function taskText(t){
  return `[업무지시]\n업무ID: ${t.ID}\n담당: ${t.담당직원}\n제목: ${t.제목}\n내용: ${t.내용||'-'}\n기한: ${t.기한||'-'}\n\n업무 규칙에 따라 처리하고 [보고] 블록으로 보고해줘. 신청·발송·게시는 승인 전 금지.`;
}
async function copy(text, msg){
  try{ await navigator.clipboard.writeText(text); toast(msg||'복사했어요'); }
  catch{ prompt('아래 내용을 복사하세요', text); }
}

/* ---------- 정기업무 ---------- */
$('#routineForm').onsubmit = e => { e.preventDefault(); run(async()=>{
  await api('addRoutine', Object.fromEntries(new FormData(e.target)));
  e.target.reset(); toast('정기업무를 추가했어요'); await load();
});};
$('#btnRunRoutines').onclick = () => run(async()=>{
  const r = await api('runRoutinesNow');
  toast(r.made.length ? `${r.made.length}건을 업무 목록에 올렸어요` : '새로 만들 정기업무가 없어요'); await load();
});

/* ---------- 메신저 ---------- */
const unreadFrom = who => (DB.messages||[]).filter(m=>m.보낸사람===who && m.받는사람==='팀장' && m.읽음!=='Y').length;
function renderChat(){
  const people = [...DB.staff.map(s=>s.이름), '시스템'];
  if(!chatWith) chatWith = people[0] || '';
  const total = (DB.messages||[]).filter(m=>m.받는사람==='팀장' && m.읽음!=='Y').length;
  $('#chatBadge').hidden = !total; $('#chatBadge').textContent = total;
  $('#chatPeople').innerHTML = people.map(p=>{ const n=unreadFrom(p);
    return `<button class="chip ${p===chatWith?'on':''}" data-chat="${esc(p)}">${esc(p)}${n?`<b>${n}</b>`:''}</button>`; }).join('');
  const log = (DB.messages||[]).filter(m=>(m.보낸사람===chatWith && m.받는사람==='팀장') || (m.보낸사람==='팀장' && m.받는사람===chatWith));
  $('#chatLog').innerHTML = log.map(m=>`<div class="msg ${m.보낸사람==='팀장'?'me':'them'}">${esc(m.내용)}<small>${esc(m.작성일시)}</small></div>`).join('')
    || '<p class="empty">아직 대화가 없어요</p>';
  const sys = chatWith==='시스템';
  $('#btnSendMsg').disabled = $('#btnReplyMsg').disabled = sys;
  $('#chatInput').placeholder = sys ? '시스템 알림은 읽기 전용이에요' : `${chatWith}에게 보낼 메시지`;
}
async function openChat(who){
  chatWith = who; renderChat();
  if(unreadFrom(who)){ await api('markRead',{상대:who}); await load(); }
  window.scrollTo(0, document.body.scrollHeight);
}
$('#btnSendMsg').onclick = () => run(async()=>{
  const text = $('#chatInput').value.trim(); if(!text) return;
  await api('sendMessage',{받는사람:chatWith, 내용:text});
  $('#chatInput').value='';
  await load();
  copy(`[메시지] 팀장 → ${chatWith}\n${text}\n\n(업무 지시가 아니면 짧게 답해줘. 신청·발송·게시는 승인 전 금지.)`, '저장하고 복사했어요. Claude 앱에 붙여넣으세요');
});
$('#btnReplyMsg').onclick = () => run(async()=>{
  const text = $('#chatInput').value.trim(); if(!text) return;
  await api('addReply',{보낸사람:chatWith, 내용:text});
  $('#chatInput').value=''; toast(`${chatWith} 답장을 등록했어요`); await load();
});

/* ---------- 자료 연결 ---------- */
$('#sourceForm').onsubmit = e => { e.preventDefault(); run(async()=>{
  await api('addSource', Object.fromEntries(new FormData(e.target)));
  e.target.reset(); toast('자료를 연결했어요'); await load();
});};

/* ---------- 일정 ---------- */
const ymd = d => new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
const addDays = (s,n) => { const d = new Date(s+'T00:00'); d.setDate(d.getDate()+n); return ymd(d); };
const WD = '일월화수목금토';
const normDate = v => { const m = String(v||'').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/); return m ? `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}` : ''; };
const dayLabel = s => { const d = new Date(s+'T00:00'); return `${d.getMonth()+1}/${d.getDate()}(${WD[d.getDay()]})`; };
function calItems(){
  const ev = (DB.events||[]).map(e=>({id:e.ID, date:normDate(e.날짜), time:e.시간, title:e.제목, who:e.담당, memo:e.메모, kind:'일정'}));
  const due = DB.tasks.filter(t=>!String(t.ID).startsWith('P-') && normDate(t.기한) && !['완료','반려'].includes(t.상태))
    .map(t=>({id:t.ID, date:normDate(t.기한), time:'', title:t.제목, who:t.담당직원, memo:t.상태, kind:'기한'}));
  return [...ev, ...due].sort((a,b)=>(a.date+(a.time||'99')).localeCompare(b.date+(b.time||'99')));
}
const evLi = x => `<li><div class="top"><span class="t">${x.time?esc(x.time)+' ':''}${esc(x.title)}</span><span class="tag ${x.kind==='기한'?'기한':''}">${x.kind==='기한'?'업무 기한':esc(x.who)}</span></div>
  ${x.memo||x.kind==='기한'?`<div class="m">${x.kind==='기한'?esc(x.who)+' · ':''}${esc(x.memo)}</div>`:''}
  ${x.kind==='일정'?`<div class="acts"><button class="sm danger" data-del-ev="${esc(x.id)}">삭제</button></div>`:''}</li>`;
function grouped(items, today){
  const days = [...new Set(items.map(x=>x.date))];
  return days.map(d=>`<div class="day ${d===today?'today':''}">${dayLabel(d)}${d===today?' · 오늘':''}</div><ul class="list">${items.filter(x=>x.date===d).map(evLi).join('')}</ul>`).join('');
}
function renderCal(){
  const today = ymd(new Date());
  const all = calItems();
  $('#selEventWho').innerHTML = ['팀장', ...DB.staff.map(s=>s.이름)].map(n=>`<option>${esc(n)}</option>`).join('');
  const f = $('#eventForm'); if(!f.날짜.value) f.날짜.value = today;
  const up = all.filter(x=>x.date>=today && x.date<=addDays(today,30));
  $('#evList').innerHTML = grouped(up, today) || '<p class="empty">30일 안에 일정이 없어요</p>';
  $('#evPast').innerHTML = grouped(all.filter(x=>x.date<today && x.date>=addDays(today,-7)).reverse(), today) || '<p class="empty">없음</p>';
  const td = all.filter(x=>x.date===today);
  $('#todayList').innerHTML = td.map(evLi).join('') || '<p class="empty" style="padding:12px 0">오늘 일정 없음</p>';
}
$('#eventForm').onsubmit = e => { e.preventDefault(); run(async()=>{
  const d = Object.fromEntries(new FormData(e.target));
  await api('addEvent', d);
  e.target.제목.value=''; e.target.메모.value=''; e.target.시간.value='';
  toast('일정을 저장했어요'); await load();
});};

/* ---------- 보고 붙여넣기 ---------- */
function parseReport(src){
  const m = src.match(/\[보고\]([\s\S]*?)\[\/보고\]/);
  if(!m) throw new Error('[보고] ~ [/보고] 블록을 찾지 못했어요');
  const body = m[1], out = {};
  const keys = ['업무ID','작성직원','제목','내용','실행계획'];
  keys.forEach((k,i)=>{
    const rest = keys.slice(i+1).map(x=>x+':').join('|');
    const stop = rest ? `^(?:${rest})|$(?![\\s\\S])` : `$(?![\\s\\S])`;
    const re = new RegExp(`^${k}:\\s*([\\s\\S]*?)(?=${stop})`, 'm');
    const g = body.match(re); if(g) out[k] = g[1].trim();
  });
  return out;
}
$('#btnPaste').onclick = () => run(async()=>{
  const d = parseReport($('#reportPaste').value);
  const r = await api('addReport', d);
  $('#reportPaste').value=''; toast('보고 등록 · 결재함으로 갔어요');
  await load();
});

/* ---------- 결재 ---------- */
let openId = null;
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if(!b) return;
  if(b.dataset.chat) run(()=>openChat(b.dataset.chat));
  if(b.dataset.delEv && confirm('이 일정을 삭제할까요?')) run(async()=>{ await api('deleteEvent',{ID:b.dataset.delEv}); toast('삭제했어요'); await load(); });
  if(b.dataset.source) run(async()=>{ await api('setSourceUse',{ID:b.dataset.source, 사용:b.dataset.use}); await load(); });
  if(b.dataset.ai) run(async()=>{ b.disabled=true; b.textContent='처리 중… (최대 1~2분)'; try{ await api('processTask',{ID:b.dataset.ai}); toast('보고가 결재함에 올라왔어요'); } finally { await load(); } });
  if(b.dataset.routine) run(async()=>{ await api('setRoutineUse',{ID:b.dataset.routine, 사용:b.dataset.use}); await load(); });
  if(b.dataset.copyTask) copy(taskText(taskOf(b.dataset.copyTask)));
  if(b.dataset.open){
    const r = DB.reports.find(x=>x.ID===b.dataset.open); openId = r.ID;
    $('#decTitle').textContent = r.제목;
    $('#decBody').textContent = `작성: ${r.작성직원} · 업무: ${taskOf(r.업무ID).제목||r.업무ID}\n\n${r.내용}\n\n▶ 실행계획\n${r.실행계획||'(없음)'}`;
    $('#decNote').value=''; $('#dlgDecide').showModal();
  }
  if(b.dataset.copyRun){
    const r = DB.reports.find(x=>x.ID===b.dataset.copyRun);
    copy(`[실행승인]\n보고ID: ${r.ID}\n업무ID: ${r.업무ID}\n승인된 실행계획:\n${r.실행계획||'-'}\n${r.결재의견?'의견: '+r.결재의견+'\n':''}\n승인된 범위 안에서만 실행하고 [실행결과] 블록으로 알려줘.`);
  }
  if(b.dataset.copyFix){
    const r = DB.reports.find(x=>x.ID===b.dataset.copyFix);
    copy(`[수정요청]\n업무ID: ${r.업무ID}\n이전 보고ID: ${r.ID}\n의견: ${r.결재의견}\n\n의견을 반영해서 [보고] 블록으로 다시 보고해줘.`);
  }
  if(b.dataset.done){
    const res = prompt('실행 결과를 짧게 적어주세요 (AI 직원의 [실행결과] 붙여넣기 가능)');
    if(res) run(async()=>{ await api('markDone',{보고ID:b.dataset.done, 실행결과:res}); toast('실행 완료로 기록했어요'); await load(); });
  }
});
$('#dlgDecide').addEventListener('close', () => {
  const v = $('#dlgDecide').returnValue;
  if(!['승인','수정요청','반려'].includes(v) || !openId) return;
  run(async()=>{
    await api('decide',{보고ID:openId, 결정:v, 의견:$('#decNote').value.trim()});
    toast(v+' 처리했어요'); await load();
  });
});

/* ---------- 설정 ---------- */
function openSettings(){ $('#cfgUrl').value=cfg.url; $('#cfgKey').value=cfg.key; $('#dlgSettings').showModal(); }
$('#btnSettings').onclick = openSettings;
$('#dlgSettings').addEventListener('close', () => {
  if($('#dlgSettings').returnValue!=='ok') return;
  localStorage.setItem('aio_url', $('#cfgUrl').value.trim());
  localStorage.setItem('aio_key', $('#cfgKey').value.trim());
  run(load);
});
$('#btnRefresh').onclick = () => run(async()=>{ await load(); toast('새로고침'); });

if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
if(cfg.url && cfg.key) run(load); else openSettings();
