export type PermissionKey =
  | 'can_view'
  | 'can_take'
  | 'can_delete'
  | 'can_create'
  | 'can_edit'
  | 'can_manage_team';

export type PermissionScope =
  | 'catalog:view'
  | 'catalog:take'
  | 'catalog:create'
  | 'catalog:edit'
  | 'catalog:delete'
  | 'team:manage'
  | 'sales:view'
  | 'sales:create'
  | 'sales:manage'
  | 'fulfillment:view'
  | 'fulfillment:pack'
  | 'fulfillment:print_label';

export type PermissionIdentifier = PermissionScope | PermissionKey;

export interface Permissions {
  is_owner: boolean;
  can_view: boolean;
  can_take: boolean;
  can_delete: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_manage_team: boolean;
  scopes?: PermissionScope[];
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  created_at: string;
}

export interface MembershipSummary {
  tenant: Tenant;
  permissions: Permissions;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export interface AuthResponse {
  tokens: TokenPair;
  user: User;
  active_tenant: Tenant;
  permissions: Permissions;
  available_stores?: MembershipSummary[];
}

export interface EmailLookupResponse {
  email: string;
  next_step: 'login' | 'invited' | 'register';
  invited_store_names: string[];
  suggested_name: string | null;
}

export interface MeResponse {
  user: User;
  active_tenant: Tenant;
  permissions: Permissions;
  available_stores: MembershipSummary[];
}

export interface RegisterOwnerRequest {
  email: string;
  password: string;
  full_name: string;
  store_name: string;
}

export interface RegisterStartRequest {
  first_name: string;
  last_name: string;
  email: string;
  password: string;
}

export interface RegisterStartResponse {
  status: 'code_sent' | 'needs_workspace';
  email: string;
  full_name: string;
  expires_in_seconds: number;
  setup_token?: string | null;
  suggested_store_name?: string | null;
}

export interface RegisterVerifyCodeRequest {
  email: string;
  code: string;
}

export interface RegisterVerifyCodeResponse {
  setup_token: string;
  email: string;
  full_name: string;
  suggested_store_name?: string | null;
}

export interface RegisterResumeStatusResponse {
  valid: boolean;
  email?: string | null;
  full_name?: string | null;
  suggested_store_name?: string | null;
}

export interface RegisterCompleteWorkspaceRequest {
  setup_token: string;
  store_name: string;
}

export interface PendingWorkspaceSetupState {
  setup_token: string;
  email: string;
  full_name: string;
  suggested_store_name?: string | null;
}

export interface LoginRequest {
  email: string;
  password: string;
  tenant_id?: string | null;
}

export interface GoogleOAuthConfigResponse {
  enabled: boolean;
  client_id: string | null;
}

export interface GoogleAuthRequest {
  access_token?: string | null;
  id_token?: string | null;
  store_name?: string | null;
  invite_token?: string | null;
}

export interface GoogleAuthResponse {
  status: 'authenticated' | 'needs_workspace';
  auth?: AuthResponse | null;
  google_email?: string | null;
  google_name?: string | null;
  suggested_store_name?: string | null;
}
