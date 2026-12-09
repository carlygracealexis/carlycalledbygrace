/* Public Book Vault adapter for Study Studio; uses the current notion snapshot. */
(() => {
  "use strict";
  const root=document.getElementById("readerPane");
  const nav=document.getElementById("navTabs");
  if(!root||!nav)return;
  const source=new URL("../studies.json",document.currentScript.src);
  const params=new URLSearchParams(location.search);
  const genesis="400f8320-16a2-829e-b2c7-01323147dbe9";
  const chapterSix="f92f8320-16a2-83b9-90a4-812e2ff8971b";
  const validId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  let showVault=params.get("view")==="book-vault", payload;
  let galleryFilter="all";
  const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;};
  const model=()=>payload||(payload=fetch(source,{cache:"no-cache"}).then(r=>r.ok?r.json():null).catch(()=>null));
  function route(id){
    const u=new URL("./study.html",location.href);
    if(id)u.searchParams.set("id",id);else u.searchParams.set("view","book-vault");
    return u;
  }
  function link(text,id,cls){
    const a=make("a",text,cls);a.href=route(id);return a;
  }
  function crumb(routeName){
    const n=make("nav",null,"ccbg-book-crumb");n.setAttribute("aria-label","Library path");
    n.append(link("Book Vault",null));
    if(routeName!=="book")n.append(make("span","›"),link("Genesis",genesis));
    if(routeName==="profile")n.append(make("span","›"),link("Genesis 6",chapterSix));
    return n;
  }
  const canonical=(name)=>String(name||"").toLowerCase().replace(/^\d+\s*[-–.:]\s*/,"").replace(/\s+/g," ").trim();
  function catalog(data){
    if(!Array.isArray(data?.studies)||typeof canon==="undefined")return [];
    return data.studies.filter(a=>a.database==="The Book Vault" && validId.test(a.id))
      .map(a=>({...a,rank:canon.indexOf(canonical(a.title))})).filter(x=>x.rank>=0).sort((a,b)=>a.rank-b.rank);
  }
  function readFor(data,name){
    const base=Object.entries(data?.chapters||{}).find(([book])=>canonical(book)===canonical(name));
    return new Set((Array.isArray(base?.[1])?base[1]:[]).map(r=>Number(r.ch)));
  }
  function renderVault(data){
    if(!showVault)return;
    const books=catalog(data);
    if(!books.length)return; // Preserve the existing interface if the feed is unavailable.
    const section=make("section",null,"ccbg-book-panel ccbg-vault");
    const tools=make("div",null,"ccbg-book-tabs");
    tools.setAttribute("aria-label","Book Vault views");
    const grid=make("div",null,"ccbg-book-grid");
    const modes=[["all","Book by Book"],["read","Studies Completed"],["old","Old Testament"],["new","New Testament"]];
    function display(){
      grid.replaceChildren();
      for(const b of tools.children) b.setAttribute("aria-pressed",String(b.dataset.mode===galleryFilter));
      const picked=books.filter(book=>galleryFilter==="all" || (galleryFilter==="old"&&book.rank<39) ||
        (galleryFilter==="new"&&book.rank>=39) || (galleryFilter==="read"&&readFor(data,book.title).size>0));
      for(const book of picked){
        const a=link(book.title,book.id,"ccbg-vault-card");a.append(make("small",book.rank<39?"Old Testament":"New Testament"));grid.append(a);
      }
      if(!picked.length)grid.append(make("p","No books match this view."));
    }
    for(const [k,label] of modes){
      const b=make("button",label);b.type="button";b.dataset.mode=k;b.onclick=()=>{galleryFilter=k;display();};tools.append(b);
    }
    section.append(make("h2","The Book Vault"),make("p","Open a book to find its chapters and related studies."),tools,grid);
    display();
    root.dataset.genesisRoute="vault";root.replaceChildren(section);
  }
  function renderGenesis(panel,data){
    const chapterRows=(data?.studies||[]).filter(row=>row.database==="Chapter Database"&&canonical(row.book)==="genesis"&&validId.test(row.id))
      .map(row=>({...row,n:Number(row.chapter)})).filter(row=>Number.isInteger(row.n)&&row.n>=1&&row.n<=50).sort((a,b)=>a.n-b.n);
    if(!panel.isConnected)return;
    if(!chapterRows.length){panel.append(make("p","The chapter list couldn’t load. You can still use the sidebar."));return;}
    const read=readFor(data,"Genesis"), tools=make("div",null,"ccbg-book-tabs"), view=make("div",null,"ccbg-book-view");
    tools.setAttribute("aria-label","Genesis reading views");
    const gallery=make("button","Chapter by Chapter"), tracker=make("button","Reading Tracker");
    for(const el of [gallery,tracker])el.type="button";
    function show(tracking){
      gallery.setAttribute("aria-pressed",String(!tracking));tracker.setAttribute("aria-pressed",String(tracking));
      view.replaceChildren();
      if(tracking){
        const table=make("table",null,"ccbg-chapter-tracker");
        const head=make("thead"), header=make("tr"), body=make("tbody");
        for(const label of ["Chapter","Reading status"]){const th=make("th",label);th.scope="col";header.append(th);}
        head.append(header);table.append(head,body);
        for(const row of chapterRows){
          const tr=make("tr"), name=make("td");
          name.append(link(row.title,row.id));tr.append(name,make("td",read.has(row.n)?"Read":"Not marked read"));body.append(tr);
        }
        view.append(table);
      }else{
        const grid=make("div",null,"ccbg-book-grid");
        for(const row of chapterRows){
          const a=link(row.title,row.id,"ccbg-vault-card");
          a.append(make("small",read.has(row.n)?"Read":"Not marked read"));
          grid.append(a);
        }
        view.append(grid);
      }
    }
    gallery.onclick=()=>show(false);tracker.onclick=()=>show(true);
    tools.append(gallery,tracker);
    panel.append(make("h3","Reading Tracker & Chapter by Chapter Study"),make("p",read.size+" of "+chapterRows.length+" chapters marked read"),tools,view);
    show(false);
  }
  function connect(){
    if(showVault||typeof activeId!=="string")return;
    const heading=root.querySelector(":scope > .reader-head");
    if(!heading||heading.dataset.bookRoute)return;
    const fromGenesis=params.get("from")==="genesis-6";
    const selected=typeof entries!=="undefined"&&entries.find(e=>e.id===activeId);
    const page=activeId===genesis?"book":activeId===chapterSix?"chapter":fromGenesis&&selected?.database==="BIBLE PLAYER CARDS"?"profile":null;
    if(!page){delete root.dataset.genesisRoute;return;}
    root.dataset.genesisRoute=page;heading.dataset.bookRoute=page;
    root.prepend(crumb(page));
    if(page==="book"){
      const panel=make("section",null,"ccbg-book-panel ccbg-genesis-chapters");
      heading.after(panel);
      model().then(data=>renderGenesis(panel,data));
    }
  }
  nav.addEventListener("click",event=>{
    const button=event.target.closest("button");
    if(!button)return;
    if(button.matches('[data-filter="book"]')){
      showVault=true;model().then(data=>renderVault(data));
    }else{
      showVault=false;delete root.dataset.genesisRoute;
    }
  },{capture:true});
  document.getElementById("entryList")?.addEventListener("click",event=>{
    if(event.target.closest(".entry-card")){showVault=false;delete root.dataset.genesisRoute;}
  },{capture:true});
  new MutationObserver(connect).observe(root,{childList:true});
  if(showVault)model().then(data=>renderVault(data));else connect();
})();
