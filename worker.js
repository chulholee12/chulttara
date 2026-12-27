import { DurableObject } from "cloudflare:workers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import items from "./public/data/items.json";
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS journal (id TEXT PRIMARY KEY, owner TEXT, region TEXT, title TEXT, content TEXT, photo BLOB)",
    );
  }
  covers() {
    return this.sql
      .exec("SELECT id FROM journal WHERE owner IS NULL")
      .toArray()
      .map((r) => r.id);
  }
  stories(user, admin, before) {
    return this.sql
      .exec(
        "SELECT id, region,title,content, photo IS NOT NULL AS photo, (owner=? OR ?) AS removable FROM journal WHERE owner IS NOT NULL AND id < ? ORDER BY id DESC LIMIT 12",
        user,
        Number(admin),
        before,
      )
      .toArray();
  }
  image(id) {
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
  async edit(id, value) {
    const edits = (await this.get("edits")) || {};
    edits[id] = value;
    await this.put("edits", edits);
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
export default {
  async fetch(req, env) {
    const url = new URL(req.url),
      route = url.pathname.slice(5);
    if (
      !url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/login/")
    )
      return env.ASSETS.fetch(req);
    const db = env.STORE.getByName("chulttara");
    if (route === "edits") return json((await db.get("edits")) || {});
    const who = await identity(req, env),
      user = who?.sub,
      admin = !!user && who.email === env.ADMIN_EMAIL;
    if (url.pathname.startsWith("/login/"))
      return user
        ? Response.redirect(url.origin + "/")
        : new Response("Cloudflare Access 로그인 설정을 확인하세요.", {
            status: 401,
          });
    const seasons = ["봄", "여름", "가을", "겨울"];
    if (route === "covers") return json(await db.covers());
    if (route === "stories" && req.method === "GET") {
      const before = url.searchParams.get("before") || "z";
      return json(await db.stories(user || null, admin, before));
    }
    if (route === "image") {
      const photo = await db.image(url.searchParams.get("id") || "");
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
    if (route === "cover" || route === "stories") {
      if (
        !user ||
        (route === "cover" && !admin) ||
        req.method !== "POST" ||
        req.headers.get("Origin") !== url.origin
      )
        return json({}, 403);
      if (!(
        Number(req.headers.get("Content-Length")) > 0 &&
        Number(req.headers.get("Content-Length")) <= 1050000
      ))
        return json({}, 413);
      const form = await req.formData().catch(() => null);
      if (!form) return json({}, 400);
      const field = (k) =>
        typeof form.get(k) === "string" ? form.get(k).trim() : "";
      const id = field("season");
      if (route === "cover" && !seasons.includes(id)) return json({}, 400);
      const file = form.get("photo");
      let photo = null;
      if (file) {
        if (!(file instanceof File) || file.size > 1000000)
          return json({}, 400);
        photo = await file.arrayBuffer();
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
      if (route === "cover") {
        if (photo) await db.saveEntry(id, null, null, null, null, photo);
        else if (field("reset") === "yes")
          await db.removeEntry(id, user, admin);
        else return json({}, 400);
      } else {
        const region = field("region"),
          title = field("title"),
          content = field("content");
        if (
          !region ||
          region.length > 40 ||
          !title ||
          title.length > 80 ||
          !content ||
          content.length > 3000
        )
          return json({}, 400);
        await db.saveEntry(
          Date.now() + "-" + crypto.randomUUID(),
          user,
          region,
          title,
          content,
          photo,
        );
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
        user: !!user,
        admin,
        enabled: !!(env.ACCESS_ISSUER && env.ACCESS_AUD),
        saved: user ? (await db.get("saved:" + user)) || [] : [],
        products: live ? products : [],
        live,
      });
    if (!user) return json({}, 401);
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
      req.headers.get("Origin") !== url.origin ||
      req.headers.get("Content-Type") !== "application/json"
    )
      return json({}, 403);
    const body = await req.json().catch(() => null);
    if (
      route === "remove-story" &&
      typeof body?.id === "string" &&
      /^\d{13}-[a-f0-9-]{36}$/.test(body.id)
    )
      return json({}, (await db.removeEntry(body.id, user, admin)) ? 200 : 403);
    const valid = (id) => items.some((i) => i.id === id);
    if (
      route === "saved" &&
      Array.isArray(body) &&
      body.length <= items.length &&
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
  },
};
