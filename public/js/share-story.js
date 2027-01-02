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
if (slot) slot.replaceWith(shareButton({ id: slot.dataset.id }));
