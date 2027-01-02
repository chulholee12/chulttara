export const seasonOf = (m) =>
  ["겨울", "봄", "여름", "가을"][Math.floor((m % 12) / 3)];
export const bannerDefaults = { 봄: 5, 여름: 8, 가을: 11, 겨울: 1 };
export const currentMonth = () =>
  Number(new Intl.DateTimeFormat("en-US", {
    month: "numeric",
    timeZone: "Asia/Seoul",
  }).format(new Date()));
export const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function select(
  items,
  { month, season, category, region, query, only, saved },
) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return items.filter(
    (i) =>
      (only
        ? saved.has(i.id)
        : month
          ? i.months.includes(month)
          : !season ||
            (i.custom || i.modified
              ? i.months.some((m) => seasonOf(m) === season)
              : season === i.season)) &&
      (!region || i.region.startsWith(region)) &&
      (category === "전체" || category === i.cat) &&
      words.every((w) =>
        [
          i.title,
          i.cat,
          i.modified ? i.months.map(seasonOf).join(" ") : i.season,
          i.region,
          i.place,
          i.address,
          i.course,
          i.detail,
          i.desc,
          i.tip,
        ]
          .join(" ")
          .toLowerCase()
          .includes(w),
      ),
  );
}
export function recommend(items, saved) {
  const prefs = items.filter((i) => saved.has(i.id));
  const score = (i) =>
    prefs.reduce(
      (n, p) =>
        n +
        (i.cat === p.cat ? 2 : 0) +
        (i.region.split(" ")[0] === p.region.split(" ")[0] ? 1 : 0),
      0,
    );
  return items
    .filter((i) => !saved.has(i.id) && score(i))
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}
export const photoUrl = (i) =>
  i.photo
    ? "/api/place-photo?id=" + i.id
    : i.custom
      ? "/images/share.jpg"
      : "/images/" + i.id + ".webp";
export const path = (i) =>
  i.custom ? "/guide/?id=" + i.id : "/guide/" + i.id + "/";
export function actionsFor(i) {
  return (
    i.actions ?? {
      map: true,
      tourism: !!i.source,
      food: true,
      detail: true,
      share: true,
      tourismUrl: i.source || "",
      mapUrl: "",
      foodUrl: "",
    }
  );
}
export const mapLink = (i) =>
  actionsFor(i).mapUrl ||
  "https://map.naver.com/p/search/" +
    encodeURIComponent(
      i.address && (i.custom || i.modified) ? i.address : i.place,
    );

export function placeLinks(i) {
  const a = actionsFor(i);
  const links = [];
  const external = (url, label, style = "outline") =>
    links.push(
      `<a class="${style}" href="${esc(url)}" target="_blank" rel="noopener">${label}</a>`,
    );
  if (a.map) external(mapLink(i), "지도 및 길찾기 ↗", "primary");
  if (a.tourism && a.tourismUrl) external(a.tourismUrl, "한국관광공사 안내 ↗");
  if (a.food)
    external(
      a.foodUrl ||
        "https://map.naver.com/p/search/" +
          encodeURIComponent(i.place + " 맛집"),
      "주변 맛집",
    );
  return links.length
    ? '<div class="filters">' + links.join("") + "</div>"
    : "";
}
export function pageActions(i) {
  const a = actionsFor(i);
  if (!a.detail && !a.share) return "";
  return `<div class="row">${a.detail ? `<a class="outline" href="${path(i)}">상세 페이지</a>` : ""}${a.share ? `<button type="button" data-share="${i.id}" class="outline">공유하기</button>` : ""}</div>`;
}
export function info(i, includeLinks = true) {
  const links = includeLinks ? placeLinks(i) : "";
  const months =
    i.months.length === 12 ? "연중" : "추천 " + i.months.join("·") + "월";
  const content = `<div class="meta">${esc(i.region)} · ${esc(i.cat)} · ${months}</div><h2>${esc(i.place)}</h2><p class="place-copy">${esc(i.detail)}</p>${i.course ? "<h3>추천 코스</h3><p>" + esc(i.course) + "</p>" : ""}${i.address ? "<p>" + esc(i.address) + "</p>" : ""}${i.tip ? "<h3>방문 전 참고</h3><p>" + esc(i.tip) + "</p>" : ""}${links}`;
  if (i.custom) return content;

  return (
    content +
    `<p class="notice">${i.modified ? "" : "장소 자료 확인 2026.12.27 · "}${i.photo ? "" : "사진은 AI 생성 예시입니다. "}이용 시간, 요금, 교통과 주차는 출발 전 안내 페이지에서 확인하세요.</p>${i.cat === "먹거리" && (!i.modified || i.originalCategory === "먹거리") ? '<a class="outline" href="/market/?product=' + i.id + '">산지 이야기 보기 →</a>' : ""}`
  );
}

export function mergeCatalog(items, places, edits) {
  return [...places, ...items].map((i) => ({
    ...i,
    ...edits[i.id],
    originalCategory: i.cat,
  }));
}
