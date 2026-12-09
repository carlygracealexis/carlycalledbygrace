(() => {
  "use strict";
  const tags={equation:"div",paragraph:"p",heading_1:"h3",heading_2:"h4",heading_3:"h5",quote:"blockquote",callout:"aside",column_list:"div",column:"div",divider:"hr",code:"pre",to_do:"div",toggle:"details"};
  const marks={bold:"strong",italic:"em",underline:"u",strikethrough:"s",code:"code"};
  const styles={equation:"notion-equation-block",callout:"notion-callout",column_list:"notion-columns",column:"notion-column",to_do:"notion-task"};

  const palette = {
    gray:["#575260","#eeedf1"], brown:["#805f56","#f0e6e3"], orange:["#9c521a","#f9e7d8"],
    yellow:["#805700","#fbf1cd"], green:["#346a4e","#e1f2e8"],blue:["#315c86","#e4effa"],
    purple:["#65417f","#f2e8fa"],pink:["#963d6a","#fae7f1"],red:["#9b4243","#f8e5e4"]
  };
  const nightPalette = {
    gray:["#e1d5ec","#292536"], brown:["#ffc8b5","#382735"], orange:["#ffbc94","#42293b"],
    yellow:["#ffe497","#392d39"], green:["#a9f5c9","#233844"], blue:["#b0e5ff","#26334d"],
    purple:["#e2bdff","#372653"], pink:["#ffbce2","#42263f"], red:["#ffb2bb","#422533"]
  };
  function theme(node,value,toCallout=false,dark=false){
    if(typeof value!=="string")return;
    const name=value.replace(/_background$/,"");
    if(!Object.hasOwn(palette,name))return;
    const [fg,bg]=(dark?nightPalette:palette)[name];
    if(toCallout || value.endsWith("_background")){
      node.style.backgroundColor=bg;
      if(toCallout)node.style.borderLeftColor=fg;
    }else node.style.color=fg;
  }
  // Decorative KaTeX-style text only: layout and styles from a known grammar.
  // It never interprets HTML, loads assets, evaluates code, or accepts CSS values.
  function decorative(source) {
    if(typeof source!=="string" || !source || source.length>2200)return null;
    const input=source.trim();let i=0;
    const sizes={tiny:".75rem",small:".9rem",normalsize:"1rem",large:"1.15rem",Large:"1.28rem",LARGE:"1.4rem",huge:"1.55rem",Huge:"1.7rem"};
    const colors=["black","white","gray","purple","blue","teal","maroon","pink","red","orange","green","yellow","brown"];
    function colorArg(){
      if(input[i++]!=="{")throw Error();
      const end=input.indexOf("}",i);
      if(end<0)throw Error();
      const v=input.slice(i,end).trim();i=end+1;
      if(!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)&&!colors.includes(v.toLowerCase()))throw Error();
      return v;
    }
    function parse(style,depth=0,nested=false){
      if(depth>16)throw Error();
      const out=[];
      function add(v){if(!v)return;const last=out.at(-1);
        if(last?.text && last.style===style)last.text+=v;
        else out.push({text:v,style});}
      function group(next=style){
        if(input[i++]!=="{")throw Error();
        return parse({...next},depth+1,true);
      }
      while(i<input.length){
        const ch=input[i++];
        if(ch==="}"){if(!nested)throw Error();return out;}
        if(ch==="{"){i--;out.push(...group());continue;}
        if(ch==="~"){add("\u00a0");continue;}
        if(ch!=="\\"){
          if(/[$^_<>]/.test(ch))throw Error();
          add(ch);continue;
        }
        const name=input.slice(i).match(/^[A-Za-z]+|^./)?.[0];
        if(!name)throw Error();
        i+=name.length;
        if(name==="color"){style={...style,fg:colorArg()};continue;}
        if(name==="textcolor"){const fg=colorArg();out.push(...group({...style,fg}));continue;}
        if(name==="colorbox"){const bg=colorArg();out.push({box:bg,children:group(style)});continue;}
        if(Object.hasOwn(sizes,name)){style={...style,size:sizes[name]};continue;}
        const fonts={text:"",textsf:"sans",texttt:"mono",textrm:"serif",textbf:"bold",textit:"italic",emph:"italic"};
        if(Object.hasOwn(fonts,name)){
          const font=fonts[name],next={...style};
          if(font==="bold" || font==="italic")next[font]=true;
          else if(font)next.font=font;
          out.push(...group(next));continue;
        }
        const symbols={dag:"†",dagger:"†",ddag:"‡",bullet:"•",star:"★",quad:"\u00a0\u00a0",qquad:"\u00a0\u00a0\u00a0\u00a0",":":"\u00a0",",":"\u00a0", " ":"\u00a0"};
        if(Object.hasOwn(symbols,name)){add(symbols[name]);continue;}
        if(["&","%","#","$","_","{","}"].includes(name)){add(name);continue;}
        throw Error();
      }
      if(nested)throw Error();
      return out;
    }
    try {const result=parse({});return result.length?result:null;}catch(_){return null;}
  }
  function paint(host,payload,{dark=false}={}) {
    if(!host || payload?.version!==1 || !Array.isArray(payload.blocks))return false;
    const doc=host.ownerDocument;
    const make=(tag,cls)=>{const el=doc.createElement(tag);if(cls)el.className=cls;return el};
    function paintEquation(source){
      const el=make("span","notion-equation");
      const parsed=decorative(source);
      if(!parsed){el.className+=" notion-equation-unavailable";el.textContent="See the original for this equation.";return el;}
      function spans(root,pieces){
        for(const p of pieces){
          const dst=make("span",p.box?"notion-equation-box":p.style?.font?"notion-eq-"+p.style.font:"");
          if(p.box){dst.style.backgroundColor=p.box;spans(dst,p.children);}
          else{
            dst.textContent=p.text;
            if(p.style.fg)dst.style.color=p.style.fg;
            if(p.style.size)dst.style.fontSize=p.style.size;
            if(p.style.bold)dst.style.fontWeight="700";
            if(p.style.italic)dst.style.fontStyle="italic";
          }
          root.append(dst);
        }
      }
      spans(el,parsed);
      return el;
    }
    function inline(to,parts){
      for (const r of Array.isArray(parts)?parts:[]) {
        if(typeof r?.text!=="string")continue;
        let node=r.equation?paintEquation(r.text):doc.createTextNode(r.text);
        if(r.color){const tinted=make("span");theme(tinted,r.color,false,dark);tinted.append(node);node=tinted;}
        for (const [key,tag] of Object.entries(marks)) {
          if(Array.isArray(r.marks)&&r.marks.includes(key)){const wrapper=make(tag);wrapper.append(node);node=wrapper;}
        }
        to.append(node);
      }
    }
    function append(container,blocks,inheritedAside=false){
      let list=null,kind="", personalAside=inheritedAside;
      for(const b of Array.isArray(blocks)?blocks:[]){
        if(dark && /^heading_[123]$/.test(b?.type)){
          const label=(Array.isArray(b.text)?b.text:[]).filter(r=>!r.equation).map(r=>r.text).join("")
            .replace(/^[^\p{L}\p{N}]+/u,"").trim().replace(/[:?]+$/,"");
          personalAside=/^(?:(?:optional |priority )?margin notes?|personal reflection|observation\s*\/\s*reflection|prayer|my prayer)$/i.test(label);
        }
        if(b?.type==="bulleted_list_item"||b?.type==="numbered_list_item"){
          if(kind!==b.type||!list){kind=b.type;list=make(kind==="bulleted_list_item"?"ul":"ol");container.append(list);}
          const li=make("li",personalAside?"study-personal-aside":"");inline(li,b.text);append(li,b.children,personalAside);list.append(li);
          continue;
        }
        list=null;kind="";
        if(b?.type==="table"){
          const wrap=make("div","notion-table-scroll"),table=make("table");
          for(const [i,row] of (Array.isArray(b.children)?b.children:[]).entries()){
            if(!Array.isArray(row?.cells))continue;
            const tr=make("tr");
            for(const [j,cell] of row.cells.entries()){
              const header=(b.header&&i===0)||(b.rowHeader&&j===0);
              const dst=make(header?"th":"td");
              if(header)dst.scope=b.header&&i===0?"col":"row";
              inline(dst,cell);tr.append(dst);
            }
            table.append(tr);
          }
          if(table.firstChild){wrap.append(table);container.append(wrap);}
          continue;
        }
        const tag=Object.hasOwn(tags,b?.type)?tags[b.type]:null;
        if(!tag)continue;
        if (b.type==="paragraph"&&!b.text?.length&&!b.children?.length) continue;
        const el=make(tag,styles[b.type]);
        if(personalAside && (b.type==="paragraph"||b.type==="quote"))el.classList.add("study-personal-aside");
        theme(el,b.color,b.type==="callout",dark);
        if(b.type==="equation")el.append(paintEquation(b.expression));
        if(b.type==="callout"&&typeof b.icon==="string"){const icon=make("span","notion-callout-icon");icon.textContent=b.icon;icon.setAttribute("aria-hidden","true");el.append(icon);}
        if(b.type==="to_do"){
          const check=make("input");check.type="checkbox";check.checked=b.checked===true;check.disabled=true;
          check.setAttribute("aria-label",check.checked?"Completed in Notion":"Not completed in Notion");
          el.append(check);
        }
        if(b.type==="toggle"){
          const label=make("summary");inline(label,b.text);el.append(label);
        }else inline(el,b.text);
        append(el,b.children,personalAside);container.append(el);
      }
    }
    const body=make("div","notion-page-body");
    append(body,payload.blocks);
    if(!body.firstChild)return false;
    host.replaceChildren(body);
    if(payload.omitted&&Object.values(payload.omitted).some(n=>Number(n)>0)){
      const note=make("p","notion-body-footnote");
      note.textContent="Some linked Notion views, images, or other blocks are only available in the original page.";
      host.append(note);
    }
    return true;
  }
  globalThis.NotionStudyBody=Object.freeze({paint,decorative});
})();
