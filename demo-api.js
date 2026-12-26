// Public demo only. Answers the app's questions inside the browser, with the same prices the real app uses.
// There is no server behind it: nothing is saved, built or sent anywhere.
const DATA = {"hours": 730, "price": 49, "regions": {"us-east-1": "N. Virginia", "us-east-2": "Ohio", "us-west-2": "Oregon", "ca-central-1": "Canada Central", "sa-east-1": "Sao Paulo", "eu-west-1": "Ireland", "eu-west-2": "London", "eu-central-1": "Frankfurt", "ap-south-1": "Mumbai", "ap-southeast-1": "Singapore", "ap-southeast-2": "Sydney", "ap-northeast-1": "Tokyo", "eastus": "US Virginia", "eastus2": "US Virginia 2", "westus3": "US Arizona", "canadacentral": "Toronto", "brazilsouth": "Brazil South", "northeurope": "Ireland (Azure)", "uksouth": "London (Azure)", "germanywestcentral": "Frankfurt (Azure)", "centralindia": "Pune", "southeastasia": "Singapore (Azure)", "australiaeast": "Sydney (Azure)", "japaneast": "Tokyo (Azure)", "us-east1": "South Carolina", "us-central1": "Iowa", "us-west1": "Oregon (Google)", "northamerica-northeast1": "Montreal", "southamerica-east1": "Sao Paulo (Google)", "europe-west1": "Belgium", "europe-west2": "London (Google)", "europe-west3": "Frankfurt (Google)", "asia-south1": "Mumbai (Google)", "asia-southeast1": "Singapore (Google)", "australia-southeast1": "Sydney (Google)", "asia-northeast1": "Tokyo (Google)", "onprem": "Your servers"}, "contact": "https://github.com/syedammarsuhail/groundwork/issues/new", "clouds": {"aws": {"label": "AWS", "service": "Amazon EKS", "account": "AWS account", "regions": {"us-east-1": "N. Virginia", "us-east-2": "Ohio", "us-west-2": "Oregon", "ca-central-1": "Canada Central", "sa-east-1": "Sao Paulo", "eu-west-1": "Ireland", "eu-west-2": "London", "eu-central-1": "Frankfurt", "ap-south-1": "Mumbai", "ap-southeast-1": "Singapore", "ap-southeast-2": "Sydney", "ap-northeast-1": "Tokyo"}, "admin_hint": "IAM user or role ARNs, such as arn:aws:iam::123456789012:user/sam", "has_admins": true, "sizes": {"small": "t3.medium (2 vCPU, 4 GB)", "medium": "m6i.large (2 vCPU, 8 GB)", "large": "m6i.xlarge (4 vCPU, 16 GB)"}}, "azure": {"label": "Azure", "service": "Azure AKS", "account": "Azure subscription", "regions": {"eastus": "US Virginia", "eastus2": "US Virginia 2", "westus3": "US Arizona", "canadacentral": "Toronto", "brazilsouth": "Brazil South", "northeurope": "Ireland (Azure)", "uksouth": "London (Azure)", "germanywestcentral": "Frankfurt (Azure)", "centralindia": "Pune", "southeastasia": "Singapore (Azure)", "australiaeast": "Sydney (Azure)", "japaneast": "Tokyo (Azure)"}, "admin_hint": "Microsoft Entra object ids of users or groups, such as 11111111-2222-3333-4444-555555555555", "has_admins": true, "sizes": {"small": "Standard_D2als_v7 (2 vCPU, 4 GB)", "medium": "Standard_D2as_v7 (2 vCPU, 8 GB)", "large": "Standard_D4as_v7 (4 vCPU, 16 GB)"}}, "gcp": {"label": "Google Cloud", "service": "Google GKE", "account": "Google project", "regions": {"us-east1": "South Carolina", "us-central1": "Iowa", "us-west1": "Oregon (Google)", "northamerica-northeast1": "Montreal", "southamerica-east1": "Sao Paulo (Google)", "europe-west1": "Belgium", "europe-west2": "London (Google)", "europe-west3": "Frankfurt (Google)", "asia-south1": "Mumbai (Google)", "asia-southeast1": "Singapore (Google)", "australia-southeast1": "Sydney (Google)", "asia-northeast1": "Tokyo (Google)"}, "admin_hint": "none here. Give people the Kubernetes Engine Admin role in the Google project instead", "has_admins": false, "sizes": {"small": "e2-medium (2 shared vCPU, 4 GB)", "medium": "e2-standard-2 (2 vCPU, 8 GB)", "large": "e2-standard-4 (4 vCPU, 16 GB)"}}, "onprem": {"label": "Your own servers", "service": "K3s", "account": "server group", "regions": {"onprem": "Your servers"}, "admin_hint": "none here. Whoever can use sudo on the first server is an admin", "has_admins": false, "sizes": {"small": "your hardware (whatever each server has)", "medium": "your hardware (whatever each server has)", "large": "your hardware (whatever each server has)"}}}, "sizes": {"aws": {"small": ["t3.medium", "2 vCPU, 4 GB", 0.0416], "medium": ["m6i.large", "2 vCPU, 8 GB", 0.096], "large": ["m6i.xlarge", "4 vCPU, 16 GB", 0.192]}, "azure": {"small": ["Standard_D2als_v7", "2 vCPU, 4 GB", 0.0804], "medium": ["Standard_D2as_v7", "2 vCPU, 8 GB", 0.0908], "large": ["Standard_D4as_v7", "4 vCPU, 16 GB", 0.182]}, "gcp": {"small": ["e2-medium", "2 shared vCPU, 4 GB", 0.0335], "medium": ["e2-standard-2", "2 vCPU, 8 GB", 0.067], "large": ["e2-standard-4", "4 vCPU, 16 GB", 0.134]}, "onprem": {"small": ["your hardware", "whatever each server has", 0], "medium": ["your hardware", "whatever each server has", 0], "large": ["your hardware", "whatever each server has", 0]}}, "containers": {"small": [256, 512, "0.25 vCPU, 0.5 GB"], "medium": [512, 1024, "0.5 vCPU, 1 GB"], "large": [1024, 2048, "1 vCPU, 2 GB"]}, "rates": {"vcpu": 0.04048, "gb": 0.004445, "balancer": 0.0225, "address": 0.005}, "notes": {"aws": "Rough guide from us-east-1 list prices. Disks, data transfer, logs and load balancers are extra, and other regions differ.", "azure": "Rough guide from eastus list prices. Disks, data transfer, logs and load balancers are extra, and other regions differ.", "gcp": "Rough guide from us-central1 list prices. Disks, data transfer, logs and load balancers are extra, and other regions differ. The Google prices come from a third-party list.", "onprem": "There is no cloud bill. You already pay for your own servers.", "container": "Rough guide from us-east-1 list prices. Data transfer, logs and load balancer traffic are extra, and other regions differ."}, "warnings": {"onprem": ["The Kubernetes API uses port 6443 on your servers. Groundwork doesn't change your firewall, so make sure that port can't be reached from the internet.", "One server runs the control plane. If you lose it, you lose the cluster, so keep a backup."], "everyone": "Everyone on the internet can open this app.", "http": "The address uses http, not https, so don't send passwords or private data through it yet.", "version": "This image has no fixed version, so a restart can start different software. Add a version, such as nginx:1.29.", "private": "The Kubernetes API will be private. kubectl will only work from inside its network. Allow your public IP address to use it from your computer.", "aws_grow": "On AWS, the cluster starts with the fewest machines and doesn't add more by itself. For that, install the Cluster Autoscaler, or choose a higher fewest number before you build.", "gcp_dev": "Google starts the same number of machines in each of 2 zones, so this cluster can start with a few more than the fewest you chose.", "gcp_prod": "Google starts the same number of machines in each of 3 zones, so this cluster can start with a few more than the fewest you chose.", "open": "The Kubernetes API will be reachable from the whole internet.", "azure": "On Azure, outgoing internet traffic uses one NAT gateway, so it has no backup if that gateway's zone fails."}, "compare": {"aws dev": "The control plane is billed from the first hour.", "aws prod": "One way out to the internet in each zone, so losing a zone doesn't stop it.", "azure dev": "The control plane is free, but has no uptime promise.", "azure prod": "All zones share one way out to the internet.", "gcp dev": "Google upgrades Kubernetes by itself.", "gcp prod": "Google upgrades Kubernetes by itself."}, "rules": {"max_monthly_usd": 0, "max_nodes": 0, "clouds": [], "no_open_api": false}};
const { clouds: C, regions, sizes, containers, rates, notes, warnings: W, contact } = DATA;
const HOURS = DATA.hours;
const ONLY_DEMO = "This is a demo, so nothing is saved or built. Contact us to run it in your own cloud.";

