export const seasonOf = (m) =>
  ["겨울", "봄", "여름", "가을"][Math.floor((m % 12) / 3)];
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
            (i.custom
              ? i.months.some((m) => seasonOf(m) === season)
              : season === i.season)) &&
      (!region || i.region.startsWith(region)) &&
      (category === "전체" || category === i.cat) &&
      words.every((w) =>
        [
          i.title,
          i.cat,
          i.season,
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
  i.custom
    ? i.photo
      ? "/api/place-photo?id=" + i.id
      : "/images/share.jpg"
    : "/images/" + i.id + ".webp";
export const path = (i) =>
  i.custom ? "/guide/?id=" + i.id : "/guide/" + i.id + "/";
export const mapLink = (i) =>
  "https://map.naver.com/p/search/" +
  encodeURIComponent(i.address && i.custom ? i.address : i.place);
export function info(i) {
  if (i.custom) {
    const months = i.months.length === 12 ? "연중" : i.months.join("·") + "월";
    return `<div class="meta">${esc(i.region)} · ${esc(i.cat)} · ${months}</div><h2>${esc(i.place)}</h2><p class="place-copy">${esc(i.detail)}</p>${i.course ? "<h3>추천 코스</h3><p>" + esc(i.course) + "</p>" : ""}${i.address ? "<p>" + esc(i.address) + "</p>" : ""}${i.tip ? "<h3>방문 전 참고</h3><p>" + esc(i.tip) + "</p>" : ""}<a class="primary" href="${mapLink(i)}" target="_blank" rel="noopener">지도 및 길찾기 ↗</a>`;
  }
  return `<div class="meta">${esc(i.region)} · ${i.cat} · 추천 ${i.months.join("·")}월</div><h2>${esc(i.place)}</h2><p>${esc(i.detail)}</p><h3>추천 코스</h3><p>${esc(i.course)}</p><p>${esc(i.address)}</p><h3>방문 전 참고</h3><p>${esc(i.tip)}</p><div class="filters"><a class="primary" href="${mapLink(i)}" target="_blank" rel="noopener">지도 및 길찾기 ↗</a><a class="outline" href="${esc(i.source)}">한국관광공사 안내 ↗</a><a class="outline" href="https://map.naver.com/p/search/${encodeURIComponent(i.place + " 맛집")}">주변 맛집</a></div><p class="notice">장소 자료 확인 2026.12.27 · 사진은 AI 생성 예시입니다. 이용 시간, 요금, 교통과 주차는 출발 전 안내 페이지에서 확인하세요.</p>${i.cat === "먹거리" ? '<a class="outline" href="/market/?product=' + i.id + '">산지 이야기 보기 →</a>' : ""}`;
}
