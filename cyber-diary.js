(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const text = (id, value) => { $(id).textContent = value; };
  const isoDay = value => (String(value || "").match(/^\d{4}-\d{2}-\d{2}/) || [""])[0];
  const localDay = () => new Date().toLocaleDateString("en-CA",{year:"numeric",month:"2-digit",day:"2-digit"});
  const prettyDay = day => day ? new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(day+"T00:00:00Z")) : "";
  const entryId = item => typeof item?.id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.id) ? item.id : "";
  const linkFor = item => entryId(item) ? "./study.html?id="+encodeURIComponent(entryId(item)) : "./study.html";
  const canShow = item => entryId(item) && typeof item.title === "string" && item.title.trim();
  const checklist = document.querySelectorAll("[data-step]");
  const key = "ccbg-cyber-diary-checklist-v1";
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    const done = raw?.day === localDay() && Array.isArray(raw.steps) ? raw.steps : [];
    for (const input of checklist) input.checked = done.includes(input.dataset.step);
  } catch (_) {}
  for (const input of checklist) input.addEventListener("change", () => {
    try {
      localStorage.setItem(key,JSON.stringify({day:localDay(),steps:[...checklist].filter(i=>i.checked).map(i=>i.dataset.step)}));
    } catch (_) { text("checklistNote","This browser isn’t saving the checklist. You can still use it until you leave the page."); }
  });
  function list(id,emptyId,entries,mark) {
    const target=$(id);
    target.replaceChildren(...entries.map(row => {
      const li=document.createElement("li"), a=document.createElement("a");
      a.href=linkFor(row); a.textContent=row.title; li.append(a);
      if(mark){
        const flag=document.createElement("span"); flag.className="status";
        flag.textContent="Reviewed"; li.append(flag);
      }
      return li;
    }));
    $(emptyId).hidden=entries.length>0;
  }
  function show(data) {
    if(!Array.isArray(data?.studies)||!data.chapters||typeof data.chapters!=="object")throw Error("No Bible Hub data");
    const bible=data.studies.filter(row => canShow(row)&&row.database==="Chapter Database");
    const bookKey = value => String(value || "").trim().toLowerCase();
    const byBook=new Map();
    for(const row of bible){
      const key=bookKey(row.book), number=Number(row.chapter);
      if(!key||!Number.isInteger(number)||number<1)continue;
      if(!byBook.has(key))byBook.set(key,new Map());
      byBook.get(key).set(number,row);
    }
    const marks=new Map();
    for(const [name,rows] of Object.entries(data.chapters)){
      const published=byBook.get(bookKey(name));
      if(!published||!Array.isArray(rows))continue;
      for(const row of rows){
        const chapter=Number(row?.ch), entry=published.get(chapter);
        if(!entry)continue;
        marks.set(entry.id,{name,chapter,entry,day:isoDay(row.d)});
      }
    }
    const ordered=[...marks.values()].sort((a,b)=>b.day.localeCompare(a.day)||b.chapter-a.chapter||a.name.localeCompare(b.name));
    const dated=ordered.find(row=>row.day), focus=dated||ordered[0];
    if(focus){
      const chapters=byBook.get(bookKey(focus.name));
      const next=chapters.get(focus.chapter+1);
      if(dated){
        text("readingLabel","LATEST TRACKED READING");
        text("readingTitle",focus.entry.title);
        text("readingDetail","Marked read on "+prettyDay(focus.day)+".");
        text("readingLink","Revisit "+focus.entry.title+" →");
        $("readingLink").href=linkFor(focus.entry);
        if(next&&!marks.has(next.id)){
          const a=document.createElement("a");
          a.className="action next-reading"; a.href=linkFor(next);
          a.textContent="Open "+next.title+" →";
          $("readingLink").after(" ",a);
        }
      }
      text("bookProgress",focus.name+": "+[...marks.values()].filter(m=>bookKey(m.name)===bookKey(focus.name)).length+" of "+chapters.size+" chapters marked read.");
    }else{
      text("readingDetail","No chapters are marked read in the public tracker yet.");
    }
    $("readProgress").value=marks.size;
    $("readProgress").hidden=false;
    text("progressCopy",new Intl.NumberFormat("en-US").format(marks.size)+" of 1,189 chapters marked read. Reading progress and notes are separate.");
    const byDate=(a,b)=>isoDay(b.date).localeCompare(isoDay(a.date))||a.title.localeCompare(b.title);
    const trails=data.studies.filter(s=>canShow(s)&&s.database==="Related Topics Jar").sort(byDate).slice(0,3);
    const recent=data.studies.filter(s=>canShow(s)&&s.reviewed===true&&((s.database==="Chapter Database"&&marks.has(s.id))||(s.database==="NOTES DATABASE"&&s.folder==="Bible")||/^(Bible Study & Sermon Notes|Word Studies|Verse map)$/.test(s.database))).sort(byDate).slice(0,4);
    text("trailEmpty","No side topics in the public library yet.");
    text("recentEmpty","No reviewed entries in these collections yet.");
    list("trailItems","trailEmpty",trails,false);
    list("recentItems","recentEmpty",recent,true);
    const stamp=isoDay(data.updatedAt);
    text("feedState","READY");
    text("feedNote",(stamp?"Bible Hub export: "+prettyDay(stamp)+". ":"")+"Read-only dashboard. Your checklist stays on this browser.");
  }
  fetch("./studies.json",{cache:"no-cache"})
    .then(response=>{if(!response.ok)throw Error(String(response.status));return response.json();})
    .then(show)
    .catch(()=>{
      text("feedState","OFFLINE"); $("feedState").dataset.state="offline";
      text("readingDetail","The public feed couldn’t load. You can still open the Study Library.");
      text("progressCopy","Reading progress is temporarily unavailable.");
      text("trailEmpty","Side topics couldn’t load. Try again later.");
      text("recentEmpty","Recent studies couldn’t load. The library link still works.");
    });
})();
