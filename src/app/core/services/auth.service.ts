import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  Observable,
  TimeoutError,
  catchError,
  defer,
  firstValueFrom,
  from,
  map,
  of,
  tap,
  throwError,
  timeout,
} from 'rxjs';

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
  PermissionIdentifier,
  PermissionKey,
  PermissionScope,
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
import { ToastService } from './toast.service';

const LEGACY_TO_SCOPE: Record<PermissionKey, PermissionScope> = {
  can_view: 'catalog:view',
  can_take: 'catalog:take',
  can_create: 'catalog:create',
  can_edit: 'catalog:edit',
  can_delete: 'catalog:delete',
  can_manage_team: 'team:manage',
};

const SCOPE_TO_LEGACY: Partial<Record<PermissionScope, PermissionKey>> = {
  'catalog:view': 'can_view',
  'catalog:take': 'can_take',
  'catalog:create': 'can_create',
  'catalog:edit': 'can_edit',
  'catalog:delete': 'can_delete',
  'team:manage': 'can_manage_team',
};

const ACCESS_TOKEN_KEY = 'sf_access_token';
const REFRESH_TOKEN_KEY = 'sf_refresh_token';
const SESSION_SNAPSHOT_KEY = 'sf_session_snapshot';

const REFRESH_TIMEOUT_MS = 15_000;
const ME_TIMEOUT_MS = 12_000;
const PROACTIVE_REFRESH_BUFFER_SECONDS = 180;
const WAKEUP_REFRESH_BUFFER_SECONDS = 300;
const TRANSIENT_RETRY_DELAY_MS = 60_000;
const MAX_TIMER_DELAY_MS = 2_147_000_000;

interface SessionSnapshot {
  user: User;
  active_tenant: Tenant;
  permissions: Permissions;
  available_stores: MembershipSummary[];
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly photoService = inject(PhotoService);
  private readonly toast = inject(ToastService);
  private readonly api = `${environment.apiUrl}/auth`;

  readonly accessToken = signal<string | null>(this.readStorage(ACCESS_TOKEN_KEY));
  readonly refreshToken = signal<string | null>(this.readStorage(REFRESH_TOKEN_KEY));

  readonly user = signal<User | null>(null);
  readonly activeTenant = signal<Tenant | null>(null);
  readonly permissions = signal<Permissions | null>(null);
  readonly availableStores = signal<MembershipSummary[]>([]);
  readonly initialized = signal(false);

  readonly isAuthenticated = computed(
    () => (!!this.accessToken() || !!this.refreshToken()) && !!this.user()
  );
  readonly isOwner = computed(() => !!this.permissions()?.is_owner);

  private refreshPromise: Promise<AuthResponse> | null = null;
  private proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionEpoch = 0;
  private lastSnapshotRaw: string | null = null;

  constructor() {
    this.hydrateFromSnapshot();
    this.registerBrowserLifecycleListeners();
    if (this.accessToken() || this.refreshToken()) {
      this.scheduleProactiveRefresh();
    }
  }

  hasPermission(permission: PermissionIdentifier): boolean {
    const perms = this.permissions();
    if (!perms) {
      return false;
    }
    if (perms.is_owner) {
      return true;
    }
    const normalizedScope: PermissionScope =
      permission in LEGACY_TO_SCOPE
        ? LEGACY_TO_SCOPE[permission as PermissionKey]
        : (permission as PermissionScope);

    if (Array.isArray(perms.scopes)) {
      return perms.scopes.includes(normalizedScope);
    }
    const legacyKey = SCOPE_TO_LEGACY[normalizedScope];
    return legacyKey ? Boolean(perms[legacyKey]) : false;
  }

  hasScope(scope: PermissionScope): boolean {
    return this.hasPermission(scope);
  }

  isDefinitiveAuthError(err: unknown): boolean {
    return err instanceof HttpErrorResponse && (err.status === 401 || err.status === 403);
  }

