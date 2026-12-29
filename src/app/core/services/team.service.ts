import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthResponse } from '../models/auth.model';
import { PaginatedResponse } from '../models/pagination.model';
import {
  AcceptInvitationLoginRequest,
  AcceptInvitationRegisterRequest,
  ActivateInvitedEmployeeRequest,
  CreateInvitationRequest,
  Invitation,
  InvitationCreatedResponse,
  InvitationPreviewResponse,
  TeamMember,
  TeamRbacMeta,
  UpdateInvitationPermissionsRequest,
  UpdateMemberPermissionsRequest,
} from '../models/team.model';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class TeamService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly api = `${environment.apiUrl}/team`;

  getRbacMeta(): Observable<TeamRbacMeta> {
    return this.http.get<TeamRbacMeta>(`${this.api}/rbac`);
  }

  previewInvitation(token: string): Observable<InvitationPreviewResponse> {
    return this.http.get<InvitationPreviewResponse>(
      `${this.api}/invitations/preview/${encodeURIComponent(token)}`
    );
  }

  acceptInvitationRegister(payload: AcceptInvitationRegisterRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.api}/invitations/accept-register`, payload)
      .pipe(tap((res) => this.auth.applyAuthResponse(res)));
  }

  acceptInvitationLogin(payload: AcceptInvitationLoginRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.api}/invitations/accept-login`, payload)
      .pipe(tap((res) => this.auth.applyAuthResponse(res)));
  }

  activateInvitedEmployeeByEmail(
    payload: ActivateInvitedEmployeeRequest
  ): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.api}/invitations/activate-email`, payload)
      .pipe(tap((res) => this.auth.applyAuthResponse(res)));
  }

  createInvitation(payload: CreateInvitationRequest): Observable<InvitationCreatedResponse> {
    return this.http.post<InvitationCreatedResponse>(`${this.api}/invitations`, payload);
  }

  resendInvitationEmail(invitationId: string): Observable<InvitationCreatedResponse> {
    return this.http.post<InvitationCreatedResponse>(
      `${this.api}/invitations/${invitationId}/resend`,
      {}
    );
  }

  listInvitations(limit = 50, offset = 0): Observable<PaginatedResponse<Invitation>> {
    const params = new HttpParams().set('limit', limit).set('offset', offset);
    return this.http.get<PaginatedResponse<Invitation>>(`${this.api}/invitations`, { params });
  }

  revokeInvitation(invitationId: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/invitations/${invitationId}`);
  }

  reactivateInvitation(invitationId: string): Observable<Invitation> {
    return this.http.post<Invitation>(`${this.api}/invitations/${invitationId}/reactivate`, {});
  }

  deleteInvitation(invitationId: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/invitations/${invitationId}/permanent`);
  }

  updateInvitationPermissions(
    invitationId: string,
    payload: UpdateInvitationPermissionsRequest
  ): Observable<Invitation> {
    return this.http.patch<Invitation>(`${this.api}/invitations/${invitationId}`, payload);
  }

  listMembers(limit = 50, offset = 0): Observable<PaginatedResponse<TeamMember>> {
    const params = new HttpParams().set('limit', limit).set('offset', offset);
    return this.http.get<PaginatedResponse<TeamMember>>(`${this.api}/members`, { params });
  }

  updateMemberPermissions(
    memberId: string,
    payload: UpdateMemberPermissionsRequest
  ): Observable<TeamMember> {
    return this.http.patch<TeamMember>(`${this.api}/members/${memberId}`, payload);
  }

  removeMember(memberId: string): Observable<void> {
    return this.http.delete<void>(`${this.api}/members/${memberId}`);
  }
}
