import { authenticate, localIdentity } from "./auth.js";
import { DurableObject } from "cloudflare:workers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { boards as boardLabels, featuredStory, storyPath, storyBody, storyDate } from "./public/js/story.js";
import { esc, bannerDefaults, currentMonth, seasonOf, mergeCatalog, photoUrl, path } from "./public/js/model.js";
import items from "./public/data/items.json";
const boards = ["travel", "food", "rest", "market"];
function readLayout(row) {
  row.board = "rest";
  const layout = JSON.parse(row.widths ?? "[]");
  // Older posts stored only an array of widths.
  return Array.isArray(layout)
    ? { ...row, widths: layout, positions: [] }
    : { ...row, ...layout };
}
function validateActions(input) {
  const actions = {};
  for (const key of ["map", "tourism", "food", "detail", "share"]) {
    if (typeof input?.[key] !== "boolean") return null;
    actions[key] = input[key];
  }
  for (const key of ["mapUrl", "tourismUrl", "foodUrl"]) {
    const value = input[key] ?? "";
    if (typeof value !== "string" || value.length > 2048) return null;
    actions[key] = "";
    if (!value) continue;
    let url;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (key === "tourismUrl" && !/(^|\.)visitkorea\.or\.kr$/.test(url.hostname))
      return null;
    actions[key] = url.href;
  }
  if (actions.tourism && !actions.tourismUrl) return null;
  return actions;
}

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS place_updates (id INTEGER PRIMARY KEY, data TEXT NOT NULL, photo BLOB)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS place_actions (id INTEGER PRIMARY KEY, settings TEXT NOT NULL)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS journal (id TEXT PRIMARY KEY, owner TEXT, region TEXT, title TEXT, content TEXT, photo BLOB)",
    );
    this.storage = ctx.storage;
    this.sql.exec("CREATE TABLE IF NOT EXISTS hidden_stories (story TEXT PRIMARY KEY REFERENCES journal(id) ON DELETE CASCADE)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, story TEXT NOT NULL REFERENCES journal(id) ON DELETE CASCADE, owner TEXT NOT NULL, nickname TEXT NOT NULL, message TEXT NOT NULL, created INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS comments_story ON comments(story,id)");
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS catalog_entries (id INTEGER PRIMARY KEY, data TEXT NOT NULL, photo BLOB)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS story_layout (story TEXT PRIMARY KEY REFERENCES journal(id) ON DELETE CASCADE, widths TEXT NOT NULL)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS story_images (story TEXT REFERENCES journal(id) ON DELETE CASCADE, position INTEGER, photo BLOB NOT NULL, PRIMARY KEY(story,position))",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS members(email TEXT PRIMARY KEY,id TEXT UNIQUE,salt TEXT,hash TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,profile TEXT,expires INTEGER); CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY,n INTEGER,expires INTEGER)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS account_links(token TEXT PRIMARY KEY,email TEXT,purpose TEXT,expires INTEGER)",
    );
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS member_profiles(id TEXT PRIMARY KEY,nickname TEXT NOT NULL,agreed_at INTEGER NOT NULL,policy_version TEXT NOT NULL)",
    );
  }
  addPlace(data, photo) {
    // Keep generated IDs separate from the numbered static guides.
    return this.sql
      .exec(
        "INSERT INTO catalog_entries(data,photo) VALUES(?,?) RETURNING id + 1000000 AS id",
        JSON.stringify(data),
        photo,
      )
      .toArray()[0].id;
  }
  places() {
    return this.sql
      .exec(
        "SELECT c.id + 1000000 AS id, c.data, u.data AS changes, (c.photo IS NOT NULL OR u.photo IS NOT NULL) AS photo FROM catalog_entries c LEFT JOIN place_updates u ON u.id=c.id+1000000 ORDER BY c.id DESC",
      )
      .toArray()
      .map(({ id, data, changes, photo }) => ({
        ...JSON.parse(data),
        ...JSON.parse(changes || "{}"),
        id,
        photo: !!photo,
        custom: true,
      }));
  }
  async updateSaved(user, id, selected) {
    const key = "saved:" + user;
    const saved = new Set((await this.storage.get(key)) || []);
    if (selected) saved.add(id);
    else saved.delete(id);
    await this.storage.put(key, [...saved]);
    return [...saved];
  }
  placeIds() {
    return this.sql
      .exec("SELECT id + 1000000 AS id FROM catalog_entries")
      .toArray()
      .map((row) => row.id);
  }
  placePhoto(id) {
    return (
      this.sql
        .exec("SELECT photo FROM place_updates WHERE id=?", id)
        .toArray()[0]?.photo ??
      this.sql
        .exec("SELECT photo FROM catalog_entries WHERE id=?", id - 1000000)
        .toArray()[0]?.photo
    );
  }
  issueLink(token, email, purpose) {
    const now = Date.now();
    this.sql.exec("DELETE FROM account_links WHERE expires<=?", now);
    this.sql.exec(
      "INSERT INTO account_links VALUES(?,?,?,?)",
      token,
      email,
      purpose,
      now + 15 * 60000,
    );
  }
  linkEmail(token, purpose) {
    return this.sql
      .exec(
        "SELECT email FROM account_links WHERE token=? AND purpose=? AND expires>?",
        token,
        purpose,
        Date.now(),
      )
      .toArray()[0]?.email;
  }
  finishLink(token, purpose, salt, hash) {
    const email = this.linkEmail(token, purpose);
    if (!email) return false;
    this.sql.exec("DELETE FROM account_links WHERE email=?", email);

    const member = this.member(email);
    if (!member) return false;
    this.sql.exec(
      "UPDATE members SET salt=?,hash=? WHERE email=?",
      salt,
      hash,
      email,
    );
    this.sql.exec(
      "DELETE FROM sessions WHERE json_extract(profile,'$.sub')=?",
      member.id,
    );
    return true;
  }
  allowAuth(ip, email, limit) {
    const now = Date.now();
    this.sql.exec("DELETE FROM attempts WHERE expires<=?", now);
    for (const [key, max] of [
      ["ip:" + ip, 40],
      ["email:" + email, limit],
    ]) {
      const { n } = this.sql
        .exec(
          "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n",
          key,
          now + 600000,
        )
        .toArray()[0];
      if (n > max) return false;
    }
    return true;
  }
  register(email, salt, hash, nickname) {
    const id = "member:" + crypto.randomUUID();
    const inserted = this.sql.exec(
      "INSERT OR IGNORE INTO members(email,id,salt,hash) VALUES(?,?,?,?)",
      email,
      id,
      salt,
      hash,
    ).rowsWritten;
    if (!inserted) return false;
    this.sql.exec(
      "INSERT INTO member_profiles VALUES(?,?,?,?)",
      id,
      nickname,
      Date.now(),
      "v1",
    );
    return true;
  }
  member(email) {
    return this.sql
      .exec(
        "SELECT members.*, nickname FROM members LEFT JOIN member_profiles USING(id) WHERE email=?",
        email,
      )
      .toArray()[0];
  }
  startSession(key, user, expires, old, hash) {
    if (!user.admin && this.member(user.email)?.hash !== hash) return false;
    this.sql.exec(
      "DELETE FROM sessions WHERE expires<=? OR token=?",
      Date.now(),
      old,
    );
    this.sql.exec(
      "INSERT INTO sessions VALUES(?,?,?)",
      key,
      JSON.stringify(user),
      expires,
    );
    return true;
  }
  readSession(key) {
    const row = this.sql
      .exec(
        "SELECT profile FROM sessions WHERE token=? AND expires>?",
        key,
        Date.now(),
      )
      .toArray()[0];
    return row ? JSON.parse(row.profile) : null;
  }
  endSession(key) {
    this.sql.exec("DELETE FROM sessions WHERE token=?", key);
  }
  async bannerVersion(id) {
    if (!this.covers().includes(id)) return null;
    return (await this.storage.get("banner-version:" + id)) ?? "original";
  }
  covers() {
    return this.sql
      .exec("SELECT id FROM journal WHERE owner IS NULL AND photo IS NOT NULL")
      .toArray()
      .map((r) => r.id);
  }
  async banners() {
    const rows = this.sql
      .exec(
        "SELECT id, content, photo IS NOT NULL AS photo, (SELECT COUNT(*) FROM story_images WHERE story = journal.id) AS extra FROM journal WHERE owner IS NULL",
      )
      .toArray()
      .map(async ({ id, content, photo, extra }) => ({
        count: photo ? 1 + extra : 0,
        id,
        copy: JSON.parse(content || "null"),
        photo: !!photo,
        version: photo ? (await this.storage.get("banner-version:" + id)) ?? "original" : null,
      }));
    return Promise.all(rows);
  }
  async updateBanner(id, copy, photos, clear, version) {
    // Position zero stays in journal for existing home and share preview URLs.
    if (photos.some(item => typeof item === "string")) {
      if (!version || version !== await this.bannerVersion(id)) return false;
      photos = photos.map(item => typeof item === "string"
        ? this.image(id, item === "0" ? null : Number(item)) : item);
      if (photos.some(item => !item)) return false;
    }
    this.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO journal(id,content,photo) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET content=excluded.content, photo=CASE WHEN ? THEN NULL ELSE COALESCE(excluded.photo,journal.photo) END WHERE journal.owner IS NULL",
        id, copy, photos[0] ?? null, Number(clear),
      );
      if (clear || photos.length)
        this.sql.exec("DELETE FROM story_images WHERE story=?", id);
      for (let i = 1; i < photos.length; i++)
        this.sql.exec("INSERT INTO story_images VALUES(?,?,?)", id, i, photos[i]);
    });
    if (photos.length) await this.storage.put("banner-version:" + id, crypto.randomUUID());
    return true;
  }
  moderate(id, hidden) {
    if (!this.sql.exec("SELECT id FROM journal WHERE id=? AND owner IS NOT NULL", id).toArray().length) return false;
    if (hidden) this.sql.exec("INSERT OR IGNORE INTO hidden_stories VALUES(?)", id);
    else this.sql.exec("DELETE FROM hidden_stories WHERE story=?", id);
    return true;
  }
  canView(id, user, admin) {
    return !!this.sql.exec(
      "SELECT id FROM journal WHERE id=? AND owner IS NOT NULL AND (? OR owner=? OR id NOT IN (SELECT story FROM hidden_stories))",
      id, Number(admin), user,
    ).toArray().length;
  }
  comments(id, user, admin, before) {
    if (!this.canView(id, user, admin)) return null;
    return this.sql.exec(
      "SELECT id,nickname,message,created,(owner=? OR ?) AS removable FROM comments WHERE story=? AND id<? ORDER BY id DESC LIMIT 30",
      user, Number(admin), id, before,
    ).toArray();
  }
  comment(id, user, nickname, message) {
    if (!this.canView(id, null, false)) return false;
    this.sql.exec("INSERT INTO comments(story,owner,nickname,message,created) VALUES(?,?,?,?,?)",
      id, user, nickname, message, Date.now());
    return true;
  }
  removeComment(id, user, admin) {
    return this.sql.exec("DELETE FROM comments WHERE id=? AND (owner=? OR ?)", id, user, Number(admin)).rowsWritten;
  }
  article(id) {
    const [row] = this.sql.exec(
      `SELECT widths, id, region, title, content, photo IS NOT NULL AS photo,
        (SELECT COUNT(*) FROM story_images WHERE story = journal.id) AS images
       FROM journal LEFT JOIN story_layout ON story_layout.story = journal.id
       WHERE id = ? AND owner IS NOT NULL AND id NOT IN (SELECT story FROM hidden_stories)`, id,
    ).toArray();
    return row ? readLayout(row) : null;
  }
  stories(user, admin, before, limit = 12, board = "", manage = false) {
    return this.sql
      .exec(
        "SELECT widths,id, region,title,content, id IN (SELECT story FROM hidden_stories) AS hidden, (SELECT COUNT(*) FROM comments WHERE story=journal.id) AS commentCount, (SELECT COUNT(*) FROM story_images WHERE story=journal.id) AS images, photo IS NOT NULL AS photo, owner=? AS editable, (owner=? OR ?) AS removable FROM journal LEFT JOIN story_layout ON story_layout.story=journal.id WHERE owner IS NOT NULL AND id < ? AND (? OR id NOT IN (SELECT story FROM hidden_stories)) AND (? = '' OR COALESCE(json_extract(widths,'$.board'),'rest') = ?) ORDER BY id DESC LIMIT ?",
        user,
        user,
        Number(admin),
        before, Number(admin && manage),
        board, board,
        limit,
      )
      .toArray()
      .map(readLayout);
  }
  myStories(user) {
    return this.sql
      .exec(
        "SELECT widths,id,region,title,content,id IN (SELECT story FROM hidden_stories) AS hidden, (SELECT COUNT(*) FROM story_images WHERE story=journal.id) AS images,photo IS NOT NULL AS photo FROM journal LEFT JOIN story_layout ON story_layout.story=journal.id WHERE owner=? ORDER BY id DESC LIMIT 30",
        user,
      )
      .toArray()
      .map(readLayout);
  }
  saveStory(id, user, region, title, content, photos, editing, layout) {
    return this.storage.transactionSync(() => {
      if (editing) {
        if (
          !this.sql
            .exec("SELECT id FROM journal WHERE id=? AND owner=?", id, user)
            .toArray().length
        )
          return 403;
        photos = photos.map((item) =>
          typeof item === "string"
            ? this.image(id, item === "cover" ? null : Number(item))
            : item,
        );
        if (photos.some((item) => !item)) return 400;
        this.sql.exec(
          "UPDATE journal SET region=?, title=?, content=?, photo=NULL WHERE id=? AND owner=?",
          region,
          title,
          content,
          id,
          user,
        );
        this.sql.exec("DELETE FROM story_images WHERE story=?", id);
      } else this.saveEntry(id, user, region, title, content, null);
      this.sql.exec(
        "INSERT OR REPLACE INTO story_layout(story,widths) VALUES(?,?)",
        id,
        JSON.stringify(layout),
      );
      photos.forEach((photo, index) => {
        this.sql.exec(
          "INSERT INTO story_images VALUES(?,?,?)",
          id,
          index,
          photo,
        );
      });
      return 200;
    });
  }
  image(id, position, viewer) {
    if (viewer && !viewer.admin && this.sql.exec("SELECT story FROM hidden_stories WHERE story=?", id).toArray().length &&
        !this.canView(id, viewer.user, false)) return null;
    if (position != null)
      return this.sql
        .exec(
          "SELECT photo FROM story_images WHERE story=? AND position=?",
          id,
          position,
        )
        .toArray()[0]?.photo;
    return this.sql
      .exec("SELECT photo FROM journal WHERE id=?", id)
      .toArray()[0]?.photo;
  }
  saveEntry(id, owner, region, title, content, photo) {
    this.sql.exec(
      "INSERT OR REPLACE INTO journal VALUES(?,?,?,?,?,?)",
      id,
      owner,
      region,
      title,
      content,
      photo,
    );
    if (!owner && photo) return this.storage.put("banner-version:" + id, crypto.randomUUID());
  }
  removeEntry(id, user, admin) {
    return this.sql.exec(
      "DELETE FROM journal WHERE id=? AND (owner=? OR ?)",
      id,
      user,
      Number(admin),
    ).rowsWritten;
  }
  get(key) {
    return this.ctx.storage.get(key);
  }
  put(key, value) {
    return this.ctx.storage.put(key, value);
  }
  saveActions(id, actions) {
    this.sql.exec(
      "INSERT OR REPLACE INTO place_actions(id, settings) VALUES(?,?)",
      id,
      JSON.stringify(actions),
    );
  }
  async catalogEdits() {
    const edits = { ...(await this.get("edits")) };
    for (const { id, data, uploaded } of this.sql
      .exec("SELECT id,data,photo IS NOT NULL AS uploaded FROM place_updates")
      .toArray()) {
      edits[id] = JSON.parse(data);
      if (uploaded) edits[id].photo = true;
    }
    for (const { id, settings } of this.sql
      .exec("SELECT id, settings FROM place_actions")
      .toArray())
      edits[id] = { ...edits[id], actions: JSON.parse(settings) };
    return edits;
  }
  edit(id, value, photo = null) {
    return this.storage.transactionSync(() => {
      const previous = this.sql
        .exec("SELECT data FROM place_updates WHERE id=?", id)
        .toArray()[0];
      const { actions, ...fields } = value;
      const data = { ...JSON.parse(previous?.data || "{}"), ...fields };
      this.sql.exec(
        "INSERT INTO place_updates (id,data,photo) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, photo=COALESCE(excluded.photo,place_updates.photo)",
        id,
        JSON.stringify(data),
        photo,
      );
      if (actions) this.saveActions(id, actions);
    });
  }
  async orders(user) {
    const rows = await this.ctx.storage.list({
      prefix: "order:",
      reverse: true,
    });
    return [...rows.values()]
      .filter((o) => !user || o.user === user)
      .slice(0, 100);
  }
}
let keys;
async function identity(req, env) {
  const token =
    req.headers.get("Cf-Access-Jwt-Assertion") ||
    req.headers.get("cookie")?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  if (!token || !env.ACCESS_ISSUER || !env.ACCESS_AUD) return null;
  keys ??= createRemoteJWKSet(
    new URL("/cdn-cgi/access/certs", env.ACCESS_ISSUER),
  );
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: env.ACCESS_ISSUER,
      audience: env.ACCESS_AUD,
      algorithms: ["RS256"],
    });
    return payload.email && payload.sub ? payload : null;
  } catch {
    return null;
  }
}
const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function stripe(env, path, body) {
  const response = await fetch(
    "https://api.stripe.com/v1/checkout/sessions" + path,
    {
      headers: { Authorization: "Bearer " + env.STRIPE_SECRET },
      method: body ? "POST" : "GET",
      body,
    },
  );
  if (!response.ok) throw Error("Checkout unavailable");
  return response.json();
}
const appOrigin = "https://app.chulttara.com";
const appRoutes = {
  GET: new Set(["session", "comments", "stories", "my-stories", "orders"]),
  POST: new Set(["signin", "signup", "forgot", "logout", "saved", "stories", "remove-story", "comments", "remove-comment", "checkout"]),
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.origin !== "https://chulttara.com" ||
        req.headers.get("Origin") !== appOrigin || !url.pathname.startsWith("/api/"))
      return handle(req, env, false);

    const preflight = req.method === "OPTIONS";
    const method = preflight ? req.headers.get("Access-Control-Request-Method") : req.method;
    if (!Object.hasOwn(appRoutes, method) || !appRoutes[method].has(url.pathname.slice(5)))
      return json({}, 403);
    const response = preflight ? new Response(null, { status: 204 }) : await handle(req, env, true);
    response.headers.set("Access-Control-Allow-Origin", appOrigin);
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.append("Vary", "Origin");
    if (preflight) {
      response.headers.set("Access-Control-Allow-Methods", method);
      response.headers.set("Access-Control-Allow-Headers", "Content-Type");
    }
    return response;
  },
};

