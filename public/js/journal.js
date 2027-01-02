import { comments } from "./comments.js";
import { shareButton } from "./share-story.js";
import { $, api } from "./common.js";
import { esc } from "./model.js";
import { banners } from "./banners.js";
import {
  featuredStory, boards, currentBoard, storyDate,
  storyCard,
  storyBody,
  writer,
  compress,
  editButton,
} from "./story.js";

export function journal(account, current) {
  const board = currentBoard();
  const travelDiary = location.pathname.startsWith("/stories/");
  if (board) {
    $("stories").querySelector("h2").textContent = board === "rest" ? "여행기" : boards[board] + " 게시판";
    const actions = document.createElement("div");
    actions.className = "row board-links";
    actions.innerHTML = '<a class="outline" href="#stories">게시글 보기</a>';
    if (board === "rest") {
      const link = actions.querySelector("a");
      link.textContent = travelDiary ? "산책과 휴식" : "여행기 보기";
      link.href = travelDiary ? "/rest/" : "/stories/";
    }
    const write = document.createElement("a");
    write.className = "primary";
    write.href = account.user ? "#writer" : "/auth/";
    write.textContent = account.user ? "글쓰기" : "로그인하고 글쓰기";
    if (account.user) write.onclick = () => { $("writer").querySelector("details").open = true; };
    actions.append(write);
    document.querySelector(".category-intro").append(actions);
  }
  const home = !!$("covers");
  if (home) banners(false, current, compress);
  const entries = $("entries"),
    more = $("moreStories");
  const reader = $("storyReader"),
    content = $("storyContent");
  if (home) $("stories").querySelector("h2").textContent = "최근 게시글";
  if (account.user) {
    writer($("writer"), compress, () => {
      $("writer").querySelector("details").open = false;
      return list();
    });
    if (location.hash === "#writer") {
      $("writer").querySelector("details").open = true;
      $("writer").scrollIntoView();
    }
  } else
    $("writer").innerHTML = account.enabled
      ? '<a href="/auth/">로그인하고 글쓰기 →</a>'
      : "로그인 서비스 설정 후 여행기를 쓸 수 있습니다.";

  function dismiss() {
    if (
      (content.querySelector(".reader-actions form") || content.querySelector(".comments textarea")?.value) &&
      !confirm("작성 중인 내용을 저장하지 않고 닫을까요?")
    )
      return;
    reader.close();
  }
  reader.querySelector("button").onclick = dismiss;
  reader.oncancel = (event) => {
    event.preventDefault();
    dismiss();
  };
  reader.onclick = (event) => {
    if (event.target === reader) dismiss();
  };
  reader.onclose = () => content.replaceChildren();

  function card(row) {
    const article = document.createElement("article");
    article.className = "card";
    const open = document.createElement("button");
    open.className = "card-open";
    open.setAttribute("aria-haspopup", "dialog");
    open.innerHTML = storyCard(row);
    const reply = document.createElement("button");
    reply.className = "story-reply";
    reply.type = "button";
    reply.setAttribute("aria-haspopup", "dialog");
    function updateReply() {
      reply.textContent = "댓글 " + (row.commentCount || 0) + "개 · 댓글 쓰기";
      reply.setAttribute("aria-label", row.title + " 게시물 " + reply.textContent);
    }
    updateReply();
    article.append(open, reply);
    open.onclick = () => showStory(false);
    reply.onclick = () => showStory(true);
    function showStory(jumpToComments) {
      const display = document.createElement("div");
      display.className = "story-reading";
      const actions = document.createElement("div");
      actions.className = "reader-actions";
      actions.append(shareButton(row));
      const discussion = comments(row.id, false, delta => {
        row.commentCount = Math.max(0, (row.commentCount || 0) + delta);
        updateReply();
      });
      content.replaceChildren(display, actions, discussion);
      function render() {
        display.innerHTML = `<div class="meta">${esc(row.region)} · ${storyDate(row)}</div><h2 id="storyTitle">${esc(row.title)}</h2>${storyBody(row)}`;
      }
      render();
      if (row.id === featuredStory.id) {
        const link = document.createElement("a");
        link.href = featuredStory.path;
        link.className = "outline";
        link.textContent = "원문 페이지 열기";
        actions.append(link);
      }
      if (row.editable)
        actions.append(
          editButton(row, () => {
            open.innerHTML = storyCard(row);
            render();
            reader.scrollTop = 0;
          }),
        );
      if (row.removable) {
        const button = document.createElement("button");
        button.className = "outline";
            updateReply();
        button.textContent = "삭제";
        button.onclick = async () => {
          if (!confirm("글과 댓글, 첨부 파일을 영구 삭제할까요?")) return;
          try {
            await api("remove-story", { id: row.id });
            reader.close();
            await list();
          } catch {
            alert("삭제하지 못했습니다. 로그인 상태를 확인하세요.");
          }
        };
        actions.append(button);
      }
      reader.showModal();
      reader.scrollTop = 0;
      if (jumpToComments) {
        discussion.tabIndex = -1;
        discussion.focus();
        discussion.scrollIntoView();
      }
    }
    return article;
  }

  let cursor = "",
    version = 0;
  async function list(before = "") {
    const request = ++version;
    more.hidden = true;
    try {
      const rows = await api(
        home
          ? "stories?view=home"
          : "stories?board=" + board + "&before=" + encodeURIComponent(before),
      );
      if (request !== version) return;
      if (!before) entries.replaceChildren();
      for (const row of rows) entries.append(card(row));
      if (!entries.children.length)
        entries.textContent = "첫 게시글을 남겨 보세요.";
      cursor = rows.at(-1)?.id;
      more.hidden = home || rows.length < 12;
    } catch {
      if (request === version)
        entries.textContent = "여행기를 불러오지 못했습니다.";
    }
  }
  more.onclick = () => list(cursor);
  list();
}
