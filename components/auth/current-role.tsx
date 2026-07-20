"use client";

// The authenticated user's hotel-member role, provided once at the app shell so
// any client surface (Reception calendar, room rack, reservation list/detail)
// can gate the shared reservation commands without prop-drilling. The value is
// server-resolved from `hotel_members` (never from user-editable metadata). An
// empty string means "unresolved" and therefore fails closed everywhere — the
// server re-checks the real role on every mutation regardless.

import { createContext, useContext } from "react";

const CurrentRoleContext = createContext<string>("");

export function CurrentRoleProvider({
  role,
  children,
}: {
  role: string;
  children: React.ReactNode;
}) {
  return <CurrentRoleContext.Provider value={role}>{children}</CurrentRoleContext.Provider>;
}

/** The current hotel-member role, or "" when unresolved (fail closed). */
export function useCurrentRole(): string {
  return useContext(CurrentRoleContext);
}
