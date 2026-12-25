"use client";

import { useTransition, type ComponentProps } from "react";
import { isServerRedirect } from "@/lib/navigation/redirect-error";

/**
 * A form that keeps what was typed when the server refuses to save.
 *
 * React clears an uncontrolled `<form action={…}>` after every submit, and a
 * redirect from the action remounts the page – both also after a refused save,
 * so the operator would have to type the whole reservation again. Submitting in
 * our own transition and swallowing the redirect skips both; `useFormStatus`
 * (SubmitButton) keeps working. Without JavaScript the plain action still runs.
 */
export function KeepValuesForm({ action, children, ...props }: Omit<ComponentProps<"form">, "action" | "onSubmit"> & { action: (data: FormData) => Promise<void> }) {
  const [pending, startTransition] = useTransition();
  return (
    <form
      {...props}
      action={action}
      aria-busy={pending || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
        startTransition(async () => {
          try {
            await action(data);
          } catch (error) {
            if (!isServerRedirect(error)) throw error;
          }
        });
      }}
    >
      {children}
    </form>
  );
}
