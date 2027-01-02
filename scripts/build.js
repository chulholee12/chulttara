import {
  readFileSync as read,
  writeFileSync as write,
  mkdirSync,
} from "node:fs";
import { esc, path, info, bannerDefaults, currentMonth, seasonOf } from "../public/js/model.js";
import { featuredStory } from "../public/js/story.js";
const items = JSON.parse(read("public/data/items.json"));
const host = "https://chulttara.com";
const homeImage = bannerDefaults[seasonOf(currentMonth())] + ".webp";
const meta = (title, description, url) =>
  `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${host + url}"><meta property="og:url" content="${host + url}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${host}/images/${url === "/" ? homeImage : "share.jpg"}"><meta name="twitter:card" content="summary_large_image">`;
const template = read("scripts/template.html", "utf8");
const sections = [
  {
    url: "/travel/",
    title: "철따라",
    category: "여행",
    description: "계절마다 가장 아름다운 전국 여행지를 찾아보세요.",
  },
  {
    url: "/food/",
    title: "맛따라",
    category: "먹거리",
    description: "지역별 맛집을 지도에서 찾고 제철 먹거리와 시장을 둘러보세요.",
  },
  {
    url: "/rest/",
    title: "길따라",
    category: "휴식",
    description: "천천히 걷고 쉬어 가기 좋은 계절별 산책 코스를 찾아보세요.",
  },
  {
    url: "/market/",
    title: "장따라",
    section: "market",
    description: "전통시장과 지역 특산물, 산지 직송 상품을 만나보세요.",
  },
  {
    url: "/stories/",
    title: "여행기",
    section: "stories",
    description: "여행자가 직접 기록한 지역 이야기와 사진을 만나보세요.",
  },
];
const home = {
  url: "/",
  title: "철따라 CHULTTARA — 대한민국 제철여행",
  description: "계절별 여행지와 제철 먹거리, 지역 산책 코스를 찾아보세요.",
};
for (const entry of [home, ...sections]) {
  const { url, title, description, category, section = "discover" } = entry;
  const link = (page, label = page.title) =>
    `<a href="${page.url}"${entry === page ? ' aria-current="page"' : ""}>${label}</a>`;
  const stories = sections.find(page => page.section === "stories");
  const navigation = sections
    .filter(page => page !== stories)
    .map(page => page.url === "/rest/"
      ? `<details class="category-menu"><summary>길따라</summary><div>${link(page, "산책과 휴식")}${link(stories)}</div></details>`
      : page.url === "/food/"
        ? `<details class="category-menu"><summary>맛따라</summary><div>${link(page, "사계절 추천")}<a href="/food/?view=restaurants">맛집</a></div></details>`
        : link(page))
    .join("");
  const index = template
    .replace(
      /<!--(home|discover|stories|market)-->([\s\S]*?)<!--end-->/g,
      (_, key, html) => (entry === home || key === section || key === "stories" ? html : ""),
    )
    .replaceAll("<!--navigation-->", navigation)
    .replace(
      "<!--page-title-->",
      entry === home
        ? ""
        : `<div class="category-intro"><a href="/">← 철따라 홈</a>${entry === stories ? ' / <a href="/rest/">길따라</a> / 여행기' : ''}<h1>${title}</h1><p>${description}</p>${url === "/food/" ? `<p class="featured-link"><a href="${featuredStory.path}">부산 초량 갈비골목의 밀양갈비 이야기</a></p>` : ""}</div>`,
    )
    .replace(
      "<body>",
      entry === home
        ? "<body>"
        : `<body class="category-page" data-category="${category || ""}">`,
    )
    .replace(
      'id="shop" hidden',
      section === "market" ? 'id="shop"' : 'id="shop" hidden',
    )
    .replace(
      "<!--meta-->",
      meta(entry === home ? title : title + " | 철따라", description, url),
    )
    .replace(
      "<!--controls-->",
      `<div class="tools"><select id="month" aria-label="제철 달력"><option value="0">월별 추천</option>${Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + "월</option>").join("")}</select><select id="region" aria-label="지역"><option value="">전국</option></select><button class="outline" id="reset">전체 보기</button><button class="outline" id="map">지역별 지도</button><span id="total" role="status"></span></div><details id="calendar"></details><div id="atlas" hidden></div>`,
    )
    .replace(
      "<!--links-->",
      items
        .filter((i) => !category || i.cat === category)
        .map((i) => '<a href="' + path(i) + '">' + esc(i.place) + "</a>")
        .join(" "),
    );
  if (entry === home) {
    mkdirSync("public/admin", { recursive: true });
    write(
      "public/admin/index.html",
      read("scripts/admin.html", "utf8")
        .replace(
          "<!--hero-->",
          index.match(/<section class="hero">[\s\S]*?<\/section>/)[0],
        )
        .replace(
          "<!--menus-->",
          sections
            .map(
              ({ url, title }) =>
                `<label>${title}<input name="${url.split("/")[1]}" value="${title}" maxlength="12" required></label>`,
            )
            .join(""),
        ),
    );
  }
  mkdirSync("public" + url, { recursive: true });
  write("public" + url + "index.html", index.replace(/^[ \t]+\n/gm, ""));
}
const page = (head, body) =>
  template.split("</head>")[0].replace("<!--meta-->", head) +
  '</head><body><main class="guide wrap"><a class="outline" href="/">← 철따라 홈</a>' +
  body +
  "</main></body></html>";
mkdirSync("public/guide", { recursive: true });
write(
  "public/guide/index.html",
  page(
    "<title>상세 안내 | 철따라</title>",
    '<h1>상세 안내</h1><img class="photo" hidden alt=""><section id="guide">불러오는 중…</section><button class="outline" id="share" hidden>공유하기</button><script type="module" src="/js/guide.js"></script>',
  ),
);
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
      `<h1>${esc(i.title)}</h1><img class="photo" src="/images/${i.id}.webp" alt=""><section id="guide" data-id="${i.id}">${info(i, false)}</section><button class="outline" id="share" hidden>공유하기</button><script type="module" src="/js/guide.js"></script>`,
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
    ["/", ...sections.map((s) => s.url), featuredStory.path, ...items.map(path)]
      .map((p) => "<url><loc>" + host + p + "</loc></url>")
      .join("") +
    "</urlset>",
);
