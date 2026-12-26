// A made-up environment for the Example page. Prices come from the app; nothing here exists in a cloud.
import { EXAMPLE } from "./idea.js";

const TYPES = {
  aws_eks_cluster: 1, aws_eks_node_group: 1, aws_launch_template: 1, aws_eks_addon: 4, aws_vpc: 1, aws_subnet: 4, aws_route: 2, aws_route_table: 3,
  aws_route_table_association: 4, aws_internet_gateway: 1, aws_nat_gateway: 1, aws_eip: 1, aws_security_group: 2, aws_security_group_rule: 11,
  aws_iam_role: 2, aws_iam_role_policy_attachment: 6, aws_iam_policy: 1, aws_eks_access_entry: 1, aws_kms_key: 1, aws_kms_alias: 1, aws_cloudwatch_log_group: 1,
};
const part = (name, version, maker, check) => ({ name, version, maker, check });
const plugin = (name, version) => part(name + " plugin", version, "OpenTofu project, from HashiCorp's open source code", "fingerprint");
const module = (name, version) => part(name + " module", version, "terraform-aws-modules", "version");
const SOFTWARE = {
  inside: [part("Kubernetes", "1.36", "Amazon EKS", "maker"), ...["Amazon Linux 2023 on the machines", "CoreDNS", "kube-proxy", "Amazon VPC CNI", "EKS Pod Identity Agent"].map((n) => part(n, null, "AWS", "maker"))],
  work: [part("OpenTofu", "1.13.13", "OpenTofu project, Linux Foundation", "machine"), part("Terragrunt", "1.2.4", "Gruntwork", "machine"),
    plugin("aws", "6.75.0"), plugin("cloudinit", "2.4.1"), plugin("null", "3.3.2"), plugin("time", "0.14.2"), plugin("tls", "4.4.2"),
    module("vpc", "6.9.0"), module("eks", "21.31.0"), module("kms", "4.0.0")],
};
export const SAMPLE_PROGRESS = { done: { aws_vpc: 1, aws_subnet: 4, aws_internet_gateway: 1, aws_route_table: 3, aws_route_table_association: 4, aws_route: 2, aws_eip: 1, aws_nat_gateway: 1,
  aws_security_group: 2, aws_security_group_rule: 11, aws_iam_role: 2, aws_iam_role_policy_attachment: 3, aws_kms_key: 1, aws_kms_alias: 1, aws_cloudwatch_log_group: 1 }, working: { aws_eks_cluster: 1 } };
const ENDS = "2027-08-02";
export const STAGES = [["draft", "1. Design"], ["awaiting_approval", "2. Approve"], ["applying", "3. Build"], ["ready", "4. Result"], ["old", "Later: old version"], ["container", "Docker container"]];

export function sample(stage, price) {
  const old = stage === "old", status = old ? "ready" : stage, up = status === "ready", now = Date.now() / 1000;
  const spec = { ...EXAMPLE, name: "shop-dev", connection_id: "sample", admin_cidrs: ["203.0.113.4/32"], admin_principal_arns: ["arn:aws:iam::111122223333:user/sam"] };
  const total = Object.values(TYPES).reduce((a, b) => a + b, 0);
  const summary = { counts: { create: total, update: 0, replace: 0, delete: 0 }, types: TYPES, software: SOFTWARE, findings: [], needs_name: false,
    impact: { level: "safe", points: [{ level: "safe", text: "Only adds new things to your account. Nothing that you already have is touched." }] } };
  const plan = stage === "draft" ? null : { id: "sample", kind: "apply", status: up ? "applied" : stage === "applying" ? "applying" : "ready", summary };
  return {
    id: "example-" + stage, sample: true, service: "Amazon EKS", name: spec.name, status, spec, cost: price.cost, parts: price.parts, warnings: [], servers: [], profile: null, account: "Sample account (111122223333)",
    exists_in_aws: up, outputs: up ? { cluster_name: spec.name } : {}, resources: up ? TYPES : {}, plan, drift: null, delete_at: null,
    support: !up ? null : old ? { version: "1.34", state: "over", ends: "2026-12-02", days: -1, upgrade_to: "1.35", extra_monthly_usd: 365, checked: "2026-12-25",
      source: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html", text: "AWS charges about $365 more a month for this cluster until you upgrade it." }
      : { version: "1.36", state: "ok", ends: ENDS, days: Math.round((new Date(ENDS) - Date.now()) / 864e5), upgrade_to: "1.37", checked: "2026-12-25",
        source: "https://docs.aws.amazon.com/eks/latest/userguide/kubernetes-versions.html", text: "AWS then charges about $365 more a month for the cluster." },
    runs: plan ? [{ id: "sample", kind: "apply", status: plan.status, created: now - 1500, approved: stage === "awaiting_approval" ? null : now - 1200, counts: summary.counts }] : [],
  };
}

export const APP = { ...EXAMPLE, name: "hello-web", connection_id: "sample", min_nodes: 2, max_nodes: 2,
  container: { image: "nginx:1.29", port: 80, size: "small", copies: 2, health_path: "/", visitors: ["203.0.113.4/32"], environment: {} } };
const APP_TYPES = { aws_ecs_cluster: 1, aws_ecs_service: 1, aws_ecs_task_definition: 1, aws_lb: 1, aws_lb_listener: 1, aws_lb_target_group: 1, aws_vpc: 1, aws_subnet: 2, aws_internet_gateway: 1,
  aws_route: 1, aws_route_table: 1, aws_route_table_association: 2, aws_security_group: 2, aws_vpc_security_group_ingress_rule: 2, aws_vpc_security_group_egress_rule: 2,
  aws_iam_role: 1, aws_iam_role_policy_attachment: 1, aws_cloudwatch_log_group: 1 };

/** A container app that has a problem, to show the health panel and the agent. */
export function sampleApp(price) {
  const now = Date.now() / 1000;
  return { id: "example-container", sample: true, service: "Amazon ECS", name: APP.name, status: "ready", spec: APP, cost: price.cost, parts: price.parts, warnings: price.warnings, servers: [], profile: null,
    account: "Sample account (111122223333)", exists_in_aws: true, outputs: { url: "http://hello-web.example.com", cluster_name: APP.name }, resources: APP_TYPES, plan: null, drift: null, delete_at: null, support: null, watch: true,
    health: { ok: false, bad: 4, wanted: 2, running: 2, healthy: 1, error: null, problems: ["The load balancer says: Health checks failed with these codes: [500]"], events: [], at: now },
    runs: [{ id: "sample", kind: "apply", status: "applied", created: now - 9000, approved: now - 8800, counts: { create: Object.values(APP_TYPES).reduce((a, b) => a + b, 0) } }] };
}
