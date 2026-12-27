import { add, el, icon } from "./dom.js";
import { blueprint, learnSizes, lookOf } from "./blueprint.js";
import { CONTAINER, EXAMPLE, readIdea } from "./idea.js";
import { buildSteps, resourceList, summaryLine } from "./resources.js";
import { APP, SAMPLE_PROGRESS, sample, sampleApp, STAGES } from "./sample.js";

const $ = (id) => document.getElementById(id);
let state = null;
let view = {};              // hooks of the page on screen: update() and poll()
let carry = null;           // form values kept while switching cloud
let idea = null;            // settings read from a sentence, handed to the designer
let wiped = false;          // after "Delete my data" the page stops asking the app
let question = "";          // a question that waits until an AI key is added
const lastMessage = {};     // chat id -> last message id shown

// ---------- helpers ----------

async function api(path, method = "GET", body) {
  const res = await fetch("/api" + path, {
    method,
    headers: { "x-groundwork": "1", ...(body ? { "content-type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401) { location.href = "/login"; throw new Error("Please sign in."); }
  const data = await res.json().catch(() => ({ error: "The app sent an unexpected reply." }));
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 7000);
}

// Runs an action from a button or form and shows any problem.
const act = (fn) => async (event) => {
  event?.preventDefault?.();
  const button = event?.submitter || event?.currentTarget;
  const lock = button instanceof HTMLButtonElement;
  if (lock) { button.disabled = true; button.classList.add("busy"); }
  try { await fn(event); await refresh(); }
  catch (error) { toast(error.message); }
  finally { if (lock) { button.disabled = false; button.classList.remove("busy"); } }
};
const copy = (text) => act(async () => { await navigator.clipboard.writeText(text); toast("Copied."); });

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part) =>
    part.startsWith("**") && part.length > 4 ? el("strong", {}, part.slice(2, -2))
      : part.startsWith("`") && part.length > 2 ? el("code", {}, part.slice(1, -1)) : part);
}

function formatted(text) {
  const box = el("div", { class: "bubble" });
  let list = null;
  for (const line of text.split("\n")) {
    const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (item) {
      if (!list) box.append((list = el("ul")));
      list.append(el("li", {}, inline(item[1])));
      continue;
    }
    list = null;
    const heading = line.match(/^#+\s+(.*)/);
    if (heading) box.append(el("p", {}, el("strong", {}, inline(heading[1]))));
    else if (line.trim()) box.append(el("p", {}, inline(line)));
  }
  return box;
}

const money = (n) => "$" + n.toLocaleString("en-US");
const costText = (c) => !c.monthly_max_usd ? "No cloud bill" : c.monthly_min_usd === c.monthly_max_usd ? money(c.monthly_min_usd) : `${money(c.monthly_min_usd)} to ${money(c.monthly_max_usd)}`;
const STATUS = {
  draft: "Design saved", planning: "Planning", awaiting_approval: "Needs your approval",
  applying: "Building", ready: "Ready", failed: "Needs attention", destroyed: "Deleted", checking: "Checking",
};
const sick = (env) => env.status === "ready" && !!env.health && !env.health.error && env.health.bad >= 3;
const statusText = (env) => sick(env) ? "Not healthy" : env.status === "applying" && env.plan?.kind === "destroy" ? "Deleting" : STATUS[env.status];
const pill = (env) => el("span", { class: "pill " + (sick(env) ? "failed" : env.status) }, statusText(env));

const BADGE = { aws: "AWS", azure: "AZ", gcp: "GCP", onprem: "OWN" };
const crumbs = (list) => el("nav", { class: "crumbs", "aria-label": "You are here" }, list.map(([label, href], i) => [i ? el("span", { "aria-hidden": "true" }, "/") : null, href ? el("a", { href }, label) : el("span", {}, label)]));

// The public demo has no state.ai: nobody should type a real key there.
const brain = () => state.ai?.choices.find((c) => c.id === state.ai.active);

async function askAgents(text) {
  const { id } = await api("/chats", "POST");
  await api(`/chats/${id}/messages`, "POST", { text });
  location.hash = "#chat/" + id;
}

// ---------- top bar ----------

function topbar() {
  const here = location.hash || "#home";
  const link = (href, label) => el("a", { href, "aria-current": here.split("/")[0] === href ? "page" : null }, icon(href.slice(1)), label);
  $("top").replaceChildren(
    el("a", { class: "brand", href: "#home" }, el("img", { src: "icon.svg", alt: "" }), "Groundwork"),
    link("#home", "Home"), link("#new", "Design"), link("#templates", "Templates"), isOwner() ? link("#connect", "Cloud accounts") : "", state.ai && isOwner() ? link("#key", "AI key") : "", link("#rules", "Rules"), link("#activity", "Activity"), state.me ? link("#team", "Team") : "", link("#example", "Example"), link("#plan", state.edition.pro ? "Plan: Pro" : "Plan: Free"),
    el("span", { class: "status" + (state.agents_ready ? " on" : "") }, state.agents_ready ? `Agents ready (${brain()?.label || "Claude"})` : state.ai ? "Agents need an AI key" : "Agents are off in the demo"),
    state.login ? el("a", { href: "./", onclick: async (e) => { e.preventDefault(); await api("/logout", "POST").catch(() => {}); location.href = "/"; } }, state.me?.name ? `Sign out ${state.me.name}` : "Sign out") : "");
}

// ---------- shared: prompt box ----------

function promptBox(label, onSend, button) {
  const input = el("textarea", { rows: 1, placeholder: label, "aria-label": label, maxLength: 8000 });
  const form = el("form", { class: "prompt", onsubmit: act(async () => {
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    await onSend(text);
    input.value = "";
  }) }, input, el("div", { class: "row" }, el("span", { class: "small" }, "Never paste keys or passwords"), el("button", { class: "main", type: "submit" }, button)));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  return { form, input };
}

// ---------- home ----------

function homePage() {
  const page = el("div"), picture = el("div"), lists = el("div", { class: "wrap" });
  const start = async (text) => {
    if (state.agents_ready) return askAgents(text);
    if (state.ai) { question = text; location.hash = "#key"; return; }
    idea = { ...readIdea(text), sentence: text };
    location.hash = "#new";
  };
  const box = promptBox("Describe the environment you need", start, state.ai || state.agents_ready ? "Ask the agents" : "Design it");
  const first = el("div");
  const draw = () => {
    const typed = box.input.value.trim(), empty = !state.environments.some((e) => e.status !== "destroyed");
    picture.hidden = !typed && !empty;
    picture.replaceChildren(el("p", { class: "small" }, typed ? "Preview of what you typed. Nothing is built." : "Example of what you can get. Nothing is built."), blueprint(typed ? readIdea(typed) : EXAMPLE, state.regions, "planned"));
  };
  box.input.addEventListener("input", draw);
  box.input.value = sessionStorage.getItem("idea") || "";  // typed on the public page
  sessionStorage.removeItem("idea");
  draw();
  const chips = el("div", { class: "row chips" }, ["Small dev cluster on AWS", "Production cluster on Azure", "Docker container nginx:1.29"].map((t) =>
    el("button", { type: "button", onclick: () => { box.input.value = t; draw(); box.input.focus(); } }, t)));
  add(page,
    el("div", { class: "wrap" },
      el("header", { class: "page-head" },
        el("div", {}, el("h1", {}, "Environments"), el("p", { class: "small" }, "Nothing is built until you approve the plan.")),
        el("div", { class: "row" }, el("a", { class: "button", href: "#example" }, "See an example"), el("a", { class: "button main", href: "#new" }, "New environment"))),
      el("div", { class: "ask" }, first, box.form, chips, picture)),
    lists);

  view.update = once(() => [state.environments.map(steady), state.chats, state.connections, state.agents_ready], () => {
    const live = state.environments.filter((e) => e.status !== "destroyed");
    lists.replaceChildren();
    draw();
    first.replaceChildren(state.ai && !state.agents_ready && !isOwner() ? el("div", { class: "note plain" }, "The agents need an AI key. Ask an owner to add it.") : state.ai && !state.agents_ready ? el("div", { class: "note plain" }, el("strong", {}, "First, add your AI key. "), `The agents work with ${state.ai.choices.map((c) => c.label).join(", ")}. `,
      el("div", { class: "row" }, el("a", { class: "button main", href: "#key" }, "Add your AI key"), el("a", { class: "button", href: "#new" }, "Design without AI"))) : "");
    const count = (status) => live.filter((e) => e.status === status).length;
    const running = live.filter((e) => e.status === "ready").reduce((sum, e) => sum + (e.cost?.monthly_min_usd || 0), 0);
    add(lists,
      live.length ? el("div", { class: "tiles" },
        [["Environments", live.length], ["Ready", count("ready")], ["Waiting for you", count("awaiting_approval")], ["Monthly cost of ready ones", money(running) + "+"]]
          .map(([label, value]) => el("div", { class: "tile" }, el("span", {}, label), el("b", {}, value)))) : null,
      live.length ? environmentList(live) : null,
      oldVersions(live),
      running_now(live),
      state.connections.length && state.agents_ready ? null : el("section", { class: "section" }, el("h2", {}, "Finish setting up"),
        el("ol", { class: "steps" },
          el("li", { class: state.connections.length ? "done" : "" }, el("h3", {}, "Connect a cloud"),
            el("p", { class: "small" }, "Groundwork gets temporary access. It never asks for your keys."),
            state.connections.length ? null : el("a", { class: "button main", href: "#connect" }, "Connect an account")),
          el("li", { class: state.agents_ready ? "done" : "" }, el("h3", {}, "Add your AI key"),
            state.ai ? el("p", { class: "small" }, "Bring your own key (BYOK). You pay the AI company directly. Designing works without it.") : el("p", { class: "small" }, "In the real app you add your own key for Claude, OpenAI, Gemini, Grok or OpenRouter. This demo has no place for a key, so never type one here."),
            state.ai && !state.agents_ready ? el("a", { class: "button main", href: "#key" }, "Add a key") : null),
          el("li", { class: live.length ? "done" : "" }, el("h3", {}, "Design an environment"),
            el("p", { class: "small" }, "Pick a region and size, and see the cost change as you go."),
            live.length ? null : el("a", { class: "button", href: "#new" }, "Open the designer")))),
      state.chats.length ? el("section", { class: "section" }, el("h2", {}, "Chats"),
        el("div", { class: "lines" }, state.chats.map((c) => el("a", { href: "#chat/" + c.id }, el("span", {}, c.title),
          c.busy ? el("span", { class: "small" }, "Working") : null)))) : null);
  });
  return page;
}

// Runs draw() only when the data it depends on has changed, so typing and scrolling are never lost.
function once(data, draw) {
  let shown;
  return () => {
    const key = JSON.stringify(data());
    if (key !== shown) { shown = key; draw(); }
  };
}

// ---------- Kubernetes support ----------

const day = (iso) => new Date(iso + "T12:00:00").toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" });
function supportLine(s) {
  if (s.state === "unknown") return s.text;
  return s.state === "over" ? `Normal support for Kubernetes ${s.version} ended on ${day(s.ends)}. ${s.text}`
    : `Kubernetes ${s.version} has normal support until ${day(s.ends)}, ${s.days} days from now. ${s.text}`;
}
const upgrade = (env) => act(async () => { await api(`/environments/${env.id}/upgrade`, "POST"); location.hash = "#env/" + env.id; });

function oldVersions(all) {
  const old = all.filter((e) => ["over", "soon"].includes(e.support?.state) && e.spec.cloud !== "gcp");  // Google upgrades by itself
  if (!old.length) return null;
  return el("section", { class: "section" }, el("h2", {}, "Kubernetes versions that need you"),
    el("ul", { class: "rows alerts" }, old.map((e) => el("li", {},
      el("div", {}, el("a", { href: "#env/" + e.id }, e.name), el("p", { class: "small" }, supportLine(e.support))),
      e.support.upgrade_to && e.status === "ready" ? el("button", { onclick: upgrade(e) }, `Plan upgrade to ${e.support.upgrade_to}`) : null))));
}

function support(env) {
  const s = env.support;
  if (!s) return null;
  return el("div", { class: "note" + ({ over: " bad", ok: " plain", unknown: " plain" }[s.state] || "") }, supportLine(s), " ",
    el("a", { href: s.source, target: "_blank", rel: "noopener noreferrer" }, "Official dates"), `, read on ${day(s.checked)}.`,
    s.upgrade_to && env.status === "ready" ? el("div", { class: "row" }, el("button", { type: "button", onclick: upgrade(env) }, `Plan upgrade to ${s.upgrade_to}`)) : null);
}

// ---------- what exists right now ----------

function running_now(all) {
  const up = all.filter((e) => e.exists_in_aws && Object.keys(e.resources || {}).length);
  if (!up.length) return null;
  return el("section", { class: "section" }, el("h2", {}, "What is running"),
    el("div", { class: "running" }, up.map((e) => el("article", { class: "sheet" },
      el("header", { class: "row" }, el("h3", {}, el("a", { href: "#env/" + e.id }, e.name)), pill(e),
        el("span", { class: "small" }, `${e.service} in ${state.regions[e.spec.region]}, ${costText(e.cost)} a month`)),
      el("div", { class: "cols" }, blueprint(e.spec, state.regions, lookOf(e)),
        e.spec.cloud === "onprem" ? el("p", {}, "K3s on " + e.servers.join(", ")) : resourceList(e.resources, e.spec))))));
}

// ---------- list of environments ----------

const shown = { filter: "all", search: "" };  // kept while the page refreshes
const FILTERS = {
  all: ["All", () => true],
  ready: ["Ready", (e) => e.status === "ready"],
  waiting: ["Needs approval", (e) => e.status === "awaiting_approval"],
  working: ["Working", (e) => ["planning", "applying", "checking"].includes(e.status)],
  failed: ["Needs attention", (e) => e.status === "failed" || sick(e)],
  draft: ["Designs", (e) => e.status === "draft"],
};
const when = (seconds) => new Date(seconds * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

function environmentList(all) {
  const body = el("ul", { class: "rows" }), chips = el("div", { class: "filters", role: "group", "aria-label": "Show by status" });
  function draw() {
    const words = shown.search.toLowerCase();
    const rows = all.filter(FILTERS[shown.filter][1]).filter((e) => `${e.name} ${state.clouds[e.spec.cloud].label} ${state.regions[e.spec.region]}`.toLowerCase().includes(words));
    chips.replaceChildren(...Object.entries(FILTERS).map(([key, [label, match]]) =>
      el("button", { type: "button", "aria-pressed": String(shown.filter === key), onclick: () => { shown.filter = key; draw(); } }, label, el("b", {}, String(all.filter(match).length)))));
    rows.sort((a, b) => (b.status === "awaiting_approval") - (a.status === "awaiting_approval"));  // what waits for you comes first
    body.replaceChildren(...rows.map((e) => el("li", {}, el("a", { href: "#env/" + e.id },
      el("span", { class: "badge " + e.spec.cloud }, BADGE[e.spec.cloud]),
      el("span", {}, el("strong", {}, e.name), el("small", { class: "small" }, `${state.regions[e.spec.region]} · ${e.spec.tier === "prod" ? "Production" : "Development"} · ${amount(e.spec)}`)),
      pill(e),
      el("span", { class: "cost" }, costText(e.cost), el("small", {}, e.cost.monthly_max_usd ? "a month, estimated" : "")),
      el("span", { class: "open" }, e.status === "awaiting_approval" ? "Review plan →" : "Open →")))));
    if (!rows.length) body.append(el("li", { class: "none" }, "Nothing matches."));
  }
  const search = el("input", { type: "search", placeholder: "Search by name, cloud or region", "aria-label": "Search environments", value: shown.search,
    oninput: (e) => { shown.search = e.target.value; draw(); } });
  draw();
  return el("section", { class: "section" },
    el("div", { class: "toolbar" }, chips, search),
    body);
}

function history(env) {
  if (!env.runs?.length) return null;
  const said = { ready: "Waiting for approval", planning: "Planning", applying: "Running", applied: "Finished", failed: "Plan failed", apply_failed: "Stopped with an error", superseded: "Not used" };
  return el("section", { class: "history" }, el("h2", {}, "Run history"),
    el("ol", {}, env.runs.map((r) => {
      const changes = r.counts && Object.entries(r.counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ");
      return el("li", { class: r.status },
        el("div", {}, el("strong", {}, r.kind === "destroy" ? "Delete" : "Build"), el("span", {}, said[r.status] || r.status)),
        el("div", { class: "small" }, when(r.created), changes ? `, ${changes}` : "", r.by_timer ? ", started by the delete timer" : r.approved ? (r.approved_by ? `, approved by ${r.approved_by === state.me?.name ? "you" : r.approved_by}` : state.me?.id ? ", approved" : ", approved by you") : "",
          r.approved && !["applying"].includes(r.status) ? [" ", el("a", { href: `/api/plans/${r.id}/record`, download: "" }, "Download record")] : null));
    })));
}

// ---------- environment ----------

function track(env) {
  const destroy = env.plan?.kind === "destroy" && env.plan.status !== "superseded";
  const steps = ["Design", "Plan", "Approve", destroy ? "Delete" : "Build", destroy ? "Deleted" : "Ready"];
  const failed = env.status === "failed";
  const now = failed ? (env.plan?.status === "apply_failed" ? 3 : 1)
    : { draft: 0, planning: 1, awaiting_approval: 2, applying: 3, ready: 5, checking: 5, destroyed: 5 }[env.status];
  const moving = ["planning", "applying"].includes(env.status);
  return el("ol", { class: "track", "aria-label": "Progress: " + statusText(env) }, steps.map((s, i) =>
    el("li", { class: i < now ? "done" : i === now ? "now" + (moving ? " moving" : "") + (failed ? " bad" : "") : "" }, s)));
}

const isOwner = () => !state.me || state.me.role === "owner";
const mayApprove = () => state.me?.role !== "planner";  // the app checks this again itself

function decision(env) {
  const plan = env.plan;
  if (!plan || plan.status === "superseded" || env.status === "draft") return null;
  if (plan.summary.error) return el("div", { class: "note bad" }, plan.summary.error);
  if (plan.status === "apply_failed") return el("div", { class: "note bad stack" }, el("strong", {}, "The last run stopped before it finished"), env.problem ? el("p", {}, env.problem) : null,
    el("p", {}, `Some of it may already be built, and then it costs money. Planning again continues from where it stopped.${env.problem ? "" : " The technical log shows the reason."}`),
    env.exists_in_aws ? el("p", {}, "If you don't need it, delete it under Manage.") : null);
  if (plan.status !== "ready") return null;
  const s = plan.summary, total = Object.values(s.counts).reduce((a, b) => a + b, 0), deleting = plan.kind === "destroy";
  const typed = s.needs_name && el("input", { placeholder: env.name, autocomplete: "off", spellcheck: false });
  const own = env.spec.cloud === "onprem";
  const words = own ? { create: "servers to set up", update: "settings to update", replace: "to replace", delete: "servers to clean" }
    : { create: "to create", update: "to change", replace: "to replace", delete: "to delete" };
  const costChange = s.cost_before && costText(s.cost_before) !== costText(env.cost) ? `${costText(s.cost_before)} now, ${costText(env.cost)} after this` : `${costText(env.cost)} a month`;
  return el("form", {
    class: "decide" + (s.needs_name ? " removes" : ""),
    onsubmit: act(() => api(`/plans/${plan.id}/approve`, "POST", { confirm_name: typed ? typed.value.trim() : "" })),
  },
    el("h2", {}, deleting ? "Delete this environment?" : s.upgrade_to && total ? `Upgrade Kubernetes to ${s.upgrade_to}` : !total ? "Nothing to change" : env.exists_in_aws ? "This is what will change" : "This is what will be created"),
    total ? el("div", { class: "counts" }, Object.entries(s.counts).filter(([, n]) => n).map(([k, n]) =>
      el("div", { class: k === "delete" || k === "replace" ? "gone" : "" }, el("b", {}, String(n)), words[k])))
      : el("p", {}, "Everything already matches this design."),
    s.impact ? meaning(s.impact) : null,
    s.steps?.length ? el("ul", { class: "types" }, s.steps.map((t) => el("li", {}, t))) : null,
    total && !own ? resourceList(s.types, env.spec) : null,
    deleting || !total ? null : softwareBox(env, s.software),
    s.findings.map((f) => el("div", { class: "note" }, f)),
    total && !deleting && !own ? el("p", {}, "Estimated cost: ", el("strong", {}, costChange)) : null,
    typed ? el("label", {}, `Type ${env.name} to confirm`, typed) : null,
    el("h3", {}, mayApprove() ? "Do you want to proceed?" : "Waiting for someone who can approve"),
    mayApprove() ? null : el("p", { class: "small" }, "You can plan, but not build or delete. Ask an owner or approver to open this page."),
    el("div", { class: "row answers" },
      !mayApprove() ? null : el("button", { class: "go", type: "submit" }, deleting ? "Yes, delete it" : total ? (env.exists_in_aws ? "Yes, make the changes" : "Yes, build it") : "Yes"),
      el("button", { type: "button", class: "no", onclick: act(() => api(`/plans/${plan.id}/cancel`, "POST")) }, "No, go back")),
    el("p", { class: "small" }, deleting ? "Everything in this environment is removed. This can't be undone."
      : own ? "Installing starts right away. This plan is valid for one hour." : "Cloud charges start when building begins. This plan is valid for one hour."));
}

const LEVEL = { safe: "Low risk", careful: "Be careful", danger: "Data will be lost" };
function meaning(impact) {
  return el("div", { class: "meaning " + impact.level }, el("strong", {}, LEVEL[impact.level]),
    el("ul", {}, impact.points.map((p) => el("li", { class: p.level }, p.text))));
}

const CHECKED = { fingerprint: "Checked against a fingerprint", version: "Fixed version", machine: "On the machine that runs Groundwork", maker: "Chosen by your cloud", yours: "Your image" };
const openUses = {};  // environment id and part -> open, kept while the page refreshes

/** What gets installed and what does the work, before a person says yes. Plans from older versions don't have the list. */
function softwareBox(env, uses) {
  if (!uses) return null;
  const part = (key, title, text) => {
    const id = `${env.id}/${key}`;
    const box = el("details", { open: openUses[id] ?? false, ontoggle: () => { openUses[id] = box.open; } },
      el("summary", {}, el("span", {}, el("strong", {}, title), el("small", {}, text)), el("b", {}, String(uses[key].length))),
      el("ul", { class: "uses" }, uses[key].map((i) => el("li", {}, el("span", {}, i.name, el("small", {}, `${i.maker} · ${CHECKED[i.check]}`)), i.version ? el("code", {}, i.version) : el("small", { class: "later" }, "Set at build")))));
    return el("li", {}, box);
  };
  return el("div", { class: "stack" },
    el("h3", {}, "What will be used"),
    el("ul", { class: "made" },
      part("inside", env.spec.container ? "Runs in your account" : "Installed in your cluster", "This stays after the build"),
      part("work", "Used only to build it", "Tools, plugins and modules. They are not put in your cluster")),
    el("a", { class: "small", href: `/api/environments/${env.id}/software`, download: "" }, "Download the list for your security team"));
}

const codeTile = (env) => state.edition.pro || env.sample ? el("a", { class: "tile", href: `/api/environments/${env.id}/code`, download: "" }, el("span", {}, "Your code"), el("b", {}, "Ready to download"), el("small", {}, "It works without Groundwork"))
  : el("a", { class: "tile", href: "#plan" }, el("span", {}, "Your code"), el("b", {}, "Part of Pro"), el("small", {}, "Download it and keep it"));

function takeaway(env, busy) {
  const code = `/api/environments/${env.id}/code`;
  return el("div", { class: "leave" },
    el("div", {}, el("h3", {}, "Take it with you"), el("p", { class: "small" }, "Standard infrastructure code (OpenTofu, Terraform format) that works without Groundwork, so you are never locked in."),
      env.exists_in_aws ? el("p", { class: "small" }, "To keep managing it from your own computer, download it with the state. The state can hold secrets, so keep it private. Then stop using Groundwork for this environment.") : null),
    el("div", { class: "row" }, state.edition.pro ? el("a", { class: "button", href: code, download: "" }, "Download code") : el("a", { class: "button", href: "#plan" }, "Download code (Pro)"),
      el("a", { class: "button", href: `/api/environments/${env.id}/software`, download: "" }, "Software list"),
      state.edition.pro && env.exists_in_aws && !busy ? el("a", { class: "button", href: code + "?state=true", download: "" }, "Code with state") : null));
}

const openLog = {};  // environment id -> open. The log starts closed
const openTab = {};  // environment id -> tab, kept while the page refreshes

function tabs(env, list) {
  const panels = list.filter(Boolean).map(([key, label, ...content]) => ({ key, label, panel: el("div", { class: "stack panel", role: "tabpanel", id: `tab-${key}`, "aria-label": label }, content) }));
  if (!panels.some((p) => p.key === openTab[env.id])) openTab[env.id] = panels[0].key;
  const buttons = panels.map((p) => el("button", { type: "button", role: "tab", "aria-controls": `tab-${p.key}`, onclick: () => { openTab[env.id] = p.key; pick(); } }, p.label));
  const pick = () => panels.forEach((p, i) => { const on = p.key === openTab[env.id]; p.panel.hidden = !on; buttons[i].setAttribute("aria-selected", String(on)); });
  pick();
  return el("section", { class: "tabbed" }, el("div", { class: "tabs", role: "tablist" }, buttons), panels.map((p) => p.panel));
}

function costBars(env) {
  if (!env.parts) return el("p", {}, env.cost.note);
  const rows = env.spec.container ? [["Containers", env.parts.machines, `${copies(env.spec.container.copies)}, running all the time`], ["Load balancer", env.parts.control, "Gives the app its address"], ["Public addresses", env.parts.internet, "AWS charges for each one"]] : [["Machines", env.parts.machines, `${env.spec.min_nodes} running, the fewest you allow`], ["Control plane", env.parts.control, "Runs Kubernetes itself"], ["Internet way out", env.parts.internet, "Lets machines reach the internet"]];
  if (env.support?.extra_monthly_usd) rows.push(["Old version fee", env.support.extra_monthly_usd, "Goes away after you upgrade"]);
  const most = Math.max(1, ...rows.map(([, n]) => n)), total = rows.reduce((sum, [, n]) => sum + n, 0);
  return el("div", { class: "stack" },
    el("ul", { class: "bars" }, rows.map(([label, n, why]) => {
      const bar = el("i");
      bar.style.width = Math.max(1, (n / most) * 100) + "%";
      return el("li", {}, el("div", {}, el("strong", {}, label), el("small", {}, why)), el("span", { class: "bar" }, bar), el("b", {}, money(n)));
    })),
    el("p", {}, "About ", el("strong", {}, money(total)), env.spec.container ? " a month" : " a month with the fewest machines",
      env.cost.monthly_max_usd > env.cost.monthly_min_usd ? `, and about ${money(total + env.cost.monthly_max_usd - env.cost.monthly_min_usd)} with the most (${env.spec.max_nodes}).` : "."),
    el("p", { class: "small" }, env.cost.note));
}

function connectSteps(env, kubectl) {
  const own = env.spec.cloud === "onprem", closed = !own && !env.spec.admin_cidrs.length;
  const step = (title, text, command) => el("li", {}, el("h3", {}, title), text ? el("p", { class: "small" }, text) : null,
    el("div", { class: "command" }, el("pre", {}, command), el("button", { type: "button", "aria-label": "Copy: " + title, title: "Copy", onclick: copy(command) }, icon("copy"))));
  return el("section", { class: "sheet" }, el("h2", {}, "Start using it"),
    closed ? el("div", { class: "note" }, "This cluster is private, so these commands work only from inside its network. To use your own computer, press Edit design and allow your public IP address.") : null,
    el("ol", { class: "next" }, own ? step("See your servers", "Every server should say Ready.", kubectl)
      : [step("Connect your computer", env.spec.cloud === "azure" ? "You need the Azure CLI and kubelogin." : env.spec.cloud === "gcp" ? "You need the gcloud CLI and gke-gcloud-auth-plugin." : "You need the AWS CLI and kubectl.", kubectl),
        step("Check the machines", "Every machine should say Ready.", "kubectl get nodes"),
        step("Run a test app", "Starts a small web server inside the cluster. It is not open to the internet.", "kubectl create deployment hello --image=nginx")]),
    !own && Object.keys(env.resources || {}).length ? el("p", { class: "summary" }, el("strong", {}, "In your account: "), summaryLine(env.resources), ".") : null);
}

function resultHead(env) {
  const s = env.spec, own = s.cloud === "onprem", cloud = state.clouds[s.cloud], total = Object.values(env.resources || {}).reduce((a, b) => a + b, 0);
  const tile = (label, value, small, tone) => el("div", { class: "tile " + (tone || "") }, el("span", {}, label), el("b", {}, value), small ? el("small", {}, small) : null);
  const range = s.min_nodes === s.max_nodes ? String(s.min_nodes) : `${s.min_nodes} to ${s.max_nodes}`, sup = env.support;
  return el("div", { class: "result" },
    el("div", { class: "done" }, el("span", { class: "tick" }, icon("check")),
      el("div", {}, el("h2", {}, "Your cluster is ready"), el("p", {}, own ? `K3s on ${env.servers.join(", ")}` : `${cloud.service} in ${state.regions[s.region]}. ${total ? `${total} items were created in your account.` : ""}`))),
    el("div", { class: "tiles" },
      tile("Kubernetes", sup?.version || "Not read yet", sup?.ends ? (sup.state === "over" ? "Support ended " : "Support until ") + day(sup.ends) : null, { over: "bad", soon: "warn" }[sup?.state]),
      tile(own ? "Servers" : "Machines", own ? String(env.servers.length) : range, own ? null : cloud.sizes[s.node_size]),
      tile("Cost a month", costText(env.cost), own ? null : sup?.extra_monthly_usd ? `plus ${money(sup.extra_monthly_usd)} for the old version` : "estimated", sup?.extra_monthly_usd ? "bad" : ""),
      own ? null : codeTile(env),
      tile("Who can reach it", own ? "Your firewall decides" : s.admin_cidrs.includes("0.0.0.0/0") ? "Everyone" : s.admin_cidrs.length ? s.admin_cidrs.length === 1 ? "1 address" : `${s.admin_cidrs.length} addresses` : "Private", own ? null : s.admin_cidrs.length ? s.admin_cidrs.join(", ") : "Only from inside its network", s.admin_cidrs.includes("0.0.0.0/0") ? "warn" : "")));
}

function environment(env) {
  const busy = ["planning", "applying", "checking"].includes(env.status), gone = env.status === "destroyed", s = env.spec, own = s.cloud === "onprem";
  const account = state.connections.find((c) => c.id === s.connection_id), cloud = state.clouds[s.cloud], up = env.status === "ready" || env.status === "checking";
  const plan = (destroy) => act(() => api(`/environments/${env.id}/plan`, "POST", { destroy }));
  const kubectl = env.outputs.connect_command || `aws eks update-kubeconfig --region ${s.region} --name ${env.outputs.cluster_name}` + (env.profile ? ` --profile "${env.profile}"` : "");
  const log = el("pre", { class: "log", tabIndex: 0 }, env.sample ? "On a real run, every line of the build appears here while it works." : "Loading…");
  const logFirst = env.status === "failed";
  const logBox = el("details", { open: openLog[env.id] ?? false, ontoggle: () => { openLog[env.id] = logBox.open; if (logBox.open) loadLog(); } }, el("summary", {}, "Technical log"), el("p", { class: "small" }, "The raw lines of the tool that builds. Useful for an engineer or for support."), log);
  async function loadLog() {
    if (env.sample) return;
    try {
      const text = (await api(`/environments/${env.id}/log`)).log.trim() || "Nothing has run yet.";
      if (log.textContent === text) return;
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      log.textContent = text;
      if (atEnd) log.scrollTop = log.scrollHeight;
    } catch { /* the next poll tries again */ }
  }
  const counts = env.plan?.summary?.counts, steps = env.status === "applying" && !own && counts ? el("div", { class: "stack" }) : null;
  async function loadSteps() {
    try {
      const now = env.sample ? SAMPLE_PROGRESS : await api(`/environments/${env.id}/progress`);
      steps.replaceChildren(...buildSteps(env.plan.summary.types, now, counts.create + counts.update + counts.delete + 2 * counts.replace));
    } catch { /* the next poll tries again */ }
  }
  if (steps) loadSteps();
  view.poll = () => { if (steps) loadSteps(); if (logBox.open) loadLog(); };
  const facts = (rows) => el("dl", { class: "facts" }, rows.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));
  const place = env.account || (account ? `${account.name} (${account.account_id})` : "Unknown"), asking = decision(env);
  const made = Object.keys(env.resources || {}).length && !own && !gone;
  const urgent = ["over", "soon"].includes(env.support?.state) && s.cloud !== "gcp";
  const beside = [
    asking,
    env.status === "draft" ? [el("h2", {}, "The design is saved"), el("p", {}, `Make a plan to see exactly what ${own ? "happens on each server" : cloud.label + " will create"}. Planning is free and builds nothing.`),
      el("div", {}, el("button", { class: "main", onclick: plan(false) }, "Make a plan"))] : null,
    env.status === "planning" ? [el("h2", {}, "Making the plan"), el("p", {}, own ? "Checking your servers. This usually takes less than a minute." : `Checking your ${cloud.account}. This usually takes one to three minutes.`)] : null,
    env.status === "applying" ? [el("h2", {}, env.plan?.kind === "destroy" ? "Deleting" : "Building"), el("p", {}, own ? "Working on your servers, one after another. This usually takes a few minutes. Keep the app running." : `Working in ${cloud.label}. ${s.container ? "A container app often takes 5 to 10 minutes" : "A new cluster often takes 10 to 20 minutes"}. Keep the app running.`), steps] : null,
    up && s.container ? healthPanel(env) : up && env.outputs.cluster_name ? connectSteps(env, kubectl) : null,
    gone || (up && !own) ? (s.container ? env.warnings.map((w) => el("div", { class: "note" }, w)) : null) : env.warnings.map((w) => el("div", { class: "note" }, w)),
  ];
  return el("section", { class: "env" },
    env.sample ? null : crumbs([["Environments", "#home"], [env.name]]),
    el("header", {},
      el("div", { class: "row" }, el("h1", {}, env.name), pill(env)),
      busy || gone ? null : el("div", { class: "row" },
        env.status === "ready" && !own ? el("button", { onclick: act(() => api(`/environments/${env.id}/check`, "POST")) }, "Check for changes") : null,
        el("a", { class: "button", href: "#edit/" + env.id }, "Edit design"),
        env.status === "draft" || (env.status === "awaiting_approval" && env.plan?.kind === "apply") ? null : el("button", { onclick: plan(false) }, "Plan again"))),
    up ? (s.container ? appHead(env) : resultHead(env)) : track(env),
    env.status === "checking" ? el("div", { class: "note plain" }, "Comparing your cloud with the design. This changes nothing.") : drift(env),
    urgent ? support(env) : null,
    tabs(env, [
      ["overview", "Overview", el("div", { class: "cols" },
        el("div", { class: "stack" }, el("section", { class: "sheet" }, el("h2", {}, s.container ? "How it is built" : "Cluster architecture"), blueprint(s, state.regions, lookOf(env))), logFirst ? logBox : null),
        el("div", { class: "stack" }, beside))],
      made ? ["items", "What was created", el("p", {}, "Everything that exists in your account for this environment. Press a line to see the technical names."), resourceList(env.resources, s)] : null,
      own ? null : ["cost", "Cost", costBars(env)],
      ["access", "Access and settings", own ? facts([["Server group", env.account || account?.name || "Unknown"], ["Servers", env.servers.join(", ")], ["Control plane", env.servers.slice(0, s.tier === "prod" ? 3 : 1).join(", ")]]) : s.container ? facts([["Address", env.outputs.url || "Known after it is built"], ["Image", s.container.image], ["Port", String(s.container.port)], ["Health page", s.container.health_path],
        ["Who can open it", s.container.visitors.includes("0.0.0.0/0") ? "Everyone" : s.container.visitors.join(", ")], ["App settings", Object.keys(s.container.environment).join(", ") || "None"],
        [cloud.account, place], ["Region", `${state.regions[s.region]} (${s.region})`], ["Private network", s.vpc_cidr], ["Copies", `${s.container.copies} × ${state.container_sizes[s.container.size]}`]]) : facts([
        ["kubectl works from", s.admin_cidrs.join(", ") || "Only inside its network"],
        ["Cluster admins", s.admin_principal_arns.join(", ") || (cloud.has_admins ? "Only the identity that builds it" : "People with a project role")],
        [cloud.account, place], ["Region", `${state.regions[s.region]} (${s.region})`], ["Private network", s.vpc_cidr],
        ["Type", s.tier === "prod" ? "Production, 3 zones" : "Development, 2 zones"], ["Machines", `${s.min_nodes} to ${s.max_nodes} × ${cloud.sizes[s.node_size]}`]]),
        env.warnings.map((w) => el("div", { class: "note" }, w)), urgent ? null : support(env)],
      ["history", "History", env.runs?.length ? history(env) : el("p", {}, "Nothing has run yet."), logFirst ? null : logBox],
      gone ? null : ["manage", "Manage",
        busy ? null : el("div", { class: "leave" }, el("div", {}, el("h3", {}, "Use this design again"), el("p", { class: "small" }, "Start a new environment from it, or keep it as a template.")),
          el("div", { class: "row" }, own ? null : el("button", { onclick: () => { carry = { ...s, name: "" }; location.hash = "#new"; } }, "Copy to a new design"),
            el("button", { onclick: act(async () => { await api("/templates", "POST", { name: env.name, env_id: env.id }); toast("Saved as a template."); }) }, "Save as template"))),
        takeaway(env, busy),
        env.exists_in_aws && s.tier === "dev" && !busy ? el("div", { class: "leave" }, timer(env)) : null,
        env.exists_in_aws && !busy ? el("div", { class: "zonebad" },
          el("div", {}, el("h3", { class: "danger" }, "Danger zone"), el("p", { class: "small" }, "First you see what will be deleted. Then you type the name to confirm.")),
          el("button", { class: "danger", onclick: plan(true) }, "Delete this environment")) : null],
    ]));
}

// ---------- example ----------

function examplePage() {
  const page = el("div", { class: "wrap" }), chosen = STAGES.some(([k]) => k === location.hash.split("/")[1]) ? location.hash.split("/")[1] : "ready";
  Promise.all([api("/compare", "POST", { ...EXAMPLE, name: "shop-dev", connection_id: "sample" }), api("/estimate", "POST", APP)]).then(([rows, apps]) => {
    const shown = el("div", { class: "example" }, environment(chosen === "container" ? sampleApp(apps) : sample(chosen, rows.find((r) => r.cloud === "aws"))));
    const stop = (e) => {  // the example looks real, but its buttons must never reach the server
      const hit = e.target.closest("button, a, form");
      if (!hit || hit.getAttribute("role") === "tab" || hit.target === "_blank") return;
      if (hit.tagName === "FORM" && e.type === "click") return;
      e.preventDefault(); e.stopPropagation();
      toast("This is an example, so the button does nothing here.");
    };
    shown.addEventListener("click", stop, true);
    shown.addEventListener("submit", stop, true);
    page.append(el("div", { class: "samplebar" }, el("div", {}, el("strong", {}, "Example with sample data"), el("p", { class: "small" }, "Nothing here exists in a cloud. Press a step to see what the page looks like then.")),
      el("nav", { class: "filters", "aria-label": "Steps" }, STAGES.map(([key, label]) => el("a", { class: "button", href: "#example/" + key, "aria-current": key === chosen ? "true" : null }, label)))), shown);
  }).catch((error) => page.append(el("div", { class: "note bad" }, error.message)));
  return page;
}

function drift(env) {
  if (!env.drift) return null;
  const seen = "Checked " + when(env.checked) + ". ";
  if (env.drift.error) return el("div", { class: "note bad" }, seen, "The check failed: " + env.drift.error);
  if (!env.drift.count) return el("div", { class: "note good" }, seen, "Everything matches the design.");
  return el("div", { class: "note" }, seen, `${env.drift.count} item(s) differ from the design. Someone may have changed them outside Groundwork. Press Plan again to see how to put them back.`,
    el("ul", { class: "types" }, env.drift.changed.map((a) => el("li", {}, el("code", {}, a)))));
}

function timer(env) {
  const save = (at, name = "") => api(`/environments/${env.id}/timer`, "PUT", { at, confirm_name: name });
  if (env.delete_at) return el("div", { class: "note" }, `This environment will be deleted ${when(env.delete_at)}, if Groundwork is running then. If not, it is deleted soon after the next start. `,
    el("button", { type: "button", onclick: act(() => save(null)) }, "Keep it"));
  const hours = el("select", {}, [[2, "In 2 hours"], [8, "In 8 hours"], [24, "In 1 day"], [72, "In 3 days"], [168, "In 7 days"]].map(([h, t]) => el("option", { value: h }, t)));
  const name = el("input", { placeholder: env.name, autocomplete: "off", spellcheck: false });
  return el("details", {}, el("summary", {}, "Delete automatically"),
    el("form", { class: "stack", onsubmit: act(() => save(Date.now() / 1000 + hours.value * 3600, name.value.trim())) },
      el("p", { class: "small" }, "Saves money on tests. It is deleted without asking you again."),
      el("label", {}, "When", hours), el("label", {}, `Type ${env.name} to confirm`, name),
      el("div", {}, el("button", { class: "danger", type: "submit" }, "Set the timer"))));
}

function environmentPage(id) {
  const page = el("div", { class: "wrap" });
  const find = () => state.environments.find((e) => e.id === id);
  view.update = once(() => steady(find()) || "none", () => {
    page.replaceChildren(find() ? environment(find()) : el("p", { class: "section" }, "This environment does not exist."));
  });
  return page;
}

// ---------- Docker containers ----------

const copies = (n) => `${n} ${n === 1 ? "copy" : "copies"}`;
const amount = (spec) => spec.container ? `${copies(spec.container.copies)} of ${spec.container.image}` : `${spec.min_nodes} to ${spec.max_nodes} machines`;
const doors = (c) => c.visitors.includes("0.0.0.0/0") ? "Everyone" : c.visitors.length === 1 ? "1 address" : `${c.visitors.length} addresses`;
// The time of the last health check changes every minute. Leaving it out keeps the page still.
const steady = (env) => env && { ...env, health: env.health && { ...env.health, at: 0 } };

function kindSwitch(boxed, change, locked) {
  const pick = (value, label, text, name) => el("label", {}, el("input", { type: "radio", name: "kind", checked: boxed === value, disabled: locked, onchange: () => change(value) }), icon(name), el("span", {}, el("strong", {}, label), el("small", {}, text)));
  return el("div", { class: "kinds", role: "radiogroup", "aria-label": "What do you want to run?" },
    pick(false, "Kubernetes cluster", "For many apps. AWS, Azure, Google Cloud or your own servers", "cube"), pick(true, "Docker container", "For one small web app. AWS only for now", "box"));
}

function containerPage(id, env, s, sentence) {
  const c = { ...CONTAINER, ...s.container }, locked = !!env?.exists_in_aws, accounts = state.connections.filter((a) => a.cloud === "aws");
  const field = (label, input, hint) => el("label", {}, label, input, hint ? el("small", {}, hint) : null);
  const choice = (name, value, now, ...content) => el("label", {}, el("input", { type: "radio", name, value, checked: now === value, disabled: locked && name === "tier" }), ...content);
  const count = el("input", { type: "number", name: "copies", min: 1, max: 10, required: true, value: c.copies, "aria-label": "Copies" });
  const step = (by) => () => { count.value = Math.min(10, Math.max(1, Number(count.value) + by)); draw(); };
  const everyone = c.visitors.includes("0.0.0.0/0");
  const cost = el("span", { class: "big" }, "…"), costNote = el("p", { class: "small" }), notes = el("div", { class: "stack" }), picture = el("div"), chip = el("span", { class: "chip" });
  const only = field("Allowed addresses", el("input", { name: "visitors", value: everyone ? "" : c.visitors.join(", "), placeholder: "203.0.113.4/32", spellcheck: false }), "Your public IP address followed by /32. Separate several with commas.");
  const form = el("form", {
    id: "design", class: "sheet specs", oninput: () => draw(),
    onsubmit: act(async (e) => {
      const saved = await api("/environments" + (env ? "/" + env.id : ""), env ? "PUT" : "POST", read());
      if (e.submitter?.value === "plan") await api(`/environments/${saved.id}/plan`, "POST", { destroy: false });
      location.hash = "#env/" + saved.id;
    }),
  },
    el("h2", {}, "Container settings"),
    locked ? el("p", { class: "small" }, "Name, type, region, network and account are fixed after creation. To put a new version online, change the image.") : null,
    field("Docker image", el("input", { name: "image", required: true, value: c.image, placeholder: "nginx:1.29", spellcheck: false, autocomplete: "off", maxLength: 300 }), "With a version. It must be public, or in this AWS account's own ECR."),
    field("Name", el("input", { name: "name", required: true, value: s.name, placeholder: "my-app", pattern: "[a-z][a-z0-9\\-]{1,23}[a-z0-9]", title: "3 to 25 lowercase letters, numbers and hyphens", autocomplete: "off", disabled: locked }), "Lowercase letters, numbers, hyphens"),
    el("div", { class: "two" }, field("Port", el("input", { type: "number", name: "port", min: 1, max: 65535, required: true, value: c.port }), "Where the app listens"),
      el("div", { class: "field" }, "Copies", el("div", { class: "stepper" }, el("button", { type: "button", "aria-label": "One less", onclick: step(-1) }, "−"), count, el("button", { type: "button", "aria-label": "One more", onclick: step(1) }, "+")))),
    field("Size of each copy", el("select", { name: "size" }, Object.entries(state.container_sizes).map(([k, v]) => el("option", { value: k, selected: k === c.size }, `${k[0].toUpperCase() + k.slice(1)}: ${v}`)))),
    field("Region", el("select", { name: "region", disabled: locked }, Object.entries(state.clouds.aws.regions).map(([k, v]) => el("option", { value: k, selected: k === s.region }, `${v} (${k})`)))),
    el("fieldset", {}, el("legend", {}, "What is it for?"), el("div", { class: "switch" }, choice("tier", "dev", s.tier, "Development"), choice("tier", "prod", s.tier, "Production")), el("small", { class: "small" }, "Production uses 3 zones and at least 2 copies, so one can fail.")),
    el("fieldset", {}, el("legend", {}, "Who can open it?"), el("div", { class: "switch" }, choice("door", "some", everyone ? "all" : "some", "Only some addresses"), choice("door", "all", everyone ? "all" : "some", "Everyone"))),
    only,
    accounts.length ? field("AWS account", el("select", { name: "connection_id", disabled: locked }, accounts.map((a) => el("option", { value: a.id, selected: a.id === s.connection_id }, `${a.name} (${a.account_id})`)))) : null,
    el("details", { open: Object.keys(c.environment).length > 0 }, el("summary", {}, "More settings"), el("div", { class: "stack" },
      field("Health page", el("input", { name: "health_path", value: c.health_path, required: true, spellcheck: false }), "A page that opens without a login when the app works"),
      field("Settings for the app", el("textarea", { name: "environment", rows: 4, placeholder: "APP_MODE=test", spellcheck: false }, Object.entries(c.environment).map(([k, v]) => `${k}=${v}`).join("\n")), "One NAME=value on each line. Never passwords or keys: they are refused."),
      field("Network range", el("input", { name: "vpc_cidr", required: true, value: s.vpc_cidr, disabled: locked })))),
    el("div", { class: "says" }, icon("spark"), el("div", {}, el("strong", {}, "It gets its own agent"), el("p", {}, "The Container keeper wakes up when the app stays unhealthy, finds the cause and tells you what to change. You can switch it off."))));

  function read() {
    const value = (name) => form.elements[name]?.value.trim() ?? "";
    const environment = Object.fromEntries(value("environment").split("\n").filter((l) => l.trim()).map((l) => { const at = l.indexOf("="); return at < 0 ? [l.trim(), ""] : [l.slice(0, at).trim(), l.slice(at + 1).trim()]; }));
    return { ...EXAMPLE, cloud: "aws", connection_id: value("connection_id") || "none", name: value("name"), region: value("region"), tier: value("tier"), vpc_cidr: value("vpc_cidr"),
      container: { image: value("image"), port: Number(value("port")), size: value("size"), copies: Number(value("copies")), health_path: value("health_path"), environment,
        visitors: value("door") === "all" ? ["0.0.0.0/0"] : value("visitors").split(/[\s,]+/).filter(Boolean) } };
  }
  let timer, turn = 0;
  function draw() {
    if (form.elements.tier.value === "prod" && count.value < 2) count.value = 2;
    only.hidden = form.elements.door.value === "all";
    const spec = read();
    picture.replaceChildren(blueprint(spec, state.regions, locked ? "built" : "planned"));
    chip.textContent = copies(spec.container.copies);
    clearTimeout(timer);
    const mine = ++turn;
    timer = setTimeout(async () => {
      let result, problem;
      // Unfinished fields should not hide the price. Real problems are shown when saving.
      const visitors = spec.container.visitors.length ? spec.container.visitors : ["192.0.2.1/32"];
      try { result = await api("/estimate", "POST", { ...spec, name: "preview", container: { ...spec.container, image: spec.container.image || "nginx:1", visitors } }); } catch (error) { problem = error.message; }
      if (mine !== turn) return;
      cost.textContent = result ? costText(result.cost) : "Check the settings";
      costNote.textContent = result ? `a month · about $${(result.cost.monthly_min_usd / 730).toFixed(2)} an hour · estimate from list prices` : "";
      notes.replaceChildren(...proNote(spec, env), ...(result ? result.warnings : [problem]).map((w) => el("div", { class: "note" + (problem ? " bad" : "") }, w)));
    }, 200);
  }
  draw();
  return el("div", { class: "wrap designer" },
    crumbs(env ? [["Environments", "#home"], [env.name, "#env/" + env.id], ["Edit"]] : [["Environments", "#home"], ["New"]]),
    el("header", { class: "row" }, el("h1", {}, env ? `Edit ${env.name}` : "Run a Docker container"), el("span", { class: "chip" }, locked ? "Nothing changes until you approve" : "Nothing is built yet")),
    kindSwitch(true, () => { carry = { ...read(), container: null, min_nodes: 2, max_nodes: 4, connection_id: s.connection_id }; $("main").replaceChildren(designPage(id)); }, !!env),
    sentence ? el("p", { class: "small" }, `Filled in from “${sentence}” by simple word matching. Check each choice.`) : null,
    el("div", { class: "studio" }, form, el("div", { class: "stack" },
      el("section", { class: "sheet pricecard" }, el("div", {}, cost, costNote),
        el("div", { class: "row" }, accounts.length ? [el("button", { type: "submit", form: "design", value: "save" }, "Save"), el("button", { class: "main", type: "submit", form: "design", value: "plan" }, "Review plan →")]
          : el("a", { class: "button main", href: "#connect" }, "Connect an AWS account"))),
      el("section", { class: "sheet" }, el("header", { class: "row between" }, el("h2", {}, "Live diagram"), chip), picture, el("p", { class: "small" }, "Changes while you edit. A dashed line means not built yet.")),
      notes)));
}

function appHead(env) {
  const s = env.spec, c = s.container, h = env.health, url = env.outputs.url;
  const tile = (label, value, small, tone) => el("div", { class: "tile " + (tone || "") }, el("span", {}, label), el("b", {}, value), small ? el("small", {}, small) : null);
  const bad = h && !h.error && h.bad >= 3;
  return el("div", { class: "result" },
    el("div", { class: "done" + (bad ? " trouble" : "") }, el("span", { class: "tick" }, icon(bad ? "rules" : "check")),
      el("div", {}, el("h2", {}, bad ? "Your app needs help" : h?.ok && !h.error ? "Your app is online" : "Your app is built"), el("p", {}, `${env.service} in ${state.regions[s.region]}.${h?.ok || bad ? "" : " Its health is not known yet."}`)),
      url ? el("a", { class: "button main", href: url, target: "_blank", rel: "noopener noreferrer" }, "Open the app") : null),
    el("div", { class: "tiles" },
      tile("Working copies", h && h.wanted && !h.error ? `${h.healthy} of ${h.wanted}` : `${c.copies} wanted`, !h ? "Not checked yet" : h.error ? "Could not check" : "Checked every minute", bad ? "bad" : ""),
      tile("Image", c.image.split("/").pop(), state.container_sizes[c.size]),
      tile("Cost a month", costText(env.cost), "estimated"),
      codeTile(env),
      tile("Who can open it", doors(c), c.visitors.includes("0.0.0.0/0") ? "No login in front of it" : c.visitors.join(", "), c.visitors.includes("0.0.0.0/0") ? "warn" : "")));
}

function healthPanel(env) {
  const h = env.health, log = el("pre", { tabIndex: 0 }, env.sample ? "The app's own log appears here." : "Loading…");
  const state_ = !h ? ["", "Not checked yet"] : h.error ? ["", "Groundwork can't look right now"] : h.ok ? ["good", "Healthy"] : h.bad >= 3 ? ["bad", "Not healthy"] : ["", "Changing, or a copy is starting"];
  const box = el("details", { ontoggle: async () => {
    if (!box.open || env.sample) return;
    try { log.textContent = (await api(`/environments/${env.id}/container-log`)).log || "The app wrote nothing in the last hour."; } catch (error) { log.textContent = error.message; }
  } }, el("summary", {}, "What the app wrote in the last hour"), log);
  return el("section", { class: "sheet" },
    el("header", { class: "row between" }, el("h2", {}, "Health"), el("button", { type: "button", onclick: act(() => api(`/environments/${env.id}/health`, "POST")) }, "Check now")),
    el("div", { class: "note plain " + state_[0] }, el("strong", {}, state_[1]), h && !h.error ? ` ${h.healthy} of ${h.wanted} copies work.` : h?.error ? " " + h.error : " The first check comes within a minute."),
    h?.problems?.length && !h.ok && !h.error ? el("ul", { class: "types" }, h.problems.map((p) => el("li", {}, p))) : null,
    box,
    el("div", { class: "keeper" }, icon("spark"),
      el("div", {}, el("strong", {}, "Container keeper"), el("p", { class: "small" }, !state.agents_ready ? "The agents are not signed in, so nobody is woken. Health is still checked."
        : env.watch ? "On. When the app stays unhealthy for about 3 minutes, this agent finds the cause and tells you in the chat. It can't change anything. It uses your AI key, at most once every 6 hours."
          : "Off. Health is still checked, but no agent is woken.")),
      el("button", { type: "button", role: "switch", "aria-checked": String(!!env.watch), "aria-label": "Container keeper", class: "flip", onclick: act(() => api(`/environments/${env.id}/watch`, "PUT", { on: !env.watch })) })),
    el("p", { class: "small" }, "AWS restarts crashed copies by itself. Groundwork checks only while it is running."));
}

// ---------- designer ----------

function designPage(id) {
  const env = state.environments.find((e) => e.id === id);
  const s = { ...EXAMPLE, ...(carry || env?.spec || idea || {}) };
  const sentence = carry?.sentence || idea?.sentence || "", filled = !!sentence;
  idea = carry = null;
  if (s.container) return containerPage(id, env, s, sentence);
  const cloud = state.clouds[s.cloud], accounts = state.connections.filter((c) => c.cloud === s.cloud);
  const own = s.cloud === "onprem";
  if (own && !accounts.some((c) => c.id === s.connection_id)) s.connection_id = accounts.find((c) => c.servers.length >= s.min_nodes)?.id;
  const locked = !!env?.exists_in_aws, connected = accounts.length > 0;
  const field = (label, input, hint) => el("label", {}, label, input, hint ? el("small", {}, hint) : null);
  const redraw = () => $("main").replaceChildren(designPage(id));
  const choice = (name, value, ...content) => el("label", {}, el("input", { type: "radio", name, value, checked: s[name] === value, disabled: locked }), ...content);
  const stepper = (label, name) => {
    const input = el("input", { type: "number", name, min: 1, max: 20, required: true, value: s[name], "aria-label": label });
    const step = (by) => () => { input.value = Math.min(20, Math.max(1, Number(input.value) + by)); changed(name); };
    return el("div", { class: "field" }, label, el("div", { class: "stepper" },
      el("button", { type: "button", "aria-label": `${label}: one less`, onclick: step(-1) }, "−"), input,
      el("button", { type: "button", "aria-label": `${label}: one more`, onclick: step(1) }, "+")));
  };
  const cost = el("span", { class: "big" }, "…"), costNote = el("p", { class: "small" }), notes = el("div", { class: "stack" }), picture = el("div"), others = el("div"), count = el("span", { class: "chip" });
  const says = el("p", {});
  const form = el("form", {
    id: "design", class: "sheet specs",
    oninput: (e) => changed(e.target.name),
    onsubmit: act(async (e) => {
      const saved = await api("/environments" + (env ? "/" + env.id : ""), env ? "PUT" : "POST", read());
      if (e.submitter?.value === "plan") await api(`/environments/${saved.id}/plan`, "POST", { destroy: false });
      location.hash = "#env/" + saved.id;
    }),
  },
    el("h2", {}, "Cluster settings"),
    locked ? el("p", { class: "small" }, "Name, type, region, network and account are fixed after creation.") : null,
    el("fieldset", {}, el("legend", {}, "Cloud"), el("div", { class: "clouds" }, Object.entries(state.clouds).map(([k, c]) => choice("cloud", k, el("span", { class: "badge " + k }, BADGE[k]), k === "onprem" ? "Own servers" : c.label)))),
    field("Name", el("input", { name: "name", required: true, value: s.name, placeholder: "shop-dev", pattern: "[a-z][a-z0-9\\-]{1,23}[a-z0-9]", title: "3 to 25 lowercase letters, numbers and hyphens", autocomplete: "off", disabled: locked }), "Lowercase letters, numbers, hyphens"),
    own ? null : field("Region", el("select", { name: "region", disabled: locked }, Object.entries(cloud.regions).map(([k, v]) => el("option", { value: k, selected: k === s.region }, `${v} (${k})`)))),
    el("fieldset", {}, el("legend", {}, "What is it for?"), el("div", { class: "switch" }, choice("tier", "dev", "Development"), choice("tier", "prod", "Production")),
      el("small", { class: "small" }, own ? "Development has 1 control plane server. Production has 3, and survives losing one." : "Development is cheaper and uses 2 zones. Production uses 3 zones.")),
    own ? el("p", { class: "small" }, "The cluster uses every server in the group you choose. The first ones run the control plane.")
      : [el("div", { class: "two" }, stepper("Fewest machines", "min_nodes"), stepper("Most machines", "max_nodes")),
        field("Machine size", el("select", { name: "node_size" }, Object.entries(cloud.sizes).map(([k, v]) => el("option", { value: k, selected: k === s.node_size }, `${k[0].toUpperCase() + k.slice(1)}: ${v}`))))],
    connected ? field(own ? "Server group" : cloud.account, el("select", { name: "connection_id", disabled: locked }, accounts.map((c) =>
      el("option", { value: c.id, selected: c.id === s.connection_id }, `${c.name} (${c.account_id})`)))) : null,
    own ? null : el("details", { open: s.admin_cidrs.length > 0 }, el("summary", {}, "Access and network"), el("div", { class: "stack" },
      field("Where kubectl can be used from", el("input", { name: "admin_cidrs", value: s.admin_cidrs.join(", "), placeholder: "203.0.113.4/32" }), "Your public IP address followed by /32. Empty keeps the cluster private."),
      cloud.has_admins ? field("Cluster admins", el("input", { name: "admin_principal_arns", value: s.admin_principal_arns.join(", "), spellcheck: false }), cloud.admin_hint)
        : el("p", { class: "small" }, "Cluster admins: give people the Kubernetes Engine Admin role in the Google project."),
      field("Network range", el("input", { name: "vpc_cidr", required: true, value: s.vpc_cidr, disabled: locked }), "Must not overlap a network you want to connect to later."))),
    el("div", { class: "says" }, icon("spark"), el("div", {}, el("strong", {}, "What you get"), says)));

  function read() {
    const value = (name) => form.elements[name]?.value.trim() ?? "";
    if (own) {
      const group = accounts.find((c) => c.id === value("connection_id")), count = group ? group.servers.length : value("tier") === "prod" ? Math.max(3, s.min_nodes) : s.min_nodes;
      return { ...EXAMPLE, cloud: "onprem", region: "onprem", connection_id: group?.id || "none", name: value("name"), tier: value("tier"), min_nodes: count, max_nodes: count };
    }
    const list = (name) => value(name).split(/[\s,]+/).filter(Boolean);
    return {
      cloud: value("cloud"), connection_id: value("connection_id") || "none", name: value("name"), region: value("region"), tier: value("tier"), node_size: value("node_size"),
      min_nodes: Number(value("min_nodes")), max_nodes: Number(value("max_nodes")), vpc_cidr: value("vpc_cidr"),
      admin_cidrs: list("admin_cidrs"), admin_principal_arns: list("admin_principal_arns"),
    };
  }
  function switchTo(next) {
    const spot = Object.keys(cloud.regions).indexOf(read().region), codes = Object.keys(state.clouds[next].regions);  // the lists name the same places in the same order
    carry = { ...read(), cloud: next, region: codes[spot] || codes[0], admin_principal_arns: [], sentence: typed?.value.trim() };
    redraw();
    $("main").querySelector(`input[name=cloud][value=${next}]`).focus();
  }
  function compared(rows) {
    if (!rows?.length) { others.replaceChildren(); return; }
    const lowest = Math.min(...rows.map((r) => r.cost.monthly_min_usd));
    others.replaceChildren(el("section", { class: "sheet" }, el("h2", {}, "The same cluster on each cloud"),
      el("div", { class: "versions" }, rows.map((r) => {
        const here = r.cloud === s.cloud;
        return el("article", { class: here ? "here" : "" },
          el("header", {}, el("span", { class: "badge " + r.cloud }, BADGE[r.cloud]), el("strong", {}, r.label), here ? el("span", { class: "chip on" }, "Selected") : r.cost.monthly_min_usd === lowest ? el("span", { class: "chip good" }, "Lowest") : null),
          el("p", { class: "cash" }, money(r.cost.monthly_min_usd), el("small", {}, " /month")),
          el("p", { class: "small" }, r.cost.monthly_max_usd > r.cost.monthly_min_usd ? `Up to ${money(r.cost.monthly_max_usd)} ${r.cloud === "aws" ? "if you scale up" : "when busy"}. ` : "", `${r.place}, ${r.machine}.`),
          el("details", {}, el("summary", {}, "What is in the price"), el("p", { class: "small" }, `Machines ${money(r.parts.machines)}, control plane ${money(r.parts.control)}, internet ${money(r.parts.internet)}. ${r.note}`)),
          r.blocked.length ? el("p", { class: "small danger" }, "Your rules don't allow this: " + r.blocked.join("; ")) : null,
          here || locked ? null : el("button", { type: "button", onclick: () => switchTo(r.cloud) }, `Use ${r.label}`));
      })),
      el("p", { class: "small" }, "All three use list prices of one region, so your region can differ. The machines are close, but not equal.")));
  }
  const value_of = (name) => form.elements[name].value;
  function changed(name) {
    const f = form.elements;
    if (name === "cloud") { switchTo(value_of("cloud")); return; }  // regions, sizes and accounts differ, so draw the form again
    if (own) return draw();
    if (name === "tier" && f.tier.value === "prod" && f.min_nodes.value < 3) f.min_nodes.value = 3;
    if (name === "max_nodes") { if (Number(f.max_nodes.value) < Number(f.min_nodes.value)) f.min_nodes.value = f.max_nodes.value; }
    else if (Number(f.max_nodes.value) < Number(f.min_nodes.value)) f.max_nodes.value = f.min_nodes.value;
    draw();
  }
  let timer, turn = 0;
  function draw() {
    const spec = read(), fewest = Math.min(20, spec.min_nodes || 1), most = Math.min(20, spec.max_nodes || 1), n = fewest === most ? `${fewest}` : `${fewest} to ${most}`;
    picture.replaceChildren(blueprint({ ...spec, min_nodes: fewest, max_nodes: most }, state.regions, locked ? "built" : "planned"));
    count.textContent = own ? `${most} server${most > 1 ? "s" : ""}` : `${n} machines`;
    says.textContent = own ? `A K3s cluster on ${most} of your own servers.` : `A ${spec.tier === "prod" ? "production" : "development"} ${cloud.service} cluster in ${state.regions[spec.region]} with ${n} machines. ${spec.admin_cidrs.length ? "Only the addresses you listed can use kubectl." : "It is private, so nobody on the internet can reach it."}`;
    clearTimeout(timer);
    const mine = ++turn;
    timer = setTimeout(async () => {
      let result, problem, rows;
      // An unfinished name should not hide the price.
      try { result = await api("/estimate", "POST", { ...spec, name: "preview" }); if (!own) rows = await api("/compare", "POST", { ...spec, name: "preview" }).catch(() => null); } catch (error) { problem = error.message; }
      if (mine !== turn) return;
      compared(rows);
      cost.textContent = result ? costText(result.cost) : "Check the settings";
      costNote.textContent = !result ? "" : own ? result.cost.note : `a month · about $${(result.cost.monthly_min_usd / 730).toFixed(2)} an hour with the fewest machines · estimate from list prices`;
      notes.replaceChildren(...proNote(spec, env), ...(result ? result.warnings : [problem]).map((w) => el("div", { class: "note" + (problem ? " bad" : "") }, w)));
    }, 200);
  }
  const typed = locked ? null : el("input", { value: sentence, placeholder: "Small dev cluster on AWS with 4 machines", "aria-label": "Describe what you need in one sentence", maxLength: 500 });
  const describe = typed && el("form", { class: "sheet describe", onsubmit: (e) => {
    e.preventDefault();
    if (!typed.value.trim()) { typed.focus(); return; }
    const now = read(), read_ = readIdea(typed.value);
    carry = { ...now, ...read_, name: read_.name || now.name, admin_cidrs: read_.cloud === "onprem" ? [] : now.admin_cidrs, admin_principal_arns: read_.cloud === now.cloud ? now.admin_principal_arns : [], vpc_cidr: now.vpc_cidr, sentence: typed.value.trim() };
    redraw();
  } }, el("label", {}, "Describe what you need in one sentence", typed), el("button", { class: "main", type: "submit" }, "Update design"),
    filled ? el("p", { class: "small" }, "Filled in by simple word matching. Check each choice.") : null);
  draw();
  return el("div", { class: "wrap designer" },
    crumbs(env ? [["Environments", "#home"], [env.name, "#env/" + env.id], ["Edit"]] : [["Environments", "#home"], ["New"]]),
    el("header", { class: "row" }, el("h1", {}, env ? `Edit ${env.name}` : "Design your cluster"), el("span", { class: "chip" }, "Nothing is built yet")),
    env ? null : kindSwitch(false, () => { const now = read(); carry = { ...EXAMPLE, name: now.name, tier: now.tier, region: now.cloud === "aws" ? now.region : EXAMPLE.region, container: { ...CONTAINER, copies: now.tier === "prod" ? 2 : 1 } }; redraw(); }),
    describe,
    el("div", { class: "studio" }, form, el("div", { class: "stack" },
      el("section", { class: "sheet pricecard" }, el("div", {}, cost, costNote),
        el("div", { class: "row" }, connected ? [el("button", { type: "submit", form: "design", value: "save" }, "Save"), el("button", { class: "main", type: "submit", form: "design", value: "plan" }, "Review plan →")]
          : el("a", { class: "button main", href: "#connect" }, own ? "Connect your servers" : `Connect ${s.cloud === "aws" ? "an" : "your"} ${cloud.account}`))),
      el("section", { class: "sheet" }, el("header", { class: "row between" }, el("h2", {}, "Live cluster diagram"), count), picture, el("p", { class: "small" }, "Changes while you edit. A dashed line means not built yet.")),
      others, notes)));
}

// ---------- chat ----------

const TEAM = ["Lead", "Cloud architect", "Security and cost reviewer", "Container keeper", "Troubleshooter"];

function chatPage(id) {
  const messages = el("div", { class: "messages", "aria-live": "polite" });
  const team = el("div", { class: "team", "aria-label": "Agents" }), beside = el("aside", { class: "beside", "aria-label": "Environment" });
  const waiting = new Set(), next = el("div", { "aria-live": "polite" });
  const box = promptBox("Reply to the agents", async (text) => { await api(`/chats/${id}/messages`, "POST", { text }); await load(); }, "Send");
  const page = el("div", { class: "talk solo" }, el("section", { class: "chat" }, team, messages, el("div", { class: "composer" }, next, box.form)));
  let loading = false;
  lastMessage[id] = 0;
  async function load() {
    if (loading) return;
    loading = true;
    try {
      const rows = await api(`/chats/${id}/messages?after=${lastMessage[id]}`);
      const atEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 120;
      for (const m of rows) {
        lastMessage[id] = m.id;
        if (m.text.startsWith("Asked the ")) waiting.add(m.text.slice(10));
        if (m.role === "report") waiting.delete(m.agent);
        messages.append(
          m.role === "user" ? el("div", { class: "user" }, el("div", { class: "bubble" }, m.text))
            : m.role === "agent" ? formatted(m.text)
            : m.role === "report" ? el("details", { class: "report" }, el("summary", {}, `${m.agent} reported back`), formatted(m.text))
            : m.role === "error" ? el("div", { class: "note bad" }, m.text)
            : el("div", { class: m.role }, m.text.replace("[Groundwork] ", "")));
      }
      const busy = state.chats.find((c) => c.id === id)?.busy;
      if (!busy) waiting.clear();
      team.replaceChildren(...TEAM.map((name) => el("span", { class: busy && (waiting.has(name) || (name === "Lead" && !waiting.size)) ? "on" : "" }, name)));
      if (rows.length && atEnd) messages.scrollTop = messages.scrollHeight;
    } finally { loading = false; }
  }
  const find = () => state.environments.find((e) => e.chat_id === id);
  const panel = once(() => find() || "", () => {
    page.classList.toggle("solo", !find());
    if (find()) { beside.replaceChildren(environment(find())); page.append(beside); } else beside.remove();
    messages.scrollTop = messages.scrollHeight;  // the column width just changed
  });
  // Where to go now: one line above the text box, with a button to the page of the environment this chat works on.
  const pointer = once(() => { const env = find(); return env ? [env.id, env.name, env.status, env.plan?.kind, env.plan?.status].join() : ""; }, () => {
    const env = find();
    if (!env) return next.replaceChildren();
    const removing = env.plan?.kind === "destroy", [says, button] = {
      planning: [removing ? "is getting a deletion plan" : "is getting a plan", "Watch it"],
      awaiting_approval: [removing ? "waits for your approval to be deleted" : "waits for your approval", "See the plan and approve"],
      applying: [removing ? "is being deleted" : "is being built", "Watch it"], ready: ["is ready", "Open it"], failed: ["stopped with an error", "See what happened"], checking: ["is being compared with your cloud", "Watch it"], destroyed: ["is deleted", "See the history"],
    }[env.status] || ["is saved as a design", "Open it"];
    next.replaceChildren(el("div", { class: "pointer " + env.status }, el("span", {}, el("strong", {}, env.name), " " + says),
      el("a", { class: "button" + (env.status === "awaiting_approval" ? " go" : ""), href: "#env/" + env.id }, button)));
  });
  view.update = () => { panel(); pointer(); load().catch(() => {}); };
  return page;
}

// ---------- the user's own AI key ----------

function keyPage() {
  const page = el("div", { class: "wrap keys" });
  let picked = state.ai.choices.find((c) => !c.ready) || state.ai.choices[0];
  const key = el("input", { type: "password", required: true, autocomplete: "off", spellcheck: false, maxLength: 500, placeholder: "Paste the key" });
  const where = el("p", { class: "small" }), title = el("span"), mine = el("div"), keep = el("input", { type: "checkbox", checked: true });
  const pick = (c) => {
    picked = c;
    key.value = "";
    title.textContent = `Your ${c.label} key`;
    where.replaceChildren("No key yet? ", el("a", { href: c.get_key, target: "_blank", rel: "noopener noreferrer" }, `Make one at ${c.company}`),
      `. It needs an API account with credit; a normal chat subscription is often not enough. The agents use ${c.models.join(" and ")}.`);
  };
  const go = async () => {  // on to the waiting question, or to the place where one is asked
    const text = question;
    question = "";
    if (text) return askAgents(text);
    location.hash = "#home";
    setTimeout(() => document.querySelector(".prompt textarea")?.focus(), 100);
  };
  add(page,
    el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "AI key"), el("p", { class: "small" }, "Bring your own key (BYOK). The agents use it, and you pay the AI company directly."))),
    question ? el("div", { class: "note plain" }, el("strong", {}, "Your question is ready: "), question, el("br"), "It is sent as soon as your key is accepted.",
      el("div", { class: "row" }, el("button", { type: "button", onclick: () => { idea = { ...readIdea(question), sentence: question }; question = ""; location.hash = "#new"; } }, "Design it without AI"))) : null,
    mine,
    el("form", { class: "sheet", onsubmit: act(async () => {
      const value = key.value.trim();
      await api("/ai-key", "PUT", { company: picked.id, key: value, save: keep.checked });
      key.value = "";
      toast(question ? `${picked.label} is ready.` : `${picked.label} is ready. Now describe what you need.`);
      await go();
    }) },
      el("h2", {}, "Add a key"),
      el("div", { class: "kinds brains", role: "radiogroup", "aria-label": "AI company" }, state.ai.choices.map((c) => el("label", {},
        el("input", { type: "radio", name: "company", checked: c === picked, onchange: () => pick(c) }), el("span", {}, c.label, el("small", {}, c.id === "openrouter" ? "One key for many AI companies" : c.company))))),
      el("label", {}, title, key), where,
      el("label", { class: "check" }, keep, "Save the key, encrypted. Without this, paste it again after every restart."),
      el("ul", { class: "types" }, [
        "The key goes from this page to Groundwork on your side, and from there only to the company you chose. We never see it.",
        "It is saved encrypted on your side, so you paste it only once. Nobody can read it back on this page. Remove deletes it.",
        "Chats, settings, plan summaries and parts of logs go to that company. Cloud keys never do.",
      ].map((t) => el("li", {}, t))),
      el("button", { class: "main", type: "submit" }, question ? "Check the key and ask" : "Check and use this key")));
  pick(picked);
  view.update = once(() => state.ai, () => {
    const have = state.ai.choices.filter((c) => c.ready);
    mine.replaceChildren(have.length ? el("section", { class: "sheet" }, el("h2", {}, "Your keys"),
      el("ul", { class: "rows" }, have.map((c) => el("li", {},
        el("div", {}, el("strong", {}, c.label), el("p", { class: "small" }, (c.id === state.ai.active ? "New chats use this one. " : "Ready. ") + (c.saved ? "Saved, encrypted." : "Not saved: gone after a restart, unless it is in your settings file."))),
        el("div", { class: "row" }, c.id === state.ai.active ? null : el("button", { type: "button", onclick: act(async () => { await api("/ai", "PUT", { company: c.id }); await go(); }) }, "Use this"),
          el("button", { type: "button", onclick: act(() => api("/ai-key/" + c.id, "DELETE")) }, "Remove"))))),
      el("p", { class: "small" }, "A chat stays with the AI company it started with.")) : "");
  });
  return page;
}

