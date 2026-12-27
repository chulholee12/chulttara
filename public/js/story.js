import { esc } from "./model.js";
export function storyBody(row) {
  const url = "/api/image?id=" + encodeURIComponent(row.id);
  const image = (suffix) =>
    '<img loading="lazy" alt="여행 사진" src="' + url + suffix + '">';
  const parts = row.images ? row.content.split("\uFFFC") : [row.content];
  return (
    (row.photo ? image("") : "") +
    parts
      .map(
        (part, i) =>
          (i ? image("&amp;position=" + (i - 1)) : "") +
          (part ? "<p>" + esc(part) + "</p>" : ""),
      )
      .join("")
  );
}

export function writer(root, compress, refresh) {
  root.innerHTML = `<details><summary>여행기 쓰기</summary><form><fieldset>
    <label>여행 지역<input name="region" placeholder="예) 강원 강릉시" required maxlength="40"></label>
    <label>제목<input name="title" required maxlength="80"></label>
    <div>여행 이야기 · 최대 3,000자</div>
    <p>본문에 사진을 붙여넣거나 사진 추가를 눌러 여러 장을 선택하세요. 커서 위치에 들어갑니다.</p>
    <div class="story-body"></div>
    <input type="file" multiple accept="image/jpeg,image/png,image/webp" style="display:none">
    <button type="button" class="outline">사진 추가</button> <span></span> · 장당 20MB 이하
    <p>글과 사진은 누구나 볼 수 있습니다.</p>
    <button class="primary">여행기 게시</button><output role="status"></output>
  </fieldset></form></details>`;
  const form = root.querySelector("form"),
    fieldset = form.querySelector("fieldset"),
    body = form.querySelector(".story-body"),
    picker = form.querySelector("[type=file]"),
    add = form.querySelector("button"),
    status = form.querySelector("output"),
    photos = new Map();
  let active;
  function count() {
    form.querySelector("span").textContent = photos.size + " / 5장";
    add.disabled = photos.size >= 5;
  }
  function paragraph(value) {
    const area = document.createElement("textarea");
    area.rows = 3;
    area.maxLength = 3000;
    area.placeholder = "여행 이야기를 입력하세요.";
    area.setAttribute("aria-label", "여행 이야기");
    area.value = value;
    area.onfocus = () => (active = area);
    area.onpaste = (event) => {
      if (!event.clipboardData?.files.length) return;
      event.preventDefault();
      insert([...event.clipboardData.files]);
    };
    return area;
  }
  function reset() {
    for (const figure of photos.keys())
      URL.revokeObjectURL(figure.querySelector("img").src);
    photos.clear();
    active = paragraph("");
    body.replaceChildren(active);
    count();
  }
  function picture(blob) {
    const figure = document.createElement("figure");
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    img.alt = "첨부할 여행 사진";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "outline";
    remove.textContent = "사진 삭제";
    remove.onclick = () => {
      const before = figure.previousElementSibling,
        after = figure.nextElementSibling;
      const cursor = before.value.length;
      before.value += after.value;
      after.remove();
      figure.remove();
      photos.delete(figure);
      URL.revokeObjectURL(img.src);
      before.focus();
      before.setSelectionRange(cursor, cursor);
      count();
    };
    figure.append(img, remove);
    photos.set(figure, blob);
    return figure;
  }
  async function insert(files) {
    if (!files.length || fieldset.disabled) return;
    if (files.length + photos.size > 5) {
      status.textContent = "사진은 최대 5장까지 추가할 수 있습니다.";
      return;
    }
    const start = active.selectionStart,
      end = active.selectionEnd;
    fieldset.disabled = true;
    status.textContent = "사진 준비 중…";
    try {
      const blobs = [];
      for (const file of files) blobs.push(await compress(file));
      const tail = active.value.slice(end);
      active.value = active.value.slice(0, start);
      for (const [index, blob] of blobs.entries()) {
        const next = paragraph(index === blobs.length - 1 ? tail : "");
        active.after(picture(blob), next);
        active = next;
      }
      count();
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message;
      return;
    } finally {
      fieldset.disabled = false;
    }
    active.focus();
    active.setSelectionRange(0, 0);
  }
  reset();
  add.onclick = () => picker.click();
  picker.onchange = () => {
    const files = [...picker.files];
    picker.value = "";
    insert(files);
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (fieldset.disabled) return;
    const parts = [...body.querySelectorAll("textarea")].map((area) =>
      area.value.replaceAll("\uFFFC", ""),
    );
    const text = parts.join("");
    if (!text.trim() || text.length > 3000) {
      status.textContent = "여행 이야기를 1~3,000자로 입력하세요.";
      return;
    }
    const data = new FormData(form);
    data.set("layout", "inline");
    data.set("content", parts.join("\uFFFC"));
    for (const figure of body.querySelectorAll("figure"))
      data.append("photo", photos.get(figure), "photo.jpg");
    fieldset.disabled = true;
    status.textContent = "저장 중…";
    try {
      const res = await fetch("/api/stories", { method: "POST", body: data });
      if (!res.ok) throw Error();
      form.reset();
      reset();
      status.textContent = "저장했습니다.";
      await refresh();
    } catch {
      status.textContent =
        "저장하지 못했습니다. 로그인 상태와 입력 내용을 확인하세요.";
    } finally {
      fieldset.disabled = false;
    }
  };
}