// Like Python: a half goes to the even number.
const round = (x) => x % 1 === 0.5 ? 2 * Math.round(x / 2) : Math.round(x);

function hourly(s, nodes) {
  const prod = s.tier === "prod";
  if (s.container) {
    const [cpu, memory] = containers[s.container.size];
    return [rates.balancer, rates.address * ((prod ? 3 : 2) + nodes), (cpu / 1024 * rates.vcpu + memory / 1024 * rates.gb) * nodes];
  }
  const machines = sizes[s.cloud][s.node_size][2] * nodes;
  if (s.cloud === "aws") return [0.10, 0.05 * (prod ? 3 : 1), machines];
  if (s.cloud === "azure") return [prod ? 0.10 : 0, 0.05, machines];
  return [0.10, Math.min(0.0014 * nodes, 0.044) + 0.005, machines];
}
const sum = (list) => list.reduce((a, b) => a + b, 0);
const parts = (s, nodes) => { const [control, internet, machines] = hourly(s, nodes).map((x) => round(x * HOURS)); return { control, internet, machines }; };
function cost(s) {
  if (s.cloud === "onprem") return { monthly_min_usd: 0, monthly_max_usd: 0, note: notes.onprem };
  if (s.container) { const all = sum(Object.values(parts(s, s.container.copies))); return { monthly_min_usd: all, monthly_max_usd: all, note: notes.container }; }
  const month = (n) => round(sum(hourly(s, n)) * HOURS);
  return { monthly_min_usd: month(s.min_nodes), monthly_max_usd: month(s.max_nodes), note: notes[s.cloud] };
}
function warnings(s) {
  if (s.cloud === "onprem") return s.tier === "dev" ? W.onprem : W.onprem.slice(0, 1);
  if (s.container) {
    const image = s.container.image, tag = image.split("/").pop().split(":")[1] || "";
    return [s.container.visitors.includes("0.0.0.0/0") && W.everyone, W.http, !image.includes("@sha256:") && ["", "latest"].includes(tag) && W.version].filter(Boolean);
  }
  return [!s.admin_cidrs.length && W.private, s.admin_cidrs.includes("0.0.0.0/0") && W.open, s.cloud === "aws" && s.max_nodes > s.min_nodes && W.aws_grow,
    s.cloud === "gcp" && s.min_nodes % (s.tier === "prod" ? 3 : 2) && (s.tier === "prod" ? W.gcp_prod : W.gcp_dev), s.cloud === "azure" && s.tier === "prod" && W.azure].filter(Boolean);
}
function inputs(s) {
  if (s.cloud === "onprem") return { name: s.name, tier: s.tier };
  if (s.container) { const [cpu, memory] = containers[s.container.size], { size, ...rest } = s.container; return { name: s.name, tier: s.tier, vpc_cidr: s.vpc_cidr, cpu, memory, ...rest }; }
  return { name: s.name, tier: s.tier, vpc_cidr: s.vpc_cidr, instance_type: sizes[s.cloud][s.node_size][0], min_nodes: s.min_nodes, max_nodes: s.max_nodes, admin_cidrs: s.admin_cidrs,
    ...(s.cloud !== "aws" ? { region: s.region } : {}), ...(C[s.cloud].has_admins ? { admin_principal_arns: s.admin_principal_arns } : {}) };
}
function check(s) {
  if (s.container ? s.tier === "prod" && s.container.copies < 2 : s.tier === "prod" && s.min_nodes < 3) throw new Error(s.container ? "production needs at least 2 copies" : "production needs at least 3 machines");
  if (s.max_nodes < s.min_nodes) throw new Error("the most machines must be at least the fewest");
}
export function estimate(s) {
  check(s);
  return { cost: cost(s), parts: s.cloud === "onprem" ? null : parts(s, s.container ? s.container.copies : s.min_nodes), warnings: warnings(s), inputs: inputs(s),
    place: regions[s.region].split(" (")[0], cloud: C[s.cloud].label, service: s.container ? "Amazon ECS" : C[s.cloud].service };
}
export function compare(s) {
  if (s.cloud === "onprem" || s.container) return [];
  check(s);
  const spot = Object.keys(C[s.cloud].regions).indexOf(s.region);
  return ["aws", "azure", "gcp"].map((cloud) => {
    const region = Object.keys(C[cloud].regions)[spot], twin = { ...s, cloud, region }, [machine, about] = sizes[cloud][s.node_size];
    return { cloud, label: C[cloud].label, service: C[cloud].service, region, place: regions[region].split(" (")[0], machine: `${machine}, ${about}`, cost: cost(twin), parts: parts(twin, s.min_nodes),
      note: DATA.compare[`${cloud} ${s.tier}`] + (cloud !== "azure" && s.node_size === "small" ? " Small machines here share their processor." : ""), blocked: [] };
  });
}

