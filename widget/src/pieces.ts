import { createAttributionLink } from "../../src/ui/attribution";
import type { Grade } from "./commute";
import { METHOD_NOTICE, METHOD_SECTIONS, METHOD_SOURCES } from "./copy";
import { openDialog } from "./dialog";
import { el, externalLink, pop } from "./dom";
import { getPreferences } from "./preferences";
import { lookUpHome } from "./request";

/** The page a piece belongs to: enough to draw it, open the dialog and look places up. */
export type WidgetPage = {
  doc: Document;
  apiBaseUrl?: string;
  theme: "light" | "dark" | "auto";
};

let lastId = 0;

export function createId(): number {
  lastId += 1;
  return lastId;
}

export function createGrade(doc: Document, grade: Grade): HTMLSpanElement {
  return el(
    doc,
    "span",
    "grade",
    { "data-grade": grade, role: "img", "aria-label": `Commute grade ${grade}, from A to G` },
    grade,
  );
}

export function setGrade(element: HTMLElement, grade: Grade): void {
  if (element.getAttribute("data-grade") === grade) {
    return;
  }
  element.setAttribute("data-grade", grade);
  element.setAttribute("aria-label", `Commute grade ${grade}, from A to G`);
  element.textContent = grade;
  pop(element);
}

function createMethodPage(doc: Document): HTMLElement {
  const list = el(doc, "dl", "method");
  for (const [term, description] of METHOD_SECTIONS) {
    list.append(
      el(doc, "dt", "method-term", {}, term),
      el(doc, "dd", "method-text", {}, description),
    );
  }
  const sources = el(doc, "ul", "sources");
  for (const [label, url] of METHOD_SOURCES) {
    sources.append(el(doc, "li", undefined, {}, externalLink(doc, "text-link", url, label)));
  }
  return el(
    doc,
    "div",
    "method-page",
    {},
    el(doc, "p", "lead", {}, "These are honest estimates to help you compare jobs, not a quote or a route planner."),
    list,
    el(doc, "h3", "section-title", {}, "Where the numbers come from"),
    sources,
    el(doc, "p", "notice", {}, METHOD_NOTICE),
  );
}

export function createFooter(view: WidgetPage): HTMLElement {
  const { doc } = view;
  const how = el(doc, "button", "how", { type: "button" }, "How we calculate");
  how.addEventListener("click", () => {
    openDialog(
      doc,
      { title: "How we calculate", content: createMethodPage(doc) },
      how,
      view.theme,
    );
  });
  return el(
    doc,
    "div",
    "footer",
    {},
    how,
    createAttributionLink(doc, { className: "carbonrank-widget__attribution-link" }),
  );
}

export function createSetupForm(
  view: WidgetPage,
  options: { onDone: () => void; onCancel?: () => void },
): HTMLFormElement {
  const { doc } = view;
  const store = getPreferences(doc);
  const id = `carbonrank-home-${createId()}`;
  const current = store.get().home;
  const input = el(doc, "input", "input", {
    type: "text",
    id,
    name: "carbonrank-home",
    placeholder: "e.g. M14 or Bristol",
    autocomplete: "postal-code",
    autocapitalize: "words",
    spellcheck: "false",
    maxlength: "60",
    enterkeyhint: "go",
    "aria-describedby": `${id}-hint`,
  });
  input.value = current?.name ?? "";
  const submit = el(doc, "button", "button", { type: "submit" }, "Show my commute");
  const error = el(doc, "p", "form-error", { role: "alert", id: `${id}-error`, hidden: true });
  const form = el(
    doc,
    "form",
    "setup",
    { novalidate: true },
    el(doc, "label", "label", { for: id }, "Where would you travel from?"),
    el(doc, "div", "input-row", {}, input, submit),
    error,
    el(
      doc,
      "p",
      "hint",
      { id: `${id}-hint` },
      "A postcode or a town. We only use the first half of a postcode, and your answer is saved on this device for every job here.",
    ),
  );

  if (current) {
    const cancel = el(doc, "button", "text-link", { type: "button" }, "Cancel");
    cancel.addEventListener("click", () => options.onCancel?.());
    const forget = el(doc, "button", "text-link", { type: "button" }, "Forget my details");
    forget.addEventListener("click", () => store.clear());
    form.append(el(doc, "div", "form-actions", {}, cancel, forget));
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (form.getAttribute("aria-busy") === "true") {
      return;
    }
    form.setAttribute("aria-busy", "true");
    submit.textContent = "Looking…";
    void lookUpHome(input.value, view.apiBaseUrl, doc).then((result) => {
      form.removeAttribute("aria-busy");
      submit.textContent = "Show my commute";
      error.hidden = result.ok;
      if (result.ok) {
        input.removeAttribute("aria-invalid");
        store.update({ home: result.home });
        options.onDone();
        return;
      }
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", `${id}-error ${id}-hint`);
      error.textContent = result.reason;
      input.focus();
    });
  });
  return form;
}
