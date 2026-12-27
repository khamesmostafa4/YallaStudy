const assert=require('node:assert/strict');
const S=require('../app/src/main/assets/study24.js');
(async()=>{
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