async function articleResponse(req, env, url, id = featuredStory.id) {
  const path = storyPath(id);
  const canonical = "https://chulttara.com" + path;
  if (url.pathname !== path || url.origin === "http://chulttara.com")
    return Response.redirect(canonical, 301);
  const row = await env.STORE.getByName("chulttara").article(id);
  if (!row) return new Response("게시글을 찾을 수 없습니다.", { status: 404 });
  const text = (row.summary || row.content).replaceAll("\uFFFC", " ").replace(/\s+/g, " ").trim();
  const description = esc(Array.from(text).slice(0, 150).join(""));
  const title = esc(row.title);
  const board = id === featuredStory.id ? "food" : row.board;
  const section = board === "rest" ? "stories" : board;
  const label = board === "rest" ? "여행기" : boardLabels[board];
  const cover = row.coverIndex || 0;
  const position = cover === row.videoIndex ? (cover === 0 ? 1 : 0) : cover;
  const image = row.images > position || row.photo
    ? "/api/image?id=" + row.id + (row.images ? "&amp;position=" + position : "")
    : "/images/share.jpg";
  const published = new Date(Number(row.id.slice(0, 13))).toISOString();
  const html = `<!doctype html><html lang="ko"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} | 철따라 맛따라</title>
    <meta name="description" content="${description}">
    <link rel="canonical" href="${canonical}">
    <meta property="og:type" content="article"><meta property="og:url" content="${canonical}">
    <meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
    <meta property="og:image" content="https://chulttara.com${image}">
    <meta property="article:published_time" content="${published}">
    <link rel="stylesheet" href="/css/style.css"></head><body>
    <header class="top"><nav class="wrap nav article-nav" aria-label="글 경로">
    <a class="brand" href="/"><span class="symbol"></span>철따라</a>
    <a href="/${section}/">${label}</a>${board === "food" ? '<a href="/food/?view=restaurants">맛집 찾기</a>' : ""}</nav></header>
    <main class="wrap journal article-page"><article class="story-reading">
    <div class="meta">${esc(row.region)} · <time datetime="${published}">${storyDate(row)}</time></div>
    <h1>${title}</h1>${storyBody(row)}</article>
    <div class="reader-actions"><span id="articleShare" data-id="${row.id}"></span>
    <a class="outline" href="/${section}/#stories">${label} 글 더 보기</a></div></main>
    <script type="module" src="/js/share-story.js"></script></body></html>`;
  return new Response(req.method === "HEAD" ? null : html, { headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
    "Content-Security-Policy": "default-src 'self'; frame-src https://www.google.com/maps; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
  } });
}

