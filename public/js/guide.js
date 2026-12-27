import { $, catalog, share } from "./common.js";
import { info } from "./model.js";
$("share").onclick = (e) => share(e.target, location.href);
const i = (await catalog()).find((i) => i.id === Number($("guide").dataset.id));
$("guide").innerHTML = info(i);
