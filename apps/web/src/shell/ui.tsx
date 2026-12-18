/** Small pieces every page uses: the page frame, loading and error states, code blocks, and dates. */

import { Alert, Button, CodeBlock, type CodeBlockProps, PageHeader, Spinner, Stack } from "@theyockaman/ui";
import { type ReactNode, useSyncExternalStore } from "react";
import { message } from "./useLoad.js";

export function Page(props: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  badges?: ReactNode;
  back?: { href: string; label?: ReactNode };
  /** Fit the page to the screen: the last child takes the height that is left, and the page itself doesn't scroll. */
  fill?: boolean;
  children: ReactNode;
}) {
  const { children, fill, ...header } = props;
  return (
    <Stack gap={4} className={fill ? "app-fill" : undefined}>
      <PageHeader {...header} />
      {children}
    </Stack>
  );
}

export function Loading() {
  return (
    <div className="app-loading" aria-busy="true">
      <Spinner size="sm" label="Loading…" showLabel />
    </div>
  );
}

/** An error where the content would be, with "Try again". */
export function LoadError({ error, retry }: { error: unknown; retry?(): void }) {
  return (
    <Alert variant="danger" title={message(error)}>
      {retry ? <Button size="sm" onClick={retry}>Try again</Button> : null}
    </Alert>
  );
}

const deviceDark = (): MediaQueryList => window.matchMedia("(prefers-color-scheme: dark)");
const isDark = (): boolean => (document.documentElement.getAttribute("data-theme") ?? (deviceDark().matches ? "dark" : "light")) === "dark";
function watchDark(changed: () => void): () => void {
  const device = deviceDark();
  const page = new MutationObserver(changed);
  device.addEventListener("change", changed);
  page.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => {
    device.removeEventListener("change", changed);
    page.disconnect();
  };
}

/** The kit's `CodeBlock`, dark on a dark device too (by itself it only follows a `data-theme` someone picked). */
export function CodeArea(props: CodeBlockProps) {
  const dark = useSyncExternalStore(watchDark, isDark);
  return <div data-theme={dark ? "dark" : "light"}><CodeBlock maxHeight={400} {...props} /></div>;
}

/** Two lines in a table cell or a list: the main one, and a smaller, muted one under it. */
export function TwoLines({ top, bottom }: { top: ReactNode; bottom?: ReactNode }) {
  return (
    <span className="app-two-lines">
      <span>{top}</span>
      {bottom ? <small className="app-muted">{bottom}</small> : null}
    </span>
  );
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31_536_000], ["month", 2_592_000], ["week", 604_800], ["day", 86_400], ["hour", 3_600], ["minute", 60]];

/** "3 hours ago", "in 5 minutes" or "now", with the exact time on hover. */
export function Ago({ at }: { at: string }) {
  const seconds = Math.round((Date.parse(at) - Date.now()) / 1000);
  const step = STEPS.find(([, size]) => Math.abs(seconds) >= size);
  return <time dateTime={at} title={when(at)}>{step ? RELATIVE.format(Math.round(seconds / step[1]), step[0]) : seconds > 0 ? "in under a minute" : "just now"}</time>;
}

/** A date and time as this browser writes them; "never" for none. */
export function when(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleString() : "never";
}
