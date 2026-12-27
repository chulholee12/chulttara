import { $, api } from "./common.js";
import { esc } from "./model.js";

import { banners } from "./banners.js";
import { storyBody, writer, compress, editButton } from "./story.js";
export function journal(account, current) {
  if ($("covers")) banners(account.admin, current, compress);
  if (account.user) {
    writer($("writer"), compress, () => list());
    if (location.hash === "#writer") {
      $("writer").querySelector("details").open = true;
      $("writer").scrollIntoView();
    }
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
        const display = document.createElement("div");
        article.append(display);
        function render() {
          display.innerHTML = `<small>${esc(row.region)} · ${date}</small><h3>${esc(row.title)}</h3>${storyBody(row)}`;
        }
        render();
        if (row.editable) article.append(editButton(row, render));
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
