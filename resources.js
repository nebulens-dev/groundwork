// Says in plain words what a list of resource types is. Anything not named here is shown as "other items", never hidden.
import { el } from "./dom.js";

const GROUPS = [
  ["Your app", "The containers that run your image", /^aws_ecs_\w+$/],
  ["Load balancer", "Gives the app its address and sends visitors to working copies", /^aws_lb(_\w+)?$/],
  ["Kubernetes cluster", "The control plane that runs your cluster", /^(aws_eks_cluster|azurerm_kubernetes_cluster|google_container_cluster)$/],
  ["Machine group", "The group of machines your apps run on", /^(aws_eks_node_group|aws_launch_template|azurerm_kubernetes_cluster_node_pool|google_container_node_pool)$/],
  ["Private network", "Keeps it apart from everything else", /^(aws_(vpc|subnet|route|route_table|route_table_association|default_route_table|default_network_acl|internet_gateway)|azurerm_(virtual_network|subnet)|google_compute_(network|subnetwork|router))$/],
  ["Internet way out", "Lets machines download updates. Has an hourly price", /^(aws_(nat_gateway|eip)|azurerm_(nat_gateway|public_ip|nat_gateway_public_ip_association|subnet_nat_gateway_association)|google_compute_router_nat)$/],
  ["Firewall rules", "Decide which traffic is allowed", /^aws_(security_group|security_group_rule|default_security_group|vpc_security_group_\w+)$/],
  ["Access and roles", "Who and what may use it", /^(aws_(iam_\w+|eks_access_\w+)|azurerm_(role_assignment|user_assigned_identity)|google_(project_iam_member|service_account)\w*)$/],
  ["Encryption key", "Protects Kubernetes secrets", /^aws_kms_\w+$/],
  ["Cluster add-ons", "Networking, DNS and other basics inside the cluster", /^aws_eks_addon$/],
  ["Logs", "What it writes while it runs", /^aws_cloudwatch_log_group$/],
  ["Resource group", "The folder that holds everything in Azure", /^azurerm_resource_group$/],
];

const COUNTED = [["network", /^(aws_vpc|azurerm_virtual_network|google_compute_network)$/], ["subnet", /_subnet(work)?$/], ["app service", /^aws_ecs_service$/], ["load balancer", /^aws_lb$/], ["cluster", /^(aws_eks_cluster|azurerm_kubernetes_cluster|google_container_cluster)$/],
  ["machine group", /^(aws_eks_node_group|google_container_node_pool)$/], ["NAT gateway", /^(aws_nat_gateway|azurerm_nat_gateway|google_compute_router_nat)$/], ["encryption key", /^aws_kms_key$/]];
export function summaryLine(types) {
  const all = Object.entries(types), sum = (list) => list.reduce((n, [, c]) => n + c, 0);
  const parts = COUNTED.map(([name, match]) => [name, sum(all.filter(([t]) => match.test(t)))]).filter(([, n]) => n);
  const rest = sum(all) - parts.reduce((n, [, c]) => n + c, 0);
  return [...parts.map(([name, n]) => `${n} ${name}${n > 1 ? "s" : ""}`), rest ? `${rest} smaller item${rest > 1 ? "s" : ""}` : null].filter(Boolean).join(", ");
}

// The build while it runs: one line for each group in plain words, instead of the raw log.
export function buildSteps(types, now, total) {
  const kinds = [...new Set([...Object.keys(types || {}), ...Object.keys(now.done), ...Object.keys(now.working)])];
  const count = (from, list) => list.reduce((n, t) => n + (from[t] || 0), 0);
  const groups = [...GROUPS.map(([title, , pattern]) => [title, kinds.filter((t) => pattern.test(t))]),
    ["Other items", kinds.filter((t) => !GROUPS.some(([, , pattern]) => pattern.test(t)))]].filter(([, list]) => list.length);
  const finished = count(now.done, kinds), all = Math.max(total, finished);
  return [el("p", { class: "small" }, `${finished} of ${all} items finished`), el("progress", { max: all || 1, value: finished, "aria-label": "Items finished" }),
    el("ul", { class: "buildlist" }, groups.map(([title, list]) => {
      const busy = count(now.working, list), done = count(now.done, list);
      const look = busy ? ["now", "Working"] : done && done >= count(types || {}, list) ? ["done", "Done"] : done ? ["now", "Partly done"] : ["", "Waiting"];
      return el("li", { class: look[0] }, el("span", {}, title), el("small", {}, look[1]));
    }))];
}

export function resourceList(types, spec) {
  const left = { ...types }, rows = [];
  const take = (match) => Object.keys(left).filter((t) => match(t)).map((t) => { const n = left[t]; delete left[t]; return [t, n]; });
  for (const [title, why, pattern] of GROUPS) {
    const found = take((t) => pattern.test(t));
    const nodes = spec.min_nodes === spec.max_nodes ? spec.min_nodes : `${spec.min_nodes} to ${spec.max_nodes}`;
    if (found.length) rows.push([title, title === "Machine group" ? `${nodes} machines that your apps run on` : why, found]);
  }
  const rest = take(() => true);
  if (rest.length) rows.push(["Other items", "Small helpers used while building", rest]);
  return el("ul", { class: "made" }, rows.map(([title, why, found]) => el("li", {},
    el("details", {}, el("summary", {}, el("span", {}, el("strong", {}, title), el("small", {}, why)), el("b", {}, String(found.reduce((sum, [, n]) => sum + n, 0)))),
      el("ul", { class: "types" }, found.map(([t, n]) => el("li", {}, el("code", {}, t), ` × ${n}`)))))));
}
