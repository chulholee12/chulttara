import { $, api } from "./common.js";
import { esc } from "./model.js";

import { banners } from "./banners.js";
const imageUrl = (id) => "/api/image?id=" + encodeURIComponent(id);
const upload =
  '<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="사진 선택">';
async function compress(file) {
  if (file.size > 20000000) throw Error("20MB 이하 사진을 선택하세요.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap)
    throw Error("사진을 읽지 못했습니다. JPG, PNG, WebP 파일을 확인하세요.");
  const canvas = document.createElement("canvas");
  try {
    for (const size of [1920, 1440, 1024, 720]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas
        .getContext("2d")
        .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.84),
      );
      if (blob && blob.size <= 1000000) return blob;
    }
    throw Error("사진 크기를 줄여 다시 시도해 주세요.");
  } finally {
    bitmap.close();
  }
}
function connect(form, route, refresh) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const file = form.querySelector("input[type=file]").files[0];
    const status = form.querySelector("output");
    form.querySelector("fieldset").disabled = true;
    status.textContent = "저장 중…";
    try {
      if (file) data.set("photo", await compress(file), "photo.jpg");
      const res = await fetch("/api/" + route, { method: "POST", body: data });
      if (!res.ok)
        throw Error(
          "저장하지 못했습니다. 로그인 상태와 입력 내용을 확인하세요.",
        );
      form.reset();
      status.textContent = "저장했습니다.";
      await refresh();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      form.querySelector("fieldset").disabled = false;
    }
  };
}
export function journal(account, current) {
  banners(account.admin, current, compress);
  if (account.user) {
    $("writer").innerHTML =
      `<details><summary>여행기 쓰기</summary><form><fieldset><label>여행 지역<input name="region" placeholder="예) 강원 강릉시" required maxlength="40"></label><label>제목<input name="title" required maxlength="80"></label><label>여행 이야기<textarea name="content" rows="6" required maxlength="3000"></textarea></label><label>사진 한 장 첨부 (선택 · 최대 20MB)${upload}</label><p>글과 사진은 누구나 볼 수 있습니다.</p><button class="primary">여행기 게시</button><output role="status"></output></fieldset></form></details>`;
    connect($("writer").querySelector("form"), "stories", () => list());
  } else
    $("writer").innerHTML = account.enabled
      ? '<a href="/auth/">로그인하고 여행기 쓰기 →</a>'
      : "로그인 서비스 설정 후 여행기를 쓸 수 있습니다.";
  const entries = $("entries"),
    more = $("moreStories");
  let cursor = "",
    version = 0;
  async function list(before = "") {
    const request = ++version;
    more.hidden = true;
    try {
      const rows = await api("stories?before=" + encodeURIComponent(before));
      if (request !== version) return;
      if (!before) entries.replaceChildren();
      for (const row of rows) {
        const article = document.createElement("article");
        const date = new Date(Number(row.id.slice(0, 13))).toLocaleDateString(
          "ko-KR",
          { timeZone: "Asia/Seoul" },
        );
        article.innerHTML = `<small>${esc(row.region)} · ${date}</small><h3>${esc(row.title)}</h3>${row.photo ? '<img loading="lazy" alt="여행 사진" src="' + imageUrl(row.id) + '">' : ""}<p>${esc(row.content)}</p>`;
        if (row.removable) {
          const button = document.createElement("button");
          button.className = "outline";
          button.textContent = "삭제";
          button.onclick = async () => {
            if (!confirm("글과 첨부 사진을 삭제할까요?")) return;
            try {
              await api("remove-story", { id: row.id });
              await list();
            } catch {
              alert("삭제하지 못했습니다. 로그인 상태를 확인하세요.");
            }
          };
          article.append(button);
        }
        entries.append(article);
      }
      if (!entries.children.length)
        entries.textContent = "첫 여행 이야기를 남겨 보세요.";
      cursor = rows.at(-1)?.id;
      more.hidden = rows.length < 12;
    } catch {
      if (request === version)
        entries.textContent = "여행기를 불러오지 못했습니다.";
    }
  }
  more.onclick = () => list(cursor);
  list();
}
