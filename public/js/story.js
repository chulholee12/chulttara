import { esc } from "./model.js";
export const featuredStory = {
  id: "1798874508487-b23440f0-fa48-4870-9832-de313f652eb0",
  path: "/food/miryang-galbi/",
};
export function storyPath(id) {
  return id === featuredStory.id ? featuredStory.path : `/posts/${id}/`;
}
export const boards = {travel:"철따라", food:"맛따라", rest:"길따라", market:"장따라"};
export function currentBoard() {
  const slug = location.pathname.split("/")[1];
  if (slug === "stories") return "rest";
  return Object.hasOwn(boards, slug) ? slug : "";
}
// Consecutive photo markers form one strip. Text or a newline starts a new one.
function storyParts(row) {
  const parts = [];
  if (row.photo) parts.push(["cover"]);
  const text = row.images ? row.content.split("\uFFFC") : [row.content];
  text.forEach((part, i) => {
    if (i) {
      if (!Array.isArray(parts.at(-1))) parts.push([]);
      parts.at(-1).push(i - 1);
    }
    if (part) parts.push(part);
  });
  return parts;
}

// Place images on a percentage grid, reserving enough room for later siblings.
function layout(widths, positions) {
  const starts = [];
  for (let first = 0; first < widths.length;) {
    let end = first,
      remaining = 0;
    while (
      end < widths.length &&
      (end === first || remaining + widths[end] <= 100)
    )
      remaining += widths[end++];
    let left = 0,
      centered = Math.round((100 - remaining) / 2);
    for (let i = first; i < end; i++) {
      const start = Math.max(
        left,
        Math.min(100 - remaining, positions[i] ?? centered),
      );
      starts.push(start);
      left = start + widths[i];
      centered += widths[i];
      remaining -= widths[i];
    }
    first = end;
  }
  return starts;
}
function placement(width, start) {
  return `story-image width-${width} tens-${Math.floor(start / 10)} units-${start % 10}`;
}

export function storyDate(row) {
  return new Date(Number(row.id.slice(0, 13))).toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul",
  });
}

