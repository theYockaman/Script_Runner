/** Shown for any hash no route matches. */

import { h } from "../shell/dom.js";
import { href } from "../shell/router.js";
import type { View } from "./view.js";

export const notFoundView: View = {
  title: "Not found",
  render() {
    return h("p", {}, "There is no page here. ", h("a", { href: href("home") }, "Go home"), ".");
  },
};