// ---------- cloud accounts ----------

const SIGN_IN = {
  azure: { id: "Subscription id", sample: "11111111-2222-3333-4444-555555555555", steps: [
    "Create an app registration, or use the managed identity of the machine running Groundwork.",
    "On the subscription, give it the Contributor and Role Based Access Control Administrator roles. A sandbox subscription keeps this away from your other work.",
    "For an app registration, put its tenant id, client id and secret in the .env file and restart Groundwork. With the Azure CLI on this computer, run az login instead.",
  ] },
  gcp: { id: "Project id", sample: "my-project-123", steps: [
    "In a project just for this, turn on the APIs: gcloud services enable compute.googleapis.com container.googleapis.com",
    "Create a service account with these roles: Kubernetes Engine Admin, Compute Network Admin, Service Account Admin, Service Account User and Project IAM Admin.",
    "Run Groundwork on a Google machine with that account, or set GOOGLE_FILE in the .env file. With the gcloud CLI on this computer, run gcloud auth application-default login instead.",
  ] },
};

function cloudForm(cloud) {
  const info = SIGN_IN[cloud], name = el("input", { required: true, maxLength: 40, placeholder: "Sandbox" });
  const account = el("input", { required: true, placeholder: info.sample, spellcheck: false, autocomplete: "off" });
  const robot = cloud === "gcp" ? el("input", { placeholder: "groundwork@my-project-123.iam.gserviceaccount.com", spellcheck: false }) : null;
  return el("form", { class: "sheet", onsubmit: act(async () => {
    await api("/connections", "POST", { cloud, name: name.value.trim(), account_id: account.value.trim(), robot: robot?.value.trim() || null });
    toast(`${state.clouds[cloud].label} is connected.`);
    location.hash = "#home";
  }) },
    el("h2", {}, state.clouds[cloud].label), el("ol", { class: "guide" }, info.steps.map((t) => el("li", {}, t))),
    el("label", {}, "Name for this account", name), el("label", {}, info.id, account),
    robot ? el("label", {}, "Service account to act as (optional)", robot) : null,
    el("button", { class: "main", type: "submit" }, "Check and connect"));
}

