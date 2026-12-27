import { compress } from "./story.js";

import { api } from "./common.js";
import { actionsFor, esc, photoUrl } from "./model.js";

const buttons = [
  ["map", "지도 및 길찾기", "비우면 네이버 지도에서 자동 검색"],
  ["tourism", "한국관광공사 안내", "https://korean.visitkorea.or.kr/…"],
  ["food", "주변 맛집", "비우면 장소명과 맛집으로 자동 검색"],
  ["detail", "상세 페이지"],
  ["share", "공유하기"],
];

function buttonFields() {
  return `<div class="wide action-options"><strong>방문자에게 표시할 버튼</strong>
    <p>지도와 맛집은 주소를 비우면 자동 검색합니다. 관광공사 안내는 visitkorea.or.kr의 HTTPS 주소를 입력하세요.</p>
    ${buttons.map(([name, label, hint]) => `<div><label><input type="checkbox" name="show-${name}">${label}</label>${hint ? `<input type="url" name="${name}Url" maxlength="2048" aria-label="${label} 주소" placeholder="${hint}">` : ""}</div>`).join("")}
  </div>`;
}
function fillButtons(form, item) {
  const actions = actionsFor(item);
  for (const [name, , hint] of buttons) {
    const check = form.elements.namedItem("show-" + name);
    check.checked = actions[name];
    if (!hint) continue;
    const url = form.elements.namedItem(name + "Url");
    url.value = actions[name + "Url"] || "";
    url.required = name === "tourism";
    url.oninput = () => {
      url.setCustomValidity("");
      if (!url.value || !url.validity.valid) return;
      const link = new URL(url.value);
      if (link.protocol !== "https:" || link.username || link.password)
        url.setCustomValidity("HTTPS 주소를 입력해 주세요.");
      else if (
        name === "tourism" &&
        !/(^|\.)visitkorea\.or\.kr$/.test(link.hostname)
      )
        url.setCustomValidity(
          "한국관광공사 visitkorea.or.kr 주소를 입력해 주세요.",
        );
    };
    url.oninput();
    check.onchange = () => {
      if (!check.checked && !url.validity.valid) {
        url.value = "";
        url.setCustomValidity("");
      }
      url.disabled = !check.checked;
    };
    check.onchange();
  }
}
function readButtons(form) {
  const actions = {};
  for (const [name, , hint] of buttons) {
    actions[name] = form.elements.namedItem("show-" + name).checked;
    if (hint)
      actions[name + "Url"] = form.elements
        .namedItem(name + "Url")
        .value.trim();
  }
  return actions;
}
function settings(panel, items, category) {
  const editor = document.createElement("details");
  editor.className = "place-admin";
  editor.id = "place-settings";
  editor.innerHTML = `<summary>항목별 버튼 표시 설정</summary><form><fieldset>
    <label class="wide">항목 선택<select name="placeId">${Object.entries(
      categories,
    )
      .map(
        ([cat, [label]]) =>
          `<optgroup label="${label}">${items
            .filter((i) => i.cat === cat)
            .map(
              (i) =>
                `<option value="${i.id}">${esc(i.region)} · ${esc(i.place)} — ${esc(i.title)}</option>`,
            )
            .join("")}</optgroup>`,
      )
      .join("")}</select></label>
    ${buttonFields()}
    <button class="primary">표시 설정 저장</button>
    <output class="wide" role="status"></output>
  </fieldset></form>`;
  panel.after(editor);
  const form = editor.querySelector("form");
  const select = form.elements.placeId;
  const status = form.querySelector("output");
  const current = () => items.find((i) => i.id === Number(select.value));
  const first = items.find((i) => i.cat === category);
  if (first) select.value = String(first.id);
  select.onchange = () => {
    status.textContent = "";
    fillButtons(form, current());
  };
  select.onchange();
  form.oninput = () => {
    status.textContent = "";
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const item = current();
    const fields = form.querySelector("fieldset");
    if (fields.disabled) return;
    fields.disabled = true;
    status.textContent = "저장 중…";
    try {
      const result = await api("place-actions", {
        id: item.id,
        actions: readButtons(form),
      });
      item.actions = result.actions;
      document.dispatchEvent(
        new CustomEvent("place-actions-updated", { detail: item }),
      );
      status.textContent = item.place + " 버튼 설정을 저장했습니다.";
    } catch {
      status.textContent =
        "저장하지 못했습니다. 관리자 로그인과 HTTPS 주소를 확인하세요.";
    } finally {
      fields.disabled = false;
    }
  };
  if (location.hash === "#place-settings") {
    editor.open = true;
    editor.scrollIntoView();
  }
}

const categories = {
  여행: ["제철 여행", "/travel/"],
  먹거리: ["제철 먹거리", "/food/"],
  휴식: ["산책과 휴식", "/rest/"],
  산지: ["산지 이야기", "/market/"],
};

