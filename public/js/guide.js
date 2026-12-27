import { $, catalog, share } from "./common.js";
import { info, photoUrl, actionsFor } from "./model.js";
const guide = $("guide");
const id = Number(
  guide.dataset.id || new URLSearchParams(location.search).get("id"),
);
$("share").onclick = (e) => share(e.target, location.href);
try {
  const item = (await catalog()).find((i) => i.id === id);
  if (!item) throw Error();
  if (!guide.dataset.id || item.modified) {
    document.title = item.title + " | 철따라";
    document.querySelector("h1").textContent = item.title;
    const img = document.querySelector(".photo");
    img.src = photoUrl(item);
    img.hidden = false;
  }
  $("share").hidden = !actionsFor(item).share;
  guide.innerHTML = info(item);
} catch {
  if (!guide.dataset.id)
    guide.textContent =
      "항목을 불러올 수 없습니다. 주소를 확인하거나 다시 시도해 주세요.";
}