function serverForm() {
  const name = el("input", { required: true, maxLength: 40, placeholder: "Office rack" });
  const user = el("input", { required: true, placeholder: "ops", spellcheck: false, autocomplete: "off", maxLength: 32 });
  const port = el("input", { type: "number", required: true, min: 1, max: 65535, value: 22 });
  const hosts = el("textarea", { rows: 3, required: true, placeholder: "192.168.1.10\n192.168.1.11", spellcheck: false });
  const found = el("div", { class: "stack" });
  const forget = () => found.replaceChildren();
  for (const field of [user, port, hosts]) field.addEventListener("input", forget);
  const login = () => ({ user: user.value.trim(), port: Number(port.value) });
  return el("form", { class: "sheet", onsubmit: act(async () => {
    forget();
    const seen = await api("/servers/scan", "POST", { ...login(), hosts: hosts.value.split(/[\s,]+/).filter(Boolean) });
    found.replaceChildren(el("h3", {}, "Are these your servers?"),
      el("p", { class: "small" }, "Compare each line with your server, so nobody can pretend to be it. On the server, this shows the same text: ", el("code", {}, "for f in /etc/ssh/ssh_host_*_key.pub; do ssh-keygen -lf $f; done")),
      el("dl", { class: "facts" }, seen.flatMap((s) => [el("dt", {}, s.host), el("dd", {}, el("code", {}, s.fingerprint))])),
      el("button", { class: "main", type: "button", onclick: act(async () => {
        await api("/servers", "POST", { name: name.value.trim(), ...login(), hosts: seen.map(({ host, host_key }) => ({ host, host_key })) });
        toast("Your servers are connected.");
        location.hash = "#home";
      }) }, "They match, connect"));
  }) },
    el("ol", { class: "guide" }, [
      "Use Ubuntu or Debian servers with 2 GB of memory or more and internet access. They must not have Kubernetes yet.",
      'Make a key only for this: ssh-keygen -t ed25519 -f groundwork_key, and press Enter twice for no passphrase. Add groundwork_key.pub to ~/.ssh/authorized_keys on each server. The user needs sudo without a password.',
      "Give Groundwork the path of the key: SSH_KEY_FILE in the .env file for the container, or GROUNDWORK_SSH_KEY with start.cmd. Then restart it.",
      "Between the servers, allow TCP 6443, 2379, 2380 and 10250, and UDP 8472. Keep them closed to the internet.",
    ].map((t) => el("li", {}, t))),
    el("label", {}, "Name for this group", name), el("div", { class: "two" }, el("label", {}, "SSH user", user), el("label", {}, "SSH port", port)),
    el("label", {}, "Server addresses", hosts, el("small", {}, "One per line. The first runs the control plane, or the first three for production.")),
    el("button", { type: "submit" }, "Find the servers"), found);
}

