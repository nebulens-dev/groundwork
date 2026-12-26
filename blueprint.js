// The drawing of an environment. It reads only the settings, so it always matches what will be built.
import { el, icon } from "./dom.js";

const PLANE = { aws: "EKS control plane", azure: "AKS control plane", gcp: "GKE control plane", onprem: "K3s control plane" };
export const gatewaysOf = (spec) => (spec.cloud || "aws") === "aws" && spec.tier === "prod" ? 3 : 1;

const sizes = {};  // cloud -> size -> machine type, given once by the page
export const learnSizes = (clouds) => Object.entries(clouds).forEach(([key, c]) => { sizes[key] = Object.fromEntries(Object.entries(c.sizes).map(([k, v]) => [k, v.split(" (")[0]])); });

const MOST = 8;  // more machines than this are counted, not drawn

/** look: planned (dashed), building (moving), built (solid), failed, gone */
export function blueprint(spec, regions, look = "planned", small = false) {
  if (spec.container) return app(spec, regions, look, small);
  const own = spec.cloud === "onprem", zones = spec.tier === "prod" ? 3 : 2, max = Math.max(spec.min_nodes, spec.max_nodes);
  const open = spec.admin_cidrs.length > 0, type = spec.machine || sizes[spec.cloud]?.[spec.node_size] || "";
  const control = Math.min(max, spec.tier === "prod" ? 3 : 1);  // own servers: the first ones run the control plane
  const machines = Array.from({ length: Math.min(max, MOST) }, (_, i) => own
    ? { name: `Server ${i + 1}`, about: i < control ? "Control plane" : "Worker", spare: false }
    : { name: `Machine ${i + 1}`, about: i < spec.min_nodes ? [type, `zone ${(i % zones) + 1}`].filter(Boolean).join(" · ") : spec.cloud === "aws" ? "Only if you scale up" : "Added when busy", spare: i >= spec.min_nodes });
  const words = own ? `K3s on ${max} of your own servers, ${control} running the control plane.`
    : `${spec.tier === "prod" ? "Production" : "Development"} environment in ${regions[spec.region]}: ${zones} zones, ${spec.min_nodes} to ${max} machines, cluster API ${open ? "open to chosen addresses" : "private"}.`;
  const attrs = { class: `blueprint ${look}` + (small ? " small" : ""), role: "img", "aria-label": words };
  if (small) return el("figure", attrs, el("div", { class: "net" }, el("div", { class: "plane" }, icon("cube")), el("span", { class: "link" }), el("div", { class: "grid" }, machines.map((m) => el("i", { class: m.spare ? "spare" : "" })))));
  const gates = gatewaysOf(spec);
  return el("figure", attrs, el("div", { class: "net" },
    el("div", { class: "net-head" }, icon(own ? "server" : "network"), el("strong", {}, own ? "Your servers" : "Private network"), el("span", {}, own ? `${max} in total` : `${spec.vpc_cidr} · ${regions[spec.region]}`)),
    el("div", { class: "flowline" },
      el("div", { class: "gate" }, el("span", { class: "round" }, icon(own ? "rules" : open ? "connect" : "lock")), el("small", {}, own ? "Your firewall" : open ? spec.admin_cidrs.length > 1 ? `${spec.admin_cidrs.length} addresses` : spec.admin_cidrs[0] : "Private")),
      el("span", { class: "link" + (open || own ? "" : " cut") }),
      el("div", { class: "plane" }, icon("cube"), el("div", {}, el("strong", {}, PLANE[spec.cloud || "aws"]), el("small", {}, "Kubernetes API"))),
      el("span", { class: "link" }),
      el("div", { class: "workers" }, el("div", { class: "grid" }, machines.map((m) => el("div", { class: "node" + (m.spare ? " spare" : "") }, icon("chip"), el("div", {}, el("strong", {}, m.name), el("small", {}, m.about))))),
        max > MOST ? el("small", { class: "more" }, `and ${max - MOST} more`) : null)),
    own ? null : el("div", { class: "net-foot" }, icon("out"), `Way out to the internet: ${gates} ${spec.cloud === "gcp" ? "Cloud NAT" : gates > 1 ? "NAT gateways" : "NAT gateway"}${gates > 1 ? ", one in each zone" : ""}`)));
}

function app(spec, regions, look, small) {
  const c = spec.container, zones = spec.tier === "prod" ? 3 : 2, open = c.visitors.includes("0.0.0.0/0"), name = c.image.split("/").pop() || "your image";
  const list = Array.from({ length: Math.min(c.copies, MOST) }, (_, i) => i + 1);
  const attrs = { class: `blueprint ${look}` + (small ? " small" : ""), role: "img", "aria-label": `${c.copies} running from ${name} behind a load balancer in ${regions[spec.region]}, open to ${open ? "everyone" : "chosen addresses"}.` };
  if (small) return el("figure", attrs, el("div", { class: "net" }, el("div", { class: "plane" }, icon("network")), el("span", { class: "link" }), el("div", { class: "grid" }, list.map(() => el("i")))));
  return el("figure", attrs, el("div", { class: "net" },
    el("div", { class: "net-head" }, icon("network"), el("strong", {}, "Your app's network"), el("span", {}, `${spec.vpc_cidr} · ${regions[spec.region]}`)),
    el("div", { class: "flowline" },
      el("div", { class: "gate" }, el("span", { class: "round" }, icon(open ? "connect" : "lock")), el("small", {}, open ? "Everyone" : c.visitors.length === 1 ? c.visitors[0] : c.visitors.length ? `${c.visitors.length} addresses` : "Chosen addresses")),
      el("span", { class: "link" }),
      el("div", { class: "plane" }, icon("network"), el("div", {}, el("strong", {}, "Load balancer"), el("small", {}, "http, port 80"))),
      el("span", { class: "link" }),
      el("div", { class: "workers" }, el("div", { class: "grid" }, list.map((n) => el("div", { class: "node" }, icon("box"), el("div", {}, el("strong", {}, `Copy ${n}`), el("small", {}, name))))),
        c.copies > MOST ? el("small", { class: "more" }, `and ${c.copies - MOST} more`) : null)),
    el("div", { class: "net-foot" }, icon("rules"), `Copies are spread over ${zones} zones. Only the load balancer can reach them.`)));
}

export const lookOf = (env) => ({
  draft: "planned", planning: "planned", awaiting_approval: env.exists_in_aws ? "built" : "planned",
  applying: "building", ready: "built", checking: "built", failed: env.exists_in_aws ? "failed" : "planned", destroyed: "gone",
}[env.status]);
