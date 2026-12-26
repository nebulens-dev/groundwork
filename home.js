// The public page. The drawing and prices come from the same settings and estimate the app uses.
import { el } from "./dom.js";
import { blueprint, gatewaysOf } from "./blueprint.js";
import { readIdea } from "./idea.js";

const $ = (id) => document.getElementById(id);
const money = (n) => "$" + n.toLocaleString("en-US");
function drawCode(inputs) {
  const lines = Object.entries(inputs).flatMap(([k, v]) => ["  ", el("b", {}, k), " = ", el("i", {}, JSON.stringify(v)), "\n"]);
  $("code").replaceChildren("inputs = {\n", ...lines, "}");
}

const ask = async (spec) => {
  const res = await fetch("/api/estimate", { method: "POST", headers: { "x-groundwork": "1", "content-type": "application/json" }, body: JSON.stringify({ ...spec, name: spec.name || "my-cluster", connection_id: "preview" }) });
  if (!res.ok) throw new Error();
  return res.json();
};

const CLOUDS = [["aws", "AWS"], ["azure", "Azure"], ["gcp", "Google Cloud"]];
async function drawClouds(text, chosen, mine) {
  const boxed = readIdea(text).container;
  $("compare").querySelector("h2").textContent = boxed ? "One container, one price" : "The same cluster on three clouds";
  if (boxed) { $("clouds").replaceChildren(el("p", {}, "Docker containers run on AWS only for now. Describe a cluster to compare three clouds.")); return; }
  const found = await Promise.all(CLOUDS.map(([key]) => ask(readIdea(text, key))));
  if (mine !== turn) return;
  const lowest = Math.min(...found.map((f) => f.cost.monthly_min_usd));
  $("clouds").replaceChildren(...CLOUDS.map(([key, label], i) => el("article", { class: key === chosen ? "here" : "" },
    el("header", {}, el("span", { class: "badge " + key }, { aws: "AWS", azure: "AZ", gcp: "GCP" }[key]), el("strong", {}, label),
      key === chosen ? el("span", { class: "chip on" }, "Your sentence") : found[i].cost.monthly_min_usd === lowest ? el("span", { class: "chip good" }, "Lowest") : null),
    el("p", { class: "cash" }, money(found[i].cost.monthly_min_usd), el("small", {}, " /month")),
    el("p", { class: "small" }, `${found[i].service} in ${found[i].place}, ${found[i].inputs.min_nodes} × ${found[i].inputs.instance_type}`))));
}

let turn = 0, timer;
async function update() {
  const mine = ++turn, text = $("idea").value, spec = readIdea(text), own = spec.cloud === "onprem";
  try {
    const { cost, inputs, place, cloud, service } = await ask(spec);
    if (mine !== turn) return;
    $("price").textContent = "Nothing is built until you say yes";
    $("aws").textContent = money(cost.monthly_min_usd);
    $("cloud").textContent = `${cloud}, each month`;
    $("where").textContent = own ? "Your servers" : `${service} · ${place}`;
    $("scene").replaceChildren(blueprint({ ...spec, machine: inputs.instance_type }, { [spec.region]: place }, "planned"));
    $("guess").textContent = own ? "No cloud bill on your own servers" : `About ${money(cost.monthly_min_usd)} a month on ${cloud}${cost.monthly_max_usd > cost.monthly_min_usd ? `, up to ${money(cost.monthly_max_usd)}${spec.cloud === "aws" ? " if you scale up" : " when busy"}` : ""}`;
    drawCode(inputs);
    const box = spec.container, facts = box ? [[box.copies, box.copies > 1 ? "copies" : "copy"], [spec.tier === "prod" ? 3 : 2, "zones"], [1, "load balancer"]] : own ? [[spec.min_nodes, spec.min_nodes > 1 ? "servers" : "server"], [spec.tier === "prod" ? 3 : 1, "running the control plane"]]
      : [[spec.tier === "prod" ? 3 : 2, "zones"], [`${spec.min_nodes} to ${spec.max_nodes}`, "machines"], [gatewaysOf(spec), spec.cloud === "gcp" ? "Cloud NAT" : gatewaysOf(spec) > 1 ? "NAT gateways" : "NAT gateway"]];
    $("facts").replaceChildren(...facts.map(([n, label]) => el("div", {}, el("dt", {}, label), el("dd", {}, String(n)))));
    await drawClouds(text, spec.cloud, mine);
  } catch { if (mine === turn) $("price").textContent = "The estimate isn't available right now"; }
}

$("idea").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(update, 200); });
$("idea").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("ask").requestSubmit(); } });
$("ask").addEventListener("submit", (e) => { e.preventDefault(); sessionStorage.setItem("idea", $("idea").value.trim()); location.href = "app.html"; });
$("chips").replaceChildren(...["Azure production in London", "Google dev in India, 6 machines", "Production on our own 3 servers", "Docker container nginx:1.29"].map((t) =>
  el("button", { type: "button", onclick: () => { $("idea").value = t; update(); } }, t)));
update();
