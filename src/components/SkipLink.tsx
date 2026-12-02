// WCAG 2.4.1 Bypass Blocks: the first focusable element on every page jumps
// past the navigation to the page's <main>. Pages don't share a layout, so it
// finds <main> at click time instead of relying on a fixed id.
const SkipLink = () => (
  <a
    href="#main-content"
    className="skip-link"
    onClick={(e) => {
      const main = document.querySelector("main");
      if (!main) return;
      e.preventDefault();
      if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
      main.focus();
      main.scrollIntoView();
    }}
  >
    Skip to content
  </a>
);

export default SkipLink;
