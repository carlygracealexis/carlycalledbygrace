const fs = require("fs");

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
const HUB_DATABASE_IDS = new Set(DB_IDS);

if (!TOKEN || !DB_IDS.length) {
  console.error("Missing NOTION_TOKEN or NOTION_DB_IDS secret.");
  process.exit(1);
}

const HEADERS = {
  Authorization: "Bearer " + TOKEN,
  "Notion-Version": "2022-06-28",
  "Content-Type": "application/json",
};

const relationTitleCache = new Map();

async function notionFetch(path, options = {}) {
  const apiBase = "https://" + "api" + "." + "notion" + "." + "com" + "/v1";
  const res = await fetch(apiBase + path, {
    ...options,
    headers: { ...HEADERS, ...(options.headers || {}) },
  });
  if (!res.ok) {
    throw new Error("Notion API returned HTTP " + res.status);
  }
  return res.json();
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
      const parentDb = page.parent?.database_id;
      if (typeof parentDb !== "string" || !HUB_DATABASE_IDS.has(parentDb.replace(/-/g, "").toLowerCase())) continue;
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

async function queryAllPages(dbId) {
  const dbMeta = await notionFetch("/databases/" + dbId);
  const dbTitle = plainText(dbMeta.title) || "Study Database";
  const reviewedMatches = Object.entries(dbMeta.properties || {}).filter(
    ([name]) => name.trim().toLowerCase() === "reviewed"
  );

  if (reviewedMatches.length !== 1 ||
      reviewedMatches[0][1]?.type !== "checkbox" || !reviewedMatches[0][1]?.id) {
    throw new Error("Each configured database must have one Reviewed checkbox. Nothing was published.");
  }
  const reviewedProperty = reviewedMatches[0][1];

  let results = [];
  let cursor = undefined;
  do {
    const body = { page_size: 100 };
    if (cursor) body.start_cursor = cursor;
    const data = await notionFetch("/databases/" + dbId + "/query", {
      method: "POST",
      body: JSON.stringify(body),
    });
    if (!Array.isArray(data.results)) throw new Error("Unexpected Notion query response.");
    for (const page of data.results) {
      if (page.archived || page.in_trash) continue;
      const status = Object.values(page.properties || {}).find((prop) =>
        prop.id === reviewedProperty.id && prop.type === "checkbox" && typeof prop.checkbox === "boolean"
      );
      if (!status) throw new Error("A returned row has no valid Reviewed value.");
      results.push({ page, reviewed: status.checkbox });
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);

  return { dbTitle, pages: results };
}

(async () => {
  const studies = [];
  const seenPageIds = new Set();

  for (const [index, dbId] of DB_IDS.entries()) {
    const label = "Database " + (index + 1) + "/" + DB_IDS.length;
    let source;
    try {
      source = await queryAllPages(dbId);
    } catch (error) {
      throw new Error(label + ": " + error.message);
    }
    const { dbTitle, pages } = source;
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
      let chapter = getPropValue(props, ["Chapter", "Chapter #", "Chapters"]);

      if (Array.isArray(folder)) folder = (await resolveRelationTitles(folder))[0] || "";
      if (Array.isArray(binder)) binder = (await resolveRelationTitles(binder))[0] || "";
      if (Array.isArray(notebook)) notebook = (await resolveRelationTitles(notebook))[0] || "";
      if (Array.isArray(book)) book = (await resolveRelationTitles(book))[0] || "";
      if (Array.isArray(chapter)) chapter = (await resolveRelationTitles(chapter)).join(", ");

      const cleanDbName = dbTitle.replace(/^✦\s*/, "").trim();
      const rawTags = getPropValue(props, ["Tags", "Topics", "Theme", "Themes"]);
      const tags = Array.isArray(rawTags) ? rawTags : rawTags ? [rawTags] : [];

      studies.push({
        id: page.id,
        title,
        reviewed,
        reviewStatus: reviewed ? "Reviewed" : "In Progress",
        type: getPropValue(props, ["Type", "Study Type"]) || cleanDbName,
        folder: folder || cleanDbName,
        binder: binder || cleanDbName,
        notebook: notebook || "",
        book: String(book || ""),
        chapter: String(chapter || ""),
        scripture: getPropValue(props, ["Scripture", "Verse", "Passage", "Reference"]) || "",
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
    studies,
  };

  fs.writeFileSync("studies.json", JSON.stringify(output, null, 2));
  console.log("Saved " + studies.length + " total items to studies.json.");
})();