  parseJwtExpMs(token: string | null): number | null {
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
      const base64Url = parts[1];
      const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
      const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
      const json = typeof atob === 'function' ? atob(base64) : '';
      if (!json) return null;
      const payload = JSON.parse(json) as { exp?: unknown };
      return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
    } catch {
      return null;
    }
  }

  isAccessTokenExpired(token: string | null = this.accessToken(), skewSeconds = 10): boolean {
    if (!token) return true;
    const expMs = this.parseJwtExpMs(token);
    if (expMs === null) return false;
    return Date.now() >= expMs - skewSeconds * 1000;
  }

  isAccessTokenExpiringSoon(
    bufferSeconds = PROACTIVE_REFRESH_BUFFER_SECONDS,
    token: string | null = this.accessToken()
  ): boolean {
    if (!token) return true;
    const expMs = this.parseJwtExpMs(token);
    if (expMs === null) return false;
    return Date.now() >= expMs - bufferSeconds * 1000;
  }

  async bootstrapSession(): Promise<void> {
    this.syncFromStorage();
    const hasAccess = !!this.accessToken();
    const hasRefresh = !!this.refreshToken();

    if (!hasAccess && !hasRefresh) {
      this.clearLocalSession();
      this.initialized.set(true);
      return;
    }

    // Si ya tenemos el snapshot local del usuario, arrancamos en 0 ms sin bloquear la pantalla
    // y sincronizamos/renovamos en segundo plano sin cerrar la sesión por fallos temporales de red.
    if (this.user() && this.activeTenant() && this.permissions()) {
      this.initialized.set(true);
      this.scheduleProactiveRefresh();
      if (hasRefresh && (!hasAccess || this.isAccessTokenExpiringSoon(PROACTIVE_REFRESH_BUFFER_SECONDS))) {
        this.triggerSilentRefresh();
      } else if (hasAccess) {
        this.loadMe()
          .pipe(
            timeout(ME_TIMEOUT_MS),
            catchError(() => of(null))
          )
          .subscribe();
      }
      return;
    }

    // Primer arranque sin snapshot previo en localStorage (ej. sesión heredada antes de la actualización)
    try {
      if (hasRefresh && (!hasAccess || this.isAccessTokenExpiringSoon(60))) {
        await firstValueFrom(this.refreshSession());
      } else {
        await firstValueFrom(this.loadMe().pipe(timeout(ME_TIMEOUT_MS)));
      }
    } catch (err: unknown) {
      if (this.isDefinitiveAuthError(err) || !this.refreshToken()) {
        this.clearLocalSession();
      }
    } finally {
      this.initialized.set(true);
    }
  }

  /**
   * Garantiza un Access JWT vigente antes de lanzar peticiones protegidas (evita fallos a mitad
   * de subidas de fotos, generación con IA o guardado de formularios por tokens caducados).
   */
  ensureValidAccessToken(bufferSeconds = 90): Observable<string | null> {
    this.syncFromStorage();
    const currentAccess = this.accessToken();
    const hasRefresh = !!this.refreshToken();

    if (currentAccess && !this.isAccessTokenExpiringSoon(bufferSeconds, currentAccess)) {
      return of(currentAccess);
    }

    if (!hasRefresh) {
      return of(currentAccess);
    }

    return this.refreshSession().pipe(
      map((res) => res.tokens.access_token),
      catchError((refreshErr: unknown) => {
        if (this.isDefinitiveAuthError(refreshErr)) {
          this.handleSessionInvalidated();
          return throwError(() => refreshErr);
        }
        // Si falló la red temporalmente pero al JWT actual aún le quedan segundos reales de vida, úsalo
        const fallbackAccess = this.accessToken();
        if (fallbackAccess && !this.isAccessTokenExpired(fallbackAccess, 0)) {
          return of(fallbackAccess);
        }
        return throwError(() => this.normalizeNetworkError(refreshErr));
      })
    );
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
        this.applySnapshotSignals({
          user: me.user,
          active_tenant: me.active_tenant,
          permissions: me.permissions,
          available_stores: me.available_stores,
        });
        this.persistSnapshot({
          user: me.user,
          active_tenant: me.active_tenant,
          permissions: me.permissions,
          available_stores: me.available_stores,
        });
      })
    );
  }

  updateProfile(fullName: string): Observable<MeResponse> {
    return this.http
      .patch<MeResponse>(`${this.api}/me`, { full_name: fullName.trim() })
      .pipe(
        tap((me) => {
          this.applySnapshotSignals({
            user: me.user,
            active_tenant: me.active_tenant,
            permissions: me.permissions,
            available_stores: me.available_stores,
          });
          this.persistSnapshot({
            user: me.user,
            active_tenant: me.active_tenant,
            permissions: me.permissions,
            available_stores: me.available_stores,
          });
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
   * Deduplica llamadas simultáneas (single-flight basado en Promise con timeout) para que
   * cancelar un componente intermedio (ej. miniaturas al cambiar de ruta) nunca aborte el refresco
   * ni deje la aplicación bloqueada si una conexión móvil queda colgada.
   */
  refreshSession(): Observable<AuthResponse> {
    return defer(() => from(this.executeSingleFlightRefresh()));
  }

  private executeSingleFlightRefresh(): Promise<AuthResponse> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.syncFromStorage();
    const currentRefresh = this.refreshToken();
    if (!currentRefresh) {
      return Promise.reject(new Error('No refresh token'));
    }

    const epochAtStart = this.sessionEpoch;
    let task: Promise<AuthResponse> | null = null;
    const run = async (): Promise<AuthResponse> => {
      try {
        const res = await firstValueFrom(
          this.http
            .post<AuthResponse>(`${this.api}/refresh`, { refresh_token: currentRefresh })
            .pipe(timeout(REFRESH_TIMEOUT_MS))
        );
        if (epochAtStart !== this.sessionEpoch) {
          throw new Error('Session closed');
        }
        this.applyAuthResponse(res);
        return res;
      } catch (err: unknown) {
        if (epochAtStart === this.sessionEpoch && this.isDefinitiveAuthError(err)) {
          // Comprueba si otra pestaña cambió de sesión/espacio mientras esta petición volaba
          const latestRefresh = this.readStorage(REFRESH_TOKEN_KEY);
          if (latestRefresh && latestRefresh !== currentRefresh) {
            this.syncFromStorage();
          }
        } else if (epochAtStart === this.sessionEpoch && this.refreshToken()) {
          // Reintento silencioso diferido ante corte temporal de red/servidor
          this.scheduleProactiveRefresh(TRANSIENT_RETRY_DELAY_MS);
        }
        throw this.normalizeNetworkError(err);
      } finally {
        if (this.refreshPromise === task) {
          this.refreshPromise = null;
        }
      }
    };

    task = run();
    this.refreshPromise = task;
    return task;
  }

  logout(): void {
    const currentRefresh = this.refreshToken();
    this.clearSessionAndRedirect();
    if (currentRefresh) {
      this.http
        .post(`${this.api}/logout`, { refresh_token: currentRefresh })
        .pipe(
          timeout(10_000),
          catchError(() => of(null))
        )
        .subscribe();
    }
  }

  applyAuthResponse(res: AuthResponse): void {
    this.writeStorage(ACCESS_TOKEN_KEY, res.tokens.access_token);
    this.writeStorage(REFRESH_TOKEN_KEY, res.tokens.refresh_token);

    this.accessToken.set(res.tokens.access_token);
    this.refreshToken.set(res.tokens.refresh_token);

    const stores = res.available_stores?.length
      ? res.available_stores
      : this.availableStores();
    const snapshot: SessionSnapshot = {
      user: res.user,
      active_tenant: res.active_tenant,
      permissions: res.permissions,
      available_stores: stores,
    };
    this.applySnapshotSignals(snapshot);
    this.persistSnapshot(snapshot);

    this.scheduleProactiveRefresh();

    if (!res.available_stores?.length) {
      this.loadMe()
        .pipe(
          timeout(ME_TIMEOUT_MS),
          catchError(() => of(null))
        )
        .subscribe();
    }
  }

  handleSessionInvalidated(): void {
    this.syncFromStorage();
    const hadSession = !!this.accessToken() || !!this.refreshToken() || !!this.user();
    if (!hadSession) {
      return;
    }
    this.clearLocalSession();
    this.toast.info('Tu sesión fue cerrada. Inicia sesión para continuar.');
    void this.router.navigate(['/login']);
  }

  clearLocalSession(): void {
    this.sessionEpoch += 1;
    this.refreshPromise = null;
    this.lastSnapshotRaw = null;
    this.clearProactiveRefreshTimer();
    this.photoService.clearBlobCache();
    this.removeStorage(ACCESS_TOKEN_KEY);
    this.removeStorage(REFRESH_TOKEN_KEY);
    this.removeStorage(SESSION_SNAPSHOT_KEY);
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

  private triggerSilentRefresh(): void {
    if (!this.refreshToken()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    const hadUser = !!this.user();
    this.refreshSession().subscribe({
      next: () => {
        if (!hadUser && this.router.url.startsWith('/login')) {
          void this.router.navigate(['/']);
        }
      },
      error: (err: unknown) => {
        if (this.isDefinitiveAuthError(err)) {
          this.handleSessionInvalidated();
        }
      },
    });
  }

  private scheduleProactiveRefresh(overrideDelayMs?: number): void {
    this.clearProactiveRefreshTimer();
    if (typeof window === 'undefined' || !this.refreshToken()) {
      return;
    }

    let delayMs = overrideDelayMs;
    if (delayMs === undefined) {
      const expMs = this.parseJwtExpMs(this.accessToken());
      if (expMs === null) {
        return;
      }
      const targetMs = expMs - PROACTIVE_REFRESH_BUFFER_SECONDS * 1000;
      const rawDelay = targetMs - Date.now();
      delayMs = rawDelay <= 0 ? 2_000 : Math.min(rawDelay, MAX_TIMER_DELAY_MS);
    }

    this.proactiveRefreshTimer = setTimeout(() => {
      this.proactiveRefreshTimer = null;
      if (!this.refreshToken()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.scheduleProactiveRefresh(TRANSIENT_RETRY_DELAY_MS);
        return;
      }
      if (this.isAccessTokenExpiringSoon(PROACTIVE_REFRESH_BUFFER_SECONDS + 15)) {
        this.triggerSilentRefresh();
      } else {
        this.scheduleProactiveRefresh();
      }
    }, delayMs);
  }

  private clearProactiveRefreshTimer(): void {
    if (this.proactiveRefreshTimer !== null) {
      clearTimeout(this.proactiveRefreshTimer);
      this.proactiveRefreshTimer = null;
    }
  }

  private registerBrowserLifecycleListeners(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('storage', (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== ACCESS_TOKEN_KEY &&
        event.key !== REFRESH_TOKEN_KEY &&
        event.key !== SESSION_SNAPSHOT_KEY
      ) {
        return;
      }
      const wasAuthenticated = this.isAuthenticated();
      this.syncFromStorage();
      if (wasAuthenticated && !this.accessToken() && !this.refreshToken()) {
        this.clearProactiveRefreshTimer();
        this.photoService.clearBlobCache();
        void this.router.navigate(['/login']);
      } else if (this.refreshToken()) {
        this.scheduleProactiveRefresh();
      }
    });

    window.addEventListener('focus', () => {
      this.onAppBecameActive();
    });

    window.addEventListener('online', () => {
      this.syncFromStorage();
      if (
        this.refreshToken() &&
        (!this.user() || this.isAccessTokenExpiringSoon(WAKEUP_REFRESH_BUFFER_SECONDS))
      ) {
        this.triggerSilentRefresh();
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.onAppBecameActive();
        }
      });
    }
  }

  private onAppBecameActive(): void {
    this.syncFromStorage();
    if (!this.refreshToken()) return;
    if (this.isAccessTokenExpiringSoon(WAKEUP_REFRESH_BUFFER_SECONDS)) {
      this.triggerSilentRefresh();
    } else {
      this.scheduleProactiveRefresh();
    }
  }

  private hydrateFromSnapshot(): void {
    if (!this.accessToken() && !this.refreshToken()) {
      this.removeStorage(SESSION_SNAPSHOT_KEY);
      this.lastSnapshotRaw = null;
      return;
    }
    const raw = this.readStorage(SESSION_SNAPSHOT_KEY);
    if (!raw) return;
    const snapshot = this.parseSnapshot(raw);
    if (!snapshot) return;
    this.lastSnapshotRaw = raw;
    this.user.set(snapshot.user);
    this.activeTenant.set(snapshot.active_tenant);
    this.permissions.set(snapshot.permissions);
    this.availableStores.set(snapshot.available_stores || []);
  }

  syncFromStorage(): void {
    const storedAccess = this.readStorage(ACCESS_TOKEN_KEY);
    const storedRefresh = this.readStorage(REFRESH_TOKEN_KEY);

    if (storedAccess !== this.accessToken()) {
      this.accessToken.set(storedAccess);
    }
    if (storedRefresh !== this.refreshToken()) {
      this.refreshToken.set(storedRefresh);
    }

    if (!storedAccess && !storedRefresh) {
      this.lastSnapshotRaw = null;
      if (this.user()) {
        this.user.set(null);
        this.activeTenant.set(null);
        this.permissions.set(null);
        this.availableStores.set([]);
      }
      return;
    }

    const rawSnapshot = this.readStorage(SESSION_SNAPSHOT_KEY);
    if (!rawSnapshot) return;
    if (
      rawSnapshot === this.lastSnapshotRaw &&
      this.user() &&
      this.activeTenant() &&
      this.permissions()
    ) {
      return;
    }

    const snapshot = this.parseSnapshot(rawSnapshot);
    if (snapshot) {
      this.lastSnapshotRaw = rawSnapshot;
      this.applySnapshotSignals(snapshot);
    }
  }

  private applySnapshotSignals(snapshot: SessionSnapshot): void {
    if (JSON.stringify(this.user()) !== JSON.stringify(snapshot.user)) {
      this.user.set(snapshot.user);
    }
    if (JSON.stringify(this.activeTenant()) !== JSON.stringify(snapshot.active_tenant)) {
      this.activeTenant.set(snapshot.active_tenant);
    }
    if (!this.arePermissionsEqual(this.permissions(), snapshot.permissions)) {
      this.permissions.set(snapshot.permissions);
    }
    if (
      snapshot.available_stores?.length &&
      JSON.stringify(this.availableStores()) !== JSON.stringify(snapshot.available_stores)
    ) {
      this.availableStores.set(snapshot.available_stores);
    }
  }

  private arePermissionsEqual(a: Permissions | null, b: Permissions | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
      a.is_owner === b.is_owner &&
      a.can_view === b.can_view &&
      a.can_take === b.can_take &&
      a.can_delete === b.can_delete &&
      a.can_create === b.can_create &&
      a.can_edit === b.can_edit &&
      a.can_manage_team === b.can_manage_team
    );
  }

  private persistSnapshot(snapshot: SessionSnapshot): void {
    const raw = JSON.stringify(snapshot);
    this.lastSnapshotRaw = raw;
    this.writeStorage(SESSION_SNAPSHOT_KEY, raw);
  }

  private parseSnapshot(raw: string | null): SessionSnapshot | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<SessionSnapshot>;
      if (parsed && parsed.user?.id && parsed.active_tenant?.id && parsed.permissions) {
        return {
          user: parsed.user,
          active_tenant: parsed.active_tenant,
          permissions: parsed.permissions,
          available_stores: Array.isArray(parsed.available_stores) ? parsed.available_stores : [],
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private normalizeNetworkError(err: unknown): unknown {
    if (err instanceof TimeoutError) {
      return new HttpErrorResponse({
        status: 408,
        statusText: 'Request Timeout',
        url: `${this.api}/refresh`,
        error: {
          detail: 'La conexión está tardando demasiado. Comprueba tu señal e inténtalo de nuevo.',
        },
      });
    }
    return err;
  }

  private readStorage(key: string): string | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
    } catch {
      // Ignorar si el almacenamiento está restringido
    }
  }

  private removeStorage(key: string): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignorar
    }
  }
}
