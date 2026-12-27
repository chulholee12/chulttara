import { esc } from "./model.js";
export function storyBody(row) {
  const url = "/api/image?id=" + encodeURIComponent(row.id);
  const image = (suffix, index) => {
    const width = Number(row.widths?.[index]) || 100;
    return `<img class="story-image width-${width}" loading="lazy" alt="여행 사진" src="${url}${suffix}">`;
  };
  const parts = row.images ? row.content.split("\uFFFC") : [row.content];
  return (
    (row.photo ? image("", 0) : "") +
    parts
      .map(
        (part, i) =>
          (i ? image("&amp;position=" + (i - 1), i - 1) : "") +
          (part ? "<p>" + esc(part) + "</p>" : ""),
      )
      .join("")
  );
}

export async function compress(file) {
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
export function editButton(row, refresh) {
  const button = document.createElement("button");
  button.className = "outline";
  button.textContent = "수정";
  button.onclick = () => {
    const editor = document.createElement("div");
    editor.className = "journal";
    button.after(editor);
    button.hidden = true;
    function close() {
      editor.remove();
      button.hidden = false;
      button.focus();
    }
    writer(
      editor,
      compress,
      (updated) => {
        Object.assign(row, updated);
        refresh();
        close();
      },
      row,
      close,
    );
  };
  return button;
}

export function writer(root, compress, refresh, row, cancel) {
  root.innerHTML = `<details><summary>여행기 쓰기</summary><form><fieldset>
    <label>여행 지역<input name="region" placeholder="예) 강원 강릉시" required maxlength="40"></label>
    <label>제목<input name="title" required maxlength="80"></label>
    <div>여행 이야기 · 최대 3,000자</div>
    <p>본문에 사진을 붙여넣거나 사진 추가를 눌러 여러 장을 선택하세요. 커서 위치에 들어갑니다.</p>
    <div class="story-body" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="여행 이야기" data-placeholder="여행 이야기를 입력하세요."></div>
    <input type="file" multiple accept="image/jpeg,image/png,image/webp" style="display:none">
    <button type="button" class="outline">사진 추가</button> <span class="photo-count"></span> · 장당 20MB 이하
    <p>글과 사진은 누구나 볼 수 있습니다.</p>
    <button class="primary">여행기 게시</button><output role="status"></output>
  </fieldset></form></details>`;
  const form = root.querySelector("form"),
    fieldset = form.querySelector("fieldset"),
    body = form.querySelector(".story-body"),
    picker = form.querySelector("[type=file]"),
    add = form.querySelector("button"),
    status = form.querySelector("output"),
    photos = new WeakMap();
  let caret;
  const pictures = () => [...body.querySelectorAll(".story-photo")];
  function count() {
    const total = pictures().length;
    form.querySelector(".photo-count").textContent = total + " / 5장";
    add.disabled = total >= 5;
  }
  function remember() {
    const selection = window.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (body.contains(range.commonAncestorContainer))
      caret = range.cloneRange();
  }
  function focusAt(range) {
    body.focus();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    remember();
  }
  body.onblur = body.onmouseup = body.onkeyup = remember;
  body.oninput = () => {
    remember();
    count();
  };
  body.ondrop = (event) => event.preventDefault();
  body.onpaste = (event) => {
    if (!event.clipboardData?.files.length) return;
    event.preventDefault();
    remember();
    insert([...event.clipboardData.files]);
  };
  function reset() {
    body.replaceChildren();
    caret = null;
    count();
  }
  function picture(blob, width = 100) {
    const figure = document.createElement("span");
    figure.className = "story-photo";
    figure.contentEditable = "false";
    figure.draggable = false;
    const img = new Image();
    if (typeof blob !== "string") {
      img.onload = img.onerror = () => URL.revokeObjectURL(img.src);
    }
    img.src =
      typeof blob === "string"
        ? "/api/image?id=" +
          encodeURIComponent(row.id) +
          (blob === "cover" ? "" : "&position=" + blob)
        : URL.createObjectURL(blob);
    img.alt = "첨부할 여행 사진";
    const controls = document.createElement("span");
    controls.className = "photo-controls";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "20";
    slider.max = "100";
    slider.step = "5";
    slider.value = width;
    slider.setAttribute("aria-label", "사진 너비");
    const value = document.createElement("span");
    function resize() {
      img.className = "story-image width-" + slider.value;
      value.textContent = slider.value + "%";
      slider.setAttribute("aria-valuetext", "본문 너비의 " + value.textContent);
    }
    slider.oninput = resize;
    resize();
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "outline";
    remove.textContent = "사진 삭제";
    img.draggable = false;
    remove.onclick = () => {
      const range = document.createRange();
      range.setStartBefore(figure);
      range.collapse(true);
      figure.remove();
      count();
      focusAt(range);
    };
    controls.append("크기", slider, value, remove);
    figure.append(img, controls);
    photos.set(figure, blob);
    return figure;
  }
  async function insert(files) {
    if (!files.length || fieldset.disabled) return;
    if (files.length + pictures().length > 5) {
      status.textContent = "사진은 최대 5장까지 추가할 수 있습니다.";
      return;
    }
    const range = caret?.cloneRange() ?? document.createRange();
    if (!body.contains(range.commonAncestorContainer)) {
      range.selectNodeContents(body);
    }
    range.collapse(false);
    fieldset.disabled = true;
    body.inert = true;
    status.textContent = "사진 준비 중…";
    try {
      const blobs = [];
      for (const file of files) blobs.push(await compress(file));
      const fragment = document.createDocumentFragment();
      // Leave a typing position between consecutive photos and after the last one.
      for (const blob of blobs) fragment.append(picture(blob), "\u200B");
      const anchor = fragment.lastChild;
      range.insertNode(fragment);
      range.setStart(anchor, 1);
      range.collapse(true);
      count();
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message;
      return;
    } finally {
      body.inert = false;
      fieldset.disabled = false;
    }
    focusAt(range);
  }
  reset();
  if (row) {
    root.querySelector("details").open = true;
    root.querySelector("summary").textContent = "여행기 수정";
    form.elements.region.value = row.region;
    form.elements.title.value = row.title;
    const parts = row.images ? row.content.split("\uFFFC") : [row.content];
    if (row.photo) body.append(picture("cover"));
    parts.forEach((part, i) => {
      if (i) body.append(picture(String(i - 1), row.widths?.[i - 1]));
      body.append(part || "\u200B");
    });
    count();
    form.querySelector(".primary").textContent = "수정 저장";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "outline";
    close.textContent = "취소";
    close.onclick = () => {
      reset();
      cancel();
    };
    status.before(close);
    form.elements.title.focus();
  }
  add.onpointerdown = remember;
  add.onclick = () => picker.click();
  picker.onchange = () => {
    const files = [...picker.files];
    picker.value = "";
    insert(files);
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (fieldset.disabled) return;
    const copy = body.cloneNode(true);
    copy
      .querySelectorAll(".story-photo")
      .forEach((item) => item.replaceWith("\uFFFC"));
    const content = copy.textContent.replaceAll("\u200B", "");
    const text = content.replaceAll("\uFFFC", "");
    if (
      pictures().length > 5 ||
      content.split("\uFFFC").length !== pictures().length + 1
    ) {
      status.textContent =
        "사진은 사진 추가 버튼으로 최대 5장까지 넣어 주세요.";
      return;
    }
    if (!text.trim() || text.length > 3000) {
      status.textContent = "여행 이야기를 1~3,000자로 입력하세요.";
      return;
    }
    const data = new FormData(form);
    data.set("layout", "inline");
    data.set("content", content);
    if (row) data.set("id", row.id);
    for (const figure of pictures()) {
      data.append("width", figure.querySelector("input").value);
      const item = photos.get(figure);
      if (typeof item === "string") data.append("photo", item);
      else data.append("photo", item, "photo.jpg");
    }
    fieldset.disabled = true;
    body.inert = true;
    status.textContent = "저장 중…";
    try {
      const res = await fetch("/api/stories", { method: "POST", body: data });
      if (!res.ok) throw Error();
      if (row) {
        const updated = await res.json();
        reset();
        refresh(updated);
        return;
      }
      form.reset();
      reset();
      status.textContent = "저장했습니다.";
      await refresh();
    } catch {
      status.textContent =
        "저장하지 못했습니다. 로그인 상태와 입력 내용을 확인하세요.";
    } finally {
      body.inert = false;
      fieldset.disabled = false;
    }
  };
}
