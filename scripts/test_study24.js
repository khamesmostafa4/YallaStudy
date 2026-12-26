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
console.log('PASS: v0.24 scheduling, dates, library search, exams, adaptive review, selective merge and streamed backups');
})().catch(e=>{console.error(e);process.exitCode=1});
