// Reads settings from a plain sentence by matching words. No AI and no network.
export const EXAMPLE = {
  cloud: "aws", region: "ca-central-1", tier: "dev", node_size: "medium", min_nodes: 2, max_nodes: 4,
  vpc_cidr: "10.20.0.0/16", admin_cidrs: [], admin_principal_arns: [], name: "",
};

export const CONTAINER = { image: "", port: 80, size: "small", copies: 1, health_path: "/", visitors: [], environment: {} };

const FIRST = { aws: "us-east-1", azure: "eastus", gcp: "us-central1", onprem: "onprem" };
const PLACES = [
  [/canada|toronto|montreal/, "ca-central-1", "canadacentral", "northamerica-northeast1"],
  [/ohio/, "us-east-2", "eastus2", "us-east1"], [/oregon|us west/, "us-west-2", "westus3", "us-west1"],
  [/brazil|sao paulo|south america/, "sa-east-1", "brazilsouth", "southamerica-east1"],
  [/europe/, "eu-central-1", "germanywestcentral", "europe-west1"], [/ireland/, "eu-west-1", "northeurope", "europe-west2"],
  [/london|\buk\b|england/, "eu-west-2", "uksouth", "europe-west2"], [/germany|frankfurt/, "eu-central-1", "germanywestcentral", "europe-west3"],
  [/india|mumbai/, "ap-south-1", "centralindia", "asia-south1"], [/singapore/, "ap-southeast-1", "southeastasia", "asia-southeast1"],
  [/australia|sydney/, "ap-southeast-2", "australiaeast", "australia-southeast1"], [/japan|tokyo/, "ap-northeast-1", "japaneast", "asia-northeast1"],
];

export function readIdea(text, on) {
  const t = text.toLowerCase();
  const cloud = on || (/\bon[- ]?prem|\b(own|my|our|existing|linux)\s+(\d+\s+)?(linux\s+)?servers?\b|bare[- ]?metal|data ?cent(er|re)|\bk3s\b|home ?lab/.test(t) ? "onprem"
    : /\bazure\b|\baks\b|microsoft/.test(t) ? "azure" : /google|\bgcp\b|\bgke\b/.test(t) ? "gcp" : "aws");
  const spec = { ...EXAMPLE, cloud, region: FIRST[cloud] }, column = { aws: 1, azure: 2, gcp: 3 }[cloud];
  if (column) {
    for (const row of PLACES) if (row[0].test(t)) spec.region = row[column];
    for (const row of PLACES) if (t.includes(row[column])) spec.region = row[column];
  }
  if (/\bprod/.test(t)) Object.assign(spec, { tier: "prod", min_nodes: 3, max_nodes: 6 });
  spec.node_size = /\b(large|big)\b/.test(t) ? "large" : /\b(small|tiny|cheap)\b/.test(t) ? "small" : "medium";
  const count = Number(t.match(/(\d+)\s*(?:to\s*\d+\s*)?(?:linux\s*)?(?:nodes?|servers?|machines?)/)?.[1]);
  if (count >= 1 && count <= 20) { spec.min_nodes = spec.tier === "prod" ? Math.max(3, count) : count; spec.max_nodes = Math.min(20, Math.max(spec.min_nodes, count * 2)); }
  if (cloud === "onprem") { spec.min_nodes = spec.max_nodes = spec.tier === "prod" ? Math.max(3, count || 3) : count >= 1 && count <= 20 ? count : 1; spec.node_size = "medium"; }
  const boxed = !/kubernetes|\bk8s\b|\bk3s\b|\beks\b|\baks\b|\bgke\b/.test(t) && (/\bdocker\b|\bcontainers?\b|\becs\b|\bfargate\b/.test(t));
  if (boxed) {
    if (cloud !== "aws") spec.region = PLACES.find((row) => row[0].test(t))?.[1] || FIRST.aws;  // containers run on AWS only
    const image = text.match(/(?:^|\s)([a-z0-9][\w./-]*:[\w.-]*\w)(?=[\s,.]|$)/)?.[1] || text.match(/\bimage\s+([a-z0-9][\w./-]*\w)/)?.[1] || t.match(/\b(nginx|httpd|grafana\/grafana|redis|caddy)\b/)?.[1] || "";
    const n = Number(t.match(/(\d+)\s*(?:copies|copy|containers?|replicas?)/)?.[1]), least = spec.tier === "prod" ? 2 : 1;
    Object.assign(spec, { cloud: "aws", container: { ...CONTAINER, image, port: Number(t.match(/\bport\s+(\d{1,5})\b/)?.[1]) || 80,
      size: spec.node_size === "large" ? "large" : "small", copies: Math.min(10, Math.max(least, n || least)), visitors: /\b(public|everyone|anyone)\b/.test(t) ? ["0.0.0.0/0"] : [] } });
    spec.node_size = "medium"; spec.min_nodes = spec.max_nodes = spec.container.copies;
  }
  const name = text.match(/(?:called|named)\s+([a-z][a-z0-9-]{1,23}[a-z0-9])/i)?.[1];
  if (name) spec.name = name.toLowerCase();
  return spec;
}
