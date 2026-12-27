import { $, api, catalog } from "./common.js";
import { mount } from "./place-admin.js";
import { banners } from "./banners.js";
import { compress } from "./story.js";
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
