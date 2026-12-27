// Browser-level regression test using the installed Chrome DevTools protocol.
// No external test dependencies, credentials, or real room/API connections.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {spawn} = require('node:child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const assets = path.resolve(__dirname, '../app/src/main/assets');
const chrome = process.argv[2];
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ys-ui-'));
const server = http.createServer((req,res) => {
  const name = req.url === '/' ? 'index.html' : req.url.slice(1);
  if (!/^[a-z0-9.-]+$/.test(name)) { res.writeHead(404).end(); return; }
  const file = path.join(assets,name);
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8');
  res.end(fs.readFileSync(file));
});
let proc, ws;
async function test() {
  await new Promise(r => server.listen(0,'127.0.0.1',r));
  proc=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
  let port;
  for(let i=0;i<160;i++){
    const f=path.join(profile,'DevToolsActivePort');
    if(fs.existsSync(f)){port=fs.readFileSync(f,'utf8').split('\n')[0];break}
    if(proc.exitCode!==null)throw Error('Chrome exited before opening DevTools');
    await sleep(100);
  }
  assert(port,'Chrome did not start');
  const target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  let seq=0;const pending=new Map(), errors=[];
  ws.onmessage=e=>{
    const m=JSON.parse(e.data);
    if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p[1](Error(m.error.message)):p[0](m.result)}}
    else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
  };
  const send=(method,params={})=>new Promise((r,j)=>{let id=++seq;pending.set(id,[r,j]);ws.send(JSON.stringify({id,method,params}))});
  const run=async expression=>{
    const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');await send('Runtime.enable');
  const seed=()=>{
    window.mockRequests=[];
    window.mockStreams=[];window.mockCancelled=[];window.backupRaw='';
    window.Android={aiPost(provider,key,model,json,rid){
      window.mockRequests.push(JSON.parse(json));
      const questions=Array.from({length:10},(_,i)=>({q:'Practice '+(i+1),options:['Correct','Wrong 1','Wrong 2','Wrong 3'],answer:0,why:'Explanation'}));
      const txt=JSON.stringify({questions});
      const answer=provider==='gemini'?{candidates:[{content:{parts:[{text:txt}]}}]}:{choices:[{message:{content:txt}}]};
      setTimeout(()=>window.__aiDone(rid,200,JSON.stringify(answer)),20);
    },aiStream(provider,model,json,rid){
      window.mockStreams.push({provider,model,body:JSON.parse(json),rid});
      const reply='Derivative explanation [S1]\n\n| Step | Result |\n|---|---|\n| 1 | 2 |\n\n'+String.fromCharCode(96).repeat(3)+'yallastudy-action\n'+JSON.stringify({type:'tasks',sid:'math',items:[{text:'Assistant reviewed task',date:new Date().toISOString().slice(0,10),minutes:25}]})+'\n'+String.fromCharCode(96).repeat(3);
      const chunk=provider==='gemini'?{candidates:[{content:{parts:[{text:reply}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:20,candidatesTokenCount:10,totalTokenCount:30}}:{choices:[{delta:{content:reply},finish_reason:'stop'}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}};
      setTimeout(()=>{if(!window.mockCancelled.includes(rid)){window.__aiChunk(rid,JSON.stringify(chunk));window.__aiDone(rid,200,'{}')}},650);
    },aiCancel(rid){window.mockCancelled.push(rid)},saveBegin(){window.backupRaw=''},saveChunk(data){window.backupRaw+=atob(data)},saveEnd(){window.__saved(true)},hasSecret(){return true},lock(){},unlock(){},version(){return '0.25.3-preview'},ytGet(){},setReminder(){}};

    window.WebSocket=class{close(){}};
    window.launchStates=[];
    new MutationObserver(records=>{
      for(const record of records)if(record.target.id==='appLaunch'&&record.target.classList.contains('leaving')){
        window.launchStates.push(getComputedStyle(record.target).animationName);
      }
    }).observe(document,{subtree:true,attributes:true,attributeFilter:['class']});
    if(!localStorage.getItem('user')){
      localStorage.setItem('look',JSON.stringify({theme:'light',pal:'green',lite:0}));
      localStorage.setItem('user',JSON.stringify({name:'طالب',f:false}));
      localStorage.setItem('subjects',JSON.stringify([{id:'math',name:'الرياضيات واختبار مادة طويلة للغاية',exam:(()=>{const d=new Date();d.setDate(d.getDate()+2);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})(),exams:[{id:'final',title:'فاينل',date:(()=>{const d=new Date();d.setDate(d.getDate()+10);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')})()}]}]));
      localStorage.setItem('stats',JSON.stringify({days:{[new Date().toLocaleDateString('en-CA')]:45},count:3}));
      localStorage.setItem('seenv',JSON.stringify('0.25.3'));
      localStorage.setItem('chats',JSON.stringify(Array.from({length:52},(_,i)=>({id:'legacy-'+i,title:'Legacy '+i,ts:Date.now()-i,msgs:Array.from({length:i===0?65:1},(_,j)=>({role:j%2?'ai':'user',text:'Old message '+j,fn:[]}))}))));
      localStorage.setItem('chatcur',JSON.stringify('legacy-0'));
    }
  };
  await send('Page.addScriptToEvaluateOnNewDocument',{source:'('+seed.toString()+')()'});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/'});
  const ready=async()=>{
    for(let i=0;i<100;i++){
      try{
        if(await run("!!document.getElementById('welcome')?.textContent.includes('طالب') && !!document.querySelector('#files .subject') && document.getElementById('appLaunch')?.hidden && !document.getElementById('home').inert"))return;
      }catch(e){if(!/context|navigat/i.test(e.message))throw e}
      await sleep(100);
    }
    throw Error('Application failed to boot or launch overlay did not clear');
  };
  await ready();
  assert(await run("window.launchStates.includes('fadeout')"),'Normal launch transition was not applied');
  assert(await run("document.getElementById('storageWarning').hidden"),'Storage warning at boot');
  const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click(); true');
  const visible=sel=>run('!!document.querySelector('+JSON.stringify(sel)+')?.getClientRects().length');
  assert(await visible('#free'));
  assert(await run("document.getElementById('todaystudy').textContent.includes('45')"));
  // Test the animated screen switch and the transform-only RTL tab indicator.
  const pageAnimation=await run(`(() => {
    document.querySelector('[data-t="subjects"]').click();
    return document.getAnimations().some(a=>a.id==='ys-tab-enter'&&a.effect.target.dataset.screen==='subjects');
  })()`);
  assert(pageAnimation,'No entrance motion on tab switch');
  await sleep(240);
  const indicator=await run(`(() => {
    const nav=document.getElementById('nav'),style=getComputedStyle(nav,'::before'),w=parseFloat(style.width);
    return {dx:new DOMMatrix(style.transform).m41,w};
  })()`);
  assert(Math.abs(indicator.dx+indicator.w)<2,`RTL tab indicator misaligned: ${JSON.stringify(indicator)}`);
  await run(`(() => {
    for(const tab of ['planner','room','home'])document.querySelector('[data-t="'+tab+'"]').click();
    return true;
  })()`);
  assert(await run("document.getElementById('home').dataset.tab==='home' && document.getAnimations().filter(a=>a.id==='ys-tab-enter').every(a=>a.effect.target.dataset.screen==='home')"));
  // Drag move and cancellation must leave the expected tab selected.
  const drag=cancel=>run(`(() => {
    const nav=document.getElementById('nav');
    const x=key=>{const r=nav.querySelector('[data-t="'+key+'"]').getBoundingClientRect();return r.left+r.width/2};
    const a=x('home'),b=x('subjects');
    for(const [type,clientX] of [['pointerdown',a],['pointermove',b],[${JSON.stringify(cancel?'pointercancel':'pointerup')},b]])nav.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,clientX,bubbles:true}));
    return document.getElementById('home').dataset.tab;
  })()`);
  assert.equal(await drag(true),'home');await sleep(80);
  assert.equal(await drag(false),'subjects');await sleep(240);
  await click('[data-t="home"]');
  for(const theme of ['light','dark']){
    await click('#burger');await click('[data-th="'+theme+'"]');await click('#menuclose');await sleep(260);
    for(const width of [320,390,768]){
      await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
      for(const tab of ['home','subjects','planner','room','chat']){
        await click('[data-t="'+tab+'"]');
        const result=await run(`(() => {
          const home=document.querySelector('main'),nav=document.querySelector('#nav');
          return {tab:home.dataset.tab,active:nav.querySelector('[aria-pressed=true]').dataset.t,
            visible:[...home.querySelectorAll(':scope > [data-screen]')].filter(e=>e.getClientRects().length).map(e=>e.dataset.screen),
            width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
            tabs:[...nav.querySelectorAll('button')].filter(e=>!e.hidden).map(e=>e.getBoundingClientRect().width)};
        })()`);
        assert.equal(result.tab,tab);assert.equal(result.active,tab);
        assert(result.visible.length && result.visible.every(x=>x===tab),JSON.stringify(result));
        assert(result.scroll<=result.width+1,`Horizontal overflow at ${width}/${theme}/${tab}: ${JSON.stringify(result)}`);
        assert(result.tabs.every(w=>w>=44),'Navigation targets too small');
      }
    }
  }
  await click('[data-t="subjects"]');
  await click('#files .subject summary');
  assert(await run("document.querySelector('#files .subject').open"));
  await click('#files .subject summary');
  assert(await run("!document.querySelector('#files .subject').open"),'Details close should not wait for animation');
  await click('#files .subject summary');
  assert(await run("document.querySelector('#files .subject').open"));
  await click('#subtoggle');
  await run("document.getElementById('subname').value='برمجة';true");await click('#subgo');
  assert(await run("JSON.parse(localStorage.getItem('subjects')).some(s=>s.name==='برمجة')"));
  await click('[data-t="planner"]');
  await run("document.getElementById('tasktext').value='راجع المحاضرة';true");await click('#taskadd');
  assert(await run("JSON.parse(localStorage.getItem('tasks')).some(t=>t.text==='راجع المحاضرة')"));
  await click('#tasks input');assert(await run("JSON.parse(localStorage.getItem('tasks'))[0].done"));
  // Upload a study text through the actual library, then verify the proposed
  // exam review and AI practice task. The provider is mocked: no network/key.
  await click('[data-t="subjects"]');
  await click('#files .subject .lecp summary');await sleep(80);
  await run(`(() => {
    const input=document.getElementById('file'),upload=[...document.querySelectorAll('#files .subject .lecp button')].find(b=>b.textContent.includes('محاضرة للمادة'));
    input.click=()=>{};upload.click();delete input.click;
    const dt=new DataTransfer();dt.items.add(new File(['Derivative: the rate of change.'], 'calculus.txt',{type:'text/plain'}));
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;
  })()`);
  for(let i=0;i<50;i++){if(await run("document.getElementById('files').textContent.includes('calculus')"))break;await sleep(100)}
  assert(await run("document.getElementById('files').textContent.includes('calculus')"));
  await click('[data-t="planner"]');await click('#smartplan summary');
  await click('#planbuild');
  assert(await run("document.getElementById('planpreview').textContent.includes('مراجعة شاملة') && document.getElementById('planpreview').textContent.includes('امتحان تدريبي')"));
  assert(await run("document.querySelector('#planpreview [data-exam-eve]')?.textContent.includes('مراجعة ليلة الامتحان')"));
  assert.equal(await run('window.mockRequests.length'),0,'AI request should not happen when planning');
  assert(await visible('#planweeknav'));
  assert(await run("getComputedStyle(document.getElementById('planpreview')).maxHeight==='none' && getComputedStyle(document.querySelector('#planpreview .plan-day')).borderTopLeftRadius==='15px' && document.querySelector('#caldays button').getBoundingClientRect().height>=76"),'Planner styles not applied after the legacy styles');
  assert.equal(await run("document.querySelectorAll('#planpreview .plan-day').length"),7);
  assert(await run("!document.getElementById('plannext').disabled"));
  await click('#plannext');
  assert(await run("document.getElementById('planweektitle').textContent.includes('الأسبوع 2 من')"));
  await click('#planprev');
  assert(await run("document.getElementById('planweektitle').textContent.includes('الأسبوع 1 من')"));
  for(const width of [320,390,768]){
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});
    const geometry=await run(`(() => {const e=document.getElementById('planpreview'),w=document.documentElement.clientWidth;return {page:document.documentElement.scrollWidth,w,preview:e.scrollWidth,pw:e.clientWidth,days:[...document.querySelectorAll('#caldays button')].map(x=>({w:x.clientWidth,s:x.scrollWidth}))}})()`);
    assert(geometry.page<=geometry.w+1&&geometry.preview<=geometry.pw+1&&geometry.days.every(x=>x.s<=x.w+1),`Planner overflow at ${width}: ${JSON.stringify(geometry)}`);
  }
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});

  await click('#planapply');
  const date=await run(`(() => {
    const ts=JSON.parse(localStorage.getItem('tasks')),review=ts.find(t=>t.kind==='exam-review'),mock=ts.find(t=>t.kind==='exam-mock');
    const eve=ts.filter(t=>t.date===mock.date&&t.auto);
    return {review:review.date,mock:mock.date,exam:mock.examDate,manual:ts.some(t=>t.text==='راجع المحاضرة'&&t.done),
      eveOnly:eve.every(t=>t.sid==='math'),eveMinutes:eve.reduce((n,t)=>n+t.minutes,0),dailyMinutes:Number(document.getElementById('planminutes').value)};
  })()`);
  assert(date.manual);assert(date.review<date.mock&&date.mock<date.exam);
  assert(date.eveOnly);assert.equal(date.eveMinutes,date.dailyMinutes);
  assert(await visible('#tasksummary'));
  assert(await run("document.querySelector('#tasksummary [role=progressbar]')!==null"));
  await click('#taskfilters [data-filter="done"]');
  assert(await run("[...document.querySelectorAll('#tasks .task-wrap')].every(t=>t.dataset.done==='true')"));
  await click('#taskfilters [data-filter="all"]');
  assert(await run("document.querySelectorAll('#tasks .task-wrap').length>=1"));

  await run(`document.getElementById('caldate').value=${JSON.stringify(date.review)};document.getElementById('caldate').dispatchEvent(new Event('change'));true`);
  await run("[...document.querySelectorAll('#tasks button')].find(b=>b.textContent==='راجع المادة').click();true");
  assert(await visible('#quiz'));assert(await run("document.getElementById('qbody').textContent.includes('calculus')"));await click('#qclose');
  await run(`document.getElementById('caldate').value=${JSON.stringify(date.mock)};document.getElementById('caldate').dispatchEvent(new Event('change'));true`);
  await run("[...document.querySelectorAll('#tasks button')].find(b=>b.textContent==='حل امتحان').click();true");
  assert(await visible('#mockgenerate'));await run("document.getElementById('mockcount').value='10';true");await click('#mockgenerate');
  for(let i=0;i<50;i++){if(await run("!!document.querySelector('#qbody .qq')"))break;await sleep(100)}
  assert.equal(await run('window.mockRequests.length'),1);
  assert(await run("JSON.stringify(window.mockRequests[0]).includes('Derivative')"));
  for(let i=0;i<10;i++){
    await run("[...document.querySelectorAll('#qbody .opt')].find(b=>b.textContent==='Correct').click();true");
    assert(await run("!document.querySelector('#qbody .why')"),'Answers disclosed before submission');
    await click('#qbody .join button:last-child');
  }
  assert(await run("document.querySelector('#qbody .score').textContent==='10 / 10'"));
  assert(await run("JSON.parse(localStorage.getItem('study24mocks'))[0].attempts[0].score===10 && JSON.parse(localStorage.getItem('tasks')).find(t=>t.kind==='exam-mock').done"));
  await click('#qclose');
  console.log('PASS: paged weekly plan, responsive preview at 320/390/768px, daily filters and progress, exam review, mock generation using selected material, saved results');
  await click('[data-t="subjects"]');await click('#subtoggle');
  await run("document.getElementById('subname').value='شبكات';true");await click('#subgo');
  await run(`(() => {const card=[...document.querySelectorAll('#files .subject')].find(x=>x.querySelector('.sname').textContent==='شبكات');const det=card.querySelector('.subset');det.open=true;const field=det.querySelector('input[type=date]'),d=new Date();field.value=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');field.dispatchEvent(new Event('change'));return true})()`);
  await run("document.getElementById('libsort').value='exam';document.getElementById('libsort').dispatchEvent(new Event('change'));true");
  assert(await run("[...document.querySelectorAll('#files .sname')].map(x=>x.textContent).join('|')==='شبكات|الرياضيات واختبار مادة طويلة للغاية|برمجة'"),'Subjects not sorted by upcoming exam');
  assert(await run("JSON.parse(localStorage.getItem('study24libsort'))==='exam'"));
  console.log('PASS: exam date sorting in library, undated subjects last, sort preference saved');


  // Assistant: migrate complete legacy history, local retrieval, streamed reply,
  // user-confirmed actions, cancellation and independent provider snapshot.
  await click('[data-t="chat"]');
  assert(await run("!localStorage.getItem('chats') && document.getElementById('aimsgs').textContent.includes('رسائل أقدم')"));
  await run("[...document.querySelectorAll('#aimsgs button')].find(b=>b.textContent.includes('رسائل أقدم')).click();true");
  assert(await run("document.getElementById('aimsgs').textContent.includes('Old message 0')"));
  await click('#aihistbtn');assert.equal(await run("document.querySelectorAll('#aihistlist .aihistrow').length"),52);
  await click('#aihistclose');await click('#aiclear');await sleep(200);
  await run("document.getElementById('aisubject').value='math';document.getElementById('aisubject').dispatchEvent(new Event('change'));document.getElementById('aitext').value='Explain Derivative';true");
  await click('#aisend');
  for(let i=0;i<60;i++){if(await run('window.mockStreams.length===1'))break;await sleep(100)}
  assert(await run("window.mockStreams.length===1 && JSON.stringify(window.mockStreams[0].body).includes('Derivative: the rate of change.')"));
  assert(await run("!JSON.stringify(window.mockStreams[0].body).includes('اسم المستخدم')"),'Profile name was transmitted');
  assert(await run("!JSON.parse(localStorage.getItem('tasks')).some(t=>t.text==='Assistant reviewed task')"),'Action applied without confirmation');
  // Change provider before the original stream completes; old response must still parse.
  await click('#aiset');await run("document.getElementById('aiprov').value='openai';document.getElementById('aiprov').dispatchEvent(new Event('change'));true");await click('#aisave');
  for(let i=0;i<60;i++){if(await run("!!document.querySelector('#aimsgs .assistant-action')"))break;await sleep(100)}
  assert(await run("document.getElementById('aimsgs').textContent.includes('Derivative explanation')&&!!document.querySelector('#aimsgs table')"),'Stream or Markdown render failed');
  assert(await run("!!document.querySelector('#aimsgs .source-links button')"),'Citation source not shown');
  assert(await run("!JSON.parse(localStorage.getItem('tasks')).some(t=>t.text==='Assistant reviewed task')"));
  await click('#aimsgs .assistant-action button');
  for(let i=0;i<40;i++){if(await run("JSON.parse(localStorage.getItem('tasks')).some(t=>t.text==='Assistant reviewed task')"))break;await sleep(100)}
  assert(await run("JSON.parse(localStorage.getItem('tasks')).filter(t=>t.text==='Assistant reviewed task').length===1"));
  await run("document.getElementById('aitext').value='Stop this response';true");await click('#aisend');
  for(let i=0;i<50;i++){if(await run('window.mockStreams.length===2'))break;await sleep(50)}
  assert(await run("window.mockStreams[1].provider==='openai'"));
  await click('#aistop');await sleep(180);assert(await run("window.mockCancelled.length===1 && document.getElementById('aimsgs').textContent.includes('اتوقف الرد')"));
  // Backup contains durable records, including migrated historical messages.
  await click('#bksave');
  for(let i=0;i<60;i++){if(await run("window.backupRaw.includes('assistant25-chat-legacy-0') && !document.getElementById('bksave').disabled"))break;await sleep(100)}
  assert(await run("JSON.parse(new TextDecoder().decode(Uint8Array.from(window.backupRaw.split(String.fromCharCode(10))[0],c=>c.charCodeAt(0)))).v===2"));
  assert(await run("window.backupRaw.includes('assistant25-chat-legacy-0') && window.backupRaw.includes('Old message 64')"));
  console.log('PASS: assistant legacy migration, local context, streaming, provider snapshot, Markdown, validated confirmation, cancellation, backup');

  await click('[data-t="home"]');await click('#free');assert(await visible('#focus'));assert(!(await visible('#home')));
  await click('#stopbtn');await click('#cbtns button:nth-child(2)');assert(await visible('#home'));
  assert(await run("document.getElementById('storageWarning').hidden"));
  // Lightweight mode disables JS and CSS motion, including delayed drawer close.
  await click('#burger');await click('#litefx');await click('#menuclose');
  assert(await run("document.getElementById('menu').hidden && document.documentElement.classList.contains('lite')"));
  assert(await run(`(() => {
    document.querySelector('[data-t="planner"]').click();
    return !document.getAnimations().some(a=>a.id==='ys-tab-enter')&&getComputedStyle(document.getElementById('nav'),'::before').transitionDuration==='0s';
  })()`),'Lite mode did not disable motion');
  await click('#burger');await click('#litefx');await click('#menuclose');await sleep(200);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await sleep(80);
  assert(await run(`(() => {
    document.querySelector('[data-t="subjects"]').click();
    return !document.getAnimations().some(a=>a.id==='ys-tab-enter')&&getComputedStyle(document.getElementById('nav'),'::before').transitionDuration==='0s';
  })()`),'System reduced motion was ignored');
  // Seed content through the same storage the app reads on launch.
  await run(`(() => {
    const subjects=JSON.parse(localStorage.getItem('subjects'));
    const math=subjects.find(s=>s.id==='math');
    delete math.exam;math.exams=[];
    subjects.push({id:'video-only',name:'Videos only'},{id:'lecture-only',name:'Lectures only'});
    localStorage.setItem('subjects',JSON.stringify(subjects));
    localStorage.setItem('tasks',JSON.stringify(JSON.parse(localStorage.getItem('tasks')).filter(t=>t.done)));
    localStorage.setItem('vids',JSON.stringify([
      {key:'video:aaaabbbbccc',id:'aaaabbbbccc',kind:'video',title:'Long lesson',subj:'video-only',items:[{id:'aaaabbbbccc',t:'Long lesson',d:'1:15:10'}]},
      {key:'video:ddddeeeefff',id:'ddddeeeefff',kind:'video',title:'Short lesson',subj:'math',items:[{id:'ddddeeeefff',t:'Short lesson',d:'12:30'}]},
      {key:'video:gggghhhhiii',id:'gggghhhhiii',kind:'video',title:'Unknown duration',subj:'video-only',items:[{id:'gggghhhhiii',t:'Unknown duration',d:''}]}
    ]));
    return true;
  })()`);
  const oldDocumentTime=await run("performance.timeOrigin");
  await send('Page.reload');
  for(let i=0;i<100;i++){
    await sleep(50);
    try{if(await run("performance.timeOrigin")!==oldDocumentTime)break}catch{}
  }
  await ready();
  assert(await run("window.launchStates.length===0 && document.getElementById('appLaunch').hidden"),'Reduced-motion launch should have no exit delay');
  assert(await run("JSON.parse(localStorage.getItem('subjects')).some(s=>s.name==='برمجة') && JSON.parse(localStorage.getItem('tasks'))[0].done"),'Data lost on relaunch');
  assert(await run("document.getElementById('libsort').value==='exam'"),'Sort preference lost on relaunch');
  await click('[data-t=chat]');assert(await run("document.getElementById('aimsgs').textContent.includes('Derivative explanation')"),'Assistant history lost on relaunch');
  await click('[data-t="subjects"]');
  const lecturesOnly="[...document.querySelectorAll('#files .subject')].find(x=>x.querySelector('.sname')?.textContent==='Lectures only')";
  assert.equal(await run(`${lecturesOnly}.querySelector('.subject-icon').textContent`),'LO');
  assert(await run("[...document.querySelectorAll('#files .subject')].some(x=>x.querySelector('.sname')?.textContent==='شبكات'&&x.querySelector('.subject-icon').textContent==='ش')"));
  await run(`${lecturesOnly}.open=true;true`);
  for(let i=0;i<20;i++){if(await run(`!!${lecturesOnly}.querySelector('.lecp')`))break;await sleep(50)}
  await run(`${lecturesOnly}.querySelector('.lecp').open=true;true`);
  const uploadButton=`[...${lecturesOnly}.querySelectorAll('.lecp button')].find(b=>b.textContent.includes('محاضرة للمادة'))`;
  for(let i=0;i<20;i++){if(await run(`!!${uploadButton}`))break;await sleep(50)}
  await run(`(() => {
    const input=document.getElementById('file'),upload=${uploadButton};
    input.click=()=>{};upload.click();delete input.click;
    const dt=new DataTransfer();dt.items.add(new File(['Planner lecture.'], 'planner-notes.txt',{type:'text/plain'}));
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;
  })()`);
  for(let i=0;i<50;i++){if(await run("document.getElementById('files').textContent.includes('planner-notes')"))break;await sleep(100)}
  assert(await run("document.getElementById('files').textContent.includes('planner-notes')"));
  await click('[data-t="planner"]');
  await run("document.getElementById('smartplan').open=true;document.getElementById('planminutes').value='30';true");
  await click('#planbuild');
  assert(await run("document.querySelector('#planpreview [data-kind=video]')&&document.getElementById('planpreview').textContent.includes('المدة تقديرية')"));
  await click('#planapply');
  const tasksFromDisk=()=>run("JSON.parse(localStorage.getItem('tasks'))");
  let saved=await tasksFromDisk();
  const kinds=id=>new Set(saved.filter(t=>!t.done&&t.auto&&t.sid===id).map(t=>t.videoId?'video':t.fid?'lecture':'other'));
  assert.deepEqual(kinds('video-only'),new Set(['video']));
  assert.deepEqual(kinds('lecture-only'),new Set(['lecture']));
  assert.deepEqual(kinds('math'),new Set(['lecture','video']));
  const parts=saved.filter(t=>t.videoId==='aaaabbbbccc');
  assert(parts.length>=3);
  assert.equal(parts[0].videoStart,0);
  assert.equal(parts.at(-1).videoEnd,4510);
  assert(parts.every((part,i)=>part.minutes<=30&&(!i||part.videoStart===parts[i-1].videoEnd)));
  const selectDay=d=>run(`document.getElementById('caldate').value=${JSON.stringify(d)};document.getElementById('caldate').dispatchEvent(new Event('change'));true`);
  const longRow="[...document.querySelectorAll('#tasks .task-wrap')].find(t=>t.dataset.done==='false'&&t.querySelector('.task-copy b').textContent==='Long lesson')";
  await selectDay(parts[0].date);
  await run(`${longRow}.querySelector('input[type=checkbox]').click();true`);
  await run("document.getElementById('smartplan').open=true;true");
  await click('#planbuild');await click('#planapply');
  saved=await tasksFromDisk();
  const remainingParts=saved.filter(t=>t.videoId==='aaaabbbbccc'&&!t.done);
  assert.equal(remainingParts[0].videoStart,parts[0].videoEnd);
  await selectDay(remainingParts[0].date);
  await run(`Android.ytShow=(top,url)=>{window.playbackUrl=url};Android.ytHide=()=>{};${longRow}.querySelector('button.primary').click();true`);
  assert.equal(await run("new URL(window.playbackUrl).searchParams.get('t')"),remainingParts[0].videoStart+'s');
  await click('#stopbtn');await click('#cbtns button:nth-child(2)');
  console.log('PASS: content-aware plans, video time ranges, estimated duration, split progress, and timestamp playback URL.');
  assert.deepEqual(errors,[]);
  console.log('PASS: browser boot, 5 tabs, RTL layouts at 320/390/768px in light/dark, subject and task persistence, timer and settings.');
  console.log('PASS: launch fade, rapid tab changes, RTL indicator drag/cancel, immediate details close, lite and OS reduced motion, relaunch data integrity.');
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  ws?.close();proc?.kill();server.close();setTimeout(()=>{try{fs.rmSync(profile,{recursive:true,force:true})}catch{}},500);
});
