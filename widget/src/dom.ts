import type { TravelMode } from "./commute";

type Attributes = Record<string, string | boolean | undefined>;
type Child = Node | string | null | undefined | false;

export type IconName =
  | TravelMode
  | "pin"
  | "clock"
  | "pound"
  | "idea"
  | "target"
  | "people"
  | "arrow"
  | "chevron"
  | "leaf"
  | "check"
  | "bookmark";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const ICON_PATHS: Record<IconName, string> = {
  walk: "M13.5 3.2a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 0 1 0-3.2zM13 9l-1.6 5 3.1 2.6L15.5 21M11.4 14 8 21M13 9l-3.6 1.4L8 13.5M13 9l2 2.8 3 1",
  cycle:
    "M6 12.5a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6zM18 12.5a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6zM6 16.3 9.6 9h5.6l2.8 7.3M9.6 9l2.6 7.3 3-7.3-1-3h2.6M6 16.3h6.2M8.2 9h2.6",
  rail: "M8 3.5h8a3 3 0 0 1 3 3V14a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6.5a3 3 0 0 1 3-3zM5 11h14M12 3.5V11M8.7 14h.01M15.3 14h.01M8.5 17 6.5 20.5M15.5 17l2 3.5",
  bus: "M6 4h12a2 2 0 0 1 2 2v11.5H4V6a2 2 0 0 1 2-2zM4 12h16M7 17.5V20M17 17.5V20M7.5 14.8h.01M16.5 14.8h.01",
  ev: "M13 3 5.5 13.5H11L10 21l8.5-11H13z",
  car: "M5 11.5 6.7 7A2 2 0 0 1 8.6 5.7h6.8A2 2 0 0 1 17.3 7l1.7 4.5M4.5 11.5h15A1.5 1.5 0 0 1 21 13v4H3v-4a1.5 1.5 0 0 1 1.5-1.5zM6 17v2M18 17v2M7 14.3h.01M17 14.3h.01",
  pin: "M12 21s7-6 7-11.3a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 7.2a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z",
  clock: "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM12 7.5V12l3 2",
  pound: "M16.5 8A3.7 3.7 0 0 0 9.3 9.2V15c0 1.7-.8 3-2.3 4h10M7 13h6.5",
  idea: "M9.5 17.5h5M10.5 20.5h3M12 3.5a5.8 5.8 0 0 0-3.5 10.4c.7.6 1 1.2 1 2.1v1.5h5V16c0-.9.3-1.5 1-2.1A5.8 5.8 0 0 0 12 3.5z",
  target:
    "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM12 7.8a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4zM12 12h.01",
  people:
    "M8.5 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM3 19c0-3.2 2.3-5.2 5.5-5.2S14 15.8 14 19M16 6.2a2.5 2.5 0 1 1 0 5M16.5 14c2.7.2 4.5 2 4.5 5",
  arrow: "M7.5 16.5l9-9M9.5 7.5h7v7",
  chevron: "M9.5 6.5 15 12l-5.5 5.5",
  leaf: "M5 19.5C4 11 9 4.5 20 4.5c0 10-5 14.5-11.5 14.5-1.2 0-2.3-.3-3.5.5zM5 19.5c2-5 5-8 9-9.5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  bookmark: "M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z",
};

export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) {
    element.className = className
      .split(" ")
      .map((name) => `carbonrank-widget__${name}`)
      .join(" ");
  }
  for (const [name, value] of Object.entries(attributes)) {
    if (value === true) {
      element.setAttribute(name, "");
    } else if (typeof value === "string") {
      element.setAttribute(name, value);
    }
  }
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}

export function icon(doc: Document, name: IconName): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("class", "carbonrank-widget__icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = doc.createElementNS(SVG_NAMESPACE, "path");
  path.setAttribute("d", ICON_PATHS[name]);
  svg.append(path);
  return svg;
}

export function externalLink(
  doc: Document,
  className: string,
  href: string,
  ...children: Child[]
): HTMLAnchorElement {
  return el(doc, "a", className, { href, target: "_blank", rel: "noopener noreferrer" }, ...children);
}

export function prefersMotion(doc: Document): boolean {
  const win = doc.defaultView;
  return Boolean(
    win?.matchMedia &&
      typeof win.requestAnimationFrame === "function" &&
      !win.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      doc.visibilityState === "visible",
  );
}

const COUNT_DURATION_MS = 420;
const countingElements = new WeakMap<HTMLElement, number>();

/** Rolls a number to its new value; jumps straight there when motion is unwelcome. */
export function countTo(
  element: HTMLElement,
  from: number,
  to: number,
  format: (value: number) => string,
): void {
  const doc = element.ownerDocument;
  const run = (countingElements.get(element) ?? 0) + 1;
  countingElements.set(element, run);
  if (from === to || !prefersMotion(doc)) {
    element.textContent = format(to);
    return;
  }
  const win = doc.defaultView as Window;
  const startedAt = win.performance.now();
  element.textContent = format(from);
  const step = (now: number) => {
    if (countingElements.get(element) !== run) {
      return;
    }
    const progress = Math.min(1, Math.max(0, (now - startedAt) / COUNT_DURATION_MS));
    const eased = 1 - (1 - progress) ** 3;
    element.textContent = format(progress === 1 ? to : from + (to - from) * eased);
    if (progress < 1) {
      win.requestAnimationFrame(step);
    }
  };
  win.requestAnimationFrame(step);
}

export function pop(element: Element): void {
  if (prefersMotion(element.ownerDocument) && typeof element.animate === "function") {
    element.animate(
      [{ transform: "scale(0.7) rotate(-14deg)" }, { transform: "scale(1.08) rotate(3deg)" }, { transform: "none" }],
      { duration: 360, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }
}
