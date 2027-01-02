import { $, api, catalog } from "./common.js";
import { mount } from "./place-admin.js";
import { banners } from "./banners.js";
import { comments } from "./comments.js";
import { boards, storyBody, storyDate, compress } from "./story.js";
import { seasonOf } from "./model.js";

export async function manage(display) {
  const form = $("display");
  const status = form.querySelector("output");
  const inputs = [...form.querySelectorAll("input")];
  if (display)
    for (const input of inputs) {
      if (input.type === "checkbox") input.checked = display[input.name];
      else input.value = display[input.name];
    }
  form.oninput = form.onreset = () =>
    (status.textContent = "저장하면 사이트에 반영됩니다.");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(
      inputs.map((input) => [
        input.name,
        input.type === "checkbox" ? input.checked : input.value.trim(),
      ]),
    );
    const controls = form.querySelectorAll("input,button");
    controls.forEach((control) => (control.disabled = true));
    status.textContent = "저장 중…";
    try {
      await api("display", values);
      status.textContent = "저장했습니다. 홈을 새로고침해 확인하세요.";
    } catch {
      status.textContent =
        "저장하지 못했습니다. 메뉴 이름과 로그인 상태를 확인하세요.";
    } finally {
      controls.forEach((control) => (control.disabled = false));
    }
  };
  $("workspace").hidden = false;
  manageStories();
  const month = Number(
    new Intl.DateTimeFormat("en-US", {
      month: "numeric",
      timeZone: "Asia/Seoul",
    }).format(new Date()),
  );
  const preview = banners(true, seasonOf(month), compress);
  const notice = $("places").querySelector("p");
  notice.textContent = "항목을 불러오는 중…";
  try {
    const items = await catalog(true);
    notice.textContent = "총 " + items.length + "개";
    mount("여행", items);
    if (new URLSearchParams(location.search).has("saved")) {
      $("edit-place").querySelector("output").textContent =
        "저장하고 공개했습니다.";
      const url = new URL(location.href);
      url.searchParams.delete("saved");
      history.replaceState(null, "", url);
    }
  } catch {
    notice.textContent = "항목을 불러오지 못했습니다. 새로고침해 주세요.";
  }
  await preview;
  $("source").remove();
}

function manageStories() {
  const [, list, status, more] = $("moderation").children;
  let cursor = "";
  async function load() {
    more.disabled = true;
    status.textContent = "게시글을 불러오는 중…";
    try {
      const rows = await api("stories?view=manage&before=" + encodeURIComponent(cursor));
      for (const row of rows) {
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        function label() {
          summary.textContent = [row.hidden ? "숨김" : "공개", boards[row.board], storyDate(row), row.title].join(" · ");
        }
        label();
        details.append(summary);
        list.append(details);
        details.ontoggle = () => {
          if (!details.open || details.childElementCount > 1) return;
          const actions = document.createElement("div");
          actions.className = "row";
          actions.innerHTML = '<button class="outline"></button><button class="outline">영구 삭제</button>';
          const [toggle, remove] = actions.children;
          toggle.textContent = row.hidden ? "다시 공개" : "숨기기";
          const body = document.createElement("div");
          body.className = "story-reading";
          body.innerHTML = storyBody(row);
          details.append(actions, body, comments(row.id, !!row.hidden));
          actions.onclick = async event => {
            if (!event.target.matches("button")) return;
            const deleting = event.target === remove;
            if (!confirm(deleting ? "게시글과 첨부 파일, 댓글을 영구 삭제할까요?" :
              row.hidden ? "이 글을 다시 공개할까요?" : "목록과 공유 페이지에서 이 글을 숨길까요?")) return;
            toggle.disabled = remove.disabled = true;
            try {
              if (deleting) {
                await api("remove-story", { id: row.id });
                details.remove();
              } else {
                await api("moderate-story", { id: row.id, hidden: !row.hidden });
                row.hidden = !row.hidden;
                label();
                toggle.textContent = row.hidden ? "다시 공개" : "숨기기";
                details.lastElementChild.replaceWith(comments(row.id, !!row.hidden));
              }
            } catch {
              alert("변경하지 못했습니다. 관리자 로그인을 확인해 주세요.");
            } finally {
              toggle.disabled = remove.disabled = false;
            }
          };
        };
      }
      cursor = rows.at(-1)?.id;
      more.hidden = rows.length < 12;
      status.textContent = list.childElementCount ? "" : "등록된 게시글이 없습니다.";
    } catch {
      status.textContent = "게시글을 불러오지 못했습니다.";
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = load;
  load();
}