export function mount(category, items) {
  const add = placePanel(category, false);
  const edit = placePanel(category, true);
  document.querySelector("main").prepend(edit, add);
  settings(add, items, category);
  const group = edit.querySelector("[data-group]");
  const select = edit.querySelector("[data-item]");
  const fields = edit.querySelector("fieldset");
  const form = edit.querySelector("form");
  const preview = edit.querySelector("img");
  function choose(item) {
    fields.hidden = !item;
    fields.disabled = !item;
    if (!item) return;
    form.reset();
    form.querySelector("output").textContent = "";
    for (const key of [
      "id",
      "cat",
      "region",
      "place",
      "title",
      "detail",
      "desc",
      "address",
      "course",
      "tip",
    ])
      form.elements.namedItem(key).value = item[key] ?? "";
    for (const box of form.querySelectorAll("[name=month]"))
      box.checked = item.months.includes(Number(box.value));
    preview.src = photoUrl(item);
  }
  function filter() {
    const matches = items.filter((item) => item.cat === group.value);
    select.replaceChildren(
      new Option(
        matches.length ? "수정할 항목을 선택하세요" : "등록된 항목이 없습니다",
        "",
      ),
    );
    select.disabled = !matches.length;
    for (const item of matches)
      select.add(
        new Option(
          item.region + " · " + item.place + " — " + item.title,
          item.id,
        ),
      );
    choose(null);
  }
  group.value = category;
  group.onchange = filter;
  select.onchange = () =>
    choose(items.find((item) => item.id === Number(select.value)));
  filter();
  edit.querySelector("[data-cancel]").onclick = () => {
    filter();
    edit.open = false;
  };
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-edit-place]");
    if (!button || (fields.disabled && !fields.hidden)) return;
    const item = items.find((i) => i.id === Number(button.dataset.editPlace));
    if (!item) return;
    group.value = item.cat;
    filter();
    select.value = String(item.id);
    choose(item);
    edit.open = true;
    edit.scrollIntoView();
  });
  for (const panel of [add, edit]) {
    if (location.hash === "#" + panel.id) {
      panel.open = true;
      panel.scrollIntoView();
    }
  }
}

function placePanel(category, editing) {
  const panel = document.createElement("details");
  panel.className = "place-admin";
  panel.id = editing ? "edit-place" : "add-place";
  const options = Object.entries(categories)
    .map(([key, [label]]) => `<option value="${key}">${label}</option>`)
    .join("");
  panel.innerHTML = `<summary>${editing ? "카테고리 항목 수정" : "＋ 카테고리 항목 추가"}</summary>
  ${editing ? `<div class="item-picker"><label>현재 카테고리<select data-group>${options}</select></label><label>항목 선택<select data-item></select></label></div>` : ""}
  <form><fieldset>
    ${editing ? '<input type="hidden" name="id">' : ""}
    <label>${editing ? "저장할 카테고리" : "카테고리"}<select name="cat">${options}</select></label>
    <label>지역<input name="region" maxlength="40" required placeholder="예) 제주 제주시"></label>
    <label>장소 또는 품목 이름<input name="place" maxlength="80" required placeholder="예) 제주도"></label>
    <label>카드 제목 (선택)<input name="title" maxlength="100" placeholder="비워 두면 이름을 사용합니다"></label>
    <label class="wide">목록 요약 (선택)<input name="desc" maxlength="100" placeholder="비워 두면 소개의 앞 100자를 사용합니다"></label>
    <label class="wide">소개<textarea name="detail" rows="4" maxlength="2000" required placeholder="항목을 소개해 주세요."></textarea></label>
    <div class="wide">추천 월 · 선택하지 않으면 연중 표시
      <div class="place-months">${Array.from({ length: 12 }, (_, i) => `<label><input type="checkbox" name="month" value="${i + 1}">${i + 1}월</label>`).join("")}</div>
    </div>
    <label>주소 (선택)<input name="address" maxlength="200"></label>
    <label>대표 사진 (선택, 최대 20MB)${editing ? '<img class="place-preview" alt="현재 대표 사진">새 사진을 선택하지 않으면 기존 사진이 유지됩니다.' : ""}<input type="file" accept="image/jpeg,image/png,image/webp"></label>
    <label>추천 코스 (선택)<input name="course" maxlength="300"></label>
    <label>방문 전 참고 (선택)<input name="tip" maxlength="300"></label>
    ${editing ? '<p class="wide">지도와 공유 버튼 등은 기존 설정이 유지됩니다. 변경하려면 항목별 버튼 표시 설정을 이용하세요.</p>' : buttonFields()}
    <div class="wide row">${editing ? '<button class="primary">수정 저장</button><button type="button" class="outline" data-cancel>취소</button>' : '<button class="primary">등록하고 공개하기</button><a class="outline" href="/stories/#writer">여행기 쓰기 →</a>'}</div>
    <output class="wide" role="status"></output>
  </fieldset></form>`;
  const form = panel.querySelector("form");
  form.elements.cat.value = category;
  if (!editing) fillButtons(form, {});
  form.onsubmit = async (event) => {
    event.preventDefault();
    const fields = form.querySelector("fieldset");
    if (fields.disabled) return;
    const data = new FormData(form);
    if (!editing) data.set("actions", JSON.stringify(readButtons(form)));
    for (const [key] of buttons) {
      data.delete("show-" + key);
      data.delete(key + "Url");
    }
    const photo = form.querySelector("[type=file]").files[0];
    const status = form.querySelector("output");
    fields.disabled = true;
    const selectors = panel.querySelectorAll(".item-picker select");
    selectors.forEach((el) => (el.disabled = true));
    status.textContent = "저장 중…";
    try {
      if (photo) data.append("photo", await compress(photo), "place.jpg");
      const response = await fetch("/api/places", {
        method: "POST",
        body: data,
      });
      if (!response.ok)
        throw Error(
          response.status === 403
            ? "관리자 계정으로 다시 로그인해 주세요."
            : "입력 내용과 사진을 확인해 주세요.",
        );
      const { id } = await response.json();
      const path = categories[data.get("cat")][1];
      const url = path + "#place-" + id;
      if (location.pathname === path) {
        history.replaceState(null, "", url);
        location.reload();
      } else location.assign(url);
    } catch (error) {
      selectors.forEach((el) => (el.disabled = false));
      status.textContent = "저장하지 못했습니다. " + error.message;
      fields.disabled = false;
    }
  };
  return panel;
}
