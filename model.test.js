import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import items from "./public/data/items.json" with { type: "json" };
import { seasonOf, select, recommend, path, info } from "./public/js/model.js";
const filter = (change) =>
  select(items, { query: "", category: "전체", ...change });
test("계절 경계 및 월별 추천", () => {
  assert.equal(
    Array.from({ length: 12 }, (_, i) => seasonOf(i + 1)).join(""),
    "겨울겨울봄봄봄여름여름여름가을가을가을겨울",
  );
  for (let month = 1; month <= 12; month++) assert.ok(filter({ month }).length);
});
test("장소, 상세 설명, 지역, 카테고리 조합", () => {
  assert.equal(filter({ query: "딸기 논산" }).length, 1);
  assert.equal(filter({ query: "셔틀" }).length, 1);
  assert.equal(
    filter({ month: 7, region: "경북", category: "먹거리" })[0].id,
    9,
  );
  assert.equal(filter({ query: "찾을수없음" }).length, 0);
});
test("저장 목록, 중복 제외 및 맞춤 추천", () => {
  const saved = new Set([2, 2]);
  assert.equal(filter({ only: true, saved }).length, 1);
  assert.ok(
    recommend(items, saved).every((i) => i.id !== 2 && i.cat === "먹거리"),
  );
});
test("고유 주소, 이미지 및 안전한 설명 렌더링", () => {
  assert.equal(new Set(items.map(path)).size, items.length);
  for (const i of items) {
    assert.ok(existsSync("public" + path(i) + "index.html"));
    assert.ok(existsSync("public/images/" + i.id + ".webp"));
    assert.ok(!info({ ...i, detail: "<script>" }).includes("<script>"));
  }
});

test("PC와 모바일의 공통 상단 메뉴는 독립된 카테고리 페이지로 연결된다", () => {
  const home = readFileSync("public/index.html", "utf8");
  for (const [slug, category] of Object.entries({
    travel: "여행",
    food: "먹거리",
    rest: "휴식",
    market: "",
    stories: "",
  })) {
    const url = "/" + slug + "/";
    const html = readFileSync("public" + url + "index.html", "utf8");
    assert.equal(home.split('href="' + url + '"').length - 1, 1);
    assert.equal(
      html.split('href="' + url + '" aria-current="page"').length - 1,
      1,
    );
    assert.ok(html.includes('data-category="' + category + '"'));
    assert.ok(html.includes('href="https://chulttara.com' + url + '"'));
    assert.ok(!html.includes('class="hero"'));
    assert.equal(html.includes('id="discover"'), Boolean(category));
    assert.equal(html.includes('id="shop"'), slug === "market");
    for (const id of ["stories","writer","storyReader"]) assert.equal(html.split('id="' + id + '"').length, 2);
  }
});

test("길따라 하위 메뉴에서 산책과 휴식 및 여행기를 연다", () => {
  const html = readFileSync("public/index.html", "utf8");
  const menu = html.match(/<nav class="navlinks"[^>]*>(.*?)<\/nav>/)[1];
  assert.ok(menu.includes('<summary>맛따라</summary><div><a href="/food/">사계절 추천</a><a href="/food/?view=restaurants">맛집</a></div>'));
  assert.match(menu, /<summary>길따라<\/summary><div><a href="\/rest\/">산책과 휴식<\/a><a href="\/stories\/">여행기<\/a><\/div>/);
  assert.equal(menu.replace(/<div>.*?<\/div>/g, "").replace(/<[^>]+>/g, ""), "철따라맛따라길따라장따라");
});
