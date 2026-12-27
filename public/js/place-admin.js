import { compress } from "./story.js";

const categories = {
  여행: ["제철 여행", "/travel/"],
  먹거리: ["제철 먹거리", "/food/"],
  휴식: ["산책과 휴식", "/rest/"],
  산지: ["산지 이야기", "/market/"],
};

export function mount(category) {
  const panel = document.createElement("details");
  panel.id = "add-place";
  panel.innerHTML = `<summary>＋ 카테고리 항목 추가</summary>
  <form><fieldset>
    <label>카테고리<select name="cat">${Object.entries(categories)
      .map(([key, [label]]) => `<option value="${key}">${label}</option>`)
      .join("")}</select></label>
    <label>지역<input name="region" maxlength="40" required placeholder="예) 제주 제주시"></label>
    <label>장소 또는 품목 이름<input name="place" maxlength="80" required placeholder="예) 제주도"></label>
    <label>카드 제목 (선택)<input name="title" maxlength="100" placeholder="비워 두면 이름을 사용합니다"></label>
    <label class="wide">소개<textarea name="detail" rows="4" maxlength="2000" required placeholder="목록에는 앞 100자까지 표시됩니다."></textarea></label>
    <div class="wide">추천 월 · 선택하지 않으면 연중 표시
      <div class="place-months">${Array.from({ length: 12 }, (_, i) => `<label><input type="checkbox" name="month" value="${i + 1}">${i + 1}월</label>`).join("")}</div>
    </div>
    <label>주소 (선택)<input name="address" maxlength="200"></label>
    <label>대표 사진 (선택, 최대 20MB)<input type="file" accept="image/jpeg,image/png,image/webp"></label>
    <label>추천 코스 (선택)<input name="course" maxlength="300"></label>
    <label>방문 전 참고 (선택)<input name="tip" maxlength="300"></label>
    <div class="wide row"><button class="primary">등록하고 공개하기</button><a class="outline" href="/stories/#writer">여행기 쓰기 →</a></div>
    <output class="wide" role="status"></output>
  </fieldset></form>`;
  document.querySelector("main").prepend(panel);
  const form = panel.querySelector("form");
  form.elements.cat.value = category;
  if (location.hash === "#add-place") {
    panel.open = true;
    panel.scrollIntoView();
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    const fields = form.querySelector("fieldset");
    if (fields.disabled) return;
    const data = new FormData(form);
    const photo = form.querySelector("[type=file]").files[0];
    const status = form.querySelector("output");
    fields.disabled = true;
    status.textContent = "등록 중…";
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
      status.textContent = "등록하지 못했습니다. " + error.message;
      fields.disabled = false;
    }
  };
}
