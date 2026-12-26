// Fills in an email. Nothing is sent from the page itself.
const form = document.getElementById("message"), sent = document.getElementById("sent"), link = document.getElementById("address");
let address = "sales@nebulens.dev";
try {
  const given = (await (await fetch("/api/contact")).json()).address;
  if (given.startsWith("https://")) { link.href = given; link.textContent = given; }
  else if (given) { address = given; link.href = "mailto:" + given; link.textContent = given; }
} catch { /* keep the normal address */ }

const wanted = new URLSearchParams(location.search).get("about");
if (wanted && [...form.about.options].some((o) => o.value === wanted)) form.about.value = wanted;

const subject = () => `Groundwork: ${form.about.value}`;
const text = () => `${form.text.value.trim()}\n\n${form.who.value.trim()}${form.company.value.trim() ? `\n${form.company.value.trim()}` : ""}`;
form.addEventListener("submit", (event) => {
  event.preventDefault();
  location.href = `mailto:${address}?subject=${encodeURIComponent(subject())}&body=${encodeURIComponent(text().replaceAll("\n", "\r\n"))}`;
  sent.textContent = `Your email program should open now. Press Send there. If nothing opens, copy the message and send it to ${address}.`;
});
document.getElementById("copy").addEventListener("click", async () => {
  if (!form.reportValidity()) return;
  try {
    await navigator.clipboard.writeText(`To: ${address}\nSubject: ${subject()}\n\n${text()}`);
    sent.textContent = `Copied. Paste it into an email to ${address}.`;
  } catch { sent.textContent = `Your browser didn't allow copying. Please write to ${address}.`; }
});
