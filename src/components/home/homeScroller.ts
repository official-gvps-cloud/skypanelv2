export function scrollHomeToTop() {
  document
    .querySelectorAll<HTMLElement>("[data-home-scroller]")
    .forEach((el) => {
      el.scrollTo({ top: 0, behavior: "smooth" });
    });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
  "Spacebar",
]);

function isEditableTarget(node: HTMLElement | null): boolean {
  if (!node) return false;
  if (node.isContentEditable) return true;
  const tag = node.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  const role = node.getAttribute("role");
  return role === "textbox" || role === "searchbox" || role === "combobox";
}

function isSpaceConsumer(node: HTMLElement | null): boolean {
  if (!node) return false;
  if (isEditableTarget(node)) return true;
  const tag = node.tagName;
  if (tag === "BUTTON" || tag === "A") return true;
  const role = node.getAttribute("role");
  return role === "button" || role === "link";
}

export function handleHomeScrollerKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
    return;
  }
  if (!SCROLL_KEYS.has(event.key)) return;

  const pane = document.querySelector<HTMLElement>("[data-home-scroller]");
  if (!pane) return;

  const node = event.target instanceof HTMLElement ? event.target : null;
  if (isEditableTarget(node)) return;

  const isSpace = event.key === " " || event.key === "Spacebar";
  if (isSpace) {
    if (isSpaceConsumer(node)) return;
    const allowed =
      !node ||
      node === document.body ||
      node === document.documentElement ||
      node === pane;
    if (!allowed) return;
  }

  const page = Math.max(pane.clientHeight * 0.9, 1);
  const line = Math.max(pane.clientHeight * 0.12, 40);
  let next = pane.scrollTop;

  switch (event.key) {
    case "ArrowDown":
      next += line;
      break;
    case "ArrowUp":
      next -= line;
      break;
    case "PageDown":
      next += page;
      break;
    case "PageUp":
      next -= page;
      break;
    case "Home":
      if (!event.shiftKey) next = 0;
      else return;
      break;
    case "End":
      if (!event.shiftKey) next = pane.scrollHeight;
      else return;
      break;
    case " ":
    case "Spacebar":
      next += event.shiftKey ? -page : page;
      break;
    default:
      return;
  }

  event.preventDefault();
  pane.scrollTo({ top: next, behavior: "auto" });
}
