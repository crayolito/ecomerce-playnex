"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  AdminRole,
  AdminTheme,
  AdminUser,
} from "../../../../data/admin.types";

type AdminSessionContextValue = {
  user: AdminUser;
  role: AdminRole;
  permissions: string[];
  theme: AdminTheme;
  logout: () => void;
  /** Solo para tests / demos: fuerza un rol no-admin. */
  setRole: (role: AdminRole) => void;
};

const AdminSessionContext = createContext<AdminSessionContextValue | null>(
  null,
);

type AdminSessionProviderProps = {
  user: AdminUser;
  theme: AdminTheme;
  children: ReactNode;
};

export function AdminSessionProvider({
  user,
  theme,
  children,
}: AdminSessionProviderProps) {
  const [role, setRole] = useState<AdminRole>(user.role);

  const logout = useCallback(() => {
    setRole(null);
  }, []);

  const value = useMemo<AdminSessionContextValue>(
    () => ({
      user,
      role,
      permissions: user.permissions,
      theme,
      logout,
      setRole,
    }),
    [user, role, theme, logout],
  );

  return (
    <AdminSessionContext.Provider value={value}>
      {children}
    </AdminSessionContext.Provider>
  );
}

export function useAdminSession(): AdminSessionContextValue {
  const ctx = useContext(AdminSessionContext);
  if (!ctx) {
    throw new Error("useAdminSession debe usarse dentro de AdminSessionProvider");
  }
  return ctx;
}
