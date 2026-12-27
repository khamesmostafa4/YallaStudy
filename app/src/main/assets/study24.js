// Local-only helpers for v0.24. Kept independent from the DOM and Android bridge.
const Study24=(()=>{
  const clamp=(n,a,b,d=a)=>Number.isFinite(+n)?Math.min(b,Math.max(a,Math.round(+n))):d;
  const date=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&date(new Date(d+'T12:00:00'))===d;
  const shift=(d,n)=>{const x=new Date(d+'T12:00:00');x.setDate(x.getDate()+n);return date(x)};
  const normalize=s=>String(s??'').normalize('NFKD').replace(/[\u064B-\u065F\u0670]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').toLocaleLowerCase().trim();
  const matches=(query,...values)=>normalize(query).split(/\s+/).filter(Boolean).every(q=>values.some(v=>normalize(v).includes(q)));
  function subjectInitials(name){
    const initials=[];
    for(const word of String(name??'').normalize('NFC').trim().split(/\s+/u)){
      const first=word.match(/[\p{L}\p{N}]/u)?.[0];
      if(!first)continue;
      initials.push(Array.from(first.toUpperCase())[0]);
      if(initials.length===2)break;
    }
    return initials.join('')||'م';
  }
  const examList=s=>[...(validDate(s.exam)?[{id:'main',title:'الامتحان',date:s.exam}]:[]),...(Array.isArray(s.exams)?s.exams.filter(e=>e&&validDate(e.date)):[])].sort((a,b)=>a.date.localeCompare(b.date));
  const nextExam=(s,today)=>examList(s).find(e=>e.date>=today);
  // The nearest upcoming date includes extra exams and today's exam. Past
  // exams and subjects without a future date stay at the end of the list.
  function sortSubjectsByExam(subjects,today){
    return subjects.map((s,i)=>({s,i,exam:nextExam(s,today)?.date||'9999-12-31'}))
      .sort((a,b)=>a.exam.localeCompare(b.exam)||String(a.s.name||'').localeCompare(String(b.s.name||''),'ar')||a.i-b.i)
      .map(x=>x.s);
  }
  function videoSeconds(value){
    if(Number.isSafeInteger(value)&&value>0&&value<=360000)return value;
    if(typeof value!=='string')return 0;
    const time=value.trim().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
    if(!/^\d{1,4}(?::[0-5]\d){1,2}$/.test(time))return 0;
    return videoSeconds(time.split(':').reduce((n,part)=>n*60+Number(part),0));
  }
  function videoTime(seconds){
    const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60;
    return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(s).padStart(2,'0');
  }
  function remainingVideoRanges(duration,tasks){
    let cursor=0;
    const ranges=[];
    for(const task of tasks.filter(t=>Number.isInteger(t.videoStart)&&Number.isInteger(t.videoEnd)&&t.videoStart>=0&&t.videoEnd>t.videoStart).sort((a,b)=>a.videoStart-b.videoStart)){
      if(task.videoStart>=duration)break;
      if(task.videoStart>cursor)ranges.push([cursor,task.videoStart]);
      cursor=Math.max(cursor,Math.min(duration,task.videoEnd));
    }
    if(cursor<duration)ranges.push([cursor,duration]);
    return ranges;
  }
  function videoPart(unit,start,end){
    const {videoRanges,...task}=unit;
    return {...task,key:start===0&&end===unit.videoDuration?unit.key:`${unit.key}:${start}:${end}`,videoStart:start,videoEnd:end,minutes:Math.ceil((end-start)/60)};
  }

  // Reserve one revision and one practice exam for every dated exam.
  // The stable key includes the date, so rescheduling an exam creates a new
  // proposed pair without disturbing historical completed work.
  function examPrepUnits(subjects,{today,minutes=120,work=25,existing=[],horizon=60}){
    const result=[],seen=new Set(existing.filter(t=>t.key&&(t.done||!t.auto)).map(t=>t.key));
    const through=shift(today,horizon);
    for(const s of subjects.filter(s=>!s.archived))for(const e of examList(s)){
      if(e.date<today||e.date>through)continue;
      const key='exam:'+s.id+':'+String(e.id||e.title)+':'+e.date;
      const deadline=e.date>today?shift(e.date,-1):today, priority=3;
      for(const [kind,offset,label,max] of [['exam-review',2,'مراجعة شاملة',60],['exam-mock',1,'امتحان تدريبي بالذكاء الاصطناعي',45]]){
        const k=key+':'+kind;if(seen.has(k))continue;seen.add(k);
        const target=shift(e.date,-offset),preferred=target<today?today:target;
        result.push({key:k,prepKey:key,kind,sid:s.id,subjectName:s.name,examId:e.id,examDate:e.date,examTitle:e.title||'امتحان',
          text:label+' · '+s.name+' · '+(e.title||'امتحان'),target:preferred,originalTarget:target,deadline,priority,
          minutes:Math.min(clamp(minutes,15,720,120),clamp(work,15,max,25)),order:kind==='exam-review'?0:1});
      }
    }
    return result;
  }

  function examEves(subjects,today,horizon=60){
    const byDate=new Map(),through=shift(today,horizon);
    for(const subject of subjects){
      if(subject.archived)continue;
      for(const exam of examList(subject)){
        if(exam.date<=today||exam.date>through)continue;
        const date=shift(exam.date,-1);
        if(!byDate.has(date))byDate.set(date,new Map());
        const bySubject=byDate.get(date);
        if(!bySubject.has(subject.id))bySubject.set(subject.id,{sid:subject.id,subjectName:subject.name,
          examId:exam.id,examDate:exam.date,examTitle:exam.title||'امتحان',priority:clamp(subject.priority,1,3,1)});
      }
    }
    return byDate;
  }

  // Earliest deadlines first, high priority breaks ties. Every unit consumes time
  // only once; never allocate a day past its deadline or over the capacity.
  function makePlan(units,{today,minutes,days,subjects=[],existing=[],horizon=60}){
    const capacity=clamp(minutes,15,720,120),allowed=new Set(days),used=new Map(),eve=examEves(subjects,today,horizon);
    for(const t of existing){
      const planned=validDate(t.date)&&t.date>today?t.date:today;
      if(!t.done&&!t.auto)used.set(planned,(used.get(planned)||0)+clamp(t.minutes,1,720,25));
      // Keep time already spent on the reserved day when rebuilding the plan.
      const completion=validDate(t.day)?t.day:t.date;
      if(t.done&&eve.has(completion)&&Number(t.minutes)>0)used.set(completion,(used.get(completion)||0)+clamp(t.minutes,1,720,25));
    }
    const budgets=new Map();
    for(const [date,exams] of eve){
      const remaining=Math.max(0,capacity-(used.get(date)||0));
      const ordered=[...exams.values()].sort((a,b)=>b.priority-a.priority||String(a.sid).localeCompare(String(b.sid)));
      budgets.set(date,new Map(ordered.map(({sid},i)=>[sid,Math.floor(remaining/ordered.length)+(i<remaining%ordered.length?1:0)])));
    }
    const freeFor=(d,sid)=>budgets.has(d)?budgets.get(d).get(sid)||0:capacity-(used.get(d)||0);
    const scheduled=[],unscheduled=[],seen=new Set();
    const add=(task,d,min)=>{
      scheduled.push({...task,date:d,minutes:min});
      used.set(d,(used.get(d)||0)+min);
      if(budgets.has(d))budgets.get(d).set(task.sid,freeFor(d,task.sid)-min);
    };
    const cmp=(a,b)=>a.deadline.localeCompare(b.deadline)||b.priority-a.priority||String(a.sid).localeCompare(String(b.sid))||(a.order||0)-(b.order||0);
    const prep=units.filter(u=>u.kind==='exam-review'||u.kind==='exam-mock')
      .sort((a,b)=>a.examDate.localeCompare(b.examDate)||String(a.prepKey).localeCompare(String(b.prepKey))||a.order-b.order);
    const regular=units.filter(u=>u.kind!=='exam-review'&&u.kind!=='exam-mock').sort(cmp);
    const dates=Array.from({length:horizon},(_,i)=>shift(today,i)).filter(d=>eve.has(d)||allowed.has(new Date(d+'T12:00:00').getDay()));
    const reviewDates=new Map(existing.filter(t=>t.kind==='exam-review'&&(t.done||!t.auto)&&validDate(t.date)).map(t=>[t.prepKey,t.date]));
    const lastVideoDate=new Map();
    for(const unit of [...prep,...regular]){
      if(seen.has(unit.key))continue;seen.add(unit.key);
      const min=clamp(unit.minutes,1,720,25);
      let candidates=dates.filter(d=>d<=unit.deadline&&(!eve.has(d)||eve.get(d).has(unit.sid)));
      if(unit.target){
        // Prefer the intended day, then a nearby earlier day; use a later
        // day only if necessary, and never past the exam deadline.
        const past=candidates.filter(d=>d<=unit.target).reverse(),later=candidates.filter(d=>d>unit.target);
        candidates=[...past,...later];
        if(unit.kind==='exam-mock'&&reviewDates.has(unit.prepKey))candidates=candidates.filter(d=>d>=reviewDates.get(unit.prepKey));
      }
      if(unit.videoId&&lastVideoDate.has(unit.sid))candidates=candidates.filter(d=>d>=lastVideoDate.get(unit.sid));
      if(unit.videoDuration){
        for(const [start,end] of unit.videoRanges){
          let cursor=start;
          const whole=candidates.find(d=>d>=(lastVideoDate.get(unit.sid)||today)&&Math.min(180,freeFor(d,unit.sid))*60>=end-start);
          for(const d of whole?[whole]:candidates){
            if(d<(lastVideoDate.get(unit.sid)||today))continue;
            // Keep each task inside the focus timer's 180-minute ceiling.
            while(cursor<end&&freeFor(d,unit.sid)>0){
              const seconds=Math.min(180,freeFor(d,unit.sid))*60;
              const part=videoPart(unit,cursor,Math.min(end,cursor+seconds));
              add(part,d,part.minutes);
              lastVideoDate.set(unit.sid,d);
              cursor=part.videoEnd;
            }
            if(cursor===end)break;
          }
          if(cursor<end)unscheduled.push(videoPart(unit,cursor,end));
        }
        continue;
      }
      const slot=candidates.find(d=>freeFor(d,unit.sid)>=min);
      if(slot){add(unit,slot,min);if(unit.kind==='exam-review')reviewDates.set(unit.prepKey,slot);if(unit.videoId)lastVideoDate.set(unit.sid,slot)}
      else unscheduled.push(unit);
    }
    // Fill the remaining time with a review for the exam subject, even if
    // all of its original materials have already been completed.
    const occupied=new Set(existing.filter(t=>t.key&&(t.done||!t.auto)).map(t=>t.key));
    for(const [d,exams] of [...eve].sort(([a],[b])=>a.localeCompare(b))){
      for(const exam of exams.values()){
        let part=1;
        while(freeFor(d,exam.sid)>0){
          const key='exam-eve:'+exam.sid+':'+exam.examDate+':'+part++;
          if(occupied.has(key))continue;
          const block=Math.min(180,freeFor(d,exam.sid));
          add({...exam,key,kind:'exam-eve-review',originalTarget:d,deadline:d,priority:3,
            text:'مراجعة ليلة الامتحان · '+exam.subjectName},d,block);
        }
      }
    }
    return {scheduled,unscheduled,used,eve};
  }
  const taskDate=(task,today)=>validDate(task.date)?task.date:(task.done&&validDate(task.day)?task.day:today);
  function tasksFor(tasks,selected,today){
    return tasks.filter(t=>{const d=taskDate(t,today);return d===selected||(!t.done&&selected===today&&d<today)})
      .sort((a,b)=>Number(a.done)-Number(b.done)||(b.priority||1)-(a.priority||1)||String(a.time||'99:99').localeCompare(String(b.time||'99:99')));
  }
  const cardKey=item=>JSON.stringify([String(item.q),String(item.opts?.[item.a]??'')]);
  function rateCard(previous,grade,today){
    const p=previous||{},old=clamp(p.interval,1,90,1),reviews=clamp(p.reviews,0,1000000,0)+1;
    const interval=grade==='again'?1:grade==='hard'?Math.max(1,Math.ceil(old*1.25)):grade==='easy'?Math.max(4,old*3):Math.max(2,old*2);
    const n=Math.min(90,interval);
    return {interval:n,due:shift(today,n),reviews,grade,misses:(p.misses||0)+(grade==='again'?1:0)};
  }
  function allCards(f){
    const map=new Map();
    for(const item of [...(f.manualCards||[]),...(f.quizzes||[]).flatMap(q=>q.items||[])]){
      if(item&&typeof item.q==='string'&&Array.isArray(item.opts)&&typeof item.opts[item.a]==='string')map.set(cardKey(item),item);
    }
    return [...map.values()];
  }
  const dueCards=(f,today)=>allCards(f).filter(item=>!f.cardReview?.[cardKey(item)]||f.cardReview[cardKey(item)].due<=today);
  // Stream backup text rather than building an array of all encoded lines.
  async function* lines(file){
    const decoder=new TextDecoder(),step=262144;let carry='';
    for(let offset=0;offset<file.size;offset+=step){
      carry+=decoder.decode(await file.slice(offset,offset+step).arrayBuffer(),{stream:true});
      let start=0,index;
      while((index=carry.indexOf('\n',start))!==-1){const line=carry.slice(start,index).replace(/\r$/,'');if(line.trim())yield line;start=index+1}
      carry=carry.slice(start);
      if(offset%(step*16)===0)await new Promise(r=>setTimeout(r,0));
    }
    carry+=decoder.decode();if(carry.trim())yield carry;
  }
  const decodeBlob=(encoded,mime)=>{
    const blocks=[];
    for(let offset=0;offset<encoded.length;offset+=262144){
      const s=atob(encoded.slice(offset,offset+262144)),bytes=new Uint8Array(s.length);
      for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);blocks.push(bytes);
    }
    return new Blob(blocks,{type:mime||''});
  };
  const json=(prefs,key,fallback)=>{try{return JSON.parse(prefs[key])??fallback}catch{return fallback}};
  const union=(a,b,key='id')=>{
    const result=[...(Array.isArray(a)?a:[])],seen=new Set(result.map(x=>x?.[key]).filter(Boolean));
    for(const x of Array.isArray(b)?b:[])if(x&&x[key]&&!seen.has(x[key])){result.push(x);seen.add(x[key])}
    return result;
  };
  // Merge deliberately preserves current profile, settings, secrets and conflicting records.
  function mergePrefs(current,incoming,choices,allowedIds){
    const next=Object.assign(Object.create(null),current),write=(k,v)=>next[k]=JSON.stringify(v);
    if(choices.materials){
      write('subjects',union(json(current,'subjects',[]),json(incoming,'subjects',[])));
      write('vids',union(json(current,'vids',[]),json(incoming,'vids',[]),'key'));
    }
    if(choices.tasks)write('tasks',union(json(current,'tasks',[]),json(incoming,'tasks',[])));
    if(choices.notes){
      const notes=json(current,'notes',{}),revs=json(current,'revs',{}),pos=json(current,'pos',{});
      const n=json(incoming,'notes',{}),r=json(incoming,'revs',{}),p=json(incoming,'pos',{});
      for(const id of allowedIds){if(n[id])notes[id]=union(notes[id],n[id]);if(r[id]&&!revs[id])revs[id]=r[id];if(p[id]&&!pos[id])pos[id]=p[id]}
      write('notes',notes);write('revs',revs);write('pos',pos);
      const saved=json(current,'study24mocks',[]),incomingMocks=json(incoming,'study24mocks',[]);
      const merged=union(saved,incomingMocks);
      const byId=new Map((Array.isArray(incomingMocks)?incomingMocks:[]).map(x=>[x?.id,x]));
      write('study24mocks',merged.map(x=>({...x,attempts:union(x.attempts,byId.get(x.id)?.attempts)})));
    }
    if(choices.stats){
      const a=json(current,'stats',{days:{},count:0}),b=json(incoming,'stats',{days:{},count:0});
      a.days||={};a.subj||={};a.count=Math.max(a.count||0,b.count||0);
      for(const [k,v] of Object.entries(b.days||{}))if(validDate(k)&&Number.isFinite(v))a.days[k]=Math.max(a.days[k]||0,v);
      for(const [w,group] of Object.entries(b.subj||{})){if(!validDate(w))continue;const dest=a.subj[w]||(a.subj[w]={});for(const [id,v] of Object.entries(group||{}))if(/^[a-zA-Z0-9-]+$/.test(id)&&Number.isFinite(v))dest[id]=Math.max(dest[id]||0,v)}
      write('stats',a);write('study24log',union(json(current,'study24log',[]),json(incoming,'study24log',[])).sort((x,y)=>y.ts-x.ts).slice(0,2000));
    }
    return next;
  }
  return {clamp,date,validDate,shift,normalize,matches,subjectInitials,examList,nextExam,sortSubjectsByExam,examPrepUnits,examEves,makePlan,videoSeconds,videoTime,remainingVideoRanges,taskDate,tasksFor,cardKey,rateCard,allCards,dueCards,lines,decodeBlob,mergePrefs};
})();
if(typeof module!=='undefined')module.exports=Study24;
