import { $, api, signIn } from "./common.js";
const form = $("credentials"),
  fields = form.elements,
  notice = $("notice"),
  button = form.querySelector("button");
const titles = {
  signin: "로그인",
  signup: "회원가입",
  forgot: "비밀번호 찾기",
  verify: "이메일 인증 및 가입 완료",
  reset: "새 비밀번호 설정",
};
let route, token;
function mode() {
  const link = location.hash.match(/^#(verify|reset)=([a-f0-9]{64})$/);
  token = link?.[2];
  route =
    link?.[1] ||
    (["#signup", "#forgot"].includes(location.hash)
      ? location.hash.slice(1)
      : "signin");
  if (link) history.replaceState(null, "", "/auth/");
  const sending = route === "signup" || route === "forgot";
  for (const [field, hidden] of [
    [fields.email, !!token],
    [fields.password, sending],
    [fields.confirm, !token],
  ]) {
    field.disabled = field.parentElement.hidden = hidden;
    field.required = !hidden;
  }
  fields.password.autocomplete = token ? "new-password" : "current-password";
  fields.password.value = fields.confirm.value = "";
  $("heading").textContent = titles[route];
  notice.textContent = sending
    ? "이메일로 받은 링크는 15분 동안 유효합니다."
    : token
      ? "비밀번호를 12~128자로 입력하세요."
      : "";
  button.textContent = sending
    ? route === "signup"
      ? "인증 메일 보내기"
      : "재설정 메일 보내기"
    : titles[route];
  $("switch").textContent =
    route === "signin" ? "처음이신가요? 회원가입" : "로그인으로 돌아가기";
  $("switch").href = route === "signin" ? "#signup" : "#signin";
  $("forgot").hidden = route !== "signin";
}
mode();
window.onhashchange = mode;
const go = (s) => location.replace(s.admin ? "/admin/" : "/member/");
api("session")
  .then((s) => {
    if (s.user && !token) go(s);
    $("access").hidden = !s.access;
  })
  .catch(() => (notice.textContent = "서버 연결을 확인하세요."));
form.onsubmit = async (e) => {
  e.preventDefault();
  const password = fields.password.value;
  if (token && password !== fields.confirm.value) {
    notice.textContent = "비밀번호가 서로 다릅니다.";
    return;
  }
  const action = route;
  button.disabled = true;
  notice.textContent = "처리 중입니다…";
  try {
    if (action === "signin") {
      try {
        await signIn(fields.email.value.trim(), password);
      } catch (error) {
        notice.textContent = error.message;
      }
      return;
    }
    const response = await fetch("/api/" + action, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: fields.email.value.trim(),
        password,
        token,
      }),
    });
    const result = await response.json();
    if (action !== route) return;
    if (response.ok && token) {
      history.replaceState(null, "", "/auth/");
      mode();
      fields.email.focus();
    }
    notice.textContent = result.message;
  } catch {
    notice.textContent = "요청에 실패했습니다. 다시 시도해 주세요.";
  } finally {
    button.disabled = false;
  }
};
