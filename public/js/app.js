import { journal } from "./journal.js";
import {
  select,
  seasonOf,
  currentMonth,
  recommend,
  esc,
  path,
  info,
  mapLink,
  pageActions,
  actionsFor,
  photoUrl,
} from "./model.js";
import { $, catalog, api, share, signIn } from "./common.js";
import { shop } from "./shop.js";
// Remove only the server-generated photo revision from the address bar.
if (location.pathname === "/" && /^\?ct_photo=\d+-[a-z0-9-]+$/.test(location.search))
  history.replaceState(history.state, "", "/" + location.hash);

for (const menu of document.querySelectorAll(".category-menu")) {
  const closeOutside = event => {
    if (!menu.contains(event.target)) menu.open = false;
  };
  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
}

const all = await catalog(),
  items = all.filter((i) => i.cat !== "산지"),
  ideas = await (await fetch("/data/seasons.json")).json();
const each = (selector, fn) => document.querySelectorAll(selector).forEach(fn);
const current = currentMonth();
const pageCategory = document.body.dataset.category;
const state = {
  season: pageCategory ? "" : seasonOf(current),
  month: 0,
  category: pageCategory || "전체",
  region: "",
  query: "",
  only: false,
  saved: new Set(),
};
const key = "chulttara-saved";
try {
  state.saved = new Set(
    JSON.parse(localStorage.getItem(key) || "[]").filter((id) =>
      items.some((i) => i.id === id),
    ),
  );
} catch {}
const account = await api("session").catch(() => ({}));
if (account.display) {
  const settings = account.display;
  each(".navlinks a", (link) => {
    const label = settings[link.pathname.split("/")[1]];
    if (!label || ["제철 여행", "제철 먹거리", "산책과 휴식", "산지 이야기"].includes(label)) return;
    if (link.pathname === "/rest/" || link.pathname === "/food/") {
      link.closest("details").querySelector("summary").textContent = label;
    } else link.textContent = label;
    if (link.hasAttribute("aria-current"))
      document.querySelector(".category-intro h1").textContent = label;
  });
  if ($("covers")) {
    if (!settings.showSeasons) {
      document.querySelector(".seasonbar").hidden = true;
      state.season = "";
    }
    $("stories").hidden = !settings.showStories;
    $("market").hidden = !settings.showMarket;
  }
}
if (account.user) {
  state.saved = new Set(account.saved);
  $("account").href = account.admin ? "/admin/" : "/member/";
  $("account").textContent = account.admin ? "관리자" : "마이페이지";
} else {
  const trigger = $("account"),
    panel = $("quickLogin"),
    status = panel.querySelector("output");
  $("quickAccess").hidden = !account.access;
  trigger.setAttribute("aria-controls", panel.id);
  trigger.setAttribute("aria-expanded", "false");
  function toggleLogin(open) {
    panel.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      panel.elements.email.focus();
    } else {
      panel.elements.password.value = "";
      status.textContent = "";
    }
  }
  trigger.onclick = (e) => {
    e.preventDefault();
    toggleLogin(panel.hidden);
  };
  $("closeLogin").onclick = () => {
    toggleLogin(false);
    trigger.focus();
  };
  document.addEventListener("keydown", (e) => {
    if (!panel.hidden && e.key === "Escape") $("closeLogin").click();
  });
  for (const event of ["click", "focusin"])
    document.addEventListener(event, (e) => {
      if (!panel.hidden && !trigger.parentElement.contains(e.target))
        toggleLogin(false);
    });
  panel.onsubmit = async (e) => {
    e.preventDefault();
    const submit = panel.querySelector('[type="submit"]');
    submit.disabled = true;
    status.textContent = "로그인 중…";
    try {
      await signIn(
        panel.elements.email.value.trim(),
        panel.elements.password.value,
      );
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
}
$("count").textContent = state.saved.size;
$("showSaved").onclick = () => location.assign("/?saved=1");
document.addEventListener("click", (e) => {
  const button = e.target.closest("button[data-share]");
  if (!button) return;
  const item = all.find((i) => i.id === Number(button.dataset.share));
  if (item && actionsFor(item).share)
    share(button, location.origin + path(item));
});
const section = location.pathname.split("/")[1];
const intro = document.querySelector(".category-intro");
const restaurants = section === "food" && new URLSearchParams(location.search).get("view") === "restaurants";
if (intro && section === "food") {
  const tabs = document.createElement("nav");
  tabs.className = "food-tabs";
  tabs.setAttribute("aria-label", "맛따라 하위 메뉴");
  tabs.innerHTML = '<a href="/food/">사계절 추천</a><a href="/food/?view=restaurants">맛집</a>';
  tabs.children[Number(restaurants)].setAttribute("aria-current", "page");
  intro.append(tabs);
  intro.querySelector("p").textContent = restaurants
    ? "지역과 음식 이름을 입력해 주변 맛집을 지도에서 찾아보세요."
    : "봄부터 겨울까지, 계절을 선택해 제철 먹거리를 만나보세요.";
  if (restaurants) {
    document.querySelector(".seasonbar").hidden = true;
    $("discover").hidden = true;
    document.querySelector('.navlinks a[href="/food/"]').removeAttribute("aria-current");
    document.querySelector('.navlinks a[href="/food/?view=restaurants"]').setAttribute("aria-current", "page");
  }
}
if (intro && restaurants) {
  const row = document.createElement("div");
  row.className = "row";
  const link = document.createElement("a");
  link.className = "outline";
  const region = document.createElement("select");
  region.setAttribute("aria-label", "지도 검색 지역");
  region.add(new Option("지역 선택", ""));
  for (const area of "서울 부산 대구 인천 광주 대전 울산 세종 경기 강원 충북 충남 전북 전남 경북 경남 제주".split(" "))
    region.add(new Option(area, area));
  const keyword = document.createElement("input");
  keyword.type = "search";
  keyword.placeholder = "예: 강릉 초당순두부";
  keyword.setAttribute("aria-label", "시군구 또는 음식");
  const update = () => {
    const term = "맛집";
    const query = [region.value, keyword.value.trim(), term].filter(Boolean).join(" ");
    link.href = "https://map.naver.com/p/search/" + encodeURIComponent(query);
    link.textContent = "네이버 지도에서 " + term + " 찾기 ↗";
  };
  link.target = "_blank";
  link.rel = "noopener";
  region.onchange = keyword.oninput = update;
  keyword.onkeydown = e => { if (e.key === "Enter" && !e.isComposing) link.click(); };
  update();
  row.append(region, keyword);
  row.append(link);
  intro.append(row);
}
if ($("shop")) shop(all, account);
if ($("stories")) journal(account, seasonOf(current));
if ($("discover") && !restaurants) discover();
if (/^#place-\d+$/.test(location.hash))
  $(location.hash.slice(1))?.scrollIntoView();

function discover() {
  const choices = pageCategory
    ? items.filter((i) => i.cat === pageCategory)
    : items;
  for (const region of new Set(choices.map((i) => i.region.split(" ")[0])))
    $("region").add(new Option(region, region));
  $("suggestions").innerHTML = choices
    .map(
      (i) =>
        '<option value="' +
        esc(i.place) +
        '"></option><option value="' +
        esc(i.region) +
        '"></option>',
    )
    .join("");
  const heart = $("showSaved").querySelector("svg").outerHTML;
  function render() {
    const { season, month, region, category, query, only, saved } = state;
    const result = select(choices, state);
    $("query").value = query;
    $("month").value = month;
    $("region").value = region;
    $("count").textContent = saved.size;
    $("showSaved").setAttribute("aria-pressed", only);
    $("heading").textContent = only
      ? "저장한 여행"
      : query
        ? "검색 결과"
        : month
          ? month + "월의 제철 여행"
          : season
            ? ideas[season][0]
            : "사계절 여행";
    $("description").textContent = query
      ? "검색어 ‘" + query + "’ · 모든 계절"
      : only
        ? "저장한 여행을 지역과 분류별로 둘러보세요."
        : season
          ? ideas[season][1]
          : "전국의 제철 여행과 먹거리를 만나보세요.";
    if (pageCategory && !only && !query) {
      $("heading").textContent =
        (month ? month + "월" : season || "사계절") + " 추천";
      $("description").textContent = "계절이나 지역을 선택해 보세요.";
    }
    $("total").textContent = result.length + "개";
    each(".season,.chip", (b) => {
      const on = b.dataset.filter
        ? b.dataset.filter === category
        : b.dataset.season === season;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on);
    });
    $("cards").classList.toggle("three", result.length === 3);
    $("cards").innerHTML =
      result
        .map(
          (i) =>
            `<article class="card" id="place-${i.id}"><button class="card-open" data-id="${i.id}"><img class="photo" loading="lazy" src="${photoUrl(i)}" alt=""><div class="card-info"><div class="meta">${esc(i.region)} · ${i.cat}</div><h3>${esc(i.title)}</h3><p>${esc(i.desc)}</p></div></button><button class="save ${saved.has(i.id) ? "on" : ""}" data-save="${i.id}" aria-label="${esc(i.place)} ${saved.has(i.id) ? "저장 취소" : "저장"}" aria-pressed="${saved.has(i.id)}">${heart}</button>${account.admin ? `<a class="outline edit-place" href="/admin/?item=${i.id}#edit-place">항목 수정</a>` : ""}</article>`,
        )
        .join("") ||
      '<div class="empty">' +
        (only && !saved.size
          ? "하트를 눌러 여행을 저장해 보세요."
          : "결과가 없습니다. 다른 조건을 선택해 보세요.") +
        "</div>";
    $("atlas").innerHTML =
      '<strong>지역을 선택해 주변 지도 보기</strong><div class="row">' +
      result
        .filter((i) => actionsFor(i).map)
        .map(
          (i) =>
            `<button class="outline" data-area="${i.id}">${esc(i.region + " · " + i.place)}</button>`,
        )
        .join("") +
      '</div><div id="area"></div>';
    const related = recommend(items, saved);
    $("related").innerHTML =
      only && related.length
        ? "<strong>저장한 취향과 비슷한 여행</strong><br>" +
          related
            .map((i) => `<a href="${path(i)}">${esc(i.place)}</a>`)
            .join("")
        : "";
  }
  function reset(change = {}) {
    Object.assign(
      state,
      {
        only: false,
        query: "",
        category: pageCategory || "전체",
        region: "",
        month: 0,
        season: "",
      },
      change,
    );
    render();
  }
  $("reset").onclick = () => reset();
  $("map").onclick = () => {
    $("atlas").hidden = !$("atlas").hidden;
    $("map").setAttribute("aria-expanded", !$("atlas").hidden);
  };
  $("region").onchange = (e) => {
    state.region = e.target.value;
    render();
  };
  $("month").onchange = (e) =>
    reset({
      month: Number(e.target.value),
      region: state.region,
      category: state.category,
    });
  each(
    ".season",
    (b) => (b.onclick = () => reset({ season: b.dataset.season })),
  );
  each(
    ".chip",
    (b) =>
      (b.onclick = () => {
        state.category = b.dataset.filter;
        render();
      }),
  );
  $("search").onsubmit = (e) => {
    e.preventDefault();
    reset({ query: $("query").value.trim() });
    $("discover").scrollIntoView();
  };
  $("showSaved").onclick = () => {
    if (pageCategory) return location.assign("/?saved=1");
    reset(
      state.only
        ? {
            season:
              account.display?.showSeasons === false ? "" : seasonOf(current),
          }
        : { only: true },
    );
    $("discover").scrollIntoView();
  };
  let pending = Promise.resolve();
  $("cards").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.save) {
      const id = Number(b.dataset.save),
        saved = state.saved;
      saved.has(id) ? saved.delete(id) : saved.add(id);
      const ids = [...saved];
      if (account.user) {
        const selected = saved.has(id);
        pending = pending
          .then(() => api("saved", { id, selected }))
          .catch(() => {
            if (saved.has(id) === selected) {
              if (selected) saved.delete(id);
              else saved.add(id);
              render();
            }
            alert("계정에 저장하지 못했습니다. 새로고침해 주세요.");
          });
      } else
        try {
          localStorage.setItem(key, JSON.stringify(ids));
        } catch {
          alert("이 탭에서만 저장됩니다.");
        }
      render();
      (
        document.querySelector('[data-save="' + id + '"]') || $("showSaved")
      ).focus({ preventScroll: true });
      return;
    }
    const i = items.find((i) => i.id === Number(b.dataset.id));
    $("detailContent").innerHTML =
      `<img class="photo" src="${photoUrl(i)}" alt=""><div class="dialog-body">${info(i)}${pageActions(i)}</div>`;
    $("detail").showModal();
    $("detail").scrollTop = 0;
  };
  document.querySelector(".close").onclick = () => $("detail").close();
  $("detail").onclick = (e) => {
    if (e.target === $("detail")) $("detail").close();
  };
  render();

  $("atlas").onclick = (e) => {
    const i = items.find((i) => i.id === Number(e.target.dataset.area));
    if (!i) return;
    if (!i.center || i.modified) {
      $("area").innerHTML =
        `<a href="${esc(mapLink(i))}" target="_blank" rel="noopener">${esc(i.place)} 지도 및 길찾기 ↗</a>`;
      return;
    }
    const [x, y] = i.center;
    $("area").innerHTML =
      `<iframe loading="lazy" title="${esc(i.region)} 주변 지도" src="https://www.openstreetmap.org/export/embed.html?bbox=${x - 0.13},${y - 0.08},${x + 0.13},${y + 0.08}&amp;layer=mapnik"></iframe><p>지역 중심의 대략적인 범위입니다. 목적지는 길찾기에서 확인하세요.</p><a href="${esc(mapLink(i))}">${esc(i.place)} 길찾기 ↗</a>`;
  };
  $("calendar").innerHTML =
    "<summary>열두 달 제철 달력</summary>" +
    Array.from(
      { length: 12 },
      (_, n) =>
        `<button class="outline" data-month="${n + 1}">${n + 1}월 · ${choices
          .filter((i) => i.months.includes(n + 1))
          .map((i) => esc(i.place))
          .join(" / ")}</button>`,
    ).join("");
  $("calendar").onclick = (e) => {
    if (e.target.dataset.month) {
      reset({ month: +e.target.dataset.month });
      $("calendar").open = false;
    }
  };

  if (new URLSearchParams(location.search).has("saved")) {
    reset({ only: true });
    $("discover").scrollIntoView();
  }
}
