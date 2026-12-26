// Shows how to reach the seller. Without GROUNDWORK_CONTACT there is nothing to press, and the page says so.
import { el } from "./dom.js";

let address = "";
try { address = (await (await fetch("/api/contact")).json()).address; } catch { /* the text below is shown */ }
for (const place of document.querySelectorAll(".talk-to-us")) {
  place.replaceChildren(address
    ? el("a", { class: "button main", href: address.startsWith("https://") ? address : `mailto:${address}?subject=Groundwork` }, place.dataset.label || "Contact us")
    : el("span", { class: "small" }, "Contact address coming soon"));
}