function connectPage() {
  const body = el("div", { class: "cols" }, el("p", { class: "small" }, "Preparing…"));
  const page = el("div", { class: "wrap connect" }, el("h1", {}, "Connect a cloud or your servers"),
    el("p", {}, "This page never asks for cloud keys or passwords. Groundwork uses the sign-in of the machine it runs on, and saves only account ids and server addresses."),
    state.connections.length ? el("div", { class: "stack" }, el("h2", {}, "Connected"),
      el("ul", {}, state.connections.map((c) => el("li", {}, `${c.name}: ${state.clouds[c.cloud].label}, ${c.account_id}`)))) : null, el("h2", {}, "AWS"), body, el("h2", {}, "Azure and Google Cloud"), el("div", { class: "cols even" }, cloudForm("azure"), cloudForm("gcp")), el("h2", {}, "Your own servers"), serverForm());
  (async () => {
    const [ready, profiles] = await Promise.all([api("/connections/prepare", "POST"), api("/aws/profiles")]);
    const connect = (values) => act(async () => {
      await api("/connections/" + ready.id, "PUT", values());
      toast("AWS account connected.");
      location.hash = "#home";
    });
    const roleName = el("input", { required: true, placeholder: "Client production", maxLength: 40 });
    const accountId = el("input", { required: true, placeholder: "123456789012", pattern: "\\d{12}", title: "12 digits", inputMode: "numeric", maxLength: 12 });
    const customArn = el("input", { placeholder: "arn:aws:iam::123456789012:role/YourRole", spellcheck: false });
    // An own role replaces the account number, so only one of the two is needed.
    customArn.addEventListener("input", () => (accountId.required = !customArn.value.trim()));
    const createRole = () => {
      if (!ready.one_click) el("a", { href: `/api/connections/${ready.id}/template`, download: "groundwork-access.yaml" }).click();
      window.open(ready.console_url, "_blank", "noopener");
    };
    const profileName = el("input", { required: true, placeholder: "My test account", maxLength: 40 });
    const profile = el("select", {}, profiles.map((p) => el("option", { value: p }, p)));
    body.replaceChildren(
      el("form", { class: "sheet", onsubmit: connect(() => ({ name: roleName.value.trim(), role_arn: customArn.value.trim() || `arn:aws:iam::${accountId.value.trim()}:role/GroundworkAccess` })) },
        el("h2", {}, "With a limited role"),
        ready.principal ? "" : el("div", { class: "note" }, "This computer has no working AWS identity, so Groundwork can't use a client's role yet. Sign in with the AWS CLI, then reload this page."),
        el("p", {}, "Create a limited role in the client's AWS account. No keys are shared, and deleting the stack removes the access."),
        el("button", { class: "go", type: "button", disabled: !ready.principal, onclick: createRole }, "Create role in AWS"),
        el("ol", { class: "guide" }, (ready.one_click
          ? ["AWS opens with everything filled in. Sign in to the client's account."]
          : ["A template file downloads and AWS opens. Sign in to the client's account.", "Choose Upload a template file, pick groundwork-access.yaml, and name the stack groundwork-access."]
        ).concat(["Tick the box about IAM resources, then create the stack.", "When it says CREATE_COMPLETE, come back and connect below."]).map((t) => el("li", {}, t))),
        el("label", {}, "Name for this account", roleName),
        el("label", {}, "AWS account ID", accountId, el("small", {}, "12 digits, shown at the top right of the AWS console")),
        el("details", {}, el("summary", {}, "What can this role do?"), el("ul", { class: "types" }, [
          "Create networks and EKS clusters, only in the regions listed in the template",
          "Delete the main resources, such as clusters and networks, only when they carry the Groundwork tag",
          "Create roles only under a fixed limit, so it can't give itself admin access",
          "It has no permission to read S3 files, databases or secrets",
        ].map((t) => el("li", {}, t)))),
        el("details", {}, el("summary", {}, "Use a role you made yourself"), el("div", { class: "stack" },
          el("p", { class: "small" }, "Give it this trust policy, and permission to manage VPC, EKS, EC2, IAM, KMS and CloudWatch Logs."),
          el("pre", { tabIndex: 0 }, ready.trust_policy),
          el("div", {}, el("button", { type: "button", onclick: copy(ready.trust_policy) }, "Copy trust policy")),
          el("label", {}, "Role ARN", customArn))),
        el("button", { class: "main", type: "submit" }, "Check and connect")),
      el("form", { class: "sheet", onsubmit: connect(() => ({ name: profileName.value.trim(), profile: profile.value })) },
        el("h2", {}, "With a profile"),
        el("p", {}, "Use an AWS profile that is already on this computer. Choose a sandbox account."),
        ...(profiles.length ? [el("label", {}, "Account name", profileName), el("label", {}, "AWS profile", profile),
          el("button", { class: "main", type: "submit" }, "Check and connect")]
          : [el("div", { class: "note" }, "No AWS profiles were found on this computer.")])));
  })().catch((error) => body.replaceChildren(el("div", { class: "note bad" }, error.message)));
  return page;
}