async function handle(req, env, fromApp) {
    const url = new URL(req.url),
      route = url.pathname.slice(5);
    const readOnly = req.method === "GET" || req.method === "HEAD";
    if (readOnly && [featuredStory.path, featuredStory.path.slice(0, -1)].includes(url.pathname))
      return articleResponse(req, env, url);
    const post = /^\/posts\/(\d{13}-[a-f0-9-]{36})\/?$/.exec(url.pathname);
    if (readOnly && post) return articleResponse(req, env, url, post[1]);
    const httpHome = readOnly && url.pathname === "/" && url.origin === "http://chulttara.com";
    if (httpHome) {
      url.protocol = "https:";
      return Response.redirect(url.href, 301);
    }
    if (readOnly && (url.pathname === "/images/share.jpg" ||
        url.pathname === "/images/hero.webp" ||
        /^\/preview\/(home-[a-f0-9]+|(?:photo|banner|kakao)-\d+-(original|[a-f0-9-]+))\.jpg$/.test(url.pathname))) {
      const season = seasonOf(currentMonth());
      const photo = await env.STORE.getByName("chulttara").image(season, null);
      if (!photo)
        return env.ASSETS.fetch(new Request(
          new URL("/images/" + bannerDefaults[season] + ".webp", url),
          { method: req.method },
        ));
      return new Response(req.method === "HEAD" ? null : photo, {
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Length": String(photo.byteLength),
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (url.pathname === "/" && readOnly) {
      const season = seasonOf(currentMonth());
      const version = await env.STORE.getByName("chulttara").bannerVersion(season)
        .catch(() => null);
      const page = await env.ASSETS.fetch(new Request(url));
      if (!page.ok) return page;
      const image = version
        ? `/preview/photo-${bannerDefaults[season]}-${version}.jpg`
        : "/images/" + bannerDefaults[season] + ".webp";
      const response = new HTMLRewriter()
        .on('meta[property="og:image"]', {
          element(tag) {
            tag.setAttribute("content", new URL(image, "https://chulttara.com").href);
          },
        })
        .transform(page);
      response.headers.delete("ETag");
      response.headers.set("Cache-Control", "no-store");
      return req.method === "HEAD" ? new Response(null, response) : response;
    }
    if (
      !url.pathname.startsWith("/api/") &&
      !/^\/(login|admin|member)\//.test(url.pathname)
    )
      return env.ASSETS.fetch(req);
    const db = env.STORE.getByName("chulttara");
    if (route === "v1/content") {
      if (req.method !== "GET")
        return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const [places, edits, banners] = await Promise.all([
        db.places(),
        db.catalogEdits(),
        db.banners(),
      ]);
      const absolute = (href) => new URL(href, url.origin).href;
      const season = seasonOf(currentMonth());
      const banner = banners.find((row) => row.id === season);
      const imageUrls = banner?.photo
        ? Array.from({ length: banner.count }, (_, i) => absolute(
            "/api/image?id=" + encodeURIComponent(season) + "&v=" + banner.version +
            (i ? "&position=" + i : ""),
          ))
        : [absolute("/images/" + bannerDefaults[season] + ".webp")];
      return json({
        season,
        banner: {
          copy: banner?.copy ?? null,
          imageUrl: imageUrls[0],
          imageUrls,
        },
        items: mergeCatalog(items, places, edits).map((item) => ({
          ...item,
          imageUrl: absolute(photoUrl(item)),
          detailUrl: absolute(path(item)),
        })),
      });
    }
    if (route === "places" && req.method === "GET")
      return json(await db.places());
    if (route === "edits") return json(await db.catalogEdits());
    if (
      url.pathname.startsWith("/api/") &&
      ["signup", "forgot", "reset", "signin", "logout"].includes(route)
    )
      return authenticate(req, db, env, route, fromApp);
    const local = await localIdentity(req, db, env);
    const who = local || (await identity(req, env)),
      user = who?.sub,
      isAdmin = local ? local.admin : !!user && who.email === env.ADMIN_EMAIL;
    // The app opens /admin/ on the main origin with the same session cookie.
    // Only disclose the role to the app. Keep privileged data and writes same-origin.
    const admin = isAdmin && !fromApp;
    const home = admin ? "/admin/" : "/member/";
    if (/^\/(admin|member)\//.test(url.pathname)) {
      if (!user || url.pathname !== home)
        return Response.redirect(url.origin + (user ? home : "/auth/"), 302);
      return env.ASSETS.fetch(
        new Request(new URL(admin ? "/admin/" : "/account/", url)),
      );
    }
    if (url.pathname.startsWith("/login/"))
      return user
        ? Response.redirect(url.origin + "/", 302)
        : new Response("Cloudflare Access 로그인 설정을 확인하세요.", {
            status: 401,
          });
    const seasons = ["봄", "여름", "가을", "겨울"];
    if (route === "banners") return json(await db.banners());
    if (route === "covers") return json(await db.covers());
    if (route === "stories" && req.method === "GET") {
      const before = url.searchParams.get("before") || "z";
      return json(
        await db.stories(
          user || null,
          admin,
          before,
          url.searchParams.get("view") === "home" ? 4 : 12,
          url.searchParams.get("board") || "",
          url.searchParams.get("view") === "manage",
        ),
      );
    }
    if (route === "comments" && req.method === "GET") {
      const before = Number(url.searchParams.get("before") || Number.MAX_SAFE_INTEGER);
      if (!Number.isSafeInteger(before)) return json({}, 400);
      const rows = await db.comments(url.searchParams.get("id") || "", user || null, admin, before);
      return rows ? json({ rows, signedIn: !!user }) : json({}, 404);
    }
    if (route === "image" || route === "place-photo") {
      const photo =
        route === "place-photo"
          ? await db.placePhoto(Number(url.searchParams.get("id")))
          : await db.image(
              url.searchParams.get("id") || "",
              url.searchParams.get("position"),
              { user: user || null, admin },
            );
      return photo
        ? new Response(photo, {
            headers: {
              "Content-Type": "image/jpeg",
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
              "Content-Security-Policy": "default-src 'none'",
            },
          })
        : new Response(null, { status: 404 });
    }
    if (["cover", "stories", "places"].includes(route)) {
      if (
        !user ||
        (route !== "stories" && !admin) ||
        req.method !== "POST" ||
        (!fromApp && req.headers.get("Origin") !== url.origin)
      )
        return json({}, 403);
      if (!(
        Number(req.headers.get("Content-Length")) > 0 &&
        Number(req.headers.get("Content-Length")) <=
          (route === "stories" || route === "cover" ? 5050000 : 1050000)
      ))
        return json({}, 413);
      const form = await req.formData().catch(() => null);
      if (!form) return json({}, 400);
      const field = (k) =>
        typeof form.get(k) === "string" ? form.get(k).trim() : "";
      const id = field("season");
      if (route === "cover" && !seasons.includes(id)) return json({}, 400);
      const files = form.getAll("photo");
      const inline = route === "stories" && field("layout") === "inline";
      const editing = route === "stories" && form.has("id");
      if (editing && (!inline || !field("id"))) return json({}, 400);
      const bannerEdit = route === "cover" && field("edit") === "banner";
      if (bannerEdit && files.length && field("clearPhoto") === "yes") return json({}, 400);
      if (files.length > (inline || bannerEdit ? 5 : 1)) return json({}, 400);
      const photos = [];
      for (const file of files) {
        if (bannerEdit && typeof file === "string" && /^[0-4]$/.test(file)) {
          if (photos.includes(file)) return json({}, 400);
          photos.push(file);
          continue;
        }
        if (
          editing &&
          typeof file === "string" &&
          /^(cover|[0-4])$/.test(file)
        ) {
          photos.push(file);
          continue;
        }
        if (!(file instanceof File) || file.size > 1000000)
          return json({}, 400);
        const photo = await file.arrayBuffer();
        photos.push(photo);
        const bytes = new Uint8Array(photo);
        if (
          bytes[0] !== 255 ||
          bytes[1] !== 216 ||
          bytes[2] !== 255 ||
          bytes.at(-2) !== 255 ||
          bytes.at(-1) !== 217
        )
          return json({}, 400);
      }
      const photo = photos[0] ?? null;
      if (route === "places") {
        const cat = field("cat");
        if (!["여행", "먹거리", "휴식", "산지"].includes(cat))
          return json({}, 400);
        const data = { cat };
        if (form.has("actions")) {
          try {
            data.actions = validateActions(JSON.parse(field("actions")));
          } catch {
            return json({}, 400);
          }
          if (!data.actions) return json({}, 400);
        }
        for (const [key, max] of Object.entries({
          place: 80,
          region: 40,
          title: 100,
          detail: 2000,
          address: 200,
          course: 300,
          tip: 300,
        })) {
          data[key] = field(key);
          if (data[key].length > max) return json({}, 400);
        }
        if (!data.place || !data.region || !data.detail) return json({}, 400);
        data.title ||= data.place;
        data.desc = field("desc") || data.detail.slice(0, 100);
        if (data.desc.length > 100) return json({}, 400);
        const months = [...new Set(form.getAll("month").map(Number))];
        if (months.some((m) => !Number.isInteger(m) || m < 1 || m > 12))
          return json({}, 400);
        data.months = months.length
          ? months.sort((a, b) => a - b)
          : Array.from({ length: 12 }, (_, i) => i + 1);
        if (form.has("id")) {
          const placeId = Number(field("id"));
          if (!Number.isSafeInteger(placeId) || placeId < 1)
            return json({}, 400);
          if (
            !items.some((item) => item.id === placeId) &&
            !(await db.placeIds()).includes(placeId)
          )
            return json({}, 404);
          await db.edit(placeId, { ...data, modified: true }, photo);
          return json({ id: placeId });
        }
        return json({ id: await db.addPlace(data, photo) }, 201);
      }
      if (route === "cover") {
        if (field("edit") === "banner") {
          const copy = {};
          for (const [key, max] of Object.entries({
            eyebrow: 60,
            headline: 60,
            description: 160,
            caption: 60,
            placeholder: 45,
          })) {
            const value = field(key).replace(/\r\n?/g, "\n");
            if (
              value.length > max ||
              (!value && ["headline", "placeholder"].includes(key))
            )
              return json({}, 400);
            copy[key] = value;
          }
          const saved = await db.updateBanner(
            id,
            JSON.stringify(copy),
            photos,
            field("clearPhoto") === "yes",
            field("version"),
          );
          if (!saved) return json({}, 409);
          return json(await db.banners());
        } else if (photo) await db.saveEntry(id, null, null, null, null, photo);
        else if (field("reset") === "yes")
          await db.removeEntry(id, user, admin);
        else return json({}, 400);
      } else {
        const region = field("region"),
          title = field("title"),
          content = field("content").replace(/\r\n?/g, "\n");
        const parts = content.split("\uFFFC");
        if (inline && parts.length !== photos.length + 1) return json({}, 400);
        const text = inline ? parts.join("") : content;
        if (
          !region ||
          region.length > 40 ||
          !title ||
          title.length > 80 ||
          !text.trim() ||
          text.length > 3000
        )
          return json({}, 400);
        const storyId = editing
          ? field("id")
          : Date.now() + "-" + crypto.randomUUID();
        if (inline) {
          const widths = form.getAll("width").map(Number);
          if (
            widths.length &&
            (widths.length !== photos.length ||
              widths.some(
                (w) => !Number.isInteger(w) || w < 20 || w > 100 || w % 5 !== 0,
              ))
          )
            return json({}, 400);
          const positions = form.getAll("position").map(Number);
          if (
            positions.length &&
            (positions.length !== photos.length ||
              widths.length !== photos.length ||
              positions.some(
                (x, i) => !Number.isInteger(x) || x < 0 || x + widths[i] > 100,
              ))
          )
            return json({}, 400);
          const summary = field("summary");
          const coverIndex = Number(field("coverIndex") || 0);
          if (
            summary.length > 100 ||
            !Number.isInteger(coverIndex) ||
            coverIndex < 0 ||
            coverIndex >= Math.max(photos.length, 1)
          )
            return json({}, 400);
          const board = field("board") || "rest";
          if (!boards.includes(board)) return json({}, 400);
          const address = field("address");
          const mapUrl = field("mapUrl");
          if (address.length > 200 || mapUrl.length > 2048) return json({}, 400);
          if (mapUrl) {
            const url = URL.parse(mapUrl);
            if (!url || url.protocol !== "https:" || url.username || url.password)
              return json({}, 400);
          }
          const layout = { widths, positions, summary, coverIndex, board, address, mapUrl };
          const status = await db.saveStory(
            storyId,
            user,
            region,
            title,
            content,
            photos,
            editing,
            layout,
          );
          if (status !== 200) return json({}, status);
          if (editing)
            return json({
              region,
              title,
              content,
              ...layout,
              images: photos.length,
              photo: 0,
            });
        } else await db.saveEntry(storyId, user, region, title, content, photo);
      }
      return json({ ok: true });
    }
    const products = JSON.parse(env.PRODUCTS || "[]");
    const live = !!(
      env.STRIPE_SECRET &&
      env.ACCESS_AUD &&
      env.ACCESS_ISSUER &&
      Array.isArray(products) &&
      products.length &&
      products.every(
        (p) =>
          items.some((i) => i.id === p.id && i.cat === "먹거리") &&
          p.name &&
          p.story &&
          p.producer &&
          Number.isSafeInteger(p.amount) &&
          p.amount > 0 &&
          p.price?.startsWith("price_"),
      )
    );
    if (route === "session")
      return json({
        display: await db.get("display"),
        user: !!user,
        admin: isAdmin,
        enabled: true,
        email: who?.email,
        nickname: local?.nickname,
        recoveryEnabled: !!(env.RESEND_API_KEY && env.MAIL_FROM),
        local: !!local,
        access: !!(env.ACCESS_ISSUER && env.ACCESS_AUD),
        saved: user ? (await db.get("saved:" + user)) || [] : [],
        products: live ? products : [],
        live,
      });
    if (!user) return json({}, 401);
    if (route === "my-stories") return json(await db.myStories(user));
    if (route === "orders") {
      const orders = await db.orders(admin ? null : user);
      for (const order of orders
        .filter((o) => o.status === "결제 대기")
        .slice(0, 10)) {
        const s = await stripe(env, "/" + order.session);
        if (s.payment_status === "paid" || s.status === "expired") {
          order.status = s.payment_status === "paid" ? "결제 완료" : "만료";
          await db.put(order.key, order);
        }
      }
      return json(orders.map(({ session, user, ...rest }) => rest));
    }
    if (
      req.method !== "POST" ||
      (!fromApp && req.headers.get("Origin") !== url.origin) ||
      req.headers.get("Content-Type") !== "application/json"
    )
      return json({}, 403);
    const body = await req.json().catch(() => null);
    if (route === "moderate-story") {
      if (!admin) return json({}, 403);
      if (typeof body?.id !== "string" || typeof body.hidden !== "boolean") return json({}, 400);
      return json({}, await db.moderate(body.id, body.hidden) ? 200 : 404);
    }
    if (route === "comments") {
      const message = typeof body?.message === "string" && body.message.trim();
      if (!message || message.length > 500 || typeof body.id !== "string") return json({}, 400);
      const nickname = isAdmin ? "관리자" : local?.nickname || "회원";
      return json({}, await db.comment(body.id, user, nickname, message) ? 201 : 404);
    }
    if (route === "remove-comment") {
      if (!Number.isSafeInteger(body?.id)) return json({}, 400);
      return json({}, await db.removeComment(body.id, user, admin) ? 200 : 403);
    }
    if (
      route === "remove-story" &&
      typeof body?.id === "string" &&
      /^\d{13}-[a-f0-9-]{36}$/.test(body.id)
    )
      return json({}, (await db.removeEntry(body.id, user, admin)) ? 200 : 403);
    if (route === "display") {
      if (!admin) return json({}, 403);
      const display = {};
      for (const key of ["travel", "food", "rest", "market", "stories"]) {
        const label = body?.[key];
        if (typeof label !== "string" || !label.trim() || label.length > 12)
          return json({}, 400);
        display[key] = label.trim();
      }
      for (const key of ["showSeasons", "showStories", "showMarket"]) {
        if (typeof body[key] !== "boolean") return json({}, 400);
        display[key] = body[key];
      }
      await db.put("display", display);
      return json(display);
    }
    if (route === "place-actions" && !admin) return json({}, 403);
    const additions = ["saved", "edit", "place-actions"].includes(route)
      ? await db.placeIds()
      : [];
    const valid = (id) =>
      items.some((i) => i.id === id) || additions.includes(id);
    if (route === "saved" && valid(body?.id) && typeof body.selected === "boolean")
      return json({ saved: await db.updateSaved(user, body.id, body.selected) });
    if (route === "place-actions") {
      const actions = validateActions(body?.actions);
      if (!valid(body?.id) || !actions) return json({}, 400);
      await db.saveActions(body.id, actions);
      return json({ actions });
    }
    if (
      route === "saved" &&
      Array.isArray(body) &&
      body.length <= items.length + additions.length &&
      body.every(valid)
    )
      await db.put("saved:" + user, [...new Set(body)]);
    else if (
      route === "edit" &&
      admin &&
      valid(body?.id) &&
      typeof body.detail === "string" &&
      body.detail.trim() &&
      body.detail.length <= 2000
    )
      await db.edit(body.id, { detail: body.detail.trim() });
    else if (
      route === "ship" &&
      admin &&
      /^order:\d{13}:[a-f0-9-]{36}$/.test(body?.key) &&
      typeof body.tracking === "string" &&
      body.tracking.trim() &&
      body.tracking.length < 100
    ) {
      const o = await db.get(body.key);
      if (o?.status !== "결제 완료") return json({}, 409);
      await db.put(o.key, { ...o, status: "발송", tracking: body.tracking });
    } else if (
      route === "checkout" &&
      live &&
      Array.isArray(body) &&
      body.length &&
      body.length <= products.length
    ) {
      const key = "order:" + Date.now() + ":" + crypto.randomUUID();
      const params = new URLSearchParams({
        mode: "payment",
        client_reference_id: key,
        success_url: url.origin + "/?orders=1#market",
        cancel_url: url.origin + "/#market",
        "shipping_address_collection[allowed_countries][0]": "KR",
        customer_email: who.email,
      });
      const lines = [];
      for (const [idx, line] of body.entries()) {
        const p = products.find((p) => p.id === line?.id);
        if (
          !p ||
          !Number.isInteger(line.qty) ||
          line.qty < 1 ||
          line.qty > 10 ||
          lines.some((l) => l.id === p.id)
        )
          return json({}, 400);
        params.set("line_items[" + idx + "][price]", p.price);
        params.set("line_items[" + idx + "][quantity]", line.qty);
        lines.push({ id: p.id, name: p.name, qty: line.qty });
      }
      const s = await stripe(env, "", params);
      if (
        s.currency !== "krw" ||
        s.amount_subtotal !==
          body.reduce(
            (sum, l) =>
              sum + products.find((p) => p.id === l.id).amount * l.qty,
            0,
          )
      )
        return json({}, 409);
      await db.put(key, {
        key,
        user,
        lines,
        session: s.id,
        status: "결제 대기",
      });
      return json({ url: s.url });
    } else return json({}, 400);
    return json({ ok: true });
}
