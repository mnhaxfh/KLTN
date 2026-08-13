// packages/ui/src/RequireAuth.tsx
import { Navigate } from "react-router-dom";
import { useAuthStore } from "@app/api-client";

export function RequireAuth({
  children,
  allowedRoles,
  requireApproved = false,
}: {
  children: React.ReactNode;
  allowedRoles?: string[];
  requireApproved?: boolean; // Có check approval_status không?
}) {
  const { user, isAuthenticated } = useAuthStore();

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  
  if (allowedRoles && user && !allowedRoles.includes(user.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  // Nếu requireApproved=true, doctor phải có approval_status="approved"
  if (requireApproved && user?.role === "doctor" && user.approval_status !== "approved") {
    return <Navigate to="/pending-approval" replace />;
  }

  return <>{children}</>;
}