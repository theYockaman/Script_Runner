/** Shown for any hash no route matches. */

import { Link } from "@theyockaman/ui";
import { href } from "../shell/router.js";
import { Page } from "../shell/ui.js";

export function NotFoundPage() {
  return (
    <Page title="Not found" description="There is no page here.">
      <div><Link href={href("home")}>Go home</Link></div>
    </Page>
  );
}
