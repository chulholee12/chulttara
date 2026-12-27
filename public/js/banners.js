import { $, api } from "./common.js";

import { bannerDefaults as defaults } from "./model.js";
const selectors = {
  eyebrow: ".eyebrow",
  headline: "h1",
  description: "p",
  caption: ".hero-caption",
};

function paint(root, copy, src) {
  root.style.setProperty("--hero", 'url("' + src + '")');
  for (const [key, selector] of Object.entries(selectors)) {
    const el = root.querySelector(selector);
    el.textContent = copy[key];
    el.hidden = !copy[key];
  }
  root.querySelector("input").placeholder = copy.placeholder;
}

export async function banners(admin, current, compress) {
  const hero = document.querySelector(".hero"),
    panel = $("covers");
  const base = { placeholder: $("query").placeholder };
  for (const [key, selector] of Object.entries(selectors))
    base[key] = hero.querySelector(selector).innerText.trim();
  let rows;
  try {
    rows = await api("banners");
  } catch {
    if (admin) {
      panel.hidden = false;
      panel.textContent = "배너 설정을 불러오지 못했습니다. 새로고침해 주세요.";
    }
    return;
  }
  const get = (s) => rows.find((row) => row.id === s);
  const standard = (s) => "/images/" + defaults[s] + ".webp";
  const source = (s) =>
    get(s)?.photo
      ? "/api/image?id=" + encodeURIComponent(s) + "&v=" + Date.now()
      : standard(s);
  const values = (s) =>
    get(s)?.copy || {
      ...base,
      caption: s + " 풍경" + (get(s)?.photo ? "" : " · 이미지 예시"),
    };
  const publish = () => paint(hero, values(current), source(current));
  publish();
  if (!admin) return;
  panel.hidden = false;
  panel.innerHTML = `<h2>메인 배너 사진·문구 관리</h2>
  <p>한국 시간 기준 현재 계절은 ${current}입니다. 다른 계절에 저장한 배너는 해당 계절에 자동으로 표시됩니다.</p>
  <label>편집할 계절 <select id="bannerSeason">${Object.keys(defaults)
    .map((s) => "<option>" + s + "</option>")
    .join("")}</select></label>
  <div id="bannerPreview" inert aria-hidden="true"></div>
  <form id="bannerForm"><fieldset>
  <legend>배너 편집 · 위 화면에서 미리보기</legend>
  <label>가로 사진 변경 (JPG, PNG, WebP · 최대 20MB)<input type="file" accept="image/jpeg,image/png,image/webp" id="bannerPhoto"></label>
  <button type="button" id="defaultPhoto" class="outline">기본 사진 사용</button>
  <label>상단 짧은 문구<input name="eyebrow" maxlength="60"></label>
  <label>메인 제목<textarea name="headline" rows="2" maxlength="60" required></textarea></label>
  <label>소개 문구<textarea name="description" rows="3" maxlength="160"></textarea></label>
  <label>사진 설명<input name="caption" maxlength="60"></label>
  <label>검색창 안내 문구<input name="placeholder" maxlength="45" required></label>
  <div class="row"><button class="primary">저장하고 공개</button><button class="outline" type="button" id="cancelBanner">변경 취소</button><button class="outline" type="button" id="defaultBanner">기본 사진·문구 불러오기</button></div>
  </fieldset><output role="status"></output></form>`;
  const preview = hero.cloneNode(true);
  preview.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  preview.querySelector("input").removeAttribute("list");
  preview.querySelector("input").value = "";
  $("bannerPreview").append(preview);
  const picker = $("bannerSeason"),
    form = $("bannerForm"),
    file = $("bannerPhoto"),
    status = form.querySelector("output");
  let season = current,
    dirty = false,
    clear = false,
    blobUrl = null,
    src;
  const fields = Object.keys(base);
  const read = () =>
    Object.fromEntries(fields.map((k) => [k, form.elements[k].value.trim()]));
  function render() {
    paint(preview, read(), blobUrl || src);
  }
  function release() {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = null;
  }
  function load(reset = false) {
    release();
    file.value = "";
    dirty = clear = reset;
    picker.value = season;
    src = reset ? standard(season) : source(season);
    const copy = reset
      ? { ...base, caption: season + " 풍경 · 이미지 예시" }
      : values(season);
    fields.forEach((k) => (form.elements[k].value = copy[k]));
    status.textContent = reset ? "미리보기입니다. 저장하면 공개됩니다." : "";
    render();
  }
  load();
  picker.onchange = () => {
    if (dirty && !confirm("저장하지 않은 변경을 취소하고 계절을 바꿀까요?")) {
      picker.value = season;
      return;
    }
    season = picker.value;
    load();
  };
  $("cancelBanner").onclick = () => load();
  $("defaultBanner").onclick = () => load(true);
  $("defaultPhoto").onclick = () => {
    release();
    file.value = "";
    dirty = clear = true;
    src = standard(season);
    status.textContent = "저장 전입니다.";
    render();
  };
  form.oninput = () => {
    dirty = true;
    status.textContent = "저장 전입니다.";
    render();
  };
  file.onchange = () => {
    release();
    const selected = file.files[0];
    if (selected) {
      if (
        selected.size > 20000000 ||
        !["image/jpeg", "image/png", "image/webp"].includes(selected.type)
      ) {
        file.value = "";
        status.textContent = "20MB 이하 JPG, PNG 또는 WebP 사진을 선택하세요.";
      } else {
        clear = false;
        blobUrl = URL.createObjectURL(selected);
      }
    }
    render();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const copy = read();
    if (!copy.headline || !copy.placeholder) {
      status.textContent = "메인 제목과 검색창 안내 문구를 입력하세요.";
      return;
    }
    const data = new FormData();
    for (const [key, value] of Object.entries({
      ...copy,
      season,
      edit: "banner",
    }))
      data.set(key, value);
    const photo = file.files[0];
    picker.disabled = form.querySelector("fieldset").disabled = true;
    status.textContent = "저장 중…";
    try {
      if (photo) data.set("photo", await compress(photo), "banner.jpg");
      else if (clear) data.set("clearPhoto", "yes");
      const res = await fetch("/api/cover", { method: "POST", body: data });
      if (!res.ok)
        throw Error(
          "저장하지 못했습니다. 관리자 로그인 상태와 입력 내용을 확인하세요.",
        );
      const hasPhoto = !!photo || (!clear && !!get(season)?.photo);
      rows = rows.filter((r) => r.id !== season);
      rows.push({ id: season, copy, photo: hasPhoto });
      load();
      publish();
      status.textContent = season + " 배너를 저장했습니다.";
    } catch (err) {
      status.textContent = err.message;
    } finally {
      picker.disabled = form.querySelector("fieldset").disabled = false;
    }
  };
  if (location.hash === "#covers") panel.scrollIntoView();
}
