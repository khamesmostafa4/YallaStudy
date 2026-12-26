/* YallaStudy assistant: local context, durable conversation schema, and explicit action validation. */
const Assistant25=(()=>{
  const PREFIX='assistant25-',MAX_TEXT=16000,MAX_SOURCE=16000,MAX_ATTACH=14e6;
  const MODES={general:'ساعد الطالب بإجابة واضحة ومتوازنة.',tutor:'اشرح خطوة خطوة. اسأل سؤال فهم واحد عند الحاجة ولا تفترض الإجابة.',summary:'لخص النقاط المهمة في عناوين واضحة مع أمثلة قصيرة.',quiz:'اختبر الطالب تدريجياً. لا تكشف الإجابة قبل محاولته. اقترح اختباراً محفوظاً عند الطلب.',review:'ركز على الاسترجاع النشط والمفاهيم التي يحتاج الطالب مراجعتها.',solve:'اشرح الحل والمنطق خطوة خطوة، ووضح طريقة التحقق.',plan:'اقترح خطة واقعية حسب المواعيد والوقت، ولا تغيّر الجدول بنفسك.'};
  const id=()=>Date.now().toString(36)+'-'+(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2));
  const safeId=s=>typeof s==='string'&&/^[A-Za-z0-9-]{1,120}$/.test(s);
  const recordId=(type,key)=>PREFIX+type+'-'+key;
  const recordType=r=>r&&r.assistant25===true&&['chat','attachment'].includes(r.kind)&&typeof r.id==='string'&&r.id.startsWith(PREFIX+r.kind+'-');
  const normalize=s=>String(s??'').toLowerCase().normalize('NFKC').replace(/[\u064b-\u065f\u0670]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const stop=new Set('في من الى علي عن مع اي هو هي شرح اشرح لي لخص اعمل كيف ما هذا هذه المادة المحاضرة الملف the a an is of in to and what explain summarize please'.split(' '));
  const words=s=>[...new Set(normalize(s).split(' ').filter(x=>x.length>1&&!stop.has(x)))].slice(0,60);
  const cap=(s,n)=>String(s??'').slice(0,n);
  const number=(n,min,max,otherwise)=>Number.isFinite(+n)&&+n>=min&&+n<=max?Math.round(+n):otherwise;
  function normalizeFiles(m){
    const list=Array.isArray(m?.files)?m.files:Array.isArray(m?.fn)?m.fn.map(name=>({name,gone:true})):[];
    return list.filter(x=>x&&typeof x.name==='string').map(f=>({name:cap(f.name,260),...(safeId(f.id)?{id:f.id}:{}),...(f.origin==='library'||f.origin==='attachment'?{origin:f.origin}:{}),...(!f.id||f.gone?{gone:true}:{})}));
  }
  function normalizeChat(c){
    const key=safeId(c?.id)?c.id:id(),msgs=Array.isArray(c?.msgs)?c.msgs:[];
    return {id:key,title:typeof c?.title==='string'?c.title:'',ts:Number(c?.ts)||Date.now(),pinned:!!c?.pinned,mode:MODES[c?.mode]?c.mode:'general',sid:safeId(c?.sid)?c.sid:'',progress:!!c?.progress,draft:typeof c?.draft==='string'?c.draft:'',pending:normalizeFiles({files:c?.pending}),
      msgs:msgs.filter(m=>m&&['user','ai','err'].includes(m.role)&&typeof m.text==='string').map((m,i)=>{
        const actions=(Array.isArray(m.actions)?m.actions:[]).map(a=>{
          const v=validatedAction(a)||(a?.type==='quiz'&&Array.isArray(a.items)?validatedAction({...a,items:a.items.map(x=>({q:x.q,options:x.opts,answer:x.a,why:x.why}))}):null);
          return v?{...v,applied:!!a.applied}:null;
        }).filter(Boolean);
        const sources=(Array.isArray(m.sources)?m.sources:[]).filter(x=>x&&safeId(x.id)&&['library','attachment'].includes(x.origin)&&/^S\d+$/.test(x.source)&&Number.isInteger(x.page)&&x.page>=1).map(x=>({id:x.id,origin:x.origin,source:x.source,page:x.page,name:cap(x.name,260),kind:x.kind==='pdf'?'pdf':'txt',excerpt:cap(x.excerpt,250)}));
        const u=m.usage,usage=u&&['input','output','total'].every(k=>Number.isFinite(u[k])&&u[k]>=0)?{input:u.input,output:u.output,total:u.total}:null;
        return {id:safeId(m.id)?m.id:'old-'+i,role:m.role,text:m.text,files:normalizeFiles(m),status:m.status==='pending'?'interrupted':m.status,ts:Number(m.ts)||0,
          sid:safeId(m.sid)?m.sid:'',replyTo:safeId(m.replyTo)?m.replyTo:'',model:cap(m.model,100),provider:cap(m.provider,20),usage,actions,sources,warnings:Array.isArray(m.warnings)?m.warnings.map(x=>cap(x,400)).slice(0,6):[],
          sentFiles:Array.isArray(m.sentFiles)?m.sentFiles.map(x=>cap(x,260)).slice(0,20):[]};
      })};
  }
  function chatRecord(c){return {id:recordId('chat',c.id),kind:'chat',assistant25:true,chat:c}}
  function legacyChats(chats,chat){
    const rows=Array.isArray(chats)&&chats.length?chats:Array.isArray(chat)&&chat.length?[{id:'legacy',title:'',msgs:chat}]:[];
    return rows.map(normalizeChat);
  }
  function ranked(query,chunks,budget=MAX_SOURCE,count=8){
    const terms=words(query);
    const sorted=chunks.map((c,i)=>{
      const t=normalize(c.text),name=normalize(c.name),score=terms.reduce((n,w)=>n+(t.includes(w)?2:0)+(name.includes(w)?3:0),0);
      return {...c,score,order:i};
    }).filter(c=>c.text?.trim()).sort((a,b)=>b.score-a.score||a.order-b.order);
    const result=[];let used=0;
    for(const c of sorted){if(result.length>=count||used>=budget)break;const text=cap(c.text,Math.min(2600,budget-used));if(!text)continue;result.push({...c,text,source:'S'+(result.length+1)});used+=text.length}
    return result;
  }
  function context(messages,question,budget=MAX_TEXT){
    const clean=messages.filter(m=>['user','ai'].includes(m.role)&&m.text?.trim()&&m.status!=='interrupted');
    let used=0;const recent=[];
    for(let i=clean.length-1;i>=0&&recent.length<12;i--){const m=clean[i],remaining=budget-used;if(remaining<200)break;const text=cap(m.text,remaining);recent.unshift({role:m.role,text});used+=text.length}
    const old=clean.slice(0,Math.max(0,clean.length-recent.length));
    const relevant=ranked(question,old.map((m,i)=>({name:m.role,text:m.text,page:i+1})),2500,5);
    return {recent,memory:relevant.map(m=>(m.name==='user'?'الطالب: ':'رد سابق: ')+m.text).join('\n')};
  }
  function weakTopics(mocks,sid){
    const rows=[];
    for(const m of (mocks||[]).filter(x=>x.sid===sid).sort((a,b)=>b.created-a.created).slice(0,4)){
      const a=m.attempts?.at(-1);if(!a||!Array.isArray(m.items))continue;
      m.items.forEach((q,i)=>{if(a.answers?.[i]!==q.a&&typeof q.q==='string')rows.push(cap(q.q,220))});
    }
    return [...new Set(rows)].slice(0,12);
  }
  function date(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s}
  function validatedAction(a){
    if(!a||typeof a!=='object'||!safeId(a.sid))return null;
    const str=(s,max)=>typeof s==='string'&&s.trim()&&s.trim().length<=max?s.trim():null;
    if(a.type==='tasks'){
      if(!Array.isArray(a.items)||!a.items.length||a.items.length>6)return null;
      const items=a.items.map(x=>{const text=str(x?.text,200),minutes=number(x?.minutes,1,180,0);return text&&minutes&&date(x?.date)?{text,date:x.date,minutes}:null});
      return items.every(Boolean)?{type:a.type,sid:a.sid,items}:null;
    }
    if(a.type==='reschedule'){
      const minutes=number(a.minutes,1,180,0);
      return safeId(a.taskId)&&date(a.date)&&minutes?{type:a.type,sid:a.sid,taskId:a.taskId,date:a.date,minutes}:null;
    }
    if(a.type==='note'){const text=str(a.text,8000);return text&&safeId(a.fid)?{type:a.type,sid:a.sid,fid:a.fid,text}:null}
    if(a.type==='cards'){
      if(!safeId(a.fid)||!Array.isArray(a.items)||!a.items.length||a.items.length>20)return null;
      const items=a.items.map(i=>{const q=str(i?.q,800),answer=str(i?.answer,1600);return q&&answer?{q,answer}:null});
      return items.every(Boolean)?{type:a.type,sid:a.sid,fid:a.fid,items}:null;
    }
    if(a.type==='quiz'){
      if(!Array.isArray(a.items)||!a.items.length||a.items.length>25)return null;
      const items=a.items.map(i=>{
        const q=str(i?.q,800),why=str(i?.why,1200)||'',opts=Array.isArray(i?.options)?i.options.map(x=>str(x,500)):[],answer=i?.answer;
        return q&&opts.length===4&&opts.every(Boolean)&&new Set(opts.map(normalize)).size===4&&Number.isInteger(answer)&&answer>=0&&answer<4?{q,opts,a:answer,why}:null;
      });return items.every(Boolean)?{type:a.type,sid:a.sid,items}:null;
    }
    return null;
  }
  function parseResponse(text){
    const actions=[];
    const display=String(text??'').replace(/\x60\x60\x60yallastudy-action\s*\n([\s\S]*?)\n?\x60\x60\x60/gi,(_,json)=>{
      try{const raw=JSON.parse(json),list=Array.isArray(raw)?raw:[raw];for(const a of list.slice(0,3)){const v=validatedAction(a);if(v&&actions.length<3)actions.push(v)}}catch{}
      return '';
    }).trim();
    return {text:display,actions};
  }
  function usage(provider,j){
    const u=provider==='gemini'?j?.usageMetadata:(j?.response?.usage||j?.usage);
    if(!u)return null;
    const input=Number(provider==='gemini'?u.promptTokenCount:(u.prompt_tokens??u.input_tokens)),output=Number(provider==='gemini'?u.candidatesTokenCount:(u.completion_tokens??u.output_tokens));
    const total=Number(u.totalTokenCount??u.total_tokens);
    return Number.isFinite(input)&&Number.isFinite(output)&&input>=0&&output>=0?{input,output,total:Number.isFinite(total)?Math.max(input+output,total):input+output}:null;
  }
  function part(provider,j,stream=false){
    if(provider==='openai'&&j?.type==='response.output_text.delta')return String(j.delta||'');
    if(provider==='openai'&&!stream&&Array.isArray(j?.output))return j.output.flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text||'').join('');
    return provider==='gemini'?(j?.candidates?.[0]?.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join(''):
      String(stream?j?.choices?.[0]?.delta?.content||'':j?.choices?.[0]?.message?.content||'');
  }
  function finish(provider,j){
    const reason=provider==='gemini'?j?.candidates?.[0]?.finishReason:j?.choices?.[0]?.finish_reason||(j?.response?.status==='incomplete'||j?.status==='incomplete'?'length':'');
    return {reason:reason||'',blocked:!!j?.promptFeedback?.blockReason||['SAFETY','RECITATION','BLOCKLIST','PROHIBITED_CONTENT','SPII','content_filter'].includes(reason),incomplete:['MAX_TOKENS','length'].includes(reason)};
  }
  function useResponses(cfg){return cfg.provider==='openai'&&/^gpt-6(?:[.\-]|$)/i.test(cfg.model)}
  function providerBody(body,cfg,stream){
    if(!useResponses(cfg))return stream&&cfg.provider==='openai'?{...body,stream:true,stream_options:{include_usage:true}}:body;
    const input=(body.messages||[]).map(m=>{
      if(typeof m.content==='string')return {role:m.role,content:m.content};
      const content=(Array.isArray(m.content)?m.content:[]).map(p=>p.type==='image_url'?{type:'input_image',image_url:p.image_url.url,detail:'auto'}:p.type==='file'?{type:'input_file',filename:p.file.filename,file_data:p.file.file_data}:{type:'input_text',text:String(p.text||'')});
      return {role:m.role,content};
    });
    const out={model:cfg.model,input,store:false,max_output_tokens:body.max_completion_tokens||3500};
    if(stream)out.stream=true;
    if(body.response_format?.type==='json_object')out.text={format:{type:'json_object'}};
    return out;
  }
  function attachmentEstimate(blob,mime){return mime?.startsWith('text/')?blob.size:Math.ceil(blob.size/3)*4}
  return {PREFIX,MAX_TEXT,MAX_SOURCE,MAX_ATTACH,MODES,id,safeId,recordId,recordType,normalize,words,cap,normalizeChat,chatRecord,legacyChats,ranked,context,weakTopics,date,validatedAction,parseResponse,usage,part,finish,useResponses,providerBody,attachmentEstimate};
})();
if(typeof module!=='undefined')module.exports=Assistant25;
