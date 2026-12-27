import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

test("계절 사진과 여행기 저장 및 권한", async (t) => {
  const script = readFileSync("worker.js", "utf8")
    .replace(/^import .* from "(jose|\.\/public\/data\/items.json)";$/gm, "")
    .replace(
      /async function identity[\s\S]*?const json =/,
      'async function identity(req){const sub=req.headers.get("test-user");return sub?{sub,email:sub}:null} const json =',
    );
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const sql = {
    exec(query, ...args) {
      const statement = db.prepare(query);
      const rows = statement.all(...args);
      return {
        toArray: () => rows,
        rowsWritten: db.prepare("SELECT changes() AS n").get().n,
      };
    },
  };
  const { Store, default: worker } = await import(
    "data:text/javascript," +
      encodeURIComponent(
        script.replace(
          'import { DurableObject } from "cloudflare:workers";',
          "class DurableObject {}",
        ),
      )
  );
  const store = new Store({ storage: { sql } });
  const env = { ADMIN_EMAIL: "admin", STORE: { getByName: () => store } };
  const mf = {
    async dispatchFetch(url, opts) {
      const req = new Request(url, opts);
      if (opts.body)
        req.headers.set(
          "content-length",
          String((await req.clone().arrayBuffer()).byteLength),
        );
      return worker.fetch(req, env);
    },
  };
  const call = async (route, user, fields, status = 200) => {
    const headers = { origin: "http://localhost" };
    if (user) headers["test-user"] = user;
    let body;
    if (route === "remove-story") {
      body = JSON.stringify(fields);
      headers["content-type"] = "application/json";
    } else if (fields) {
      body = new FormData();
      for (const [k, v] of Object.entries(fields)) body.set(k, v);
    }
    const res = await mf.dispatchFetch("http://localhost/api/" + route, {
      headers,
      method: body ? "POST" : "GET",
      body,
    });
    assert.equal(res.status, status, route);
    return res;
  };
  const photo = new Blob([readFileSync("public/images/share.jpg")], {
    type: "image/jpeg",
  });
  const season = "봄";
  await call("cover", "member", { season, photo }, 403);
  await call("cover", "admin", { season, photo });
  assert.deepEqual(await (await call("covers")).json(), [season]);
  assert.equal(
    (await (await call("image?id=봄")).arrayBuffer()).byteLength,
    photo.size,
  );
  await call("cover", "admin", { season, reset: "yes" });
  assert.deepEqual(await (await call("covers")).json(), []);
  const post = { region: "강릉", title: "바다", content: "산책", photo };
  await call("stories", null, post, 403);
  await call("stories", "member", post);
  const [row] = await (await call("stories")).json();
  assert.equal(row.title, post.title);
  assert.ok(!row.removable && !row.owner && row.photo);
  await call("remove-story", "other", { id: row.id }, 403);
  await call("remove-story", "member", { id: row.id });
  await call("image?id=" + row.id, null, null, 404);
});
