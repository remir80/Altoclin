import { UserRole } from './types.ts';

export type Permission =
  | 'platform:tenants:manage'
  | 'clinic:settings:manage'
  | 'clinic:units:manage'
  | 'clinic:services:manage'
  | 'users:manage'
  | 'approvals:patient:review'
  | 'approvals:professional:review'
  | 'professionals:read'
  | 'professionals:manage'
  | 'patients:read'
  | 'patients:write'
  | 'patients:merge'
  | 'appointments:read_all'
  | 'appointments:read_own'
  | 'appointments:write_all'
  | 'appointments:write_own'
  | 'appointments:checkin'
  | 'appointments:receipt'
  | 'waiting_list:manage'
  | 'financial:read'
  | 'financial:write'
  | 'financial:refund'
  | 'financial:repasse'
  | 'financial:export'
  | 'extraordinary:request'
  | 'extraordinary:review_limited'
  | 'extraordinary:review_full'
  | 'extraordinary:revoke'
  | 'clinical:read'
  | 'clinical:write'
  | 'clinical:voice:manage'
  | 'clinical:share:manage'
  | 'clinical:templates:read'
  | 'clinical:templates:manage'
  | 'documents:manage'
  | 'documents:read_released'
  | 'documents:library:read'
  | 'documents:templates:manage'
  | 'documents:issue:clinical'
  | 'documents:issue:admin'
  | 'documents:sign:clinical'
  | 'documents:sign:admin'
  | 'audit:read'
  | 'reports:admin';

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  PLATFORM_ADMIN: [
    'platform:tenants:manage',
    'audit:read',
    'reports:admin',
    // Explicitamente SEM clinical:read, SEM patients:read, SEM financial:read de conteúdo clínico
  ],
  CLINIC_MANAGER: [
    'clinic:settings:manage',
    'clinic:units:manage',
    'clinic:services:manage',
    'clinical:templates:read',
    'clinical:templates:manage',
    'users:manage',
    'approvals:patient:review',
    'approvals:professional:review',
    'professionals:read',
    'professionals:manage',
    'patients:read',
    'patients:write',
    'patients:merge',
    'appointments:read_all',
    'appointments:write_all',
    'appointments:checkin',
    'appointments:receipt',
    'waiting_list:manage',
    'financial:read',
    'extraordinary:review_full',
    'extraordinary:revoke',
    'documents:manage',
    'documents:library:read',
    'documents:templates:manage',
    'documents:issue:admin',
    'documents:sign:admin',
    'audit:read',
    'reports:admin',
    // Gestor NÃO possui clinical:read nem documents:issue:clinical / documents:sign:clinical
  ],
  RECEPTION: [
    'approvals:patient:review',
    'professionals:read',
    'patients:read',
    'patients:write',
    'patients:merge',
    'appointments:read_all',
    'appointments:write_all',
    'appointments:checkin',
    'appointments:receipt',
    'waiting_list:manage',
    'extraordinary:review_limited',
    'documents:library:read',
    'documents:issue:admin',
    // Secretaria pode preparar documentos administrativos permitidos, mas NÃO cria modelos nem emite/assina documentos clínicos
  ],
  FINANCIAL: [
    'professionals:read',
    'patients:read', // Apenas dados cadastrais/faturamento, NUNCA conteúdo clínico
    'appointments:read_all',
    'financial:read',
    'financial:write',
    'financial:refund',
    'financial:repasse',
    'financial:export',
    'reports:admin',
    // Financeiro NÃO possui clinical:read nem clinical:write
  ],
  PROFESSIONAL: [
    'professionals:read',
    'patients:read',
    'appointments:read_own',
    'appointments:write_own',
    'extraordinary:request',
    'clinical:read',
    'clinical:write',
    'clinical:voice:manage',
    'clinical:share:manage',
    'clinical:templates:read',
    'clinical:templates:manage',
    'documents:manage',
    'documents:library:read',
    'documents:templates:manage',
    'documents:issue:clinical',
    'documents:issue:admin',
    'documents:sign:clinical',
    'documents:sign:admin',
  ],
  PATIENT: [
    'professionals:read',
    'appointments:read_own',
    'appointments:write_own',
    'documents:read_released',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function canApproveUserType(role: UserRole, userType: 'PATIENT' | 'PROFESSIONAL'): boolean {
  if (userType === 'PATIENT') {
    return hasPermission(role, 'approvals:patient:review');
  }
  return hasPermission(role, 'approvals:professional:review');
}
