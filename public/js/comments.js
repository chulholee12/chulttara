import { api } from "./common.js";

export function comments(id, hidden = false, onChange = () => {}) {
  const section = document.createElement("section");
  section.className = "comments";
  section.innerHTML = `<h3>댓글</h3>
    <form hidden><textarea aria-label="댓글 내용" maxlength="500" required rows="3" placeholder="댓글을 남겨 주세요 (최대 500자)"></textarea>
    <button class="primary">댓글 등록</button></form>
    <a href="/auth/" hidden>로그인하고 댓글 쓰기</a>
    <p role="status"></p><div></div><button class="outline" hidden>이전 댓글 보기</button>`;
  const [, form, login, status, list, more] = section.children;
  const [input, submit] = form.children;
  login.href = "/auth/?comment=" + encodeURIComponent(id);
  let cursor;
  async function load(before) {
    more.disabled = true;
    status.textContent = "댓글을 불러오는 중…";
    try {
      const { rows, signedIn } = await api("comments?id=" + encodeURIComponent(id) + (before ? "&before=" + before : ""));
      form.hidden = hidden || !signedIn;
      login.hidden = hidden || signedIn;
      if (!before) list.replaceChildren();
      for (const row of rows) {
        const item = document.createElement("article");
        const meta = document.createElement("div");
        meta.className = "meta";
        meta.textContent = row.nickname + " · " + new Date(row.created).toLocaleString("ko-KR", {timeZone:"Asia/Seoul"});
        const message = document.createElement("p");
        message.textContent = row.message;
        if (row.removable) {
          const remove = document.createElement("button");
          remove.className = "outline";
          remove.textContent = "댓글 삭제";
          remove.onclick = async () => {
            if (!confirm("이 댓글을 삭제할까요?")) return;
            remove.disabled = true;
            try {
              await api("remove-comment", { id: row.id });
              item.remove();
              onChange(-1);
              if (!list.childElementCount) await load();
            } catch {
              remove.disabled = false;
              status.textContent = "댓글을 삭제하지 못했습니다.";
            }
          };
          meta.append(remove);
        }
        item.append(meta, message);
        list.append(item);
      }
      cursor = rows.at(-1)?.id;
      more.hidden = rows.length < 30;
      status.textContent = list.childElementCount ? "" : "아직 댓글이 없습니다.";
    } catch {
      status.textContent = "댓글을 불러오지 못했습니다.";
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = () => load(cursor);
  form.onsubmit = async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message) {
      status.textContent = "댓글 내용을 입력해 주세요.";
      return;
    }
    submit.disabled = input.disabled = true;
    try {
      await api("comments", { id, message });
      input.value = "";
      onChange(1);
      await load();
    } catch {
      status.textContent = "댓글 등록에 실패했습니다. 로그인 상태를 확인해 주세요.";
    } finally {
      submit.disabled = input.disabled = false;
    }
  };
  load();
  return section;
}
