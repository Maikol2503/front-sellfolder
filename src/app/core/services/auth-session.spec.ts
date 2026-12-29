import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { AuthResponse } from '../models/auth.model';
import { AuthService } from './auth.service';

function buildJwtWithExpOffsetSeconds(offsetSeconds: number): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const exp = Math.floor(Date.now() / 1000) + offsetSeconds;
  const payload = btoa(JSON.stringify({ sub: 'u-1', tid: 't-1', type: 'access', exp }));
  return `${header}.${payload}.sig`;
}

function buildMockAuthResponse(accessToken: string, refreshToken = 'refresh-token-persistent-1234567890'): AuthResponse {
  return {
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'bearer',
      expires_in: 7200,
    },
    user: {
      id: 'u-1',
      email: 'maikol@sellfolder.com',
      full_name: 'Maikol',
      created_at: '2026-12-29T00:00:00Z',
    },
    active_tenant: {
      id: 't-1',
      name: 'Espacio Maikol',
      slug: 'espacio-maikol',
    },
    permissions: {
      is_owner: true,
      can_view: true,
      can_take: true,
      can_delete: true,
      can_create: true,
      can_edit: true,
      can_manage_team: true,
    },
    available_stores: [
      {
        tenant: { id: 't-1', name: 'Espacio Maikol', slug: 'espacio-maikol' },
        permissions: {
          is_owner: true,
          can_view: true,
          can_take: true,
          can_delete: true,
          can_create: true,
          can_edit: true,
          can_manage_team: true,
        },
      },
    ],
  };
}

describe('AuthService & authInterceptor persistent session resilience', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', children: [] },
          { path: 'login', children: [] },
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    auth.clearLocalSession();
    httpMock.verify();
    localStorage.clear();
  });

  it('proactively refreshes an expired JWT BEFORE sending a protected API request', async () => {
    const expiredJwt = buildJwtWithExpOffsetSeconds(-30);
    const freshJwt = buildJwtWithExpOffsetSeconds(7200);
    auth.applyAuthResponse(buildMockAuthResponse(expiredJwt));

    const reqPromise = firstValueFrom(http.post(`${environment.apiUrl}/products`, { code: '101' }));

    // Debe pedir primero /auth/refresh sin enviar el JWT caducado al endpoint de productos
    const refreshReq = httpMock.expectOne(`${environment.apiUrl}/auth/refresh`);
    expect(refreshReq.request.method).toBe('POST');
    refreshReq.flush(buildMockAuthResponse(freshJwt));

    await new Promise((resolve) => setTimeout(resolve, 0));

    const prodReq = httpMock.expectOne(`${environment.apiUrl}/products`);
    expect(prodReq.request.headers.get('Authorization')).toBe(`Bearer ${freshJwt}`);
    prodReq.flush({ id: 'p-101' });

    const result = await reqPromise;
    expect(result).toEqual({ id: 'p-101' });
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('never closes the session when a retried business request returns 400/500 after a successful refresh', async () => {
    const validJwt = buildJwtWithExpOffsetSeconds(3600);
    const freshJwt = buildJwtWithExpOffsetSeconds(7200);
    auth.applyAuthResponse(buildMockAuthResponse(validJwt));

    const reqPromise = firstValueFrom(
      http.post(`${environment.apiUrl}/folders/generate-ai-preview`, new FormData())
    );

    // Simula un 401 inesperado en el primer intento (ej. desfase horario)
    const firstTry = httpMock.expectOne(`${environment.apiUrl}/folders/generate-ai-preview`);
    firstTry.flush({ detail: 'Token expirado' }, { status: 401, statusText: 'Unauthorized' });

    // El refresco tiene éxito
    const refreshReq = httpMock.expectOne(`${environment.apiUrl}/auth/refresh`);
    refreshReq.flush(buildMockAuthResponse(freshJwt));

    await new Promise((resolve) => setTimeout(resolve, 0));

    // El reintento del endpoint de IA devuelve un error 502 de negocio/proveedor externo
    const secondTry = httpMock.expectOne(`${environment.apiUrl}/folders/generate-ai-preview`);
    expect(secondTry.request.headers.get('Authorization')).toBe(`Bearer ${freshJwt}`);
    secondTry.flush({ detail: 'IA temporalmente ocupada' }, { status: 502, statusText: 'Bad Gateway' });

    await expect(reqPromise).rejects.toBeTruthy();

    // La sesión DEBE seguir 100% activa
    expect(auth.isAuthenticated()).toBe(true);
    expect(localStorage.getItem('sf_refresh_token')).toBe('refresh-token-persistent-1234567890');
  });

  it('preserves local session and refresh token on transient network/503/429 errors during refresh', async () => {
    const expiredJwt = buildJwtWithExpOffsetSeconds(-60);
    auth.applyAuthResponse(buildMockAuthResponse(expiredJwt));

    const reqPromise = firstValueFrom(http.get(`${environment.apiUrl}/products`));

    const refreshReq = httpMock.expectOne(`${environment.apiUrl}/auth/refresh`);
    refreshReq.flush({ detail: 'Servidor reiniciando' }, { status: 503, statusText: 'Service Unavailable' });

    await expect(reqPromise).rejects.toBeTruthy();

    // No debe borrar tokens ni cerrar sesión ante errores transitorios de red o servidor
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.refreshToken()).toBe('refresh-token-persistent-1234567890');
    expect(localStorage.getItem('sf_refresh_token')).toBe('refresh-token-persistent-1234567890');
  });

  it('only closes session when /auth/refresh definitively returns 401 or 403, or on explicit logout', async () => {
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const expiredJwt = buildJwtWithExpOffsetSeconds(-60);
    auth.applyAuthResponse(buildMockAuthResponse(expiredJwt));

    const reqPromise = firstValueFrom(http.get(`${environment.apiUrl}/products`));

    const refreshReq = httpMock.expectOne(`${environment.apiUrl}/auth/refresh`);
    refreshReq.flush({ detail: 'La sesión fue cerrada.' }, { status: 401, statusText: 'Unauthorized' });

    await expect(reqPromise).rejects.toBeTruthy();

    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('sf_refresh_token')).toBeNull();
    expect(navSpy).toHaveBeenCalledWith(['/login']);
  });

  it('does not re-emit permissions or activeTenant signals when syncFromStorage runs with unchanged snapshot', () => {
    const validJwt = buildJwtWithExpOffsetSeconds(3600);
    auth.applyAuthResponse(buildMockAuthResponse(validJwt));

    const initialPermissionsRef = auth.permissions();
    const initialTenantRef = auth.activeTenant();
    const initialStoresRef = auth.availableStores();

    auth.syncFromStorage();
    auth.syncFromStorage();

    expect(auth.permissions()).toBe(initialPermissionsRef);
    expect(auth.activeTenant()).toBe(initialTenantRef);
    expect(auth.availableStores()).toBe(initialStoresRef);
  });
});
