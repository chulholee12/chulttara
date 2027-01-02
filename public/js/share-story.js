import { comments } from "./comments.js";
import { share } from "./common.js";
import { storyPath } from "./story.js";

export function shareButton(row) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "outline";
  button.textContent = "공유하기";
  button.onclick = () => share(button, "https://chulttara.com" + storyPath(row.id));
  return button;
}

const slot = document.getElementById("articleShare");
if (slot) {
  slot.parentElement.after(comments(slot.dataset.id));
  slot.replaceWith(shareButton({ id: slot.dataset.id }));
}

// Keep editing, links and sharing available outside the reading area.
for (const type of ["copy", "contextmenu", "dragstart"]) {
  document.addEventListener(type, event => {
    const target = type === "copy" ? document.getSelection()?.anchorNode?.parentElement : event.target;
    if (event.target.closest("textarea,input,[contenteditable],a,button:not(.card-open)") ||
        target?.closest("a,button:not(.card-open)")) return;
    if (target?.closest(".story-reading,#entries .card-open")) event.preventDefault();
  });
}
