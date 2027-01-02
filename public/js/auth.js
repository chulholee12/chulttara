import { $, api, signIn } from "./common.js";
import { storyPath } from "./story.js";

const post = new URLSearchParams(location.search).get("comment");
const destination = /^\d{13}-[a-f0-9-]{36}$/.test(post)
  ? storyPath(post) + "#comments"
  : undefined;
const form = $("credentials"),
  fields = form.elements,
  notice = $("notice"),
  button = form.querySelector("button");
const titles = {
  signin: "로그인",
  signup: "회원가입",
  forgot: "비밀번호 찾기",
  reset: "새 비밀번호 설정",
};
let route,
  token,
  recoveryEnabled = true;
function mode() {
  const link = location.hash.match(/^#(reset)=([a-f0-9]{64})$/);
  token = link?.[2];
  route =
    link?.[1] ||
    (["#signup", "#forgot"].includes(location.hash)
      ? location.hash.slice(1)
      : "signin");
  if (link) history.replaceState(null, "", "/auth/");
  const signup = route === "signup",
    sending = route === "forgot";
  $("signupFields").hidden = $("signupFields").disabled = !signup;
  fields.terms.checked = fields.privacy.checked = false;
  fields.nickname.value = "";
  for (const [field, hidden] of [
    [fields.email, !!token],
    [fields.password, sending],
    [fields.confirm, !token && !signup],
  ]) {
    field.disabled = field.parentElement.hidden = hidden;
    field.required = !hidden;
  }
  fields.password.minLength = route === "signin" ? 1 : 12;
  fields.password.placeholder = route === "signin" ? "비밀번호 입력" : fields.password.minLength + "~128자";
  fields.password.autocomplete =
    token || signup ? "new-password" : "current-password";
  fields.password.value = fields.confirm.value = "";
  $("heading").textContent = titles[route];
  notice.textContent = sending
    ? recoveryEnabled
      ? "이메일로 받은 링크는 15분 동안 유효합니다."
      : "현재 비밀번호 재설정 메일 발송이 설정되지 않았습니다."
    : signup
      ? "메일 인증 없이 가입됩니다. 본인의 이메일을 정확히 입력하세요."
      : token
        ? "비밀번호를 12~128자로 입력하세요."
        : "";
  button.disabled = sending && !recoveryEnabled;
  button.textContent = sending
    ? "재설정 메일 보내기"
    : signup
      ? "회원가입 완료"
      : titles[route];
  $("switch").textContent =
    route === "signin" ? "처음이신가요? 회원가입" : "로그인으로 돌아가기";
  $("switch").href = route === "signin" ? "#signup" : "#signin";
  $("forgot").hidden = route !== "signin";
}
mode();
window.onhashchange = mode;
api("session")
  .then((s) => {
    if (s.user && !token) location.replace(destination || "/");
    recoveryEnabled = s.recoveryEnabled !== false;
    if (route === "forgot" && !recoveryEnabled) mode();
    $("access").hidden = !s.access;
  })
  .catch(() => (notice.textContent = "서버 연결을 확인하세요."));
form.onsubmit = async (e) => {
  e.preventDefault();
  const password = fields.password.value;
  if ((token || route === "signup") && password !== fields.confirm.value) {
    notice.textContent = "비밀번호가 서로 다릅니다.";
    return;
  }
  const action = route;
  button.disabled = true;
  notice.textContent = "처리 중입니다…";
  try {
    if (action === "signin") {
      try {
        await signIn(fields.email.value.trim(), password, destination);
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
        ...(action === "signup"
          ? {
              nickname: fields.nickname.value.trim(),
              confirm: fields.confirm.value,
              terms: fields.terms.checked,
              privacy: fields.privacy.checked,
            }
          : {}),
      }),
    });
    const result = await response.json();
    if (action !== route) return;
    if (response.ok && (token || action === "signup")) {
      history.replaceState(null, "", destination ? "/auth/?comment=" + post : "/auth/");
      mode();
      (action === "signup" ? fields.password : fields.email).focus();
    }
    notice.textContent = result.message;
  } catch {
    notice.textContent = "요청에 실패했습니다. 다시 시도해 주세요.";
  } finally {
    button.disabled = route === "forgot" && !recoveryEnabled;
  }
};