// ---------- free and Pro ----------

const PLANS = [
  ["One development cluster on AWS, Azure or Google Cloud", true], ["Live design, prices and cloud comparison", true], ["AI agents with your own key: Claude, OpenAI, Gemini, Grok or OpenRouter", true], ["You approve every plan, and you see everything that gets installed", true],
  ["Download the code of your environments", false], ["More than one environment", false], ["Production clusters", false], ["Docker containers, with the Container keeper agent", false], ["Your own servers", false],
  ["Delete timers", false], ["Checks for changes made outside Groundwork", false], ["Planned Kubernetes upgrades", false], ["Rules and your own templates", false], ["Teammates with their own sign-in and role", false],
];

// Why this design can't be built on the free plan, or nothing. The app checks it again itself.
function needsPro(spec, env) {
  if (state.edition.pro) return null;
  const other = state.environments.find((e) => e.exists_in_aws && e.id !== env?.id);
  return spec.container ? "Docker containers need Pro." : spec.cloud === "onprem" ? "Your own servers need Pro." : spec.tier === "prod" ? "Production needs Pro."
    : other ? `The free plan has one cluster, and ${other.name} already uses it.` : null;
}
const proNote = (spec, env) => { const why = needsPro(spec, env); return why ? [el("div", { class: "note pro" }, el("strong", {}, why), " You can design it and see the price for free. ", el("a", { href: "#plan" }, "See Pro"))] : []; };

