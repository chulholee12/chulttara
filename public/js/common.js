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
export async function catalog() {
  const items = await (await fetch("/data/items.json")).json();
  const edits = await api("edits").catch(() => ({}));
  return items.map((i) => ({ ...i, ...edits[i.id] }));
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
