(() => {
  "use strict";
  const tags={paragraph:"p",heading_1:"h3",heading_2:"h4",heading_3:"h5",quote:"blockquote",callout:"aside",column_list:"div",column:"div",divider:"hr",code:"pre",to_do:"div",toggle:"details"};
  const marks={bold:"strong",italic:"em",underline:"u",strikethrough:"s",code:"code"};
  const styles={callout:"notion-callout",column_list:"notion-columns",column:"notion-column",to_do:"notion-task"};
  function paint(host,payload) {
    if(!host || payload?.version!==1 || !Array.isArray(payload.blocks))return false;
    const doc=host.ownerDocument;
    const make=(tag,cls)=>{const el=doc.createElement(tag);if(cls)el.className=cls;return el};
    function inline(to,parts){
      for (const r of Array.isArray(parts)?parts:[]) {
        if(typeof r?.text!=="string")continue;
        let node=doc.createTextNode(r.text);
        for (const [key,tag] of Object.entries(marks)) {
          if(Array.isArray(r.marks)&&r.marks.includes(key)){const wrapper=make(tag);wrapper.append(node);node=wrapper;}
        }
        to.append(node);
      }
    }
    function append(container,blocks){
      let list=null,kind="";
      for(const b of Array.isArray(blocks)?blocks:[]){
        if(b?.type==="bulleted_list_item"||b?.type==="numbered_list_item"){
          if(kind!==b.type||!list){kind=b.type;list=make(kind==="bulleted_list_item"?"ul":"ol");container.append(list);}
          const li=make("li");inline(li,b.text);append(li,b.children);list.append(li);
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
        if(b.type==="to_do"){
          const check=make("input");check.type="checkbox";check.checked=b.checked===true;check.disabled=true;
          check.setAttribute("aria-label",check.checked?"Completed in Notion":"Not completed in Notion");
          el.append(check);
        }
        if(b.type==="toggle"){
          const label=make("summary");inline(label,b.text);el.append(label);
        }else inline(el,b.text);
        append(el,b.children);container.append(el);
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
  globalThis.NotionStudyBody=Object.freeze({paint});
})();
