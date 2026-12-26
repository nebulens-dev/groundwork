// Buttons that lead to the seller. A link given in GROUNDWORK_CONTACT, such as a booking page, comes first.
import { el } from "./dom.js";

let address = "";
try { address = (await (await fetch("/api/contact")).json()).address; } catch { /* the contact page still works */ }
for (const place of document.querySelectorAll(".talk-to-us")) {
  const about = place.dataset.about, page = "contact.html" + (about ? "?about=" + encodeURIComponent(about) : "");
  place.replaceChildren(el("a", { class: "button main", href: address.startsWith("https://") ? address : page }, place.dataset.label || "Contact us"));
}