function planPage() {
  const page = el("div", { class: "wrap" });
  view.update = once(() => state.edition, () => {
    const now = state.edition, key = el("textarea", { rows: 3, required: true, spellcheck: false, placeholder: "Paste your licence key", "aria-label": "Licence key" });
    const list = (pro) => el("ul", { class: "ticks" }, PLANS.map(([text, free]) => el("li", { class: pro || free ? "" : "off" }, el("span", { "aria-hidden": "true" }, pro || free ? "✓" : "✕"), text, pro || free ? "" : el("span", { class: "sr" }, " (not included)"))));
    page.replaceChildren(
      el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "Plan"), el("p", { class: "small" }, now.pro ? `Pro for ${now.name}, until ${new Date(now.until * 1000).toLocaleDateString("en", { dateStyle: "long" })}.` : "You are on the free plan."))),
      now.problem ? el("div", { class: "note bad" }, now.problem) : "",
      el("div", { class: "two plans-two" },
        el("section", { class: "sheet" + (now.pro ? "" : " mine") }, el("header", { class: "row between" }, el("h2", {}, "Free"), now.pro ? null : el("span", { class: "chip" }, "Your plan")), el("p", { class: "big" }, "$0"), list(false)),
        el("section", { class: "sheet" + (now.pro ? " mine" : "") }, el("header", { class: "row between" }, el("h2", {}, "Pro"), now.pro ? el("span", { class: "chip" }, "Your plan") : null), el("p", { class: "big" }, `$${now.price} `, el("small", {}, "a month, for one installation")), list(true),
          now.pro ? null : el("a", { class: "button main", href: "pricing.html" }, "Get Pro"))),
      el("section", { class: "sheet" }, el("h2", {}, "Licence key"),
        el("p", { class: "small" }, "The key is checked on this computer. Nothing is sent to us. When a licence ends, what you built keeps running, and you can still delete it. Download its code before the licence ends."),
        now.pro ? el("div", { class: "row" }, el("button", { type: "button", onclick: act(() => api("/licence", "DELETE")) }, "Remove this licence"))
          : el("form", { class: "stack", onsubmit: act(async () => { await api("/licence", "PUT", { key: key.value.trim() }); toast("Pro is on. Thank you!"); }) }, key, el("div", { class: "row" }, el("button", { class: "main", type: "submit" }, "Turn on Pro")))));
  });
  return page;
}

