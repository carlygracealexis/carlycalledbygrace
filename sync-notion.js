const fs = require("fs");
const {relationSpecs,readRelation,makeIndex,profileFields}=require("./study-related.cjs");
const {sourceFor,buildPortraits}=require("./study-portraits.cjs");
const {coverSource,buildEntryCovers}=require("./study-entry-covers.cjs");

const TOKEN = process.env.NOTION_TOKEN;
const parseDatabaseIds = (value) => [...new Set((value || "")
  .split(",")
  .map((raw) => {
    const clean = raw.trim().split("?")[0];
    const match = clean.match(/([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return match ? match[1].replace(/-/g, "") : "";
  })
  .filter(Boolean).map((id) => id.toLowerCase()))];
const DB_IDS = parseDatabaseIds(process.env.NOTION_DB_IDS);
const hubSources = new Set();
const normalizeId = (id) => typeof id === "string" ? id.replace(/-/g, "").toLowerCase() : "";

if (!TOKEN || !DB_IDS.length) {
  console.error("Missing NOTION_TOKEN or NOTION_DB_IDS secret.");
  process.exit(1);
}

const HEADERS = {
  Authorization: "Bearer " + TOKEN,
  "Notion-Version": "2025-09-03",
  "Content-Type": "application/json",
};

const relationTitleCache = new Map();

async function notionFetch(path, options = {}) {
  const apiBase = "https://" + "api" + "." + "notion" + "." + "com" + "/v1";
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(apiBase + path, { ...options, headers: HEADERS });
    if (res.ok) return res.json();
    if (res.status !== 429 || attempt >= 3) {
      throw new Error("Notion API returned HTTP " + res.status);
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    const seconds = retryAfter > 0 ? Math.min(retryAfter, 60) : 2 ** attempt;
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

async function resolveRelationTitles(ids) {
  const names = [];
  for (const id of ids.slice(0, 6)) {
    if (relationTitleCache.has(id)) {
      names.push(relationTitleCache.get(id));
      continue;
    }
    try {
      const page = await notionFetch("/pages/" + id);
      if (page.archived || page.in_trash ||
          !hubSources.has(normalizeId(page.parent?.data_source_id))) continue;
      const props = page.properties || {};
      const titleProp = Object.values(props).find((p) => p.type === "title");
      const title =
        (titleProp?.title || []).map((t) => t.plain_text).join("").trim() || "";
      if (title) {
        relationTitleCache.set(id, title);
        names.push(title);
      }
    } catch (_) {}
  }
  return names;
}

function chapterBookKey(label) {
  const normalized = label.toLowerCase();
  if (normalized === "psalm") return "psalms";
  if (normalized === "song of songs") return "song of solomon";
  return normalized;
}

function plainText(arr) {
  return (arr || []).map((t) => t.plain_text).join("").trim();
}

function getPropValue(props, candidates) {
  for (const name of candidates) {
    const key = Object.keys(props).find(
      (k) => k.toLowerCase().trim() === name.toLowerCase()
    );
    if (!key) continue;
    const p = props[key];
    if (!p) continue;
    if (p.type === "title") return plainText(p.title);
    if (p.type === "rich_text") return plainText(p.rich_text);
    if (p.type === "select") return p.select?.name || "";
    if (p.type === "status") return p.status?.name || "";
    if (p.type === "multi_select") return p.multi_select.map((s) => s.name);
    if (p.type === "number") return p.number ?? "";
    if (p.type === "date") return p.date?.start || "";
    if (p.type === "url") return p.url || "";
    if (p.type === "checkbox") return Boolean(p.checkbox);
    if (p.type === "relation") return p.relation.map((r) => r.id);
  }
  return "";
}

async function discoverDatabase(dbId) {
  const dbMeta = await notionFetch("/databases/" + dbId);
  const dbTitle = plainText(dbMeta.title) || "Study Database";
  if (!Array.isArray(dbMeta.data_sources) || dbMeta.data_sources.length === 0) {
    throw new Error("No Notion data sources were reported.");
  }
  const sources = [];
  for (const descriptor of dbMeta.data_sources) {
    const id = normalizeId(descriptor.id);
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Invalid Notion data source.");
    const source = await notionFetch("/data_sources/" + id);
    if (normalizeId(source.parent?.database_id) !== dbId) {
      throw new Error("A data source belongs to a different database.");
    }
    const reviewedMatches = Object.entries(source.properties || {}).filter(
      ([name]) => name.trim().toLowerCase() === "reviewed"
    );
    if (reviewedMatches.length === 0 && dbMeta.data_sources.length > 1) {
      const probe = await notionFetch("/data_sources/" + id + "/query", {
        method: "POST",
        body: JSON.stringify({ page_size: 1 }),
      });
      if (!Array.isArray(probe.results) || probe.results.length || probe.has_more) {
        throw new Error("A nonempty data source is missing Reviewed. Nothing was published.");
      }
      // Notion can leave an empty placeholder source alongside the actual study table.
      continue;
    }
    if (reviewedMatches.length !== 1 ||
        reviewedMatches[0][1]?.type !== "checkbox" || !reviewedMatches[0][1]?.id) {
      throw new Error("Each active data source must have one Reviewed checkbox. Nothing was published.");
    }
    sources.push({ id, reviewedProperty: reviewedMatches[0][1] });
  }
  if (sources.length === 0) throw new Error("No data source has a valid Reviewed checkbox.");
  return { dbTitle, sources };
}

async function queryAllPages({ id, reviewedProperty }) {
  const results = [];
  let cursor;
  const seenCursors = new Set();
  do {
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    const data = await notionFetch("/data_sources/" + id + "/query", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!Array.isArray(data.results)) throw new Error("Unexpected Notion query response.");
    for (const page of data.results) {
      if (page.archived || page.in_trash) continue;
      if (page.object !== "page" || normalizeId(page.parent?.data_source_id) !== id) {
        throw new Error("Unexpected Notion query row.");
      }
      const status = Object.values(page.properties || {}).find((prop) =>
        prop.id === reviewedProperty.id && prop.type === "checkbox" && typeof prop.checkbox === "boolean"
      );
      if (!status) throw new Error("A returned row has no valid Reviewed value.");
      results.push({ page, reviewed: status.checkbox });
    }
    cursor = data.has_more ? data.next_cursor : undefined;
    if (data.has_more && (!cursor || seenCursors.has(cursor))) {
      throw new Error("Invalid Notion pagination cursor.");
    }
    seenCursors.add(cursor);
  } while (cursor);
  return results;
}

(async () => {
  const studies = [];
  const relationRows = new Map();
  const portraits = new Map();
  const entryCovers = new Map();
  const profiles = new Map();
  const chapterProgress = Object.create(null);
  const seenPageIds = new Set();

  const databases = [];
  for (const [index, dbId] of DB_IDS.entries()) {
    const label = "Database " + (index + 1) + "/" + DB_IDS.length;
    try {
      const database = await discoverDatabase(dbId);
      for (const source of database.sources) hubSources.add(source.id);
      databases.push({ ...database, label });
    } catch (error) {
      throw new Error(label + " metadata: " + error.message);
    }
  }

  for (const { label, dbTitle, sources } of databases) {
    const pages = [];
    try {
      for (const source of sources) {
        for (const record of await queryAllPages(source)) pages.push(record);
      }
    } catch (error) {
      throw new Error(label + " query: " + error.message);
    }
    console.log(label + ": " + pages.length + " page(s), " + pages.filter((entry) => entry.reviewed).length + " reviewed");


    for (const { page, reviewed } of pages) {
      const props = page.properties || {};
      const titleProp = Object.values(props).find((p) => p.type === "title");
      const title = plainText(titleProp?.title);
      if (!title || !page.id || seenPageIds.has(page.id)) continue;
      seenPageIds.add(page.id);

      let folder = getPropValue(props, ["Folder", "Category", "Realm"]);
      let binder = getPropValue(props, ["Binder", "Section", "Group"]);
      let notebook = getPropValue(props, ["Notebook", "Collection"]);
      let book = getPropValue(props, ["Book", "Bible Book", "The Book Vault"]);
      const cleanDbName = dbTitle.replace(/^✦\s*/, "").trim();
      const ownCover=coverSource(page,props,cleanDbName);
      if(ownCover)entryCovers.set(page.id,ownCover);
      if (/^BIBLE PLAYER CARDS$/i.test(cleanDbName)) {
        const photo=sourceFor(props["Profile Pic"]);
        if(photo)portraits.set(normalizeId(page.id),photo);
      }
      if (/^(BIBLE PLAYER CARDS|Places of the Bible)$/i.test(cleanDbName)) {
        profiles.set(page.id,profileFields(props,cleanDbName));
      }
      const isChapter = /^Chapter Database$/i.test(cleanDbName);
      const isStudy = /^(NOTES DATABASE|Devotions & Sermon Notes|Word Studies|Verse map|Praying the Word)$/i.test(cleanDbName);
      const scripture = getPropValue(props, ["Scripture", "Verse", "Passage", "Reference"]);
      let chapter = getPropValue(props, ["Chapter", "Chapter #", "Chapters"]);
      const linkedChapters = isStudy
        ? getPropValue(props, ["✦ Chapter Database", "Chapter Database"])
        : "";
      let chapterBooks = [];

      if (Array.isArray(folder)) folder = (await resolveRelationTitles(folder))[0] || "";
      if (Array.isArray(binder)) binder = (await resolveRelationTitles(binder))[0] || "";
      if (Array.isArray(notebook)) notebook = (await resolveRelationTitles(notebook))[0] || "";
      if (Array.isArray(book)) book = (await resolveRelationTitles(book))[0] || "";
      if (Array.isArray(chapter)) chapter = (await resolveRelationTitles(chapter)).join(", ");

      if (isChapter) {
        const bookLabel = getPropValue(props, ["Book of the Bible"]);
        const trackedBook = typeof bookLabel === "string" && bookLabel.replace(/^\d{1,2}\s*[-–.]\s*/, "").trim();
        const match = /^(.*?)\s+(\d{1,3})$/.exec(title);
        const sameBook = match && trackedBook && chapterBookKey(match[1]) === chapterBookKey(trackedBook);
        if (sameBook && Number(match[2]) > 0 && Number(match[2]) <= 150) {
          book = trackedBook;
          chapter = match[2];
          if (getPropValue(props, ["Chapter Read"]) === true) {
            const readDate = getPropValue(props, ["Date"]);
            const row = { ch: Number(chapter), url: page.url, ...(readDate ? { d: readDate } : {}) };
            (chapterProgress[book] ||= new Map()).set(row.ch, row);
          }
        }
      } else if (Array.isArray(linkedChapters)) {
        const titles = await resolveRelationTitles(linkedChapters);
        chapterBooks = [...new Set(titles.map((value) => /^(.*?)\s+\d{1,3}$/.exec(value)?.[1]).filter(Boolean))];
      }
      const cardRefs = {};
      for (const {kind,property} of relationSpecs(props)) {
        (cardRefs[kind] ||= []).push(...await readRelation(notionFetch,page.id,property));
      }
      if(Object.values(cardRefs).some(ids=>ids.length))relationRows.set(page.id,cardRefs);
      const rawTags = getPropValue(props, ["Tags", "Topics", "Theme", "Themes"]);
      const tags = Array.isArray(rawTags) ? rawTags : rawTags ? [rawTags] : [];

      studies.push({
        id: page.id,
        title,
        database: cleanDbName,
        reviewed,
        reviewStatus: reviewed ? "Reviewed" : "In Progress",
        type: getPropValue(props, ["Type", "Study Type"]) || cleanDbName,
        folder: folder || cleanDbName,
        binder: binder || cleanDbName,
        notebook: notebook || "",
        book: String(book || ""),
        chapter: String(chapter || ""),
        scripture: scripture || "",
        entryKind: isChapter ? "chapter" : isStudy ? "study" : "catalog",
        ...(chapterBooks.length ? { studyBooks: chapterBooks } : {}),
        summary: getPropValue(props, ["Summary", "Overview", "Takeaway", "Description"]) || "",
        tags,
        date:
          getPropValue(props, ["Date", "Study Date", "Created"]) ||
          (page.last_edited_time || "").slice(0, 10),
        url: page.url,
      });
    }
  }

  studies.sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const output = {
    updatedAt: new Date().toISOString(),
    count: studies.length,
    databases: [...new Set(databases.map(({dbTitle}) => dbTitle.replace(/^✦\s*/, "").trim()).filter(Boolean))],
    chapters: Object.fromEntries(Object.entries(chapterProgress).map(([book, rows]) =>
      [book, [...rows.values()].sort((a,b) => a.ch-b.ch)])),
    studies,
  };

  const links=makeIndex(studies,relationRows);
  await buildPortraits(links,portraits);
  links.covers=await buildEntryCovers(entryCovers);
  const linkedIds=new Set(Object.values(links.entries).flatMap(row=>[...(row.people||[]),...(row.places||[])].map(card=>card.id)));
  const linkedCards=new Map(Object.values(links.entries).flatMap(row=>[...(row.people||[]),...(row.places||[])].map(card=>[card.id,card])));
  links.profiles=Object.fromEntries([...profiles].filter(([id,fields])=>linkedIds.has(id)&&(fields.length||linkedCards.get(id)?.portrait)).map(([id,fields])=>[
    id,{fields,portrait:linkedCards.get(id)?.portrait}
  ]));
  fs.writeFileSync("study-notes/study-relations.json",JSON.stringify(links)+"\n");
  console.log("Verified connected People or Places on " + Object.keys(links.entries).length + " entries.");
  fs.writeFileSync("studies.json", JSON.stringify(output, null, 2));
  console.log("Saved " + studies.length + " total items to studies.json.");
})();
