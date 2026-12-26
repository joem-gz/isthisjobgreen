import { el, icon } from "./dom";

const MODAL_ID = "carbonrank-widget-modal";
const MODAL_TITLE_ID = "carbonrank-widget-modal-title";
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export type DialogPage = {
  title: string;
  content: HTMLElement;
  /** Where focus lands when the page shows; the close button by default. */
  initialFocus?: HTMLElement | null;
  onClose?: () => void;
};

type DialogState = {
  modal: HTMLDivElement;
  dialog: HTMLDivElement;
  title: HTMLHeadingElement;
  body: HTMLDivElement;
  backButton: HTMLButtonElement;
  closeButton: HTMLButtonElement;
  pages: DialogPage[];
  lastActive?: HTMLElement | null;
};

const states = new WeakMap<Document, DialogState>();

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) =>
      !element.closest("[hidden]") &&
      element.getAttribute("aria-hidden") !== "true" &&
      // Links inside a closed <details> are not reachable.
      (element.tagName === "SUMMARY" || !element.closest("details:not([open])")),
  );
}

function showCurrentPage(state: DialogState): void {
  const page = state.pages[state.pages.length - 1];
  state.title.textContent = page.title;
  state.backButton.hidden = state.pages.length < 2;
  state.body.replaceChildren(page.content);
  state.dialog.scrollTop = 0;
  (page.initialFocus ?? state.closeButton).focus();
}

export function closeDialog(doc: Document): void {
  const state = states.get(doc);
  if (!state || state.modal.hidden) {
    return;
  }
  state.modal.hidden = true;
  state.modal.setAttribute("aria-hidden", "true");
  state.body.replaceChildren();
  const pages = state.pages;
  state.pages = [];
  for (const page of pages) {
    page.onClose?.();
  }
  const lastActive = state.lastActive;
  state.lastActive = null;
  if (lastActive?.isConnected) {
    lastActive.focus();
  }
}

function trapTab(event: KeyboardEvent, state: DialogState, doc: Document): void {
  const focusable = getFocusable(state.dialog);
  if (focusable.length === 0) {
    event.preventDefault();
    state.dialog.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = doc.activeElement;
  if (event.shiftKey && (active === first || active === state.dialog)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

function ensureDialog(doc: Document): DialogState {
  const existing = states.get(doc);
  if (existing?.modal.isConnected) {
    return existing;
  }

  const title = el(doc, "h2", "modal-title", { id: MODAL_TITLE_ID });
  const backButton = el(
    doc,
    "button",
    "modal-back",
    { type: "button", hidden: true },
    icon(doc, "chevron"),
    "Back",
  );
  const closeButton = el(
    doc,
    "button",
    "modal-close",
    { type: "button", "aria-label": "Close" },
    "×",
  );
  const body = el(doc, "div", "modal-body");
  const dialog = el(
    doc,
    "div",
    "modal-dialog",
    { role: "dialog", "aria-modal": "true", "aria-labelledby": MODAL_TITLE_ID, tabindex: "-1" },
    el(doc, "div", "modal-header", {}, backButton, title, closeButton),
    body,
  );
  const backdrop = el(doc, "div", "modal-backdrop");
  const modal = el(
    doc,
    "div",
    "modal",
    { id: MODAL_ID, hidden: true, "aria-hidden": "true" },
    backdrop,
    dialog,
  );
  (doc.body ?? doc.documentElement).append(modal);

  const state: DialogState = {
    modal,
    dialog,
    title,
    body,
    backButton,
    closeButton,
    pages: [],
  };
  states.set(doc, state);

  closeButton.addEventListener("click", () => closeDialog(doc));
  backdrop.addEventListener("click", () => closeDialog(doc));
  backButton.addEventListener("click", () => {
    state.pages.pop()?.onClose?.();
    showCurrentPage(state);
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      trapTab(event, state, doc);
    }
  });

  if (!existing) {
    // One set of document-level listeners; they always act on the current dialog.
    doc.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeDialog(doc);
      }
    });
    // Pull focus back if it lands behind the open dialog (e.g. via a click).
    doc.addEventListener("focusin", (event) => {
      const current = states.get(doc);
      if (
        current &&
        !current.modal.hidden &&
        event.target instanceof Node &&
        !current.modal.contains(event.target)
      ) {
        current.closeButton.focus();
      }
    });
  }
  return state;
}

/** Opens a page. From inside the open dialog it stacks on top, with a Back button. */
export function openDialog(
  doc: Document,
  page: DialogPage,
  trigger: HTMLElement,
  theme: string,
): void {
  const state = ensureDialog(doc);
  state.modal.setAttribute("data-theme", theme);
  if (state.modal.hidden) {
    state.lastActive = trigger;
    state.pages = [page];
    state.modal.hidden = false;
    state.modal.setAttribute("aria-hidden", "false");
  } else {
    state.pages[state.pages.length - 1].initialFocus = trigger;
    state.pages.push(page);
  }
  showCurrentPage(state);
}
