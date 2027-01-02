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

function slideshow(hero, sources) {
  if (sources.length < 2) return;
  const events = new AbortController();
  const options = { signal: events.signal };
  const slides = sources.map((src) => {
    const img = new Image();
    img.alt = "";
    img.className = "hero-slide";
    img.src = src;
    hero.append(img);
    return img;
  });
  hero.classList.add("rotating");
  const controls = document.createElement("div");
  controls.className = "hero-controls";
  controls.innerHTML = `<button type="button" aria-label="이전 사진">‹</button>
    <span></span><button type="button" aria-label="다음 사진">›</button>
    <button type="button"></button>`;
  hero.append(controls);
  const [prev, next, play] = controls.querySelectorAll("button");
  let index = 0,
    timer,
    start;
  let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function schedule() {
    clearTimeout(timer);
    if (!paused && !document.hidden && !hero.querySelector("input:focus"))
      timer = setTimeout(() => move(1), 5000);
  }
  function move(delta) {
    index = (index + delta + slides.length) % slides.length;
    slides.forEach((img, i) => img.classList.toggle("active", i === index));
    controls.querySelector("span").textContent =
      index + 1 + " / " + slides.length;
    schedule();
  }
  function playback() {
    play.textContent = paused ? "▶" : "Ⅱ";
    play.setAttribute(
      "aria-label",
      paused ? "자동 재생" : "자동 재생 일시정지",
    );
    schedule();
  }
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  play.onclick = () => {
    paused = !paused;
    playback();
  };
  hero.addEventListener(
    "touchstart",
    (e) => {
      start =
        e.touches.length === 1 && !e.target.closest("input, button")
          ? e.touches[0]
          : null;
    },
    options,
  );
  hero.addEventListener(
    "touchend",
    (e) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.clientX;
      const dy = e.changedTouches[0].clientY - start.clientY;
      if (Math.abs(dx) > Math.max(45, Math.abs(dy))) move(dx < 0 ? 1 : -1);
      start = null;
    },
    options,
  );
  document.addEventListener("visibilitychange", schedule, options);
  hero.addEventListener("focusin", schedule, options);
  hero.addEventListener("focusout", schedule, options);
  move(0);
  playback();
  return () => {
    clearTimeout(timer);
    events.abort();
    hero.classList.remove("rotating");
    controls.remove();
    slides.forEach((img) => img.remove());
  };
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
    if (admin) return;
    rows = [];
  }
  const get = (s) => rows.find((row) => row.id === s);
  const standard = (s) => "/images/" + defaults[s] + ".webp";
  const sources = (s) => {
    const row = get(s);
    if (!row?.photo) return [standard(s)];
    const url =
      "/api/image?id=" +
      encodeURIComponent(s) +
      "&v=" +
      encodeURIComponent(row.version || "original");
    return Array.from(
      { length: row.count || 1 },
      (_, i) => url + (i ? "&position=" + i : ""),
    );
  };
  const values = (s) =>
    get(s)?.copy || {
      ...base,
      caption: s + " 풍경" + (get(s)?.photo ? "" : " · 이미지 예시"),
    };
  let stop;
  const publish = () => {
    stop?.();
    const urls = sources(current);
    paint(hero, values(current), urls[0]);
    if (!admin) stop = slideshow(hero, urls);
  };
  publish();
  if (!admin) {
    let loading = false;
    async function sync() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const next = await api("banners");
        if (JSON.stringify(next) !== JSON.stringify(rows)) {
          rows = next;
          publish();
        }
      } catch {
        // Keep the last displayed banner until the next successful refresh.
      } finally {
        loading = false;
      }
    }
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) sync();
    });
    document.addEventListener("visibilitychange", sync);
    setInterval(sync, 30000);
    return;
  }
  panel.hidden = false;
  panel.innerHTML = `<h2>메인 배너 사진·문구 관리</h2>
  <p>저장한 배너는 PC와 모바일 앱에 함께 공개됩니다. 한국 시간 기준 현재 계절은 ${current}입니다. 다른 계절에 저장한 배너는 해당 계절에 자동으로 표시됩니다.</p>
  <label>편집할 계절 <select id="bannerSeason">${Object.keys(defaults)
    .map((s) => "<option>" + s + "</option>")
    .join("")}</select></label>
  <div id="bannerPreview" inert aria-hidden="true"></div>
  <form id="bannerForm"><fieldset>
  <legend>배너 편집 · 위 화면에서 미리보기</legend>
  <label>사진 추가 <span id="bannerCount"></span> (장당 최대 20MB)<input multiple type="file" accept="image/jpeg,image/png,image/webp" id="bannerPhoto"></label>
  <p>여러 장을 선택하면 5초마다 순서대로 표시됩니다. 첫 사진은 공유 미리보기에도 사용됩니다. 문구는 모든 사진에 공통으로 적용됩니다.</p>
  <div id="bannerStrip"></div>
  <div id="bannerTools"><div class="row">
    <button type="button" class="outline" id="moveLeft">앞으로</button>
    <button type="button" class="outline" id="moveRight">뒤로</button>
    <button type="button" class="outline" id="removeSlide">선택 사진 삭제</button>
  </div></div>
  <button type="button" id="defaultPhoto" class="outline">기본 사진 사용</button>
  <label>상단 짧은 문구<input name="eyebrow" maxlength="60"></label>
  <label>메인 제목<textarea name="headline" rows="2" maxlength="60" required></textarea></label>
  <label>소개 문구<textarea name="description" rows="3" maxlength="160"></textarea></label>
  <label>사진 설명<input name="caption" maxlength="60"></label>
  <label>검색창 안내 문구<input name="placeholder" maxlength="45" required></label>
  <div class="row"><button class="primary">저장하고 공개</button><button class="outline" type="button" id="cancelBanner">변경 취소</button><button class="outline" type="button" id="defaultBanner">기본 사진·문구 불러오기</button></div>
  </fieldset><output role="status"></output></form>
  <nav class="row"><a href="/">웹 홈 확인</a><a href="https://app.chulttara.com/">앱 홈 확인</a></nav>`;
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
    changed = false,
    photos = [],
    selected = 0;
  const fields = Object.keys(base);
  const read = () =>
    Object.fromEntries(fields.map((k) => [k, form.elements[k].value.trim()]));
  function render() {
    paint(preview, read(), photos[selected]?.src || standard(season));
  }
  function refresh() {
    render();
    const strip = $("bannerStrip");
    strip.replaceChildren();
    photos.forEach(({ src }, i) => {
      const thumb = document.createElement("button");
      thumb.type = "button";
      thumb.setAttribute("aria-pressed", i === selected);
      thumb.innerHTML = `<img alt="${i + 1}번 사진 미리보기"><span>${i + 1}</span>`;
      thumb.querySelector("img").src = src;
      thumb.onclick = () => {
        selected = i;
        refresh();
        strip.children[i].focus({ preventScroll: true });
      };
      strip.append(thumb);
    });
    $("bannerCount").textContent = photos.length + " / 5장";
    $("bannerTools").hidden = !photos.length;
    $("moveLeft").disabled = selected === 0;
    $("moveRight").disabled = selected >= photos.length - 1;
    file.disabled = photos.length >= 5;
  }
  function release(photo) {
    if (photo.file) URL.revokeObjectURL(photo.src);
  }
  function load(reset = false) {
    photos.forEach(release);
    selected = 0;
    photos =
      reset || !get(season)?.photo
        ? []
        : sources(season).map((src, index) => ({ src, index }));
    dirty = changed = reset;
    picker.value = season;
    const copy = reset
      ? { ...base, caption: season + " 풍경 · 이미지 예시" }
      : values(season);
    fields.forEach((k) => (form.elements[k].value = copy[k]));
    status.textContent = reset ? "미리보기입니다. 저장하면 공개됩니다." : "";
    refresh();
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
  function change(index) {
    selected = Math.max(0, Math.min(index, photos.length - 1));
    dirty = changed = true;
    status.textContent = "저장 전입니다.";
    refresh();
  }
  $("defaultPhoto").onclick = () => {
    photos.forEach(release);
    photos = [];
    change(0);
  };
  $("removeSlide").onclick = () => {
    release(photos.splice(selected, 1)[0]);
    change(selected);
  };
  function reorder(to) {
    photos.splice(to, 0, photos.splice(selected, 1)[0]);
    change(to);
  }
  $("moveLeft").onclick = () => reorder(selected - 1);
  $("moveRight").onclick = () => reorder(selected + 1);
  form.oninput = (e) => {
    if (e.target === file) return;
    dirty = true;
    status.textContent = "저장 전입니다.";
    render();
  };
  file.onchange = () => {
    const files = [...file.files];
    file.value = "";
    if (!files.length) return;
    if (
      photos.length + files.length > 5 ||
      files.some(
        (f) =>
          f.size > 20000000 ||
          !["image/jpeg", "image/png", "image/webp"].includes(f.type),
      )
    ) {
      const message =
        "사진은 총 5장까지, 한 장당 20MB 이하 JPG, PNG 또는 WebP만 추가할 수 있습니다.";
      status.textContent = message;
      alert(message);
      return;
    }
    const index = photos.length;
    for (const file of files)
      photos.push({ file, src: URL.createObjectURL(file) });
    change(index);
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

    picker.disabled = form.querySelector("fieldset").disabled = true;
    status.textContent = "저장 중…";
    try {
      if (changed) {
        data.set("version", get(season)?.version || "");
        if (!photos.length) data.set("clearPhoto", "yes");
        for (const photo of photos) {
          if (photo.file)
            data.append("photo", await compress(photo.file), "banner.jpg");
          else data.append("photo", String(photo.index));
        }
      }
      const res = await fetch("/api/cover", { method: "POST", body: data });
      if (res.status === 409)
        throw Error(
          "다른 곳에서 사진이 변경됐습니다. 새로고침 후 다시 시도하세요.",
        );
      if (!res.ok)
        throw Error(
          "저장하지 못했습니다. 관리자 로그인 상태와 입력 내용을 확인하세요.",
        );
      rows = await res.json();
      load();
      publish();
      status.textContent =
        season === current
          ? season + " 배너를 웹과 앱에 공개했습니다."
          : season +
            " 배너를 저장했습니다. 현재 홈에는 " +
            current +
            " 배너가 표시됩니다.";
    } catch (err) {
      status.textContent = err.message;
    } finally {
      picker.disabled = form.querySelector("fieldset").disabled = false;
    }
  };
  if (location.hash === "#covers") panel.scrollIntoView();
}
