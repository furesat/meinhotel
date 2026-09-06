"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/submit-button";

type ConfirmSubmitProps = {
  message: string;
  children: React.ReactNode;
  variant?: "default" | "secondary" | "ghost";
  size?: "default" | "sm";
  className?: string;
  formId?: string;
  disabled?: boolean;
};

/**
 * A submit button that asks for confirmation before allowing the surrounding
 * form's Server Action to run. Used for irreversible operations (delete).
 * If the user cancels, the default submit is prevented. While the action runs
 * the button is disabled and shows a spinner.
 */
export function ConfirmSubmit({ message, children, variant = "secondary", size = "default", className, formId, disabled = false }: ConfirmSubmitProps) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      form={formId}
      variant={variant}
      size={size}
      className={className}
      disabled={pending || disabled}
      aria-busy={pending}
      onClick={(event) => {
        if (!window.confirm(message)) {
          event.preventDefault();
        }
      }}
    >
      {pending ? <Spinner /> : null}
      {children}
    </Button>
  );
}
