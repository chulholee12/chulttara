import { $, api } from "./common.js";
import {
  esc,
  path,
  photoUrl,
  placeLinks,
  pageActions,
  actionsFor,
} from "./model.js";
const demo = [
  {
    id: 2,
    name: "논산 딸기",
    story:
      "한겨울 논산에서는 딸기 농가 체험과 시장 나들이를 함께 계획해 보세요.",
  },
  {
    id: 6,
    name: "정선 봄나물",
    story:
      "정선 장터에서 산나물 이름과 손질법을 물어보고 곤드레밥 한 그릇으로 봄을 만나보세요.",
  },
  {
    id: 9,
    name: "영천 복숭아",
    story:
      "여름 영천 시장에서 수확 시기와 품종에 따라 달라지는 과육의 식감을 비교해 보세요.",
  },
  {
    id: 12,
    name: "청송 사과",
    story: "가을 청송에서 사과를 맛보고 수확과 저장 방법을 알아보세요.",
  },
];
export async function shop(items, account) {
  const panel = $("shop"),
    params = new URLSearchParams(location.search);
  const stories = () =>
    items
      .filter((i) => i.cat === "산지")
      .map(
        (i) =>
          `<article class="producer-story" id="place-${i.id}">${i.photo || !i.custom ? `<img src="${photoUrl(i)}" alt="">` : ""}<small>${esc(i.region)}</small><h3>${esc(i.title)}</h3><p class="place-copy">${esc(actionsFor(i).detail ? i.desc : i.detail)}</p>${placeLinks(i)}${pageActions(i)}${account.admin ? `<button type="button" class="outline edit-place" data-edit-place="${i.id}">항목 수정</button>` : ""}</article>`,
      )
      .join("");
  const products = account.live ? account.products : demo;
  const cart = new Map();
  const cartKey = account.live ? "chulttara-cart" : "chulttara-preview";
  try {
    for (const [id, n] of JSON.parse(sessionStorage.getItem(cartKey) || "[]")) {
      if (
        products.some((p) => p.id === id) &&
        Number.isInteger(n) &&
        n > 0 &&
        n <= 10
      )
        cart.set(id, n);
    }
  } catch {}
  async function orders() {
    try {
      const data = await api("orders");
      $("orders").innerHTML =
        "<h3>주문 및 배송 내역</h3>" +
        (data
          .map(
            (o) =>
              `<p>주문 ${esc(o.key.slice(-8))} · ${new Date(+o.key.split(":")[1]).toLocaleDateString()} · ${o.lines.map((l) => esc(l.name) + " × " + l.qty).join(", ")} · ${esc(o.status)} ${esc(o.tracking || "")} ${account.admin && o.status === "결제 완료" ? '<button class="outline" data-ship="' + o.key + '">송장 등록</button>' : ""}</p>`,
          )
          .join("") || "주문 내역이 없습니다.");
    } catch {
      $("orders").textContent = "주문을 불러오지 못했습니다.";
    }
  }
  function draw() {
    panel.innerHTML = `${$("marketButton") ? "<h2>산지 이야기</h2>" : ""}${stories()}${account.live ? "" : "<p>기획용 상품입니다. 실제 판매 및 결제는 준비 중입니다.</p>"}${products.map((p) => `<article id="product-${p.id}"><h3>${esc(p.name)}</h3><p>${esc(p.story)}</p><p>${esc(p.producer || "생산자 섭외 중")} · ${esc(p.amount != null ? p.amount.toLocaleString() + "원" : "가격 미정")}</p><div class="row"><a class="outline" href="${path(p)}">산지 여행</a><button class="outline" data-add="${p.id}">담기 +</button>${cart.has(p.id) ? '<button class="outline" data-sub="' + p.id + '">빼기 −</button>' : ""}</div></article>`).join("")}<h3>장바구니</h3>${[...cart].map(([id, n]) => esc(products.find((p) => p.id === id).name) + " × " + n).join(" / ") || "담은 상품이 없습니다."}${account.live && cart.size ? "<p>상품 합계 " + [...cart].reduce((sum, [id, n]) => sum + n * products.find((p) => p.id === id).amount, 0).toLocaleString() + "원</p>" : ""}<div class="row">${account.live && cart.size ? (account.user ? '<button class="primary" id="pay">결제 화면으로</button>' : "로그인 후 주문할 수 있습니다.") : ""}${account.user ? '<button class="outline" id="history">주문 조회</button>' : ""}</div><div id="orders"></div>`;
    if (account.admin) {
      panel.insertAdjacentHTML(
        "beforeend",
        '<a id="admin" class="outline" href="/#covers">메인 배너 사진·문구 관리</a><h3>여행 상세 설명 관리</h3><select id="editItem" aria-label="장소">' +
          items
            .map(
              (i) =>
                '<option value="' + i.id + '">' + esc(i.place) + "</option>",
            )
            .join("") +
          '</select><textarea id="edit" aria-label="상세 설명" maxlength="2000"></textarea><button class="primary" id="publish">설명 저장</button>',
      );
      $("editItem").onchange = () => {
        $("edit").value = items.find(
          (i) => i.id === +$("editItem").value,
        ).detail;
      };
      $("editItem").onchange();
    }
  }
  document.addEventListener("place-actions-updated", ({ detail }) => {
    if (detail.cat === "산지") draw();
  });
  panel.onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { add, sub, ship } = b.dataset;
    try {
      if (add || sub) {
        const id = Number(add || sub),
          n = Math.min(10, (cart.get(id) || 0) + (add ? 1 : -1));
        if (n) cart.set(id, n);
        else cart.delete(id);
        try {
          sessionStorage.setItem(cartKey, JSON.stringify([...cart]));
        } catch {}
        draw();
      } else if (b.id === "history") await orders();
      else if (ship) {
        const tracking = prompt("택배사 및 송장번호");
        if (tracking) {
          await api("ship", { key: ship, tracking });
          await orders();
        }
      } else if (b.id === "publish") {
        const id = +$("editItem").value,
          detail = $("edit").value;
        await api("edit", { id, detail });
        items.find((i) => i.id === id).detail = detail;
        alert("저장했습니다.");
      } else if (b.id === "pay") {
        b.disabled = true;
        location.assign(
          (
            await api(
              "checkout",
              [...cart].map(([id, qty]) => ({ id, qty })),
            )
          ).url,
        );
      }
    } catch {
      b.disabled = false;
      alert("처리할 수 없습니다. 설정과 입력 내용을 확인하세요.");
    }
  };
  if ($("marketButton"))
    $("marketButton").onclick = () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) panel.scrollIntoView();
    };
  draw();
  if (
    params.has("product") ||
    params.has("orders") ||
    (account.admin && params.has("admin"))
  ) {
    panel.hidden = false;
    if (account.user && params.has("orders")) await orders();
    (
      $(
        params.has("admin")
          ? "admin"
          : params.has("orders")
            ? "orders"
            : "product-" + params.get("product"),
      ) || panel
    ).scrollIntoView();
  }
}
