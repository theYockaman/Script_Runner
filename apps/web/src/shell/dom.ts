/**
 * `h`, a tiny element builder, so views read as markup without a framework:
 * `h("button", { class: "primary", onclick: save }, "Save")`.
 * Props starting with `on` become event listeners; everything else is an attribute.
 * Text children are set as text, never parsed as HTML.
 */

export type Child = Node | string | number | null | undefined | false;
export type Props = Record<string, string | boolean | EventListener | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === "function") {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      el.setAttribute(key, value === true ? "" : value);
    }
  }
  el.append(...children.filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false)
    .map((c) => (typeof c === "number" ? String(c) : c)));
  return el;
}
