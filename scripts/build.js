import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
} from "node:fs";
import { esc, path, info } from "../public/js/model.js";
const items = JSON.parse(read("public/data/items.json"));
const host = "https://chulttara.com";
const meta = (title, description, url) =>
  `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${host + url}"><meta property="og:url" content="${host + url}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${host}/images/share.jpg"><meta name="twitter:card" content="summary_large_image">`;
let template = read("scripts/template.html", "utf8");
let index = template
  .replace(
    "<!--meta-->",
    meta(
      "철따라 CHULTTARA — 대한민국 제철여행",
      "계절별 여행지와 제철 먹거리, 지역 산책 코스를 찾아보세요.",
      "/",
    ),
  )
  .replace(
    "<!--controls-->",
    `<div class="tools"><select id="month" aria-label="제철 달력"><option value="0">월별 추천</option>${Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + "월</option>").join("")}</select><select id="region" aria-label="지역"><option value="">전국</option></select><button class="outline" id="reset">전체 보기</button><button class="outline" id="map">지역별 지도</button><span id="total" role="status"></span><span id="account"></span></div><details id="calendar"></details><div id="atlas" hidden></div>`,
  )
  .replace(
    "<!--links-->",
    items
      .map((i) => '<a href="' + path(i) + '">' + esc(i.place) + "</a>")
      .join(" "),
  );
write("public/index.html", index);
const page = (head, body) =>
  template.split("</head>")[0].replace("<!--meta-->", head) +
  '</head><body><main class="guide wrap"><a class="outline" href="/">← 철따라 홈</a>' +
  body +
  "</main></body></html>";
for (const i of items) {
  const dir = "public" + path(i);
  mkdirSync(dir, { recursive: true });
  const schema = {
    "@context": "https://schema.org",
    "@type": "Place",
    name: i.place,
    address: i.address,
    url: host + path(i),
  };
  write(
    dir + "index.html",
    page(
      meta(i.place + " · " + i.title + " | 철따라", i.desc, path(i)) +
        '<script type="application/ld+json">' +
        JSON.stringify(schema).replaceAll("<", "\\u003c") +
        "</script>",
      `<h1>${esc(i.title)}</h1><img class="photo" src="/images/${i.id}.webp" alt=""><section id="guide" data-id="${i.id}">${info(i)}</section><button class="outline" id="share">공유하기</button><script type="module" src="/js/guide.js"></script>`,
    ),
  );
}
write(
  "public/404.html",
  page(
    "<title>페이지를 찾을 수 없습니다 | 철따라</title>",
    "<h1>페이지를 찾을 수 없습니다.</h1><p>홈에서 다른 여행지를 찾아보세요.</p>",
  ),
);
write(
  "public/sitemap.xml",
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    ["/", ...items.map(path)]
      .map((p) => "<url><loc>" + host + p + "</loc></url>")
      .join("") +
    "</urlset>",
);
