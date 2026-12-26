/* Safe, offline renderer for assistant responses. All model text is rendered as text nodes. */
const Assistant25View=(()=>{
  const MATH='http://www.w3.org/1998/Math/MathML';
  const node=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e};
  function math(source,display=false){
    const math=document.createElementNS(MATH,'math');math.setAttribute('display',display?'block':'inline');
    math.setAttribute('aria-label',source);
    const chars={times:'×',cdot:'·',div:'÷',pm:'±',le:'≤',ge:'≥',neq:'≠',infty:'∞',pi:'π',alpha:'α',beta:'β',theta:'θ',sum:'∑',int:'∫',rightarrow:'→',approx:'≈'};
    let p=0,depth=0;source=source.trim().slice(0,1500);
    function n(tag,text){const e=document.createElementNS(MATH,tag);if(text!=null)e.textContent=text;return e}
    function group(){if(++depth>25){depth--;const rest=source.slice(p);p=source.length;return n('mtext',rest)}let r=n('mrow');if(source[p]==='{'){p++;while(p<source.length&&source[p]!=='}')r.append(atom());if(source[p]==='}')p++}else r.append(atom(false));depth--;return r}
    function atom(scripts=true){
      let c=source[p++]||'',a;
      if(c==='{'){p--;a=group()}
      else if(c==='\\'){
        const cmd=(source.slice(p).match(/^[a-zA-Z]+/)||[''])[0];p+=cmd.length;
        if(cmd==='frac'){a=n('mfrac');a.append(group(),group())}
        else if(cmd==='sqrt'){a=n('msqrt');a.append(group())}
        else if(chars[cmd])a=n('mo',chars[cmd]);else a=n('mtext','\\'+cmd);
      }else if(/\d/.test(c)){while(/\d|\./.test(source[p]||' ')&&p<source.length)c+=source[p++];a=n('mn',c)}
      else if(/[+−=<>*/(),|\-]/.test(c))a=n('mo',c);else a=n(c.trim()?'mi':'mtext',c);
      if(scripts){
        let sub=null,sup=null;
        while(p<source.length&&(source[p]==='^'||source[p]==='_')){const type=source[p++],g=group();if(type==='^')sup=g;else sub=g}
        if(sub||sup){const r=n(sub&&sup?'msubsup':sub?'msub':'msup');r.append(a);if(sub)r.append(sub);if(sup)r.append(sup);a=r}
      }
      return a;
    }
    try {const r=n('mrow');while(p<source.length){const prior=p;r.append(atom());if(prior===p)break}math.append(r);return math}
    catch{return node('code',source)}
  }
  function render(text,copy){
    const root=node('div');
    const inline=(parent,s)=>{
      const re=/(\*\*[^*]+\*\*|\x60[^\x60]+\x60|\$[^$\n]+\$|\\\([^\n]*?\\\)|\*[^*\n]+\*)/g;
      for(const p of String(s).split(re)){if(!p)continue;
        if(p.startsWith('**')&&p.endsWith('**'))parent.append(node('b',p.slice(2,-2)));
        else if(p.startsWith('\x60')&&p.endsWith('\x60'))parent.append(node('code',p.slice(1,-1)));
        else if(p.startsWith('$')&&p.endsWith('$')&&p.length>2)parent.append(math(p.slice(1,-1)));
        else if(p.startsWith('\\(')&&p.endsWith('\\)'))parent.append(math(p.slice(2,-2)));
        else if(p.startsWith('*')&&p.endsWith('*'))parent.append(node('em',p.slice(1,-1)));
        else parent.append(document.createTextNode(p));
      }
    };
    const lines=String(text||'').split('\n');let list=null;
    const cells=s=>s.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim());
    for(let i=0;i<lines.length;i++){
      const line=lines[i],trim=line.trim();
      if(trim.startsWith('\x60\x60\x60')){
        const lang=trim.slice(3).trim();const code=[];
        while(i+1<lines.length&&!lines[i+1].trim().startsWith('\x60\x60\x60'))code.push(lines[++i]);
        if(i+1<lines.length)i++;
        if(lang==='yallastudy-action')continue;
        const box=node('div'),head=node('div');head.className='code-head';
        head.append(node('span',lang||'Code'));const button=node('button','نسخ');button.type='button';button.onclick=()=>copy(code.join('\n'));head.append(button);box.append(head,node('pre',code.join('\n')));root.append(box);list=null;continue;
      }
      if(trim.startsWith('$$')){
        let formula=trim.slice(2);if(!formula.endsWith('$$'))while(i+1<lines.length){const next=lines[++i];formula+=' '+next;if(next.trim().endsWith('$$'))break}
        formula=formula.replace(/\$\$$/,'').trim();const box=node('div');box.className='math-block';box.append(math(formula,true));root.append(box);list=null;continue;
      }
      if(line.includes('|')&&i+1<lines.length&&/^\s*\|?[\s:|\-]+\|?[\s:|\-]*$/.test(lines[i+1])&&lines[i+1].includes('-')){
        const heads=cells(line),wrap=node('div'),table=node('table'),thead=node('thead'),tbody=node('tbody'),tr=node('tr');wrap.className='table-scroll';
        heads.forEach(c=>{const td=node('th');inline(td,c);tr.append(td)});thead.append(tr);i++;
        while(i+1<lines.length&&lines[i+1].includes('|')&&lines[i+1].trim()){const row=node('tr');cells(lines[++i]).slice(0,heads.length).forEach(c=>{const td=node('td');inline(td,c);row.append(td)});tbody.append(row)}
        table.append(thead,tbody);wrap.append(table);root.append(wrap);list=null;continue;
      }
      const marker=line.match(/^\s*([-*•]|\d+[.)])\s+(.*)/);
      if(marker){const tag=/^\d/.test(marker[1])?'ol':'ul';if(!list||list.tagName.toLowerCase()!==tag){list=node(tag);root.append(list)}const li=node('li');inline(li,marker[2]);list.append(li);continue}
      list=null;if(!trim)continue;
      const hd=line.match(/^#{1,6}\s+(.*)/),p=node(hd?'h3':'p');inline(p,hd?hd[1]:line);root.append(p);
    }
    return root;
  }
  return {render,math};
})();