export function storyCard(row) {
  const text = (row.summary || row.content)
    .replaceAll("\uFFFC", " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(text);
  const excerpt =
    chars.length > 100 ? chars.slice(0, 100).join("") + "…" : text;
  const url = "/api/image?id=" + encodeURIComponent(row.id);
  const cover =
    row.photo || row.images
      ? `<img class="photo" loading="lazy" alt="" src="${url}${row.photo ? "" : "&amp;position=" + (row.coverIndex || 0)}">`
      : '<span class="photo story-placeholder" aria-hidden="true"><span class="symbol"></span>철따라 여행기</span>';
  return `${cover}<div class="card-info"><div class="meta">${boards[row.board] || boards.rest} · ${esc(row.region)} · ${storyDate(row)} · 댓글 ${row.commentCount || 0}</div><h3>${esc(row.title)}</h3><p>${esc(excerpt)}</p></div>`;
}

function storyLocation({ address, mapUrl }) {
  const link = mapUrl && /^https:\/\//i.test(mapUrl) && URL.canParse(mapUrl) ? mapUrl : "";
  if (!address && !link) return "";
  const query = encodeURIComponent(address || "");
  return `<section class="story-location" aria-label="게시글 위치">
    ${address ? `<strong>${esc(address)}</strong>
      <iframe loading="lazy" title="${esc(address)} 위치 지도" src="https://www.google.com/maps?q=${query}&amp;hl=ko&amp;output=embed"></iframe>
      <a href="https://map.naver.com/p/search/${query}" target="_blank" rel="noopener noreferrer">네이버 지도에서 보기</a>` : ""}
    ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">공유 지도 열기</a>` : ""}
  </section>`;
}

function setupLocation(form, row) {
  const { address, mapUrl } = form.elements;
  const preview = form.querySelector(".location-preview");
  const clear = form.querySelector(".location-clear");
  const show = form.querySelector(".location-show");
  function update() {
    preview.replaceChildren();
    clear.hidden = show.disabled = !address.value.trim() && !mapUrl.value.trim();
  }
  function render() {
    if (!mapUrl.reportValidity()) return;
    preview.innerHTML = storyLocation({ address: address.value.trim(), mapUrl: mapUrl.value.trim() });
  }
  address.value = row?.address || "";
  mapUrl.value = row?.mapUrl || "";
  address.oninput = mapUrl.oninput = update;
  address.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      render();
    }
  };
  show.onclick = render;
  clear.onclick = () => {
    address.value = mapUrl.value = "";
    update();
    address.focus();
  };
  form.addEventListener("reset", () => queueMicrotask(update));
  update();
  if (row) render();
}

export function storyBody(row) {
  const url = "/api/image?id=" + encodeURIComponent(row.id);
  return storyParts(row)
    .map((part) => {
      if (typeof part === "string") return "<p>" + esc(part) + "</p>";
      const widths = part.map((i) => Number(row.widths?.[i]) || 100);
      const starts = layout(
        widths,
        part.map((i) => row.positions?.[i]),
      );
      const images = part.map((i, index) => {
        const suffix = i === "cover" ? "" : "&amp;position=" + i;
        return `<span class="${placement(widths[index], starts[index])}"><img loading="lazy" alt="여행 사진" src="${url}${suffix}"></span>`;
      });
      return '<span class="photo-strip">' + images.join("") + "</span>";
    })
    .join("") + storyLocation(row);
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
  root.innerHTML = `<details><summary>글쓰기</summary><form><fieldset>
    <label>카테고리<select name="board">${Object.entries(boards).map(([id,name]) => `<option value="${id}">${name}</option>`).join("")}</select></label>
    <label>지역<input name="region" placeholder="예) 강원 강릉시" required maxlength="40"></label>
    <div class="location-editor">
      <strong>위치 · 지도 첨부 <small>(선택)</small></strong>
      <label>주소 또는 장소명<input name="address" maxlength="200" placeholder="예) 부산 동구 중앙대로 206 또는 부산역"></label>
      <p>장소를 입력하면 게시글에 지도가 표시됩니다. 미리보기에서 위치를 확인하세요.</p>
      <label>지도 공유 링크 (선택)<input name="mapUrl" type="url" maxlength="2048" pattern="https://.+" placeholder="네이버 지도·카카오맵 등 https:// 링크" title="https://로 시작하는 링크를 입력하세요."></label>
      <button type="button" class="outline location-show">지도 미리보기</button>
      <button type="button" class="outline location-clear">위치 삭제</button>
      <div class="location-preview" aria-live="polite"></div>
    </div>
    <label>제목<input name="title" required maxlength="80"></label>
    <label>카드 요약 (선택)<input name="summary" maxlength="100" placeholder="비워 두면 본문 앞부분이 표시됩니다."></label>
    <div>여행 이야기 · 최대 3,000자</div>
    <p>사진 파일을 본문에 끌어 놓으세요. 사진을 좌우로 끌어 원하는 위치에 놓고, 테두리의 점으로 크기를 조절하세요.</p>
    <div class="story-body" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="여행 이야기" data-placeholder="여행 이야기를 입력하세요."></div>
    <input type="file" multiple accept="image/jpeg,image/png,image/webp" style="display:none">
    <button type="button" class="outline">사진 추가</button> <span class="photo-count"></span> · 장당 20MB 이하
    <p>첫 사진이 카드에 표시됩니다. 다른 사진을 선택한 뒤 ‘대표 사진으로 지정’을 눌러 바꿀 수 있습니다. 글과 사진은 누구나 볼 수 있습니다.</p>
    <button class="primary">여행기 게시</button><output role="status"></output>
  </fieldset></form></details>`;
  const form = root.querySelector("form"),
    fieldset = form.querySelector("fieldset"),
    body = form.querySelector(".story-body"),
    picker = form.querySelector("[type=file]"),
    add = picker.nextElementSibling,
    status = form.querySelector("output"),
    photos = new WeakMap();
  setupLocation(form, row);
  const board = row ? row.board || "rest" : currentBoard();
  if (board) {
    form.elements.board.value = board;
    form.elements.board.disabled = true;
    if (!row) root.querySelector("summary").textContent = boards[board] + " 글쓰기";
  }
  let caret, beside, cover;
  const pictures = () => [...body.querySelectorAll(".story-photo")];
  function count() {
    const figures = pictures();
    const total = figures.length;
    if (!figures.includes(cover)) cover = figures[0];
    for (const figure of figures) {
      const mark = photos.get(figure).mark;
      mark.textContent =
        figure === cover ? "✓ 대표 사진" : "대표 사진으로 지정";
      mark.setAttribute("aria-pressed", String(figure === cover));
    }
    form.querySelector(".photo-count").textContent = total + " / 5장";
    add.disabled = total >= 5;
  }
  function remember() {
    const selection = window.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (
      body.contains(range.commonAncestorContainer) &&
      !range.startContainer.parentElement?.closest(".photo-group")
    )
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
  body.oninput = (event) => {
    if (event.target === body)
      body.querySelector(".selected")?.classList.remove("selected");
    remember();
    count();
  };
  const indicator = document.createElement("span");
  indicator.className = "photo-drop-line";
  function destination(x, y) {
    indicator.remove();
    const element = document.elementFromPoint(x, y);
    if (!body.contains(element)) return;
    const target = element.closest(".story-photo");
    let left, top, height, before;
    const range = document.createRange();
    if (target) {
      const rect = target.getBoundingClientRect();
      before = x < rect.left + rect.width / 2;
      left = before ? rect.left : rect.right;
      top = rect.top;
      height = rect.height;
      range.setStartAfter(target.closest(".photo-group"));
    } else {
      const group = element.closest(".photo-group");
      if (group) range.setStartAfter(group);
      else {
        const point = document.caretPositionFromPoint?.(x, y);
        const hit = point || document.caretRangeFromPoint?.(x, y);
        const node = point?.offsetNode ?? hit?.startContainer;
        if (
          node &&
          body.contains(node) &&
          !node.parentElement?.closest(".photo-group")
        )
          range.setStart(node, point?.offset ?? hit.startOffset);
        else {
          range.selectNodeContents(body);
          range.collapse(false);
        }
      }
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      left = rect.height ? rect.left : x;
      top = rect.height ? rect.top : y - 12;
      height = rect.height || 24;
    }
    Object.assign(indicator.style, {
      left: left + "px",
      top: top + "px",
      height: height + "px",
    });
    document.body.append(indicator);
    return { target, before, range, x };
  }
  body.ondragover = (event) => {
    event.preventDefault();
    if (event.dataTransfer.types.includes("Files"))
      destination(event.clientX, event.clientY);
  };
  body.ondragleave = (event) => {
    if (!body.contains(event.relatedTarget)) indicator.remove();
  };
  body.ondrop = (event) => {
    event.preventDefault();
    const drop = destination(event.clientX, event.clientY);
    indicator.remove();
    if (drop) insert([...event.dataTransfer.files], drop.target, drop);
  };
  function movePhoto(event, figure) {
    if (event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    const img = event.currentTarget;
    img.setPointerCapture(event.pointerId);
    const strip = figure.parentElement;
    const rect = strip.getBoundingClientRect();
    const original = figure.getBoundingClientRect();
    const grab = (event.clientX - original.left) / original.width;
    const state = photos.get(figure);
    const width = Number(state.slider.value);
    const position = state.position;
    const movingWidth = width === 100 ? 60 : width;
    const startY = event.clientY + window.scrollY;
    let preview,
      drop,
      scrollFrame,
      horizontal = false;
    function restore() {
      state.position = position;
      state.resize(width);
    }
    function track(x, y) {
      const over = document.elementFromPoint(x, y);
      const within = over?.closest(".story-photo");
      const bounds = strip.getBoundingClientRect();
      const sameLine =
        (y >= bounds.top && y <= bounds.bottom) ||
        Math.abs(y + window.scrollY - startY) < 18;
      if (
        sameLine &&
        x >= bounds.left - 16 &&
        x <= bounds.right + 16 &&
        (!within || within === figure)
      ) {
        horizontal = true;
        preview.hidden = true;
        indicator.remove();

        state.position = Math.round(
          ((x - bounds.left) / rect.width) * 100 - grab * movingWidth,
        );
        state.resize(movingWidth);
        return;
      }
      if (horizontal) restore();
      horizontal = false;
      preview.hidden = false;
      drop = destination(x, y);

      const speed = y < 40 ? -12 : y > window.innerHeight - 40 ? 12 : 0;
      if (!speed || !body.isConnected) return;
      const last = window.scrollY;
      window.scrollBy(0, speed);
      if (window.scrollY !== last)
        scrollFrame = requestAnimationFrame(() => track(x, y));
    }
    img.onpointermove = (move) => {
      if (!preview) {
        if (
          Math.hypot(
            move.clientX - event.clientX,
            move.clientY - event.clientY,
          ) < 5
        )
          return;
        preview = img.cloneNode();
        preview.className = "photo-drag-preview";
        document.body.append(preview);
      }
      preview.style.left = move.clientX + 12 + "px";
      preview.style.top = move.clientY + 12 + "px";
      cancelAnimationFrame(scrollFrame);
      track(move.clientX, move.clientY);
    };
    function cleanup() {
      cancelAnimationFrame(scrollFrame);
      preview?.remove();
      indicator.remove();
      img.onpointermove = img.onpointerup = img.onlostpointercapture = null;
    }
    img.onlostpointercapture = () => {
      if (horizontal) restore();
      cleanup();
    };
    img.onpointerup = () => {
      img.releasePointerCapture(event.pointerId);
      cleanup();
      if (horizontal) {
        state.position = state.start;
        selectPhoto(figure);
        return;
      }
      if (!drop || drop.target === figure) return;
      const old = figure.parentElement;
      const group = old.parentElement;
      const { target, before, range } = drop;
      if (target) {
        const strip = target.parentElement;
        if (before) target.before(figure);
        else target.after(figure);
        if (old !== strip) fit(strip);
      } else {
        state.resize(movingWidth);
        state.position = Math.round(
          ((drop.x - rect.left) / rect.width) * 100 - grab * movingWidth,
        );
        range.insertNode(groupOf([figure]));
        state.position = state.start;
      }
      if (!old.childElementCount) group.remove();
      else if (old !== figure.parentElement) selectPhoto(old.firstElementChild);
      selectPhoto(figure);
    };
  }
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
  function groupOf(figures) {
    const group = document.createElement("span");
    group.className = "photo-group";
    group.contentEditable = "false";
    const strip = document.createElement("span");
    strip.className = "photo-strip";
    strip.append(...figures);
    group.append(strip);
    selectPhoto(figures[0]);
    return group;
  }
  function selectPhoto(figure) {
    const strip = figure.parentElement;
    const group = strip.parentElement;
    arrange(strip);
    body.querySelector(".selected")?.classList.remove("selected");
    strip.querySelector(".selected")?.classList.remove("selected");
    figure.classList.add("selected");
    group.querySelector(".photo-controls")?.remove();
    const { controls, split } = photos.get(figure);
    split.hidden = !figure.previousElementSibling;
    group.append(controls);
  }
  function arrange(strip) {
    const figures = [...strip.children];
    const states = figures.map((item) => photos.get(item));
    const widths = states.map((item) => Number(item.slider.value));
    const starts = layout(
      widths,
      states.map((item) => item.position),
    );
    figures.forEach((item, i) => {
      states[i].start = starts[i];
      item.className =
        "story-photo " +
        placement(widths[i], starts[i]) +
        (item.classList.contains("selected") ? " selected" : "");
    });
  }
  function fit(strip) {
    const width = Math.floor(20 / strip.childElementCount) * 5;
    for (const item of strip.children) photos.get(item).resize(width);
  }
  function picture(blob, width = 100, position) {
    const figure = document.createElement("span");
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
    function resize(size) {
      slider.value = size;
      if (figure.parentElement) arrange(figure.parentElement);
      value.textContent = slider.value + "%";
      slider.setAttribute("aria-valuetext", "본문 너비의 " + value.textContent);
    }
    slider.oninput = () => resize(slider.value);
    resize(width);
    function button(label, action) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "outline";
      btn.textContent = label;
      btn.onclick = action;
      return btn;
    }
    figure.append(img);
    for (const direction of ["se", "s", "sw", "w", "nw", "n", "ne", "e"]) {
      const handle = document.createElement("span");
      handle.className = "resize-handle " + direction;
      handle.setAttribute("aria-hidden", "true");
      handle.onpointerdown = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const initial = Number(slider.value);
        const full = figure.parentElement.getBoundingClientRect().width;
        const ratio = img.clientWidth / Math.max(1, img.clientHeight);
        handle.setPointerCapture(event.pointerId);
        handle.onpointermove = (move) => {
          const dx =
            (move.clientX - event.clientX) * (direction.includes("w") ? -1 : 1);
          const dy =
            (move.clientY - event.clientY) *
            (direction.includes("n") ? -1 : 1) *
            ratio;
          const horizontal = direction === "e" || direction === "w";
          const vertical = direction === "n" || direction === "s";
          const delta = vertical
            ? dy
            : horizontal || Math.abs(dx) >= Math.abs(dy)
              ? dx
              : dy;
          resize(Math.round((initial + (delta / full) * 100) / 5) * 5);
        };
        handle.onlostpointercapture = () => {
          handle.onpointermove = null;
        };
      };
      figure.append(handle);
    }
    img.onpointerdown = (event) => movePhoto(event, figure);
    img.draggable = false;
    figure.onclick = () => selectPhoto(figure);
    const remove = button("사진 삭제", () => {
      const strip = figure.parentElement;
      const group = strip.parentElement;
      const range = document.createRange();
      range.setStartBefore(group);
      range.collapse(true);
      figure.remove();
      if (strip.childElementCount) selectPhoto(strip.firstElementChild);
      else group.remove();
      count();
      focusAt(range);
    });
    const append = button("옆에 추가", () => {
      beside = figure;
      picker.click();
    });
    const split = button("줄 나누기", () => {
      const strip = figure.parentElement;
      const group = strip.parentElement;
      const rest = [...strip.children].slice(
        [...strip.children].indexOf(figure),
      );
      group.after("\n", groupOf(rest));
      selectPhoto(strip.firstElementChild);
    });
    const mark = button("대표 사진으로 지정", () => {
      cover = figure;
      count();
    });
    controls.append("크기", slider, value, mark, append, split, remove);

    photos.set(figure, {
      blob,
      slider,
      resize,
      controls,
      split,
      position,
      mark,
    });
    return figure;
  }
  function precedingGroup(range) {
    let node = range.startContainer;
    if (node === body) node = body.childNodes[range.startOffset - 1];
    else {
      if (
        node.nodeType !== Node.TEXT_NODE ||
        node.data.slice(0, range.startOffset).replaceAll("\u200B", "")
      )
        return;
      node = node.previousSibling;
    }
    while (
      node?.nodeType === Node.TEXT_NODE &&
      !node.data.replaceAll("\u200B", "")
    )
      node = node.previousSibling;
    return node?.classList?.contains("photo-group") ? node : null;
  }
  async function insert(files, target, drop) {
    if (!files.length || fieldset.disabled) return;
    if (files.length + pictures().length > 5) {
      status.textContent = "사진은 최대 5장까지 추가할 수 있습니다.";
      return;
    }
    const range = drop?.range ?? caret?.cloneRange() ?? document.createRange();
    if (!body.contains(range.commonAncestorContainer)) {
      range.selectNodeContents(body);
    }
    range.collapse(false);
    const adjacent = target?.closest(".photo-group") || precedingGroup(range);
    fieldset.disabled = true;
    body.inert = true;
    status.textContent = "사진 준비 중…";
    try {
      const blobs = [];
      for (const file of files) blobs.push(await compress(file));
      const figures = blobs.map((blob) => picture(blob));
      const anchor = document.createTextNode("\u200B");
      if (adjacent && body.contains(adjacent)) {
        const strip = adjacent.firstElementChild;
        if (target && drop?.before) target.before(...figures);
        else if (target) target.after(...figures);
        else strip.append(...figures);
        fit(strip);
        selectPhoto(figures[0]);
        adjacent.after(anchor);
      } else {
        const group = groupOf(figures);
        fit(group.firstElementChild);
        const fragment = document.createDocumentFragment();
        fragment.append(group, anchor);
        range.insertNode(fragment);
        if (drop && figures.length === 1) {
          const bounds = group.firstElementChild.getBoundingClientRect();
          const item = photos.get(figures[0]);
          item.position = Math.round(
            ((drop.x - bounds.left) / bounds.width) * 100 - 30,
          );
          item.resize(60);
          item.position = item.start;
        }
      }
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
    form.elements.summary.value = row.summary || "";
    for (const part of storyParts(row)) {
      if (typeof part === "string") body.append(part);
      else
        body.append(
          groupOf(
            part.map((i) =>
              picture(String(i), row.widths?.[i], row.positions?.[i]),
            ),
          ),
          "\u200B",
        );
    }
    cover = pictures()[row.coverIndex || 0];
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
  add.onclick = () => {
    beside = null;
    picker.click();
  };
  picker.onchange = () => {
    const files = [...picker.files];
    picker.value = "";
    insert(files, beside);
    beside = null;
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (fieldset.disabled) return;
    const copy = body.cloneNode(true);
    copy
      .querySelectorAll(".photo-group")
      .forEach((item) =>
        item.replaceWith(
          "\uFFFC".repeat(item.querySelectorAll(".story-photo").length),
        ),
      );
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
    data.set("board", form.elements.board.value);
    data.set("layout", "inline");
    data.set("coverIndex", String(Math.max(0, pictures().indexOf(cover))));
    data.set("content", content);
    if (row) data.set("id", row.id);
    for (const figure of pictures()) {
      const { blob: item, slider } = photos.get(figure);
      data.append("width", slider.value);
      data.append("position", photos.get(figure).start);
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
      if (board) form.elements.board.value = board;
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
