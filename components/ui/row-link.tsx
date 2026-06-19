"use client";

import { useRouter } from "next/navigation";

/**
 * Makes an entire table row navigate to `href` on click or Enter/Space, while
 * staying keyboard-accessible. Used so a receptionist can click anywhere on a
 * reservation/guest row to open its detail.
 */
export function RowLink({ href, children, className, selected }: { href: string; children: React.ReactNode; className?: string; selected?: boolean }) {
  const router = useRouter();
  return (
    <tr
      role="link"
      tabIndex={0}
      aria-current={selected ? "true" : undefined}
      onClick={() => router.push(href)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          router.push(href);
        }
      }}
      className={className}
    >
      {children}
    </tr>
  );
}
