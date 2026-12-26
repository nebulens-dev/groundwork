// Builds elements with text nodes only, so text from agents or logs can never become HTML.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "class") node.className = v;
    else if (k in node && k !== "list" && k !== "form") node[k] = v;
    else node.setAttribute(k, v);
  }
  return add(node, ...children);
}

// Like append, but skips empty values, so optional parts can be written inline.
export function add(node, ...children) {
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const ICONS = {
  cube: "M12 2.500l8.200 4.750v9.500L12 21.500l-8.200-4.750v-9.500zM12 12l8-4.600M12 12v9M12 12L4 7.400", chip: "M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4",
  network: "M12 4a2 2 0 1 0 0 .100M5 18a2 2 0 1 0 0 .100M19 18a2 2 0 1 0 0 .100M12 7v5M12 12l-5 4M12 12l5 4", server: "M4 4h16v7H4zM4 13h16v7H4zM8 7.500h.100M8 16.500h.100", lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3",
  out: "M9 4H4v16h5M14 8l4 4-4 4M18 12H9", copy: "M9 9h11v11H9zM5 15H4V4h11v1", check: "M5 12.500l4.500 4.500L19 7.500", spark: "M12 3l2 6.500L20.500 12 14 14.500 12 21l-2-6.500L3.500 12 10 9.500z",
  box: "M4 7h16v12H4zM4 11h16M8 7V4h8v3M9 15h6",
  plan: "M4 8l4 4 4-7 4 7 4-4-2 11H6z",
  team: "M9 4a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM2.500 20c0-4 2.500-6 6.500-6s6.500 2 6.500 6M16 5a3 3 0 0 1 0 6M18 14.500c2.300.700 3.500 2.500 3.500 5.500",
  home: "M3 11l9-8 9 8v10h-6v-6H9v6H3z", new: "M12 5v14M5 12h14", templates: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  key: "M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 12l9-9M16 7l3 3M8 15h.100",
  connect: "M7 18a5 5 0 0 1 0-10 6 6 0 0 1 11 2 4 4 0 0 1 0 8z", rules: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", activity: "M3 12h4l3-8 4 16 3-8h4", example: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};
export function icon(name) {
  const make = (tag, values) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(values)) n.setAttribute(k, v); return n; };
  const svg = make("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linejoin": "round", "stroke-linecap": "round", "aria-hidden": "true" });
  svg.append(make("path", { d: ICONS[name] }));
  return svg;
}
