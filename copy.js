// A Copy button on every command. Without a clipboard (a page without https), there is no button.
import { el } from "./dom.js";

if (navigator.clipboard) for (const box of document.querySelectorAll("pre")) {
  const text = box.textContent, button = el("button", { class: "copy", type: "button" }, "Copy");
  button.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Select it and copy"; }
    setTimeout(() => { button.textContent = "Copy"; }, 2000);
  });
  const row = el("div", { class: "copy-row" });
  box.replaceWith(row);
  row.append(box, button);
}
