import { User } from './auth.model';

export type InvitationStatus = 'active' | 'used' | 'expired' | 'revoked';

export interface CreateInvitationRequest {
  label?: string | null;
  invited_email: string;
  expires_in_days?: number | null;
  max_uses?: number | null;
  can_view: boolean;
  can_take: boolean;
  can_delete: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_manage_team: boolean;
}

export interface Invitation {
  id: string;
  label: string | null;
  invited_email: string | null;
  can_view: boolean;
  can_take: boolean;
  can_delete: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_manage_team: boolean;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  revoked_at: string | null;
  accepted_at: string | null;
  created_at: string;
  status: InvitationStatus;
}

export interface InvitationCreatedResponse {
  invitation: Invitation;
  invite_token: string;
  invite_url: string;
  email_sent: boolean;
  email_delivery_note?: string | null;
}

export interface InvitationPreviewResponse {
  store_name: string;
  invited_email: string | null;
  invited_label?: string | null;
  has_existing_account?: boolean;
  expires_at: string | null;
}

export interface AcceptInvitationRegisterRequest {
  token: string;
  email: string;
  password: string;
  full_name: string;
}

export interface AcceptInvitationLoginRequest {
  token: string;
  email: string;
  password: string;
}

export interface ActivateInvitedEmployeeRequest {
  email: string;
  password: string;
  full_name?: string | null;
}

export interface TeamMember {
  id: string;
  user: User;
  is_owner: boolean;
  is_active: boolean;
  can_view: boolean;
  can_take: boolean;
  can_delete: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_manage_team: boolean;
  created_at: string;
}

export interface UpdateMemberPermissionsRequest {
  is_active?: boolean;
  can_view?: boolean;
  can_take?: boolean;
  can_delete?: boolean;
  can_create?: boolean;
  can_edit?: boolean;
  can_manage_team?: boolean;
}

export interface UpdateInvitationPermissionsRequest {
  label?: string | null;
  can_view?: boolean;
  can_take?: boolean;
  can_delete?: boolean;
  can_create?: boolean;
  can_edit?: boolean;
  can_manage_team?: boolean;
}
