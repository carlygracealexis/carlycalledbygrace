"use strict";
const SOURCES={
 "201f832016a282a9829101abc377ad34":["f2af832016a2821b85ea07c5c4658565","Study Entries","study"],
 "4a5f832016a28288a12981dd0e51d620":["37af832016a28259877907332c4daec8","The Book Vault","book"],
 "b89f832016a282c8835901d586a89d18":["87df832016a2835dbce9079855b340b4","Chapter Database","chapter"],
 "38ef832016a28339838681af9dd04dd5":["615f832016a28314874f0706b8a3e482","Notebooks","notebook"],
 "ee4f832016a2833797c801ad3ad73929":["cf4f832016a282ecb7f187b66eb08d1f","Prayers of the Bible","biblical-prayer"],
 "8f7f832016a28238be5c011b39b62aa1":["77ff832016a2825cba8a874d6524a15c","Prayer Request Board","prayer-request"],
 "24bf832016a283fd98b201a5248f49f0":["3faf832016a2829d906507813487023c","Character Collection","character"],
 "132f832016a282bfa65801f6182ecd60":["1baf832016a2825c9ab087f9f44c4ddc","Place IDs","place"],
 "ef7f832016a2836abab801913fb98c3b":["e3ef832016a283f089838733fa217302","Biblical Themes","theme"],
 "d05f0508a1be42e7becf0d6fa145b84b":["866214e7cc0e4b9fbfa9b66299a05bfd","Theme Passages","theme-passage"],
 "084f832016a283e7ae9601bb58956349":["4e1f832016a283be9b4107c87b8d62d4","Word Studies","word-study"],
 "3f3f832016a2802cafa8ef0a7245e57c":["3f3f832016a28058a3b8000b5700b19a","The Nations | Biblical Nations & Kingdoms","nation"],
 "e91f832016a282d1863f81c5c2a16a10":["ea6f832016a2826f9955877fcef17845","My Favorite Resources","resource"],
 "068f832016a2821eaacb81a1e5df7fb4":["9ddf832016a283ae914687cba3b977d8","CCBG Artwork Library","artwork"],
 "3eef832016a28027a9a7f81e634c3ce2":["3eef832016a280df8223000b4dac1a67","My Journey Scrapbook","scrapbook"]
};
const hash=s=>String(s||"").toLowerCase().replace(/-/g,"");
const local=id=>"./study.html?id="+encodeURIComponent(id);
const ID=/^[0-9a-f]{32}$/;
const canon="Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|");
function bookKey(s){return String(s||"").toLowerCase().trim().replace(/^\d+\s*[-–.]\s*/,"").replace(/^(\d)(?:st|nd|rd|th)\s+/,"$1 ").replace(/^psalm$/,"psalms").replace(/^song of songs$/,"song of solomon")}
const bookNames=new Map(canon.map((x,i)=>[bookKey(x),[x,i+1]]));
function clean(s){return String(s||"").replace(/✦/g,"").replace(/https?:\/\/(?:[\w-]+\.)*notion\.(?:site|so|com)\b[^\s<>"'\])}]*/gi,"").trim()}
const PRAYER_NOTEBOOK="425f832016a28078b065edd5544736c2";
const VERSE_MAPPING_NOTEBOOK="434f832016a2802f9b05f0459c0639c4";
const allSources=Object.values(SOURCES);
const sourceByName=new Map(allSources.map(x=>[x[1].toLowerCase(),x]));
function normalKind(kind,type,subject){
 const text=[type,subject].join(" ").toLowerCase();
 if(kind==="study"){
  if(/\b(prayer|prayers)\b/.test(text))return "prayer";
  if(/\b(sermon|sermons)\b/.test(text))return "sermon";
  if(/\b(lesson|assignment|lecture|course|kjbc|wsww)\b/.test(text))return "lesson";
  if(/\bverse[\s-]+map/.test(text))return "verse-map";
  if(/\bword stud/.test(text))return "word-study";
 }
 return kind;
}
function build(input,knownLinks={}) {
 const index=new Map(), refs=new Map(), chapters={}, edges=new Map();
 for(const row of input){
  if(!ID.test(hash(row.id)))continue;
  const spec=row.source||sourceByName.get(clean(row.database).toLowerCase()); if(!spec)continue;
  const [sourceId,database,kind]=spec;
  const inPrayerNotebook=kind==="study"&&(row.notebookIds||[]).some(id=>hash(id)===PRAYER_NOTEBOOK);
  const inVerseMapping=kind==="study"&&(row.notebookIds||[]).some(id=>hash(id)===VERSE_MAPPING_NOTEBOOK);
  const r={id:row.id,title:clean(row.title),database,sourceId,entryKind:inPrayerNotebook?"prayer":inVerseMapping?"verse-map":normalKind(kind,row.type,row.subject),
   type:clean(row.type)||database,reviewed:row.reviewed===true,reviewStatus:row.reviewed===true?"Reviewed":clean(row.reviewStatus)||"In Progress",date:clean(row.date),summary:typeof row.summary==="string"?clean(row.summary):"",folder:clean(row.folder)||database,binder:clean(row.binder)||database,notebook:inPrayerNotebook?"My Prayer Journal":inVerseMapping?"Verse Mapping":clean(row.notebook),tags:Array.isArray(row.tags)?row.tags.map(clean).filter(Boolean):[],url:local(row.id),scripture:typeof row.scripture==="string"?clean(row.scripture):""};
  if(row.revision)r.revision=row.revision;
  if(/^\.\/notion-assets\/[0-9a-f]{64}\.webp$/.test(row.cover||"")){
   r.cover=row.cover;if(row.coverRevision)r.coverRevision=row.coverRevision;
  }
  if(kind==="character"&&/^\.\/notion-assets\/[0-9a-f]{64}\.webp$/.test(row.thumbnail||"")){
   r.thumbnail=row.thumbnail;if(row.thumbnailRevision)r.thumbnailRevision=row.thumbnailRevision;
  }
  const categories=Array.isArray(row.categories)?row.categories.map(clean).filter(Boolean):[];
  if(categories.length)r.categories=[...new Set(categories)];
  if(Array.isArray(row.notebookIds)){
   const ids=row.notebookIds.map(hash).filter(id=>ID.test(id));
   if(ids.length)r.notebookIds=[...new Set(ids)];
  }
  if(!r.title)continue;
  const m=r.title.match(/^(.+?)\s+(\d{1,3})$/);
  const b=bookNames.get(bookKey(kind==="chapter"?(row.book||m?.[1]):kind==="book"?r.title:row.book));
  if(b){r.book=b[0];r.bookOrder=b[1];r.testament=b[1]<=39?"Old Testament":"New Testament";if(kind==="chapter"&&m)r.chapter=Number(m[2]);}
  if(row.read&&r.book&&r.chapter)(chapters[r.book]??=[]).push({ch:r.chapter,url:r.url,...(r.date?{d:r.date}:{})});
  index.set(hash(r.id),r);refs.set(hash(r.id),{ids:[...(row.relations||[]),...(row.notebookIds||[]),...(inVerseMapping?[VERSE_MAPPING_NOTEBOOK]:[])],scripture:row.scripture});
 }
 const connect=(a,b)=>{if(a===b||!index.has(a)||!index.has(b))return;(edges.get(a)||edges.set(a,new Set()).get(a)).add(b);(edges.get(b)||edges.set(b,new Set()).get(b)).add(a)};
 for(const r of index.values())if(r.notebookIds)r.notebookIds=r.notebookIds.filter(id=>index.get(id)?.entryKind==="notebook");
 const books=new Map([...index].filter(([,v])=>v.entryKind==="book"&&v.book).map(([k,v])=>[v.book,k]));
 for(const [id,r] of index){
  const x=refs.get(id);
  for(const v of x.ids)connect(id,hash(v));
  const old=knownLinks[r.id];if(old)for(const v of (Array.isArray(old)?old:Object.values(old).flat()))connect(id,hash(v?.id||v));
  if(r.entryKind==="chapter"&&books.has(r.book))connect(id,books.get(r.book));
  if(Array.isArray(x.scripture)){
   r.scripture=[...new Set(x.scripture.map(s=>index.get(hash(s))).filter(x=>x&&["chapter","theme-passage","verse-map"].includes(x.entryKind)).map(x=>x.scripture||x.title))].join("; ");
   for(const v of x.scripture)connect(id,hash(v));
  }
 }
 for(const r of index.values())if(r.notebookIds?.length&&!r.notebook)r.notebook=r.notebookIds.map(id=>index.get(id).title).join(", ");
 const studies=[...index.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title));
 for(const v of Object.values(chapters))v.sort((a,b)=>a.ch-b.ch);
 return {catalog:{updatedAt:new Date().toISOString(),count:studies.length,databases:[...new Set(studies.map(x=>x.database))],chapters,studies},
  relations:{version:2,entries:Object.fromEntries([...edges].map(([k,v])=>[index.get(k).id,[...v].map(x=>index.get(x).id)]))}};
}
function validate(catalog){
 const min={chapter:1189,book:66,character:96};
 for(const [type,count] of Object.entries(min))if(catalog.studies.filter(r=>r.entryKind===type).length<count)throw Error("Incomplete "+type+" collection; keeping the published export.");
 const ch=catalog.studies.filter(r=>r.entryKind==="chapter"&&r.book&&r.chapter);
 if(new Set(ch.map(r=>r.book+" "+r.chapter)).size!==1189)throw Error("Incomplete chapter navigation; keeping the published export.");
}
module.exports={SOURCES,PRAYER_NOTEBOOK,VERSE_MAPPING_NOTEBOOK,hash,clean,build,validate};
