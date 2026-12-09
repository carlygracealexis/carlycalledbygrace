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
    }).catch(()=>{});
  }
  new MutationObserver(connect).observe(pane,{childList:true});
  connect();
})();
