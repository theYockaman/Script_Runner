/**
 * `useConfirm()`: ask before doing something, in the kit's `Modal`.
 *
 *   const confirm = useConfirm();
 *   if (await confirm({ title: "Delete this script?", description: script.name, confirmLabel: "Delete", destructive: true })) ...
 *
 * Same options as the kit's `useConfirm`, with one difference: a destructive question starts on Cancel, so a stray
 * Enter never destroys anything (the kit starts on the confirm button).
 */

import { Button, Modal } from "@theyockaman/ui";
import { type ReactNode, createContext, useCallback, useContext, useRef, useState } from "react";

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  /** The confirm button's label, such as "Delete" (default "OK"). */
  confirmLabel?: string;
  /** Red confirm button; focus starts on Cancel. */
  destructive?: boolean;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Confirm | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((answer: boolean) => void) | undefined>(undefined);
  const confirm = useCallback<Confirm>((options) => {
    resolver.current?.(false); // a newer question replaces one still open
    setQuestion(options);
    return new Promise((resolve) => (resolver.current = resolve));
  }, []);
  const answer = (value: boolean): void => {
    resolver.current?.(value);
    resolver.current = undefined;
    setQuestion(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {question ? (
        <Modal
          open
          size="sm"
          hideClose
          title={question.title}
          description={question.description}
          onClose={() => answer(false)}
          footer={
            <>
              <Button data-autofocus={question.destructive || undefined} onClick={() => answer(false)}>Cancel</Button>
              <Button data-autofocus={question.destructive ? undefined : true} variant={question.destructive ? "danger" : "primary"} onClick={() => answer(true)}>
                {question.confirmLabel ?? "OK"}
              </Button>
            </>
          }
        />
      ) : null}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm outside <ConfirmProvider>");
  return confirm;
}
