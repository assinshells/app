/**
 * Поведінка модалок і випадаючих меню (замість Bootstrap JS).
 *
 * data-toggle="modal" data-target="#id" — відкрити модалку;
 * data-dismiss="modal"                  — закрити найближчу;
 * data-toggle="dropdown"                — меню поруч із кнопкою.
 *
 * Обробники працюють у фазі capture: stopPropagation() в React-обробниках
 * кнопок і пунктів меню не повинен їх блокувати.
 */
const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

let active = null; // { modal, backdrop, opener, observer }

function closeModal() {
  if (!active) return;
  const { modal, backdrop, opener, observer } = active;
  active = null;
  observer.disconnect();
  modal.classList.remove("show");
  modal.removeAttribute("aria-modal");
  modal.removeAttribute("role");
  modal.setAttribute("aria-hidden", "true");
  backdrop.remove();
  document.body.classList.remove("modal-open");
  if (opener?.isConnected) opener.focus();
}

function openModal(modal, opener) {
  closeModal();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  document.body.append(backdrop);
  document.body.classList.add("modal-open");
  modal.classList.add("show");
  modal.removeAttribute("aria-hidden");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("role", "dialog");
  // React міг прибрати модалку разом зі сторінкою — прибираємо й фон.
  const observer = new MutationObserver(() => {
    if (!modal.isConnected) closeModal();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  active = { modal, backdrop, opener, observer };
  modal.focus();
}

function closeMenus(except) {
  document.querySelectorAll(".dropdown-menu.show").forEach((menu) => {
    if (menu === except) return;
    menu.classList.remove("show");
    menu.parentElement
      ?.querySelector('[data-toggle="dropdown"]')
      ?.setAttribute("aria-expanded", "false");
  });
}

function handleClick(e) {
  const toggle = e.target.closest('[data-toggle="dropdown"]');
  const menu = toggle?.parentElement.querySelector(".dropdown-menu");
  closeMenus(menu ?? undefined);
  if (menu) {
    const open = menu.classList.toggle("show");
    toggle.setAttribute("aria-expanded", String(open));
    return;
  }

  const opener = e.target.closest('[data-toggle="modal"]');
  if (opener) {
    const modal = document.querySelector(opener.dataset.target);
    if (modal) openModal(modal, opener);
    return;
  }

  if (e.target.closest('[data-dismiss="modal"]')) closeModal();
}

function handleKeyDown(e) {
  if (e.key === "Escape") {
    closeMenus();
    closeModal();
    return;
  }
  // Фокус не виходить за межі відкритої модалки.
  if (e.key !== "Tab" || !active) return;
  const items = [...active.modal.querySelectorAll(FOCUSABLE)];
  if (!items.length) return;
  const edge = e.shiftKey ? items[0] : items[items.length - 1];
  if (document.activeElement === edge || !active.modal.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? items[items.length - 1] : items[0]).focus();
  }
}

export function initUiControls() {
  document.addEventListener("click", handleClick, true);
  document.addEventListener("keydown", handleKeyDown);
}
