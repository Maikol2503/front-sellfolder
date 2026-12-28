import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, firstValueFrom, of, shareReplay, tap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  AuthResponse,
  EmailLookupResponse,
  GoogleAuthRequest,
  GoogleAuthResponse,
  GoogleOAuthConfigResponse,
  LoginRequest,
  MeResponse,
  MembershipSummary,
  PermissionKey,
  Permissions,
  RegisterCompleteWorkspaceRequest,
  RegisterOwnerRequest,
  RegisterResumeStatusResponse,
  RegisterStartRequest,
  RegisterStartResponse,
  RegisterVerifyCodeRequest,
  RegisterVerifyCodeResponse,
  Tenant,
  User,
} from '../models/auth.model';

import { PhotoService } from './photo.service';

const ACCESS_TOKEN_KEY = 'sf_access_token';
const REFRESH_TOKEN_KEY = 'sf_refresh_token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly photoService = inject(PhotoService);
  private readonly api = `${environment.apiUrl}/auth`;

  readonly accessToken = signal<string | null>(localStorage.getItem(ACCESS_TOKEN_KEY));
  readonly refreshToken = signal<string | null>(localStorage.getItem(REFRESH_TOKEN_KEY));

  readonly user = signal<User | null>(null);
  readonly activeTenant = signal<Tenant | null>(null);
  readonly permissions = signal<Permissions | null>(null);
  readonly availableStores = signal<MembershipSummary[]>([]);
  readonly initialized = signal(false);

  readonly isAuthenticated = computed(() => !!this.accessToken() && !!this.user());
  readonly isOwner = computed(() => !!this.permissions()?.is_owner);

  private refreshInFlight$: Observable<AuthResponse> | null = null;

  hasPermission(permission: PermissionKey): boolean {
    const perms = this.permissions();
    if (!perms) {
      return false;
    }
    return perms.is_owner || Boolean(perms[permission]);
  }

  async bootstrapSession(): Promise<void> {
    const hasAccess = !!this.accessToken();
    const hasRefresh = !!this.refreshToken();

    if (!hasAccess && !hasRefresh) {
      this.initialized.set(true);
      return;
    }

    try {
      if (!hasAccess && hasRefresh) {
        await firstValueFrom(this.refreshSession());
      }
      await firstValueFrom(this.loadMe());
    } catch {
      this.clearLocalSession();
    } finally {
      this.initialized.set(true);
    }
  }

  lookupEmail(email: string): Observable<EmailLookupResponse> {
    return this.http.post<EmailLookupResponse>(`${this.api}/lookup-email`, {
      email: email.trim(),
    });
  }

  registerOwner(payload: RegisterOwnerRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.api}/register`, payload).pipe(
      tap((res) => this.applyAuthResponse(res))
    );
  }

  startRegistration(payload: RegisterStartRequest): Observable<RegisterStartResponse> {
    return this.http.post<RegisterStartResponse>(`${this.api}/register/start`, payload);
  }

  verifyRegistrationCode(
    payload: RegisterVerifyCodeRequest
  ): Observable<RegisterVerifyCodeResponse> {
    return this.http.post<RegisterVerifyCodeResponse>(
      `${this.api}/register/verify-code`,
      payload
    );
  }

  checkRegistrationResumeStatus(
    setupToken: string
  ): Observable<RegisterResumeStatusResponse> {
    return this.http.post<RegisterResumeStatusResponse>(
      `${this.api}/register/resume-status`,
      { setup_token: setupToken }
    );
  }

  completeRegistrationWorkspace(
    payload: RegisterCompleteWorkspaceRequest
  ): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.api}/register/complete-workspace`, payload)
      .pipe(tap((res) => this.applyAuthResponse(res)));
  }

  login(payload: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.api}/login`, payload).pipe(
      tap((res) => this.applyAuthResponse(res))
    );
  }

  getGoogleConfig(): Observable<GoogleOAuthConfigResponse> {
    return this.http.get<GoogleOAuthConfigResponse>(`${this.api}/google/config`);
  }

  authenticateWithGoogle(payload: GoogleAuthRequest): Observable<GoogleAuthResponse> {
    return this.http.post<GoogleAuthResponse>(`${this.api}/google`, payload).pipe(
      tap((res) => {
        if (res.status === 'authenticated' && res.auth) {
          this.applyAuthResponse(res.auth);
        }
      })
    );
  }

  loadMe(): Observable<MeResponse> {
    return this.http.get<MeResponse>(`${this.api}/me`).pipe(
      tap((me) => {
        this.user.set(me.user);
        this.activeTenant.set(me.active_tenant);
        this.permissions.set(me.permissions);
        this.availableStores.set(me.available_stores);
      })
    );
  }

  switchTenant(tenantId: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.api}/switch-tenant`, { tenant_id: tenantId })
      .pipe(
        tap((res) => {
          this.photoService.clearBlobCache();
          this.applyAuthResponse(res);
        })
      );
  }

  createOwnStore(storeName: string): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.api}/create-store`, { store_name: storeName.trim() })
      .pipe(
        tap((res) => {
          this.photoService.clearBlobCache();
          this.applyAuthResponse(res);
        })
      );
  }

  /**
   * Deduplica llamadas simultáneas (single-flight) para que si expira el JWT
   * con varias fotos cargando a la vez, solo se rote el Refresh Token UNA vez.
   */
  refreshSession(): Observable<AuthResponse> {
    const currentRefresh = this.refreshToken();
    if (!currentRefresh) {
      return throwError(() => new Error('No refresh token'));
    }

    if (!this.refreshInFlight$) {
      this.refreshInFlight$ = this.http
        .post<AuthResponse>(`${this.api}/refresh`, { refresh_token: currentRefresh })
        .pipe(
          tap((res) => this.applyAuthResponse(res)),
          finalize(() => {
            this.refreshInFlight$ = null;
          }),
          shareReplay(1)
        );
    }

    return this.refreshInFlight$;
  }

  logout(): void {
    const currentRefresh = this.refreshToken();
    if (currentRefresh) {
      this.http
        .post(`${this.api}/logout`, { refresh_token: currentRefresh })
        .pipe(catchError(() => of(null)))
        .subscribe();
    }
    this.clearSessionAndRedirect();
  }

  applyAuthResponse(res: AuthResponse): void {
    localStorage.setItem(ACCESS_TOKEN_KEY, res.tokens.access_token);
    localStorage.setItem(REFRESH_TOKEN_KEY, res.tokens.refresh_token);

    this.accessToken.set(res.tokens.access_token);
    this.refreshToken.set(res.tokens.refresh_token);
    this.user.set(res.user);
    this.activeTenant.set(res.active_tenant);
    this.permissions.set(res.permissions);

    if (res.available_stores?.length) {
      this.availableStores.set(res.available_stores);
    } else {
      this.loadMe().pipe(catchError(() => of(null))).subscribe();
    }
  }

  clearLocalSession(): void {
    this.photoService.clearBlobCache();
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    this.accessToken.set(null);
    this.refreshToken.set(null);
    this.user.set(null);
    this.activeTenant.set(null);
    this.permissions.set(null);
    this.availableStores.set([]);
  }

  clearSessionAndRedirect(): void {
    this.clearLocalSession();
    void this.router.navigate(['/login']);
  }
}
