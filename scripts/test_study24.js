const assert=require('node:assert/strict');
const S=require('../app/src/main/assets/study24.js');
(async()=>{
assert.equal(S.subjectInitials('Operating Systems'),'OS');
assert.equal(S.subjectInitials('Software engineering'),'SE');
assert.equal(S.subjectInitials('Algorithm'),'A');
assert.equal(S.subjectInitials('  هندسة   البرمجيات  '),'ها');
assert.equal(S.subjectInitials('رياضيات'),'ر');
assert.equal(S.subjectInitials('Computer Systems Architecture'),'CS');
assert.equal(S.subjectInitials('«Data» — Structures'),'DS');
assert.equal(S.subjectInitials(''),'م');
const today='2026-12-26',units=[
 {key:'a',sid:'s',deadline:'2026-12-27',priority:3,minutes:45},
 {key:'b',sid:'s',deadline:'2026-12-28',priority:2,minutes:30},
 {key:'a',sid:'s',deadline:'2026-12-27',priority:3,minutes:45},
 {key:'c',sid:'s',deadline:'2026-12-26',priority:1,minutes:50}];
const plan=S.makePlan(units,{today,minutes:60,days:[0,1,6],existing:[{date:today,minutes:30}]});
assert.deepEqual(plan.scheduled.map(x=>[x.key,x.date]),[['a','2026-12-27'],['b',today]]);
assert.equal(plan.unscheduled[0].key,'c');
// Exam prep is reserved even for completed subjects, with one pair for each
// distinct exam and no duplicate completed/manual preparation tasks.
const subjects=[{id:'math',name:'رياضيات',exam:'2026-12-29',exams:[{id:'final',title:'Final',date:'2027-01-03'}]},
 {id:'physics',name:'فيزياء',exam:'2026-12-28'},{id:'archived',archived:true,exam:'2026-12-28'}];
const sorting=[{id:'no',name:'No date'},{id:'past',name:'Past',exam:'2026-12-25'},{id:'far',name:'Far',exam:'2026-12-29'},{id:'extra',name:'Extra',exam:'2027-01-04',exams:[{id:'x',date:'2026-12-27'}]},{id:'today',name:'Today',exam:today}];
assert.deepEqual(S.sortSubjectsByExam(sorting,today).map(x=>x.id),['today','extra','far','no','past']);
assert.equal(sorting[0].id,'no','Sorting must not mutate the saved subject list');
const prep=S.examPrepUnits(subjects,{today,minutes:60,work:25});
assert.equal(prep.length,6);
const reserved=S.makePlan([...prep,{key:'normal',sid:'math',deadline:'2026-12-28',priority:1,minutes:60}],{today,minutes:60,days:[0,1,2,3,4,5,6]});
const math=reserved.scheduled.filter(t=>t.sid==='math'&&t.examId==='main');
assert.equal(math.find(x=>x.kind==='exam-review').date,'2026-12-27');
assert.equal(math.find(x=>x.kind==='exam-mock').date,'2026-12-28');
const physics=reserved.scheduled.filter(t=>t.sid==='physics');
assert.equal(physics.find(x=>x.kind==='exam-review').date,today);
assert.equal(physics.find(x=>x.kind==='exam-mock').date,'2026-12-27');
for(const t of reserved.scheduled.filter(x=>x.examDate))assert(t.date<t.examDate);
assert([...reserved.used.values()].every(v=>v<=60));
const already={...prep[0],id:'done',done:true,auto:true};
assert(!S.examPrepUnits(subjects,{today,existing:[already]}).some(t=>t.key===already.key));
const tomorrow=S.examPrepUnits([{id:'s',name:'قريب',exam:'2026-12-27'}],{today,minutes:30,work:25});
const tight=S.makePlan(tomorrow,{today,minutes:30,days:[6]});
assert.equal(tight.scheduled.length,1);assert.equal(tight.scheduled[0].kind,'exam-review');assert.equal(tight.scheduled[0].date,today);assert.equal(tight.unscheduled[0].kind,'exam-mock');
const moved=S.makePlan(prep.filter(t=>t.sid==='math'&&t.examId==='main'),{today,minutes:60,days:[6,1]});
assert.equal(moved.scheduled.find(x=>x.kind==='exam-review').date,today);
assert.equal(moved.scheduled.find(x=>x.kind==='exam-mock').date,'2026-12-28');

const eveA='2026-12-27',eveB='2026-12-28';
const consecutive=[{id:'a',name:'Math',exam:'2026-12-28'},{id:'b',name:'Physics',exam:'2026-12-29'}];
const manual={id:'manual',sid:'outside',date:eveA,minutes:20};
const outside=[{key:'lecture',sid:'outside',deadline:eveB,minutes:30,priority:3},
  {key:'unrelated-video',sid:'outside',deadline:eveB,minutes:120,priority:2,videoId:'other',videoDuration:7200,videoRanges:[[0,7200]]}];
const eveOptions={today,minutes:120,days:[6],subjects:consecutive,existing:[manual]};
const focused=S.makePlan([...S.examPrepUnits(consecutive,eveOptions),...outside],eveOptions);
assert.deepEqual([...focused.eve.get(eveA).keys()],['a']);
assert.deepEqual([...focused.eve.get(eveB).keys()],['b']);
assert(focused.scheduled.some(t=>t.sid==='outside'&&t.date===today));
assert(focused.unscheduled.some(t=>t.key.startsWith('unrelated-video')));
for(const [day,sid,budget] of [[eveA,'a',100],[eveB,'b',120]]){
  const booked=focused.scheduled.filter(t=>t.date===day);
  assert(booked.every(t=>t.sid===sid),'No other subject should be placed on an exam eve');
  assert.equal(booked.reduce((sum,t)=>sum+t.minutes,0),budget);
  assert.equal(focused.used.get(day),120);
  assert(booked.some(t=>t.kind==='exam-eve-review'));
}
const completed={...focused.scheduled.find(t=>t.date===eveA&&t.kind==='exam-eve-review'),id:'completed',day:eveA,auto:true,done:true};
const redoOptions={...eveOptions,existing:[manual,completed]};
const redo=S.makePlan(S.examPrepUnits(consecutive,redoOptions),redoOptions);
assert(!redo.scheduled.some(t=>t.key===completed.key));
assert.equal(redo.used.get(eveA),120);
const sameDay=[{id:'a',name:'Math',exam:'2026-12-28',exams:[{id:'midterm',title:'Midterm',date:'2026-12-28'}]},
  {id:'b',name:'Physics',exam:'2026-12-28'},{id:'archived',archived:true,exam:'2026-12-28'}];
const shared=S.makePlan([],{today,minutes:61,days:[6],subjects:sameDay});
assert.deepEqual(shared.scheduled.map(t=>[t.date,t.sid,t.minutes]),[[eveA,'a',31],[eveA,'b',30]]);

assert.equal(S.videoSeconds('١:١٥:١٠'),4510);
assert.equal(S.videoSeconds('2:70'),0);
assert.equal(S.videoTime(4510),'1:15:10');
const video={key:'video',videoId:'long',sid:'videos',videoDuration:4510,videoRanges:[[0,4510]],minutes:76,
  deadline:'2026-12-29',priority:1,order:0};
const nextVideo={...video,key:'next',videoId:'next',videoDuration:540,videoRanges:[[0,540]],minutes:9,order:1};
const videoOptions={today,minutes:30,days:[0,1,2,6],existing:[{date:today,minutes:10}]};
const timed=S.makePlan([video,nextVideo],videoOptions);
assert.deepEqual(timed.scheduled.filter(t=>t.videoId==='long').map(t=>[t.videoStart,t.videoEnd,t.minutes]),
  [[0,1200,20],[1200,3000,30],[3000,4510,26]]);
assert(timed.scheduled.at(-1).date>=timed.scheduled.at(-2).date);
assert([...timed.used.values()].every(n=>n<=30));
const afterReplan=S.remainingVideoRanges(4510,[{videoStart:0,videoEnd:1200},{videoStart:1100,videoEnd:1800}]);
assert.deepEqual(afterReplan,[[1800,4510]]);
const tooLittle=S.makePlan([{...video,videoRanges:afterReplan,deadline:today}],videoOptions);
assert.deepEqual(tooLittle.scheduled.map(t=>[t.videoStart,t.videoEnd]),[[1800,3000]]);
assert.deepEqual(tooLittle.unscheduled.map(t=>[t.videoStart,t.videoEnd]),[[3000,4510]]);
const whole=S.makePlan([nextVideo],{...videoOptions,existing:[{date:today,minutes:25}]});
assert.equal(whole.scheduled[0].date,'2026-12-27');
assert.equal(whole.scheduled[0].key,'next');

assert.equal(S.tasksFor([{date:'2026-12-25',done:false},{date:'2026-12-25',done:true}],today,today).length,1);
assert(S.matches('احمد','أحْمَد'));assert.equal(S.examList({exam:'2026-12-29',exams:[{date:today}]}).length,2);
const item={q:'Q',opts:['A'],a:0},f={manualCards:[item],quizzes:[{items:[item]}]};
assert.equal(S.dueCards(f,today).length,1);
f.cardReview={[S.cardKey(item)]:S.rateCard(null,'good',today)};
assert.equal(S.dueCards(f,today).length,0);
assert.equal(S.rateCard(f.cardReview[S.cardKey(item)],'again',today).due,'2026-12-27');
const prefs={user:'"old"',tasks:JSON.stringify([{id:'a',text:'old'}]),stats:JSON.stringify({days:{[today]:30},count:1})};
const next=S.mergePrefs(prefs,{user:'"new"',tasks:JSON.stringify([{id:'a',text:'new'},{id:'b'}]),stats:JSON.stringify({days:{[today]:10}})},{tasks:true,stats:true},new Set());
assert.equal(next.user,prefs.user);assert.equal(JSON.parse(next.tasks)[0].text,'old');assert.equal(JSON.parse(next.tasks).length,2);assert.equal(JSON.parse(next.stats).days[today],30);
const big='ع'.repeat(200000),b=new Blob(['header\n',big,'\nlast']);
const lines=[];for await(const l of S.lines(b))lines.push(l);assert.deepEqual(lines,['header',big,'last']);
const data=Buffer.alloc(400000,77);assert.deepEqual(Buffer.from(await S.decodeBlob(data.toString('base64'),'application/octet-stream').arrayBuffer()),data);
const stored=[{id:'exam1',sid:'s',attempts:[{id:'old',score:2}]}],incoming=[{id:'exam1',sid:'s',attempts:[{id:'new',score:3}]},{id:'exam2',sid:'s',attempts:[]}];
const restored=S.mergePrefs({study24mocks:JSON.stringify(stored)},{study24mocks:JSON.stringify(incoming)},{notes:true},new Set());
assert.equal(JSON.parse(restored.study24mocks).length,2);
assert.deepEqual(JSON.parse(restored.study24mocks)[0].attempts.map(x=>x.id),['old','new']);
console.log('PASS: exam-aware reservation, conflict handling, no duplicate review tasks, mock exam backup merge and v0.24 scheduling/storage');
})().catch(e=>{console.error(e);process.exitCode=1});