// ---------- templates, rules, activity ----------

const BUILT_IN = [
  { name: "Small test cluster", about: "Two small machines. The cheapest choice.", spec: { tier: "dev", node_size: "small", min_nodes: 2, max_nodes: 2 } },
  { name: "Team development", about: "Medium machines, from 2 up to 4.", spec: { tier: "dev", node_size: "medium", min_nodes: 2, max_nodes: 4 } },
  { name: "Production", about: "Three zones, large machines, from 3 up to 6.", spec: { tier: "prod", node_size: "large", min_nodes: 3, max_nodes: 6 } },
];

function templatesPage() {
  const page = el("div", { class: "wrap" });
  const use = (spec) => () => { carry = { ...EXAMPLE, ...spec, name: "" }; location.hash = "#new"; };
  const card = (name, about, spec, remove) => el("article", { class: "sheet" }, el("h3", {}, name), el("p", { class: "small" }, about),
    blueprint({ ...EXAMPLE, ...spec }, state.regions, "built", true),
    el("div", { class: "row" }, el("button", { class: "main", onclick: use(spec) }, "Use this"), remove));
  view.update = once(() => state.templates, () => {
    const mine = state.templates || [];
    page.replaceChildren(el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "Templates"), el("p", { class: "small" }, "Start from a ready design. You can change everything before saving."))),
      el("section", { class: "section" }, el("h2", {}, "Ready to use"), el("div", { class: "cards" }, BUILT_IN.map((t) => card(t.name, t.about, t.spec)))),
      el("section", { class: "section" }, el("h2", {}, "Yours"), mine.length ? el("div", { class: "cards" }, mine.map((t) =>
        card(t.name, `${state.clouds[t.spec.cloud].label}, ${state.regions[t.spec.region]}`, t.spec, el("button", { onclick: act(async () => { await api("/templates/" + t.id, "DELETE"); await refresh(); }) }, "Remove"))))
        : el("p", { class: "small" }, "None yet. Open an environment and press Save as template.")));
  });
  return page;
}

function rulesPage() {
  const page = el("div", { class: "wrap" });
  (async () => {
    const now = await api("/rules");
    const money = el("input", { type: "number", min: 0, value: now.max_monthly_usd || "", placeholder: "No limit" });
    const nodes = el("input", { type: "number", min: 0, max: 20, value: now.max_nodes || "", placeholder: "No limit" });
    const clouds = Object.entries(state.clouds).map(([k, c]) => [k, c.label, el("input", { type: "checkbox", checked: !now.clouds.length || now.clouds.includes(k) })]);
    const closed = el("input", { type: "checkbox", checked: now.no_open_api });
    page.append(el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "Rules"), el("p", { class: "small" }, "Limits for every environment, for you and for the AI agents. They never stop you from deleting."))),
      el("form", { class: "sheet rules", onsubmit: act(async () => {
        const chosen = clouds.filter(([, , box]) => box.checked).map(([k]) => k);
        if (!chosen.length) throw new Error("Allow at least one cloud.");
        await api("/rules", "PUT", { max_monthly_usd: Number(money.value), max_nodes: Number(nodes.value), clouds: chosen.length === clouds.length ? [] : chosen, no_open_api: closed.checked });
        toast("Rules saved.");
      }) },
        el("label", {}, "Highest monthly cost of one environment, in dollars", money), el("label", {}, "Most nodes in one environment", nodes),
        el("fieldset", {}, el("legend", {}, "Allowed clouds"), clouds.map(([, label, box]) => el("label", { class: "check" }, box, label))),
        el("label", { class: "check" }, closed, "Never open the Kubernetes API to the whole internet"),
        isOwner() ? el("button", { class: "main", type: "submit" }, "Save rules") : el("p", { class: "small" }, "Only an owner can change these rules.")));
  })().catch((error) => page.append(el("div", { class: "note bad" }, error.message)));
  return page;
}

const DID = { environment_saved: "Design saved", plan_started: "Plan started", plan_approved: "Plan approved", plan_declined: "Plan declined", apply_finished: "Run finished", job_interrupted: "Stopped by a restart",
  software_downloaded: "Software list downloaded", record_opened: "Run record opened", connection_added: "Cloud account connected", check_started: "Check started", check_finished: "Check finished", timer_set: "Delete timer set", timer_removed: "Delete timer removed", timer_failed: "Delete timer failed", code_downloaded: "Code downloaded",
  container_unhealthy: "Container not healthy", container_recovered: "Container healthy again", keeper_started: "Container keeper started", keeper_failed: "Container keeper could not start", keeper_on: "Container keeper switched on", keeper_off: "Container keeper switched off",
  rules_changed: "Rules changed", template_added: "Template saved", template_removed: "Template removed", licence_added: "Pro licence added", licence_removed: "Pro licence removed", ai_key_added: "AI key added", ai_key_removed: "AI key removed",
  owner_created: "First account created", teammate_invited: "Invitation made", teammate_joined: "Teammate joined", teammate_removed: "Teammate removed", role_changed: "Role changed", password_changed: "Password changed", password_link_made: "New password link made", link_cancelled: "Link cancelled",
  github_on: "GitHub sign-in switched on", github_off: "GitHub sign-in switched off", github_connected: "GitHub account connected", github_disconnected: "GitHub account disconnected" };

