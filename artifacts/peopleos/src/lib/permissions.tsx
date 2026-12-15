import { createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldAlert, UserX } from 'lucide-react';
import { useGetAuthContext } from '@workspace/api-client-react';
import { apiGet } from './api';

export interface DelegationSummary {
  id: string;
  delegatorUserId: string;
  delegatorName: string;
  delegateUserId: string;
  delegateName: string;
  scope: 'leave_approvals' | 'all_manager_approvals';
  startsAt: string;
  endsAt: string;
  reason: string;
  status: 'active' | 'revoked' | 'expired';
}

export interface LinkedEmployeeSummary {
  id: string;
  employeeNumber: string;
  fullName: string;
  departmentName: string;
  jobTitle: string;
}

export interface AuthPermissionsPayload {
  userId: string;
  role: string;
  defaultScope: 'self' | 'reporting_tree' | 'department' | 'organization';
  permissions: string[];
  sodConflicts: Array<{ ruleId: string; description: string }>;
  linkedEmployee: LinkedEmployeeSummary | null;
  mfaVerified: boolean;
  authProvider: string;
  delegationsGranted: DelegationSummary[];
  delegationsReceived: DelegationSummary[];
}

interface PermissionsContextValue {
  data: AuthPermissionsPayload | undefined;
  isLoading: boolean;
  isError: boolean;
  can: (permission: string) => boolean;
  refetch: () => void;
}

const PermissionsContext = createContext<PermissionsContextValue>({
  data: undefined,
  isLoading: false,
  isError: false,
  can: () => false,
  refetch: () => {},
});

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const auth = useGetAuthContext();
  const query = useQuery({
    queryKey: ['auth-permissions', auth.data?.role ?? 'anon', auth.data?.displayName ?? 'anon'],
    queryFn: () => apiGet<AuthPermissionsPayload>('/api/auth/permissions'),
    enabled: Boolean(auth.data),
  });

  const permissionsSet = new Set(query.data?.permissions ?? []);

  const can = (permission: string): boolean => {
    if (permissionsSet.size > 0) {
      return permissionsSet.has(permission);
    }
    if (!auth.data) return false;
    if (permission === 'payroll:read' || permission === 'payroll:export') return Boolean(auth.data.canViewPayroll);
    if (permission === 'audit:read' || permission === 'audit:verify') return Boolean(auth.data.canViewAudit);
    if (permission === 'employees:write') return Boolean(auth.data.canManagePeople);
    if (permission === 'leave:approve') return Boolean(auth.data.canApproveLeave);
    if (permission === 'settings:manage') return Boolean(auth.data.canManageSettings);
    return false;
  };

  return (
    <PermissionsContext.Provider
      value={{
        data: query.data,
        isLoading: query.isLoading,
        isError: query.isError,
        can,
        refetch: () => {
          void query.refetch();
        },
      }}
    >
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions(): PermissionsContextValue {
  return useContext(PermissionsContext);
}

export function useCan(permission: string): boolean {
  const { can } = usePermissions();
  return can(permission);
}

export function Can({
  permission,
  fallback = null,
  children,
}: {
  permission: string;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const allowed = useCan(permission);
  return allowed ? <>{children}</> : <>{fallback}</>;
}

export function Forbidden403Card({
  title = 'Access Restricted (403)',
  message = 'Your current role does not hold the required authorization permission to view or modify this resource.',
  requiredPermission,
}: {
  title?: string;
  message?: string;
  requiredPermission?: string;
}) {
  return (
    <div
      className="surface flex items-start gap-3 border-[#f2c8c8] bg-[#fdf2f2]/60 p-5 text-xs text-[#8f1f1f]"
      data-testid="card-forbidden-403"
    >
      <ShieldAlert size={18} className="mt-0.5 shrink-0 text-[#C71D1D]" />
      <div>
        <p className="font-bold text-stone-900">{title}</p>
        <p className="mt-1 leading-5 text-stone-600">{message}</p>
        {requiredPermission && (
          <p className="mt-1.5 font-mono text-[11px] text-[#9b1c1c]">
            Required permission: {requiredPermission}
          </p>
        )}
      </div>
    </div>
  );
}

export function NoEmployeeRecordBanner({ notice }: { notice?: string }) {
  return (
    <div
      className="flex items-start gap-3 rounded-2xl border border-[#ead4b1] bg-[#fbf3e4] p-4 text-xs text-[#6f5a30]"
      data-testid="banner-no-employee-record"
    >
      <UserX size={18} className="mt-0.5 shrink-0" />
      <div>
        <p className="font-bold">Account Not Linked to an Employee Record</p>
        <p className="mt-1 leading-5">
          {notice ||
            'Your signed-in account does not have an assigned employeeId in this organization. Self-service payslips, leave requests, and profile changes are withheld until HR links your account.'}
        </p>
      </div>
    </div>
  );
}
