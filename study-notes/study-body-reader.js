(() => {
  "use strict";
  const pane=document.getElementById("readerPane");
  if (!pane || !window.NotionStudyBody) return;
  const asset=new URL("./synced-bodies/", document.currentScript.src);
  const idPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  function getBody(id) {
    return fetch(new URL(id.slice(-2)+"/"+id+".json",asset),{cache:"no-cache"}).then(async res=>{
      if(!res.ok)return null;
      const doc=await res.json();
      return doc.id===id && doc.body?.version===1 ? doc.body : null;
    }).catch(()=>null);
  }
  let pendingRelations;
  const relURL=new URL("./study-relations.json",document.currentScript.src);
  function relations() {
    if(!pendingRelations)pendingRelations=fetch(relURL,{cache:"no-cache"}).then(async r=>{
      if(!r.ok)return {};
      const d=await r.json();
      return d.version===1 && d.entries && typeof d.entries==="object"?d.entries:{};
    }).catch(()=>({}));
    return pendingRelations;
  }
  const label=s=>String(s||"").toLowerCase().replace(/[^a-z ]/g,"").replace(/ +/g," ").trim();
  function placeCards(root,id,map) {
    if(!root.isConnected || activeId!==id || !Object.hasOwn(map,id))return;
    for(const [kind,title,symbol] of [["people","Key People","✦"],["places","Key Places","⌖"]]){
      const items=map[id]?.[kind];
      if(!Array.isArray(items)||!items.length)continue;
      const grid=document.createElement("div");grid.className="study-relation-grid "+kind;
      grid.setAttribute("role","list");grid.setAttribute("aria-label",title);
      for(const card of items){
        if(!idPattern.test(card?.id||"") || typeof card.title!=="string" || !card.title.trim())continue;
        const item=document.createElement("div");item.setAttribute("role","listitem");
        const a=document.createElement("a");
        const href=new URL("./study.html",location.href);href.searchParams.set("id",card.id);a.href=href;
        const icon=document.createElement("span");icon.setAttribute("aria-hidden","true");icon.textContent=symbol;
        a.append(icon,document.createTextNode(card.title));item.append(a);grid.append(item);
      }
      if(!grid.firstChild)continue;
      const candidates=[...root.querySelectorAll("h3,h4,h5,p,.notion-equation-block")];
      const heading=candidates.find(e=>label(e.textContent)===label(title));
      if(heading)heading.after(grid);
      else{
        const section=document.createElement("section");section.className="study-relation-section";
        const h=document.createElement("h4");h.textContent=title;section.append(h,grid);
        const observations=candidates.find(e=>/^observations?( notes)?$/.test(label(e.textContent)));
        if(observations)observations.before(section);
        else root.prepend(section);
      }
    }
  }
  function connect() {
    const bento=pane.querySelector(".reader-head ~ .bento");
    if(!bento || bento.dataset.studyBodyConnected) return;
    // This is the selected entry from the existing Study Studio reader.
    // Do not derive an entry from a title or a sticky URL after navigating.
    const id=typeof activeId==="string"?activeId:null;
    if(!idPattern.test(id || "")) return;
    bento.dataset.studyBodyConnected="true";
    getBody(id).then(body=>{
      if(!bento.isConnected || activeId!==id || !body)return;
      const section=document.createElement("article");
      section.className="box pink full chapter-study synced-study-writing";
      const title=document.createElement("h3");
      title.className="chapter-study-title";
      title.textContent="Study notes";
      const content=document.createElement("div");
      content.className="chapter-body";
      if(!window.NotionStudyBody.paint(content,body,{dark:true}))return;
      const status=pane.querySelector(".reader-head .status-pill");
      if(status && ["Reviewed","In Progress","Synced from Notion"].includes(body.status) && status.textContent==="Study complete") {
        status.textContent=body.status;
      }
      section.append(title, content);
      for(const old of bento.children){
        if(old.matches(".chapter-study") || old.querySelector("h3")?.textContent==="Study Note")old.hidden=true;
      }
      bento.prepend(section);
      relations().then(map=>placeCards(content,id,map));
    }).catch(()=>{});
  }
  new MutationObserver(connect).observe(pane,{childList:true});
  connect();
})();
