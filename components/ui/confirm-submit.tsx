"use client";

import { Button } from "@/components/ui/button";

type ConfirmSubmitProps = {
  message: string;
  children: React.ReactNode;
  variant?: "default" | "secondary" | "ghost";
  size?: "default" | "sm";
  className?: string;
  formId?: string;
};

/**
 * A submit button that asks for confirmation before allowing the surrounding
 * form's Server Action to run. Used for irreversible operations (delete).
 * If the user cancels, the default submit is prevented.
 */
export function ConfirmSubmit({ message, children, variant = "secondary", size = "default", className, formId }: ConfirmSubmitProps) {
  return (
    <Button
      type="submit"
      form={formId}
      variant={variant}
      size={size}
      className={className}
      onClick={(event) => {
        if (!window.confirm(message)) {
          event.preventDefault();
        }
      }}
    >
      {children}
    </Button>
  );
}
