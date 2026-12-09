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
      return d.version===1 && d.entries && typeof d.entries==="object"?d:{};
    }).catch(()=>({}));
    return pendingRelations;
  }
  const portraitPattern=/^[a-f0-9]{32}-[a-f0-9]{14}\.webp$/;
  function portrait(file,id,folder="portraits") {
    if(!portraitPattern.test(file||"")||!file.startsWith(id.replace(/-/g,"")+"-"))return null;
    const img=document.createElement("img");img.className="study-portrait";img.alt="";
    img.width=48;img.height=48;img.loading="lazy";img.decoding="async";
    img.addEventListener("error",()=>img.remove(),{once:true});
    img.src=new URL("./"+folder+"/"+file,relURL);return img;
  }
  function showProfileCover(id,file,folder="portraits") {
    const cover=pane.querySelector(":scope > .cover-banner");
    if(!cover)return;
    const photo=portrait(file,id,folder);
    if(!photo)return;
    photo.className="study-profile-cover-art";
    photo.loading="eager";
    photo.hidden=true;
    function display() {
      if(!cover.isConnected || activeId!==id || !photo.naturalWidth || cover.classList.contains("has-profile-cover"))return;
      if(folder==="entry-covers" && photo.naturalWidth/photo.naturalHeight>=1.45){
        cover.style.setProperty("--individual-cover-ratio",photo.naturalWidth+"/"+photo.naturalHeight);
        cover.classList.add("has-wide-entry-cover");
      }
      const backdrop=photo.cloneNode();
      backdrop.className="study-profile-cover-glow";
      backdrop.setAttribute("aria-hidden","true");
      backdrop.hidden=false;
      cover.prepend(backdrop);
      cover.classList.add("has-profile-cover");
      photo.hidden=false;
    }
    photo.addEventListener("load",display,{once:true});
    cover.append(photo);
    if(photo.complete)display();
  }
  function profile(bento,id,data,ownCover){
    if(!data || !bento.isConnected || activeId!==id)return;
    if(!ownCover)showProfileCover(id,data.portrait);
    if(!Array.isArray(data.fields)||!data.fields.length)return;
    const section=document.createElement("article");section.className="box pink full chapter-study synced-study-writing study-linked-profile";
    const heading=document.createElement("h3");heading.className="chapter-study-title";heading.textContent="Profile";
    section.append(heading);
    const details=document.createElement("dl");
    for(const field of data.fields){
      if(typeof field?.label!=="string"||typeof field?.text!=="string"||!field.text.trim())continue;
      const term=document.createElement("dt"),definition=document.createElement("dd");
      term.textContent=field.label;definition.textContent=field.text;details.append(term,definition);
    }
    if(!details.firstChild)return;
    section.append(details);
    for(const old of bento.children)if(old.querySelector("h3")?.textContent==="Study Note")old.hidden=true;
    bento.prepend(section);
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
        const pic=kind==="people"?portrait(card.portrait,card.id):null;
        a.append(pic||icon,document.createTextNode(card.title));item.append(a);grid.append(item);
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
    relations().then(data=>{
      if(!bento.isConnected||activeId!==id)return;
      const own=Object.hasOwn(data.covers||{},id)?data.covers[id]:null;
      if(own)showProfileCover(id,own,"entry-covers");
      if(Object.hasOwn(data.profiles||{},id))profile(bento,id,data.profiles[id],own);
    });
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
      relations().then(data=>placeCards(content,id,data.entries||{}));
    }).catch(()=>{});
  }
  new MutationObserver(connect).observe(pane,{childList:true});
  connect();
})();
