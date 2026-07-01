"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

type SubmitButtonProps = {
  children: React.ReactNode;
  variant?: "default" | "secondary" | "ghost";
  size?: "default" | "sm";
  className?: string;
  disabled?: boolean;
};

/**
 * Submit button that disables itself and shows a spinner while the surrounding
 * form's Server Action is running, so a ~1s round-trip never feels like a dead
 * click. Must be rendered inside a <form>.
 */
export function SubmitButton({ children, variant = "default", size = "default", className, disabled }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} className={className} disabled={disabled || pending} aria-busy={pending}>
      {pending ? <Spinner /> : null}
      {children}
    </Button>
  );
}

export function Spinner({ className = "mr-1.5" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}