function activityPage() {
  const page = el("div", { class: "wrap" });
  api("/activity").then((rows) => page.append(
    el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "Activity"), el("p", { class: "small" }, "The last 100 things that happened."))),
    el("section", { class: "section" }, rows.length ? el("div", { class: "table" }, el("table", {}, el("thead", {}, el("tr", {}, ["When", "Who", "What", "Environment", "Details"].map((t) => el("th", {}, t)))),
      el("tbody", {}, rows.map((r) => el("tr", {}, el("td", {}, when(r.at)), el("td", {}, r.by || ""), el("td", {}, DID[r.action] || r.action.replaceAll("_", " ")), el("td", {}, r.env || ""),
        el("td", { class: "wide" }, { apply: "Build", destroy: "Delete" }[r.note] || r.note)))))) : el("p", {}, "Nothing has happened yet."))))
    .catch((error) => page.append(el("div", { class: "note bad" }, error.message)));
  return page;
}

// ---------- team and account ----------

const ROLES = { planner: ["Can plan", "Designs, chats and makes plans. Can't build or delete."], approver: ["Can approve", "Also says yes to building and deleting."], owner: ["Owner", "Can do everything, also accounts, keys, rules and people."] };

function teamPage() {
  const page = el("div", { class: "wrap people-page" }), me = state.me, owner = me.role === "owner", people = el("div", { class: "stack" });
  const field = (label, input) => el("label", {}, label, input);
  const secret = (fill) => el("input", { type: "password", autocomplete: fill, maxLength: 200, required: true });
  const roles = (now, label) => el("select", { "aria-label": label }, Object.entries(ROLES).map(([k, [name]]) => el("option", { value: k, selected: k === now }, name)));

  const showLink = (link, text) => {
    const url = `${location.origin}/join#${link}`, box = el("input", { value: url, readOnly: true, "aria-label": "Link", onfocus: () => box.select() });
    fresh.replaceChildren(el("div", { class: "note good stack" }, el("strong", {}, text), box, el("div", {}, el("button", { type: "button", onclick: copy(url) }, "Copy the link")),
      el("span", { class: "small" }, "Send it only to that person, in a private message. It works once. You can't see it again after you leave this page.")));
  };
  const fresh = el("div");
  async function drawPeople() {
    const now = await api("/team"), pick = roles("planner", "What can they do?"), about = el("p", { class: "small" }), tell = () => { about.textContent = ROLES[pick.value][1]; };
    pick.addEventListener("change", tell);
    tell();
    const change = (fn) => act(async () => { await fn(); await drawPeople(); });
    people.replaceChildren(
      el("ul", { class: "rows people" }, now.people.map((p) => {
        const role = roles(p.role, `Role of ${p.name}`), sure = el("details", {}, el("summary", {}, "Remove"), el("button", { type: "button", class: "danger", onclick: change(() => api("/team/" + p.id, "DELETE")) }, `Yes, remove ${p.name}`));
        role.addEventListener("change", async () => { try { await api("/team/" + p.id, "PUT", { role: role.value }); toast(`${p.name}: ${ROLES[role.value][0]}`); } catch (error) { toast(error.message); } await drawPeople(); });
        return el("li", {}, el("div", {}, el("strong", {}, p.name, p.id === me.id ? " (you)" : ""), el("p", { class: "small" }, (p.seen ? `Last sign-in ${when(p.seen)}` : "Never signed in") + (p.github_name ? ` · GitHub: ${p.github_name}` : ""))),
          p.id === me.id ? el("span", { class: "chip" }, ROLES[p.role][0]) : el("div", { class: "row" }, role,
            el("button", { type: "button", onclick: act(async () => showLink((await api(`/team/${p.id}/reset`, "POST")).link, `New password link for ${p.name}. It ends in 1 day.`)) }, "Forgot password"), sure));
      }), now.links.map((l) => el("li", {}, el("div", {}, el("strong", {}, l.name ? `Password link for ${l.name}` : `Open invitation: ${ROLES[l.role][0]}`), el("p", { class: "small" }, `Ends ${when(l.expires)}`)),
        el("button", { type: "button", onclick: change(() => api("/team/links/" + l.id, "DELETE")) }, "Cancel")))),
      state.edition.pro ? el("form", { class: "stack", onsubmit: act(async () => { const { link } = await api("/team/links", "POST", { role: pick.value }); await drawPeople(); showLink(link, "The invitation is ready. It ends in 7 days."); }) },
        el("h3", {}, "Invite a teammate"), field("What can they do?", pick), about, el("div", {}, el("button", { class: "main", type: "submit" }, "Make an invitation link")))
        : el("div", { class: "note pro" }, el("strong", {}, "Teammates are part of Pro."), " The free plan is for one person. ", el("a", { href: "#plan" }, "See Pro")));
  }

  const old = secret("current-password"), fresh1 = secret("new-password"), fresh2 = secret("new-password");
  const mine = !me.id ? el("section", { class: "sheet stack" }, el("h2", {}, "Create your account"),
    el("p", {}, "Now anyone who uses this computer can open Groundwork. With an account it asks for your user ID and password, and you can add teammates."),
    el("p", { class: "small" }, "It is saved only on this computer. We never see it."), el("div", {}, el("a", { class: "button main", href: "/setup" }, "Create my account")))
    : el("section", { class: "sheet" }, el("h2", {}, "Your account"), el("p", {}, el("strong", {}, me.name), ` · ${ROLES[me.role][0]}`),
      el("details", {}, el("summary", {}, "Change my password"), el("form", { class: "stack", onsubmit: act(async () => {
        if (fresh1.value !== fresh2.value) throw new Error("The two new passwords are not the same.");
        await api("/me/password", "PUT", { old: old.value, new: fresh1.value });
        old.value = fresh1.value = fresh2.value = "";
        toast("Your password is changed. Other computers are signed out.");
      }) }, field("Password now", old), field("New password", fresh1), field("New password again", fresh2), el("p", { class: "small" }, "At least 12 characters."), el("div", {}, el("button", { type: "submit" }, "Change password")))), myGithub(me));
  add(page, el("header", { class: "page-head" }, el("div", {}, el("h1", {}, "Team"), el("p", { class: "small" }, "Accounts live only in this Groundwork, on your side."))), mine,
    owner && me.id ? el("section", { class: "sheet stack" }, el("h2", {}, "People"), fresh, people) : null, owner && me.id ? githubBox() : null, owner ? wipeBox(me) : null);
  if (owner && me.id) drawPeople().catch((error) => people.replaceChildren(el("div", { class: "note bad" }, error.message)));
  return page;
}

function myGithub(me) {
  if (me.github_name) return el("div", { class: "row" }, el("span", {}, "Connected to GitHub as ", el("strong", {}, me.github_name)),
    el("button", { type: "button", onclick: act(async () => { await api("/me/github", "DELETE"); toast("GitHub is disconnected."); show(); }) }, "Disconnect"));
  if (!state.github) return null;
  const pass = el("input", { type: "password", autocomplete: "current-password", maxLength: 200, required: true });
  return el("details", {}, el("summary", {}, "Connect my GitHub account"), el("form", { class: "stack", onsubmit: act(async () => {
    const { url } = await api("/me/github", "POST", { password: pass.value });
    location.href = url;
  }) }, el("p", { class: "small" }, "Then you can sign in with one click. GitHub only tells Groundwork who you are. It gets no access to your code."),
    el("label", {}, "Your Groundwork password", pass), el("div", {}, el("button", { type: "submit" }, "Continue to GitHub"))));
}

// The owner makes a GitHub OAuth app for this installation. Its secret stays here, encrypted.
function githubBox() {
  const box = el("section", { class: "sheet stack" }, el("h2", {}, "Sign in with GitHub"));
  if (state.github) {
    add(box, el("p", {}, "It is on. Everyone connects their own GitHub account on this page. New teammates can use it with their invitation link."),
      el("details", {}, el("summary", {}, "Switch it off"), el("p", { class: "small" }, "People without a password then need a password link from you."),
        el("button", { type: "button", class: "danger", onclick: act(async () => { await api("/github-app", "DELETE"); toast("GitHub sign-in is off."); show(); }) }, "Yes, switch it off")));
    return box;
  }
  const id = el("input", { required: true, autocomplete: "off", spellcheck: false, maxLength: 100 }), secret = el("input", { type: "password", required: true, autocomplete: "off", maxLength: 200 }), steps = el("ol", { class: "guide" });
  add(box, el("p", {}, "You and your teammates can sign in with one click. Setting it up takes about 2 minutes, once."), el("details", {}, el("summary", {}, "Set it up"), steps,
    el("form", { class: "stack", onsubmit: act(async () => {
      await api("/github-app", "PUT", { client_id: id.value.trim(), secret: secret.value.trim() });
      secret.value = "";
      toast("GitHub sign-in is on. Now connect your own account.");
      show();
    }) }, el("label", {}, "Client ID", id), el("label", {}, "Client secret", secret, el("small", {}, "It is saved encrypted on your side.")), el("div", {}, el("button", { class: "main", type: "submit" }, "Check and switch on")))));
  api("/github-app").then(({ home, back }) => {
    const form = "https://github.com/settings/applications/new?" + new URLSearchParams({ "oauth_application[name]": "Groundwork", "oauth_application[url]": home, "oauth_application[callback_url]": back });
    steps.replaceChildren(...[
      [el("a", { href: form, target: "_blank", rel: "noopener noreferrer" }, "Open the form on GitHub"), ". Most of it is filled in."],
      ["Check the two addresses. Homepage URL: ", el("code", {}, home), " and Authorization callback URL: ", el("code", {}, back)],
      ["Press Register application, then Generate a new client secret."], ["Copy the client ID and the secret into the boxes below."]].map((t) => el("li", {}, ...t)));
  }).catch((error) => steps.replaceChildren(el("li", {}, error.message)));
  return box;
}

function wipeBox(me) {
  const live = state.environments.filter((e) => e.exists_in_aws).map((e) => e.name);
  const word = el("input", { required: true, autocomplete: "off", spellcheck: false, placeholder: "delete my data" }), pass = el("input", { type: "password", autocomplete: "current-password", maxLength: 200, required: true });
  const leave = el("input", { type: "checkbox", required: true });
  return el("section", { class: "sheet stack wipe" }, el("h2", { class: "danger" }, "Delete my data"),
    el("p", {}, "Removes everything Groundwork keeps on this machine: accounts, designs, chats, plans, logs, state files, your AI key and a licence you pasted here. An AI key that you wrote in a settings file (.env) comes back after a restart, so remove it there. The agents that Groundwork made in your Claude account stay until you delete them there."),
    live.length ? el("div", { class: "note bad" }, el("strong", {}, `Still running in your cloud: ${live.join(", ")}. `), "Deleting your data doesn't delete them. They keep costing money, and Groundwork can't change or delete them any more. Delete them first" + (state.edition.pro ? ", or download “Code with state” for each one." : ".")) : null,
    el("details", {}, el("summary", {}, "I want to delete everything"), el("form", { class: "stack", onsubmit: act(async () => {
      const done = await api("/data/delete", "POST", { confirm: word.value.trim().toLowerCase(), password: me.id ? pass.value : "", leave_running: !!live.length && leave.checked });
      const rest = [done.claude_chats_left ? `${done.claude_chats_left} chat(s) could not be deleted at Claude. Delete them in your Claude Console.` : "", done.stuck.length ? `Some files were in use: ${done.stuck.join(", ")}. Restart Groundwork and do this again.` : ""].filter(Boolean);
      document.body.replaceChildren(el("div", { class: "wrap gone" }, el("div", { class: "sheet stack" }, el("h1", {}, "Your data is deleted"), rest.map((t) => el("div", { class: "note" }, t)),
        el("p", {}, "Backups that you made yourself, and access roles in your cloud, are still there. Remove them if you don't need them."), state.login ? el("p", {}, "To start again, make a new account. If it asks for a setup code, you find it in the log of Groundwork, or it is your setup password.") : null, el("a", { class: "button main", href: "app.html" }, "Start again"))));
      wiped = true;
    }) }, live.length ? el("label", { class: "check" }, leave, "Leave them running. I will manage them myself.") : null,
      el("label", {}, "Type “delete my data” to confirm", word), me.id ? el("label", {}, "Your password", pass) : null, el("p", { class: "small" }, "This can't be undone."),
      el("div", {}, el("button", { class: "danger", type: "submit" }, "Delete everything")))));
}

// ---------- routing and refreshing ----------

function show() {
  const [name, id] = (location.hash.slice(1) || "home").split("/");
  view = {};
  const page = { env: environmentPage, new: designPage, edit: designPage, connect: connectPage, key: state.ai && keyPage, templates: templatesPage, rules: rulesPage, activity: activityPage, team: state.me && teamPage, plan: planPage, example: examplePage, chat: id && chatPage }[name] || homePage;
  $("main").replaceChildren(page(id));
  $("main").scrollTop = 0;
  topbar();
  view.update?.();
  view.poll?.();
}

async function refresh() {
  if (wiped) return;
  const look = () => [state.ai?.active, state.agents_ready, state.edition.pro, state.me?.role].join(), before = look();
  state = await api("/state");
  if (look() !== before) topbar();
  view.update?.();
  view.poll?.();
}

addEventListener("hashchange", show);
(async function start() {
  try { state = await api("/state"); learnSizes(state.clouds); show(); }
  catch (error) { toast(error.message); setTimeout(start, 3000); return; }
  let lost = false;
  setInterval(async () => {
    if (document.hidden) return;
    try { await refresh(); if (lost) { lost = false; $("toast").hidden = true; } }
    catch { if (!lost) toast("The connection to Groundwork was lost. Trying again."); lost = true; }
  }, 2000);
})();
