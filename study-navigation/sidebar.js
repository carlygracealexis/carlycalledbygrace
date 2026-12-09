/* Study Studio folder browser. Uses the existing, read-only sidebar entries. */
(() => {
  "use strict";
  const collator = new Intl.Collator(undefined, {numeric:true,sensitivity:"base"});
  const label = v => typeof v === "string" ? v.trim() : "";
  const key = v => label(v).normalize("NFKC").replace(/\s+/g," ").toLowerCase();
  const alphabetically = (a,b) => collator.compare(a.label,b.label);
  const chapters = [
    ["Pentateuch",5],["History",17],["Poetry & Wisdom",22],["Major Prophets",27],
    ["Minor Prophets",39],["The Gospels",43],["Acts",44],["Pauline Epistles",57],
    ["General Epistles",65],["Revelation",66]
  ];
  function bibleInfo(entry, canon) {
    const parsed = label(entry.title).replace(/^\d{2}\s*[-.]\s*/, "").match(/^((?:[1-3]\s*)?[A-Za-z][A-Za-z ]*?)(?:\s+(\d+))?$/);
    const normalize = v => key(v).replace(/^([1-3])\s*/, "$1 ");
    const rank = [entry.book,parsed?.[1]].map(normalize).map(name=>canon.indexOf(name)).find(i=>i>=0);
    if(rank===undefined) return null;
    const title = canon[rank].replace(/\b[a-z]/g, c=>c.toUpperCase()).replace(/\bOf\b/g,"of");
    return {rank,title,chapter:Number(entry.chapter)||Number(parsed?.[2])||0,section:chapters.find(([,end])=>rank<end)[0]};
  }
  function indexNotebooks(entries) {
    const index=new Map();
    for (const e of entries) {
      if (key(databaseName(e))!=="notebooks" || !label(e.notebook) || !label(e.binder) || !label(e.folder)) continue;
      const path=[e.folder,e.binder,e.notebook].map(label);
      const k=key(e.notebook);
      if (!index.has(k)) index.set(k,path);
      else if (JSON.stringify(index.get(k))!==JSON.stringify(path)) index.set(k,null);
    }
    return index;
  }

  // Legacy snapshots don't have a database field: the exporter used the
  // database title as the fallback folder, binder, and/or type.
  const legacy = ["The Book Vault","Chapter Database","BIBLE PLAYER CARDS","Places of the Bible","THE NATIONS | Biblical Nations & Kingdoms","Folders Database","Binders Database","NOTEBOOKS","NOTES DATABASE","Devotions & Sermon Notes","Word Studies","Verse map","Praying the Word","Theme Passages","Related Topics Jar","Sticky Tab Bible Themes","My Favorite Resources","Prayer Request Board","My Journey Scrapbook","CCBG Artwork Library","My Weekly Check-In — Activity"];
  const byTitle = new Map(legacy.map(title=>[key(title),title]));
  function databaseName(entry) {
    if (entry.source==="firebase") return "Website Studies";
    if (label(entry.database)) return label(entry.database);
    if (entry.entryKind==="chapter") return "Chapter Database";
    // Explicit structural row types outrank their related folder titles.
    const type=byTitle.get(key(entry.sourceType));
    if (type==="Folders Database" || type==="Binders Database" || type==="NOTEBOOKS") return type;
    return byTitle.get(key(entry.folder)) || byTitle.get(key(entry.binder)) || type || "";
  }
  function databaseCards(entries, manifest) {
    const dbs = new Map();
    for (const name of manifest?.length ? manifest : legacy) {
      if(label(name))dbs.set(key(name),{name:label(name),count:0});
    }
    for (const row of entries) {
      const name=databaseName(row);
      if(!name)continue;
      if(!dbs.has(key(name)))dbs.set(key(name),{name,count:0});
      dbs.get(key(name)).count++;
    }
    return [...dbs.values()];
  }
  function sourceMatches(row,name){return key(databaseName(row))===key(name)}
  function structuralType(entry) {
    return ({"folders database":"Folder","binders database":"Binder","notebooks":"Notebook"})[key(databaseName(entry))]||"";
  }
  function structuralPath(entry,scope) {
    const kind=structuralType(entry), title=label(entry.title);
    const folder=label(entry.folder), binder=label(entry.binder);
    const usable=(value,own)=>{
      const k=key(value);
      return !!k && k!==key(own) && !["folders database","binders database","notebooks","notes database"].includes(k);
    };
    const list=[
      ...(kind!=="Folder"&&usable(folder,title)?[folder]:[]),
      ...(kind==="Notebook"&&usable(binder,title)&&key(folder)!==key(binder)?[binder]:[]),title
    ].filter(Boolean);
    return scope&&key(list[0])===key(scope)?list.slice(1):list;
  }
  function pathOf(entry,canon,notebooks,scope){
    if(structuralType(entry))return {path:structuralPath(entry,scope),info:null};
    const folder=label(entry.folder);
    const info=(entry.kind==="book" || entry.entryKind==="chapter") ? bibleInfo(entry,canon) : null;
    if(info) return {path:[...(scope?[]:["Books"]),info.rank<39?"Old Testament":"New Testament",info.section,info.title],info};
    if (entry.source==="firebase") return {path:[...(scope?[]:["Website Studies"]),folder].filter(Boolean),info};
    const binder=label(entry.binder), notebook=label(entry.notebook);
    const linked=key(databaseName(entry))==="notes database" && key(binder)==="notes database" && notebooks.get(key(notebook));
    if(linked) return {path:linked,info};
    const path=[folder||"Bible Hub",binder,notebook].filter((part,i,all)=>part && (i===0 || key(part)!==key(all[i-1])));
    if (notebook && key(binder)==="notes database") path.splice(path.findIndex(p=>key(p)===key(binder)),1);
    return {path:scope && key(path[0])===key(scope) ? path.slice(1) : path,info};
  }
  function build(entries,canon,metadata=entries,scope="") {
    const root={children:new Map(),items:[],parents:[]};
    const notebooks=indexNotebooks(metadata);
    for (const entry of entries) {
      const {path,info}=pathOf(entry,canon,notebooks,scope);
      let node=root;
      const keys=scope?[key(scope)]:[];
      for (const title of path){
        keys.push(key(title));
        if(!node.children.has(key(title))) node.children.set(key(title),{label:title,id:JSON.stringify(keys),children:new Map(),items:[],parents:[...node.parents,...(node.label?[node]:[])],rank:Infinity});
        node=node.children.get(key(title));
        if(info) node.rank=Math.min(node.rank,info.rank);
      }
      if(structuralType(entry) && node!==root) node.section=entry;
      else node.items.push({entry,info});
    }
    return root;
  }
  const expanded = new Set();
  const reveal = new WeakSet();
  function render(box,entries,metadata,canon,activeId,createCard,scope="") {
    const root=build(entries,canon,metadata,scope);
    const doc=box.ownerDocument;
    function make(tag,cls,content){
      const n=doc.createElement(tag);
      if(cls)n.className=cls;
      if(content!==undefined)n.textContent=content;
      return n;
    }
    function renderLevel(node,parent) {
      for(const child of [...node.children.values()].sort((a,b)=>a.rank===b.rank?alphabetically(a,b):a.rank-b.rank)){
        const details=make("details","study-branch");
        const summary=make("summary","study-branch-label");
        summary.append(make("span","study-branch-icon"),make("span","",child.label));
        summary.firstChild.setAttribute("aria-hidden","true");
        details.append(summary);
        const children=make("div","study-branch-children");
        details.append(children);
        if(child.section){
          summary.dataset.entryId=child.section.id;
          summary.addEventListener("click",()=>createCard(child.section).click());
        }
        const populate=()=>{if(!children.firstChild)renderLevel(child,children)};
        details.addEventListener("toggle",()=>{
          if(details.open){expanded.add(child.id);populate()}
          else expanded.delete(child.id);
        });
        parent.append(details);
        if(expanded.has(child.id)){details.open=true;populate()}
      }
      for (const {entry,info} of node.items.sort((a,b)=>a.info&&b.info?a.info.chapter-b.info.chapter:collator.compare(a.entry.title,b.entry.title))) {
        const card=createCard(entry,info&&entry.kind==="book"?"Book overview":"");
        parent.append(card);
      }
    }
    if(!reveal.has(box)){
      const trail=entries.find(e=>e.id===activeId);
      if(trail && new URLSearchParams(window.location.search).get("id")===activeId){
        const path=[...(scope?[key(scope)]:[]),...pathOf(trail,canon,indexNotebooks(metadata),scope).path.map(key)];
        for(let i=1;i<=path.length;i++)expanded.add(JSON.stringify(path.slice(0,i)));
      }
      reveal.add(box);
    }
    renderLevel(root,box);
  }
  function installFolderReader(){
    const pane=document.getElementById("readerPane");
    if(!pane)return;
    function make(tag,text,cls){
      const e=document.createElement(tag); e.textContent=text||"";if(cls)e.className=cls;return e;
    }
    function find(node,id){
      if(node.section?.id===id)return node;
      for(const child of node.children.values()){const match=find(child,id);if(match)return match;}
      return null;
    }
    function connect(){
      if(!pane.querySelector(":scope > .reader-head")||typeof activeId!=="string"||typeof entries==="undefined")return;
      const entry=entries.find(e=>e.id===activeId);
      if(!entry||!structuralType(entry))return;
      const root=build(entries.filter(e=>!e.widgetActivity),canon);
      const node=find(root,entry.id);
      if(!node)return;
      function open(container){
        const article=make("section","","study-desktop study-folder-pane");
        const heading=make("h2",container.label,"reader-title");
        const kind=structuralType(container.section||{})||"Folder";
        article.append(make("p",kind,"study-desktop-kicker"),heading);
        if(container.parents.length){
          const nav=make("nav","","study-path-crumbs");nav.setAttribute("aria-label","Folder path");
          for(const parent of container.parents){
            const b=make("button",parent.label,"nav-tab");b.type="button";b.onclick=()=>open(parent);nav.append(b);
          }
          article.append(nav);
        }
        const children=[...container.children.values()].sort(alphabetically);
        const studies=[...container.items].sort((a,b)=>collator.compare(a.entry.title,b.entry.title));
        if(!children.length&&!studies.length){
          article.append(make("p",kind==="Binder"?"No notebooks are linked to this binder in Notion yet.":kind==="Notebook"?"No notes are linked to this notebook in Notion yet.":"This folder has no linked entries in Notion yet.","study-desktop-lead"));
        }else{
          const grid=make("div","","study-db-grid");
          for(const child of children){
            const b=make("button",child.label,"study-db-folder");b.type="button";b.onclick=()=>open(child);grid.append(b);
          }
          for(const {entry:study} of studies){
            const a=make("a",study.title,"study-db-folder");const u=new URL("./study.html",location.href);
            u.searchParams.set("id",study.id);a.href=u;grid.append(a);
          }
          article.append(grid);
        }
        pane.replaceChildren(article);
      }
      open(node);
    }
    new MutationObserver(connect).observe(pane,{childList:true});
  }
  installFolderReader();
  globalThis.StudyFolderTree=Object.freeze({build,render,databaseName,databaseCards,sourceMatches});
})();

// Study Studio uses this bootstrap as its existing shared client entry point.
// Keep the browsing tree and the read-only note renderer independent.
(function loadPublishedWriting() {
  if (!document.getElementById("readerPane")) return;
  const root = new URL("../study-notes/", document.currentScript.src);
  const styling=document.createElement("link");
  styling.rel="stylesheet";
  styling.href=new URL("notion-body.css?v=2",root);
  document.head.append(styling);
  const body=document.createElement("script");
  body.src=new URL("notion-body.js?v=1",root);
  body.addEventListener("load",()=>{
    const reader=document.createElement("script");
    reader.src=new URL("study-body-reader.js?v=2",root);
    document.head.append(reader);
  },{once:true});
  document.head.append(body);
})();
