export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PublicConfig {
  brandName: string;
  orgName: string;
  version: string;
  allowRegistration: boolean;
  lockoutThreshold: number;
  lockoutMinutes: number;
  idleTimeoutMinutes: number;
  passwordPolicy: string;
}

export interface Me {
  id: number;
  userName: string;
  email: string;
  firstName: string;
  lastName: string;
  displayName: string;
  designation?: string | null;
  employeeId?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  isSuperUser: boolean;
  mustChangePassword: boolean;
  department?: { id: number; name: string; code?: string | null } | null;
  roles: { id: number; name: string; code: string; active: boolean; expiresAt?: string | null }[];
  roleNames: string;
  permissions: string[];
  menu: string[];
  scopeNotice?: string | null;
  unreadNotifications: number;
  lastLogin?: string | null;
}

export interface DocumentItem {
  id: number;
  name: string;
  fileType?: string | null;
  sizeBytes: number;
  category?: string | null;
  categoryId?: number | null;
  department?: string | null;
  departmentId?: number | null;
  folder?: string | null;
  folderId?: number | null;
  status: string;
  isConfidential: boolean;
  uploadedBy?: string | null;
  uploadedById?: number | null;
  uploadedAt: string;
  hasFile: boolean;
}

export interface DocumentDetail {
  id: number;
  name: string;
  fileType?: string | null;
  sizeBytes: number;
  size: string;
  extension: string;
  description?: string | null;
  status: string;
  statusLabel: string;
  version: number;
  isConfidential: boolean;
  department?: { id: number; name: string; color: string; icon: string } | null;
  folder?: { id: number; name: string } | null;
  category?: { id: number; name: string } | null;
  uploadedBy?: { id: number; name: string } | null;
  approvedBy?: { id: number; name: string } | null;
  approvedAt?: string | null;
  uploadedAt: string;
  updatedAt: string;
  lastAccessed?: string | null;
  viewCount: number;
  downloadCount: number;
  originalFileName?: string | null;
  sha256?: string | null;
  hasFile: boolean;
  isPrintable: boolean;
  isInline: boolean;
}

export interface DocumentCapabilities {
  canEdit: boolean;
  canDelete: boolean;
  canApprove: boolean;
  selfApprovalBlocked: boolean;
  canDownload: boolean;
  canPrint: boolean;
  canSetConfidential: boolean;
}

export interface DepartmentCard {
  id: number;
  name: string;
  code?: string | null;
  icon: string;
  color: string;
  description?: string | null;
  documents: number;
  folders: number;
  pct?: number;
  categories?: { name: string; count: number }[];
}

export interface Lookups {
  departments: DepartmentCard[];
  categories: { id: number; name: string; icon: string; color: string; categoryType: string }[];
  folders: { id: number; name: string; departmentId: number; categoryId?: number | null; parentFolderId?: number | null }[];
  statuses: { value: string; label: string }[];
  allowedExtensions: string[];
  maxUploadMb: number;
  makerChecker: boolean;
  scopeNotice?: string | null;
}

export interface ActivityEntry {
  id: number;
  userName: string;
  action: string;
  module?: string;
  description?: string | null;
  status?: string;
  createdAt: string;
}

/* ---------------------------------------------------------------- RBAC registry */
export interface RegistryScreen {
  key: string;
  module: string;
  label: string;
  icon: string;
  route: string;
  description: string;
  viewCode: string;
  actions: Record<string, { code: string; description: string }>;
  extras: { code: string; label: string; description: string }[];
}

export interface Registry {
  actions: { key: string; label: string; icon: string }[];
  sections: { name: string; screens: RegistryScreen[] }[];
  all: string[];
  labels: Record<string, string>;
  privileged: string[];
  dependencies: Record<string, string>;
  sod: { id: string; first: string; second: string; risk: string }[];
}
