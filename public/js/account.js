import { storyBody, editButton } from "./story.js";
import { $, api, catalog } from "./common.js";
import { esc, path } from "./model.js";
async function load() {
  const s = await api("session");
  const page = s.admin ? "/admin/" : "/member/";
  if (!s.user || location.pathname !== page) {
    location.replace(s.user ? page : "/auth/");
    return;
  }
  $("heading").textContent = s.admin ? "관리자 페이지" : "마이페이지";
  $("email").textContent = s.nickname
    ? s.nickname + " 님 · " + s.email
    : s.email;
  $("logout").onclick = async () => {
    try {
      if (s.local) await api("logout", {});
      location.replace(s.access ? "/cdn-cgi/access/logout" : "/");
    } catch {
      $("notice").textContent = "로그아웃하지 못했습니다. 다시 시도해 주세요.";
    }
  };
  $("links").innerHTML = s.admin
    ? '<a href="/#add-place">카테고리 항목 추가</a><a href="/#edit-place">카테고리 항목 수정</a><a href="/#place-settings">항목별 버튼 표시 설정</a><a href="/#covers">메인 배너 사진·문구 관리</a><a href="/?admin=1">여행지 설명 관리</a><a href="/stories/">여행기 관리</a><a href="/?orders=1">주문 및 배송 관리</a>'
    : '<a href="/stories/">여행기 쓰기</a><a href="/?orders=1">내 주문 및 배송 조회</a>';
  if (s.admin) return;
  const [items, stories] = await Promise.all([catalog(), api("my-stories")]);
  $("personal").innerHTML =
    "<h2>저장한 여행지</h2>" +
    (items
      .filter((i) => s.saved.includes(i.id))
      .map((i) => `<a href="${path(i)}">${esc(i.place)} ↗</a>`)
      .join("") || "아직 저장한 여행지가 없습니다.") +
    "<h2>내 여행기 · 최근 30개</h2>" +
    (stories.length ? "" : "아직 작성한 여행기가 없습니다.");
  for (const row of stories) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const body = document.createElement("div");
    function render() {
      summary.textContent = row.region + " · " + row.title;
      body.innerHTML = storyBody(row);
    }
    render();
    details.append(summary, editButton(row, render), body);
    $("personal").append(details);
  }
}
load().catch(
  () =>
    ($("notice").textContent =
      "계정 정보를 불러오지 못했습니다. 새로고침해 주세요."),
);
window.onpageshow = (e) => {
  if (e.persisted) location.reload();
};