const account = (cloud) => ({ id: "demo-" + cloud, name: "Demo account", cloud, mode: "profile", account_id: "not real", servers: [] });
const STATE = { agents_ready: false, login: false, edition: { pro: false, name: null, until: null, problem: null, price: DATA.price }, regions, clouds: C, container_sizes: Object.fromEntries(Object.entries(containers).map(([k, v]) => [k, v[2]])),
  connections: ["aws", "azure", "gcp"].map(account), environments: [], templates: [], chats: [] };

function answer(path, method, body) {
  if (path === "/state") return STATE;
  if (path === "/estimate") return estimate(body);
  if (path === "/compare") return compare(body);
  if (path === "/contact") return { address: contact };
  if (path === "/activity") return [];
  if (path === "/rules" && method === "GET") return DATA.rules;
  throw new Error(ONLY_DEMO);
}

if (typeof window !== "undefined") {
  const real = window.fetch.bind(window);
  window.fetch = async (url, options = {}) => {
    if (!String(url).startsWith("/api")) return real(url, options);
    const reply = (data, status) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    try { return reply(answer(String(url).slice(4), options.method || "GET", options.body && JSON.parse(options.body)), 200); }
    catch (error) { return reply({ error: error.message }, 409); }
  };
  document.addEventListener("click", (event) => {  // downloads need the real app
    const link = event.target.closest?.('a[href^="/api"]');
    if (!link) return;
    event.preventDefault();
    const toast = document.getElementById("toast");
    if (toast) { toast.textContent = ONLY_DEMO; toast.hidden = false; setTimeout(() => (toast.hidden = true), 7000); }
  });
}
