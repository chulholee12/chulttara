import { mergeCatalog } from "./model.js";

export const $ = (id) => document.getElementById(id);
export async function api(route, data) {
  const r = await fetch(
    "/api/" + route,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  if (!r.ok) throw Error("요청 실패 " + r.status);
  return r.json();
}
export async function catalog(strict = false) {
  const items = await (await fetch("/data/items.json")).json();
  const [edits, places] = await Promise.all([
    strict ? api("edits") : api("edits").catch(() => ({})),
    strict ? api("places") : api("places").catch(() => []),
  ]);
  return mergeCatalog(items, places, edits);
}
export async function share(button, url) {
  try {
    if (navigator.share) await navigator.share({ url });
    else {
      await navigator.clipboard.writeText(url);
      button.textContent = "링크 복사 완료";
    }
  } catch (e) {
    if (e.name !== "AbortError") prompt("링크 복사", url);
  }
}

export async function signIn(email, password, destination) {
  const response = await fetch("/api/signin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).catch(() => null);
  const result = await response?.json().catch(() => null);
  if (!response?.ok)
    throw Error(
      result?.message || "로그인 요청에 실패했습니다. 다시 시도해 주세요.",
    );
  const session = await api("session").catch(() => null);
  if (!session?.user)
    throw Error("로그인 상태를 확인할 수 없습니다. 쿠키 설정을 확인하세요.");
  location.replace(destination || (session.admin ? "/admin/" : "/"));
}
