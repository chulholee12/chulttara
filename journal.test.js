import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

test("계절 사진과 여행기 저장 및 권한", async (t) => {
  const script = readFileSync("worker.js", "utf8")
    .replace(
      'import items from "./public/data/items.json";',
      () =>
        "const items = " + readFileSync("public/data/items.json", "utf8") + ";",
    )
    .replace("./public/js/story.js", new URL("./public/js/story.js", import.meta.url).href)
    .replace("./public/js/model.js", new URL("./public/js/model.js", import.meta.url).href)
    .replace("./auth.js", new URL("./auth.js", import.meta.url).href)
    .replace(/^import .* from "(jose|\.\/public\/data\/items.json)";$/gm, "")
    .replace(
      /async function identity[\s\S]*?const json =/,
      'async function identity(req){const sub=req.headers.get("test-user");return sub?{sub,email:sub}:null} const json =',
    );
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const sql = {
    exec(query, ...args) {
      if (query.startsWith("CREATE TABLE")) return db.exec(query);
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
          "class DurableObject { constructor(ctx){this.ctx=ctx} }",
        ),
      )
  );
  const kv = new Map();
  const store = new Store({
    storage: {
      get: (key) => kv.get(key),
      put: (key, value) => kv.set(key, value),
      sql,
      transactionSync: (fn) => fn(),
    },
  });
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
  await t.test("밀양갈비 원문은 로그인과 JS 없이 열리고 수정 및 삭제가 반영된다", async () => {
    const { featuredStory: { id, path } } = await import("./public/js/story.js");
    const url = "https://chulttara.com" + path;
    const read = () => mf.dispatchFetch(url, {});
    assert.equal((await read()).status, 404);
    store.saveEntry(id, "member", "부산", "밀양갈비", "초량 <script>", null);
    const html = await (await read()).text();
    assert.ok(html.includes('<link rel="canonical" href="' + url + '">'));
    assert.match(html, /<h1>밀양갈비<\/h1><p>초량 &lt;script&gt;<\/p>/);
    assert.equal((await mf.dispatchFetch(url.slice(0, -1), {})).status, 301);
    store.saveEntry(id, "member", "부산", "수정 제목", "수정 본문", null);
    assert.match(await (await read()).text(), /수정 본문/);
    store.removeEntry(id, "member", false);
    assert.equal((await read()).status, 404);
  });
  await t.test("일반 게시글 공유 링크는 로그인 없이 열리고 삭제 후 404를 반환한다", async () => {
    const { storyPath } = await import("./public/js/story.js");
    const id = "1798874508488-" + crypto.randomUUID();
    const url = "https://chulttara.com" + storyPath(id);
    store.saveEntry(id, "member", "제주", "산책", "바닷길", null);
    const html = await (await mf.dispatchFetch(url, {})).text();
    assert.ok(html.includes(`<meta property="og:url" content="${url}">`));
    assert.match(html, /<h1>산책<\/h1><p>바닷길<\/p>/);
    assert.match(html, /href="\/stories\/#stories"/);
    assert.match(html, /id="articleShare"/);
    store.removeEntry(id, "member", false);
    assert.equal((await mf.dispatchFetch(url, {})).status, 404);
  });
  const call = async (route, user, fields, status = 200) => {
    const headers = { origin: "http://localhost" };
    if (user) headers["test-user"] = user;
    let body;
    if (
      ["comments", "remove-comment", "moderate-story", "saved", "edit", "remove-story", "place-actions", "display"].includes(
        route,
      )
    ) {
      body = JSON.stringify(fields);
      headers["content-type"] = "application/json";
    } else if (fields) {
      body = new FormData();
      for (const [k, v] of Object.entries(fields))
        for (const item of [].concat(v)) body.append(k, item);
    }
    const res = await mf.dispatchFetch("http://localhost/api/" + route, {
      headers,
      method: body ? "POST" : "GET",
      body,
    });
    assert.equal(res.status, status, route);
    return res;
  };
  await t.test("관리자만 화면 설정을 저장하고 방문자가 조회한다", async () => {
    const settings = {
      travel: "여행지",
      food: "음식",
      rest: "휴식",
      market: "산지",
      stories: "기록",
      showSeasons: true,
      showStories: false,
      showMarket: true,
    };
    await call("display", null, settings, 401);
    await call("display", "member", settings, 403);
    await call("display", "admin", { ...settings, food: "  " }, 400);
    await call("display", "admin", { ...settings, showMarket: 1 }, 400);
    await call("display", "admin", settings);
    assert.deepEqual((await (await call("session")).json()).display, settings);
  });
  const photo = new Blob([readFileSync("public/images/share.jpg")], {
    type: "image/jpeg",
  });
  await t.test(
    "관리자 등록, 공개 목록, 계절 필터, 사진, 상세 안내와 저장",
    async () => {
      const { select, info, path } = await import("./public/js/model.js");
      const data = {
        region: "제주",
        cat: "여행",
        place: "제주도",
        detail: "봄과 가을 <산책>",
        month: ["4", "9"],
        photo,
      };
      for (const user of [null, "member"])
        await call("places", user, data, 403);
      for (const bad of [
        { cat: "기타" },
        { month: "13" },
        { place: " " },
        { detail: "" },
        { photo: new Blob(["bad"]) },
      ])
        await call("places", "admin", { ...data, ...bad }, 400);
      assert.deepEqual(await (await call("places")).json(), []);
      const { id } = await (await call("places", "admin", data, 201)).json();
      const list = await (await call("places")).json();
      assert.equal(list[0].id, id);
      assert.equal(path(list[0]), "/guide/?id=" + id);
      assert.match(info(list[0]), /&lt;산책&gt;/);
      for (const season of ["봄", "가을", "겨울"])
        assert.equal(
          select(list, { category: "여행", query: "제주도", season }).length,
          season === "겨울" ? 0 : 1,
        );
      assert.deepEqual(
        await (await call("place-photo?id=" + id)).arrayBuffer(),
        await photo.arrayBuffer(),
      );
      await call("saved", "member", [id]);
      assert.deepEqual(kv.get("saved:member"), [id]);
      await call("edit", "admin", { id, detail: "제주 수정" });
      assert.equal(
        (await (await call("edits")).json())[id].detail,
        "제주 수정",
      );
      const content = await (await call("v1/content")).json();
      const place = content.items.find((item) => item.id === id);
      assert.equal(place.detail, "제주 수정");
      assert.equal(place.detailUrl, "http://localhost/guide/?id=" + id);
      assert.equal(place.imageUrl, "http://localhost/api/place-photo?id=" + id);
      assert.ok(content.items.some((item) => item.id === 1));
      assert.match(content.banner.imageUrl, /^http:\/\/localhost\//);
      assert.deepEqual(await (await call("v1/content", "member")).json(), content);
      await call("v1/content", "admin", {}, 405);
      for (const cat of ["휴식", "먹거리", "산지"])
        await call(
          "places",
          "admin",
          { cat, region: "제주", place: "제주", detail: "연중" },
          201,
        );
      const rows = await (await call("places")).json();
      assert.equal(rows.length, 4);
      assert.equal(rows[0].months.length, 12);
    },
  );
  await t.test(
    "관리자만 항목별 버튼과 HTTPS 링크를 설정하고 설명 수정과 함께 유지한다",
    async () => {
      const { info, pageActions } = await import("./public/js/model.js");
      const actions = {
        map: true,
        food: true,
        tourism: true,
        detail: true,
        share: true,
        tourismUrl: "https://korean.visitkorea.or.kr/",
        mapUrl: "https://map.naver.com/test",
      };
      const input = {
        place: "제주",
        cat: "여행",
        region: "제주",
        detail: "해변",
        actions: JSON.stringify(actions),
      };
      await call("places", "admin", { ...input, actions: "{}" }, 400);
      const { id } = await (await call("places", "admin", input, 201)).json();
      const item = (await (await call("places")).json()).find(
        (i) => i.id === id,
      );
      assert.match(
        info(item),
        /map.naver.com\/test.*한국관광공사 안내.*주변 맛집/,
      );
      assert.match(pageActions(item), /상세 페이지.*공유하기/);
      for (const [user, status] of [
        [null, 401],
        ["member", 403],
      ])
        await call("place-actions", user, { id, actions }, status);
      for (const bad of [
        { tourismUrl: "https://visitkorea.or.kr.example.org/" },
        { tourismUrl: "" },
        { mapUrl: "javascript:alert(1)" },
        { share: "true" },
      ])
        await call(
          "place-actions",
          "admin",
          { id, actions: { ...actions, ...bad } },
          400,
        );
      const hidden = {
        map: false,
        food: false,
        tourism: false,
        detail: false,
        share: false,
      };
      for (const target of [1, id]) {
        await call("place-actions", "admin", { id: target, actions: hidden });
        await call("edit", "admin", { id: target, detail: "수정" });
        const edits = (await (await call("edits")).json())[target];
        assert.equal(edits.detail, "수정");
        assert.doesNotMatch(
          info({ ...item, ...edits }),
          /지도 및 길찾기|한국관광공사 안내|주변 맛집/,
        );
        assert.equal(pageActions({ ...item, ...edits }), "");
      }
    },
  );
  await t.test(
    "관리자 항목 수정은 기존 주소, 사진, 저장 목록, 버튼 설정을 유지한다",
    async () => {
      const { path, select, photoUrl } = await import("./public/js/model.js");
      const original = JSON.parse(
        readFileSync("public/data/items.json", "utf8"),
      )[0];
      const base = {
        place: "제주도",
        region: "제주",
        cat: "여행",
        detail: "여행 소개",
      };
      const added = await (
        await call("places", "admin", { ...base, photo }, 201)
      ).json();
      const listing = async () => (await call("places")).json();
      const entries = await listing();
      const custom = entries.find((i) => i.id === added.id);
      await call("places", "admin", { ...base, id: "" }, 400);
      await call("places", "admin", { ...base, id: 9999999 }, 404);
      await call("saved", "member", [original.id, custom.id]);
      for (const item of [original, custom]) {
        const id = item.id;
        const edit = {
          ...base,
          id,
          cat: "휴식",
          title: "산책",
          desc: "요약",
          month: ["4"],
          course: "숲길",
          tip: "참고",
        };
        for (const actor of [null, "member"])
          await call("places", actor, edit, 403);
        const settings = {
          map: true,
          food: false,
          tourism: false,
          share: false,
          detail: true,
        };
        await call("place-actions", "admin", { id, actions: settings });
        await call("places", "admin", item.custom ? edit : { ...edit, photo });
        await call("places", "admin", { ...edit, title: "새 제목" });
        const updated = {
          ...item,
          ...(await (await call("edits")).json())[id],
        };
        assert.equal(updated.title, "새 제목");
        assert.equal(updated.desc, "요약");
        assert.equal(updated.actions.share, false);
        assert.equal(path(updated), path(item));
        assert.equal(photoUrl(updated), "/api/place-photo?id=" + id);
        assert.deepEqual(
          await (await call("place-photo?id=" + id)).arrayBuffer(),
          await photo.arrayBuffer(),
        );
        for (const season of ["봄", "겨울"])
          assert.equal(
            select([updated], { query: "제주", category: "휴식", season })
              .length,
            season === "봄" ? 1 : 0,
          );
      }
      const after = await listing();
      assert.equal(after.length, entries.length);
      assert.equal(after.find((i) => i.id === custom.id).cat, "휴식");
      assert.deepEqual(kv.get("saved:member"), [original.id, custom.id]);
    },
  );
  await t.test("HTTP 홈 요청은 검색 매개변수를 유지하고 HTTPS로 이동한다", async () => {
    for (const method of ["GET", "HEAD"]) {
      for (const path of ["/", "/?q=1"]) {
        for (const agent of ["Mozilla/5.0", "facebookexternalhit/1.1;kakaotalk-scrap/1.0"]) {
          const request = new Request("http://chulttara.com" + path, {
            method,
            headers: { "User-Agent": agent },
          });
          const response = await worker.fetch(request, env);
          assert.equal(response.status, 301);
          assert.equal(response.headers.get("location"), "https://chulttara.com" + path);
        }
      }
    }
    const html = readFileSync("public/index.html", "utf8");
    assert.ok(html.includes('property="og:url" content="https://chulttara.com/"'));
  });
  await t.test("기존 공유 주소와 새 JPG 주소에서 현재 배너를 제공한다", async () => {
    const { currentMonth, seasonOf, bannerDefaults } = await import("./public/js/model.js");
    const season = seasonOf(currentMonth());
    await call("cover", "admin", { season, photo });
    const version = await store.bannerVersion(season);
    for (const path of ["/images/hero.webp", "/images/share.jpg", "/preview/home-9d74e83c3748.jpg", "/preview/banner-1-original.jpg", `/preview/kakao-${bannerDefaults[season]}-${version}.jpg`, `/preview/photo-${bannerDefaults[season]}-${version}.jpg`]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await worker.fetch(new Request("https://chulttara.com" + path, { method }), env);
        assert.equal(response.headers.get("content-type"), "image/jpeg");
        assert.deepEqual(await response.arrayBuffer(), method === "GET" ? await photo.arrayBuffer() : new ArrayBuffer(0));
      }
    }
    await call("cover", "admin", { season, reset: "yes" });
  });
  const season = "봄";
  await call("cover", "member", { season, photo }, 403);
  await call("cover", "admin", { season, photo });
  assert.deepEqual(await (await call("covers")).json(), [season]);
  assert.equal(
    (await (await call("image?id=봄")).arrayBuffer()).byteLength,
    photo.size,
  );
  const version = await store.bannerVersion(season);
  assert.ok(version);
  await call("cover", "admin", { season, photo });
  assert.notEqual(await store.bannerVersion(season), version);
  const [savedBanner] = await (await call("banners")).json();
  assert.equal(savedBanner.version, await store.bannerVersion(season));
  await call("cover", "admin", { season, reset: "yes" });
  assert.deepEqual(await (await call("covers")).json(), []);
  await t.test(
    "관리자 배너 저장, 문구만 변경, 사진 복원, 입력 검증",
    async () => {
      const edit = {
        season,
        edit: "banner",
        headline: "봄날",
        placeholder: "검색",
        caption: "봄꽃",
        description: "봄 여행",
        eyebrow: "SPRING",
      };
      await call("cover", null, edit, 403);
      await call("cover", "member", edit, 403);
      await call("cover", "admin", { ...edit, headline: " " }, 400);
      await call(
        "cover",
        "admin",
        { ...edit, description: "가".repeat(161) },
        400,
      );
      const [published] = await (await call("cover", "admin", { ...edit, photo })).json();
      assert.ok(published.version);
      await call("cover", "admin", { ...edit, headline: "새로운\n봄" });
      const [row] = await (await call("banners")).json();
      assert.equal(row.copy.headline, "새로운\n봄");
      assert.equal(row.photo, true);
      assert.equal(row.version, published.version);
      const second = new Blob([new Uint8Array([255, 216, 255, 255, 217])]);
      const batch = { ...edit, version: row.version, photo: ["0", second, photo] };
      await call("cover", "member", batch, 403);
      await call("cover", "admin", { ...batch, photo: Array(6).fill(second) }, 400);
      const [slides] = await (await call("cover", "admin", batch)).json();
      assert.equal(slides.count, 3);
      assert.notEqual(slides.version, row.version);
      await call("cover", "admin", batch, 409);
      await call("cover", "admin", { ...edit, headline: "문구 변경" });
      assert.equal((await (await call("image?id=봄&position=1")).arrayBuffer()).byteLength, second.size);
      const [sorted] = await (await call("cover", "admin", {
        ...edit, version: slides.version, photo: ["1", "0"],
      })).json();
      assert.equal(sorted.count, 2);
      assert.equal((await (await call("image?id=봄")).arrayBuffer()).byteLength, second.size);
      await call("image?id=봄&position=2", null, null, 404);
      await call("cover", "admin", { ...edit, clearPhoto: "yes" });
      await call("image?id=봄&position=1", null, null, 404);
      await call("image?id=봄", null, null, 404);
      assert.equal((await (await call("banners")).json())[0].version, null);
      assert.equal(
        (await (await call("banners")).json())[0].copy.caption,
        "봄꽃",
      );
    },
  );
  await t.test("카테고리별 주소와 지도 링크", async () => {
    const { storyBody } = await import("./public/js/story.js");
    for (const board of ["travel", "food", "rest", "market"]) {
      const draft = { layout: "inline", board, region: "강릉", title: "산책", content: "바다", address: "강릉 <해변>" };
      await call("stories", "member", { ...draft, mapUrl: "javascript:alert(1)" }, 400);
      await call("stories", "member", draft);
      const [row] = await (await call("stories?board=" + board, "member")).json();
      assert.equal(row.board, board);
      assert.match(storyBody(row), /강릉 &lt;해변&gt;/);
      assert.ok(storyBody(row).includes(encodeURIComponent(draft.address)));
      assert.match(storyBody(row), /<iframe .*www\.google\.com\/maps/);
      assert.doesNotMatch(storyBody(row), /<details/);
      const mapUrl = "https://naver.me/example";
      const edit = { ...draft, id: row.id, address: "", mapUrl };
      const updated = await (await call("stories", "member", edit)).json();
      assert.equal(updated.address, "");
      assert.ok(storyBody(updated).includes(mapUrl));
      await call("stories", "member", { ...edit, mapUrl: "" });
      const [cleared] = await (await call("stories?board=" + board, "member")).json();
      assert.doesNotMatch(storyBody(cleared), /story-location/);
      await call("remove-story", "member", { id: row.id });
    }
  });
  const post = { region: "강릉", title: "바다", content: "산책", photo };
  await call("stories", null, post, 403);
  await call("stories", "member", post);
  const [row] = await (await call("stories")).json();
  assert.equal(row.title, post.title);
  async function checkLegacyBoard() {
    const rest = await (await call("stories?board=rest")).json();
    const travel = await (await call("stories?board=travel")).json();
    assert.ok(rest.some(item => item.id === row.id && item.board === "rest"));
    assert.ok(!travel.some(item => item.id === row.id));
  }
  assert.equal(row.board, "rest");
  await checkLegacyBoard();
  assert.ok(!row.removable && !row.owner && row.photo);
  await t.test("댓글 권한과 관리자 숨김·복구·삭제", async () => {
    const id = row.id;
    const draft = { id, message: "  잘 읽었습니다.  " };
    const read = () => call("comments?id=" + id).then(r => r.json());
    await call("comments", null, draft, 401);
    await call("comments", "other", { id, message: " " }, 400);
    await call("comments", "other", { id, message: "x".repeat(501) }, 400);
    await call("comments", "other", { ...draft, id: "겨울" }, 404);
    await call("comments", "other", draft, 201);
    const [comment] = (await read()).rows;
    assert.equal(comment.message, draft.message.trim());
    assert.ok(!comment.owner && !comment.removable);
    await call("remove-comment", "member", { id: comment.id }, 403);
    await call("remove-comment", "other", { id: comment.id });
    await call("comments", "other", draft, 201);
    await call("remove-comment", "admin", { id: (await read()).rows[0].id });
    assert.equal((await read()).rows.length, 0);
    await call("comments", "member", draft, 201);
    await call("moderate-story", "member", { id, hidden: true }, 403);
    await call("moderate-story", "admin", { id, hidden: true });
    assert.equal(store.article(id), null);
    await call("image?id=" + id, null, null, 404);
    await call("image?id=" + id, "admin");
    await call("comments?id=" + id, "other", null, 404);
    await call("comments", "member", draft, 404);
    assert.ok(!(await (await call("stories?view=manage", "other")).json()).some(x => x.id === id));
    assert.ok((await (await call("stories?view=manage", "admin")).json()).some(x => x.id === id && x.hidden));
    await call("moderate-story", "admin", { id, hidden: false });
    assert.ok(store.article(id));
    assert.equal((await read()).rows.length, 1);
    const another = Date.now() + "-" + crypto.randomUUID();
    store.saveEntry(another, "member", "부산", "테스트", "글", null);
    await call("comments", "member", { ...draft, id: another }, 201);
    await call("remove-story", "admin", { id: another });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM comments WHERE story=?").get(another).n, 0);
  });
  const editStory = {
    id: row.id,
    layout: "inline",
    region: "속초",
    title: "수정",
    content: "\uFFFC해변",
    photo: "cover",
  };
  for (const user of [null, "other", "admin"]) {
    await call("stories", user, editStory, 403);
    assert.ok(!(await (await call("stories", user)).json())[0].editable);
  }
  await call("stories", "member", editStory);
  await checkLegacyBoard();
  const [updated] = await (await call("stories", "member")).json();
  assert.ok(updated.editable);
  assert.equal(updated.id, row.id);
  assert.equal(updated.title, editStory.title);
  assert.equal(updated.region, editStory.region);
  assert.equal(updated.content, editStory.content);
  await call("image?id=" + row.id + "&position=0");
  await call("remove-story", "other", { id: row.id }, 403);
  await call("remove-story", "member", { id: row.id });
  await call("image?id=" + row.id, null, null, 404);

  await t.test("본문 사진 순서, 제한, 마이페이지와 삭제", async () => {
    const { storyBody, storyCard } = await import("./public/js/story.js");
    const second = new Blob([new Uint8Array([255, 216, 255, 255, 217])]);
    const multi = {
      ...post,
      layout: "inline",
      content: "첫째\uFFFC중간\uFFFC끝",
      photo: [photo, second],
      width: ["35", "80"],
    };
    await call("stories", "member", { ...multi, photo: [photo] }, 400);
    await call(
      "stories",
      "member",
      {
        ...multi,
        photo: Array(6).fill(photo),
        content: "글" + "\uFFFC".repeat(6),
      },
      400,
    );
    for (const width of [["35"], ["35", "105"], ["35", "32"], ["0", "80"]])
      await call("stories", "member", { ...multi, width }, 400);
    for (const position of [["2"], ["-1", "5"], ["66", "0"], ["1.5", "4"]])
      await call("stories", "member", { ...multi, position }, 400);
    await call(
      "stories",
      "member",
      { ...multi, summary: "가".repeat(101) },
      400,
    );
    await call("stories", "member", { ...multi, coverIndex: "2" }, 400);
    await call("stories", "member", {
      ...multi,
      position: ["23", "0"],
      summary: "바다 <산책>",
      coverIndex: "1",
    });
    const [entry] = await (await call("stories")).json();
    assert.equal(entry.images, 2);
    assert.match(storyCard(entry), /position=1.*바다 &lt;산책&gt;/);
    assert.doesNotMatch(storyCard(entry), /첫째|중간|position=0/);
    assert.deepEqual(entry.widths, [35, 80]);
    assert.deepEqual(entry.positions, [23, 0]);
    assert.match(storyBody(entry), /width-35 tens-2 units-3/);
    assert.match(storyBody(entry), /width-35.*width-80/);
    const [own] = await (await call("my-stories", "member")).json();
    assert.equal(storyBody(entry), storyBody(own));
    assert.match(storyBody(entry), /첫째.*position=0.*중간.*position=1.*끝/);
    const route = "image?id=" + entry.id + "&position=";
    for (const [i, file] of multi.photo.entries())
      assert.equal(
        (await (await call(route + i)).arrayBuffer()).byteLength,
        file.size,
      );
    const edit = {
      ...multi,
      id: entry.id,
      content: "수정\uFFFC끝",
      photo: "1",
      width: "55",
      position: "45",
    };
    await call("stories", "member", { ...edit, photo: "4" }, 400);
    const result = await (await call("stories", "member", edit)).json();
    assert.deepEqual(result.widths, [55]);
    assert.equal(result.coverIndex, 0);
    assert.equal(result.summary, "");
    assert.deepEqual(result.positions, [45]);
    assert.deepEqual(
      (await (await call("my-stories", "member")).json())[0].positions,
      [45],
    );
    assert.deepEqual(
      (await (await call("my-stories", "member")).json())[0].widths,
      [55],
    );
    assert.deepEqual(
      await (await call(route + 0)).arrayBuffer(),
      await second.arrayBuffer(),
    );
    await call(route + 1, null, null, 404);
    await call("remove-story", "other", { id: entry.id }, 403);
    await call("remove-story", "member", { id: entry.id });
    await call(route + 1, null, null, 404);
  });
  await t.test(
    "메인은 최신 여행기 4개만 표시하고 사진 없는 긴 글도 요약한다",
    async () => {
      const { storyCard, storyBody } = await import("./public/js/story.js");
      for (let i = 0; i < 5; i++)
        await call("stories", "member", {
          layout: "inline",
          title: "산책 " + i,
          region: "서울",
          content: "가".repeat(2999) + "끝",
        });
      const home = await (await call("stories?view=home")).json();
      const all = await (await call("stories")).json();
      assert.equal(all.length, 5);
      assert.deepEqual(home, all.slice(0, 4));
      assert.match(storyCard(home[0]), /story-placeholder.*가{100}…/);
      assert.doesNotMatch(storyCard(home[0]), /끝/);
      assert.match(storyBody(home[0]), /가{2999}끝/);
    },
  );
  await t.test("사이트 계정 가입, 권한 분리, 로그아웃", async () => {
    env.ADMIN_EMAIL = "admin@example.com";
    env.ADMIN_PASSWORD = "test-admin";
    const email = "member@example.com",
      password = "test user password";
    let cookie = "";
    async function request(path, body, status) {
      const res = await mf.dispatchFetch("http://localhost" + path, {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers: {
          origin: "http://localhost",
          "content-type": "application/json",
          cookie,
        },
      });
      assert.equal(res.status, status, path);
      return res;
    }
    const sent = [];
    t.mock.method(globalThis, "fetch", async (url, opts) => {
      assert.equal(url, "https://api.resend.com/emails");
      sent.push(JSON.parse(opts.body));
      if (sent.at(-1).to[0] === "fail@example.com")
        return new Response(null, { status: 503 });
      return Response.json({ id: "test" });
    });
    const signup = {
      email,
      password,
      confirm: password,
      nickname: "철따라여행",
      terms: true,
      privacy: true,
      admin: true,
    };
    for (const change of [
      { terms: false },
      { privacy: false },
      { confirm: "wrong" },
      { nickname: " " },
      { nickname: "<test>" },
    ]) {
      await request("/api/signup", { ...signup, ...change }, 400);
    }
    assert.equal(store.member(email), undefined);
    await request("/api/signup", { ...signup, email: env.ADMIN_EMAIL }, 409);
    await request("/api/signup", signup, 201);
    await request(
      "/api/signup",
      { ...signup, email: email.toUpperCase() },
      409,
    );
    assert.equal(store.member(email).nickname, signup.nickname);
    assert.equal(
      db.prepare("SELECT policy_version FROM member_profiles").get()
        .policy_version,
      "v1",
    );
    await request("/api/forgot", { email }, 503);
    assert.equal(sent.length, 0);
    env.RESEND_API_KEY = "test";
    env.MAIL_FROM = "test@example.org";
    await request("/api/forgot", { email: "missing@example.com" }, 200);
    assert.equal(sent.length, 0);
    await request("/api/signup", { ...signup, email: "fail@example.com" }, 201);
    await request("/api/forgot", { email: "fail@example.com" }, 503);
    await request("/api/forgot", { email }, 200);
    const expired = sent.at(-1).text.match(/#reset=([a-f0-9]+)/)[1];
    db.exec("UPDATE account_links SET expires=0");
    await request("/api/reset", { token: expired, password }, 400);
    await request("/api/signin", { email, password: env.ADMIN_PASSWORD }, 401);
    const login = await request("/api/signin", { email, password }, 200);
    cookie = login.headers.get("set-cookie").split(";")[0];
    const origin = "https://app.chulttara.com";
    const mobile = (route, method, body, extra = {}) =>
      mf.dispatchFetch("https://chulttara.com/api/" + route, {
        method, headers: { origin, cookie, "content-type": "application/json", ...extra },
        body: body && JSON.stringify(body),
      });
    const pre = await mobile("saved", "OPTIONS", null, {"Access-Control-Request-Method":"POST"});
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal(pre.headers.get("Access-Control-Allow-Credentials"), "true");
    assert.equal((await mobile("display", "POST", {})).status, 403);
    assert.equal((await mobile("saved", "POST", [1], {origin:"https://other.chulttara.com"})).status, 403);
    assert.equal((await mobile("session","GET")).headers.get("Access-Control-Allow-Origin"), origin);
    assert.equal((await mobile("saved","POST",{id:1,selected:true})).status,200);
    await request("/api/saved", {id:2,selected:true}, 200);
    assert.deepEqual((await (await mobile("session","GET")).json()).saved,[1,2]);
    const form = new FormData();
    form.set("title","앱에서 쓴 글");
    form.set("region","서울");
    form.set("content","웹과 공유");
    form.set("layout","inline");
    const post = await mf.dispatchFetch("https://chulttara.com/api/stories",{
      method:"POST",headers:{origin,cookie},body:form
    });
    assert.equal(post.status,200);
    const [story] = await (await request("/api/my-stories",null,200)).json();
    assert.equal(story.title,"앱에서 쓴 글");
    assert.equal((await mobile("comments", "POST", {id: story.id, message: "앱 댓글"})).status, 201);
    const response = await mobile("comments?id=" + story.id, "GET");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    const [comment] = (await response.json()).rows;
    assert.equal(comment.message, "앱 댓글");
    assert.equal((await mobile("remove-comment", "POST", {id: comment.id})).status, 200);
    assert.equal((await mobile("moderate-story", "POST", {id: story.id, hidden: true})).status, 403);
    await request("/api/remove-story",{id:story.id},200);
    assert.deepEqual(await (await mobile("my-stories","GET")).json(),[]);
    assert.equal(
      (await request("/login/", null, 302)).headers.get("location"),
      "http://localhost/",
    );
    assert.equal(
      (await request("/admin/", null, 302)).headers.get("location"),
      "http://localhost/member/",
    );
    await request("/api/cover", {}, 403);
    await request("/api/forgot", { email }, 200);
    const reset = sent.at(-1).text.match(/#reset=([a-f0-9]+)/)[1];
    const replacement = "replacement password";
    await request("/api/reset", { token: reset, password: replacement }, 200);
    await request("/api/my-stories", null, 401);
    await request("/api/reset", { token: reset, password }, 400);
    await request("/api/signin", { email, password }, 401);
    const fresh = await request(
      "/api/signin",
      { email, password: replacement },
      200,
    );
    cookie = fresh.headers.get("set-cookie").split(";")[0];
    await request("/api/logout", {}, 200);
    await request("/api/my-stories", null, 401);
    const credentials = { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD };
    assert.equal((await mobile("signin", "POST", { ...credentials, password })).status, 401);
    const appLogin = await mobile("signin", "POST", credentials);
    assert.equal(appLogin.status, 200);
    cookie = appLogin.headers.get("set-cookie").split(";")[0];
    assert.equal((await (await mobile("session", "GET")).json()).admin, true);
    env.ASSETS = { fetch: (req) => new Response(new URL(req.url).pathname) };
    assert.equal(await (await request("/admin/", null, 200)).text(), "/admin/");
    assert.equal((await mobile("display", "POST", {})).status, 403);
    assert.equal((await mobile("logout", "POST", {})).status, 200);
    await request("/admin/", null, 302);
    const adminLogin = await request(
      "/api/signin",
      { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD },
      200,
    );
    cookie = adminLogin.headers.get("set-cookie").split(";")[0];
    assert.equal(
      (await request("/login/", null, 302)).headers.get("location"),
      "http://localhost/",
    );
    assert.equal(
      (await request("/member/", null, 302)).headers.get("location"),
      "http://localhost/admin/",
    );
    env.ASSETS = { fetch: (req) => new Response(new URL(req.url).pathname) };
    assert.equal(await (await request("/admin/", null, 200)).text(), "/admin/");
    env.ADMIN_PASSWORD = "rotated test password";
    await request("/api/my-stories", null, 401);
  });
});

test("관리자는 로그인 후 관리 화면으로 이동", async (t) => {
  const { signIn } = await import("./public/js/common.js");
  const destinations = [];
  const oldLocation = globalThis.location;
  globalThis.location = { replace: (url) => destinations.push(url) };
  t.after(() => {
    if (oldLocation === undefined) delete globalThis.location;
    else globalThis.location = oldLocation;
  });
  let admin = false;
  t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(url === "/api/session" ? { user: true, admin } : {}),
  );
  await signIn("member@example.com", "test password");
  admin = true;
  await signIn("admin@example.com", "test password");
  assert.deepEqual(destinations, ["/", "/admin/"]);
});

test("연속된 여행 사진은 한 줄로 묶고 줄바꿈과 사진별 너비를 유지한다", async () => {
  const { storyBody } = await import("./public/js/story.js");
  const html = storyBody({
    id: "trip",
    images: 3,
    content: "앞\uFFFC\uFFFC\n\uFFFC뒤",
    widths: [40, 60, 75],
  });
  assert.equal(html.match(/class="photo-strip"/g).length, 2);
  assert.match(
    html,
    /앞.*width-40.*position=0.*width-60.*position=1.*<p>\n<\/p>.*width-75.*position=2.*뒤/,
  );
});
