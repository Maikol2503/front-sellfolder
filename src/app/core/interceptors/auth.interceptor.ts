import { HttpErrorResponse, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { TimeoutError, catchError, switchMap, throwError, timeout } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService } from '../services/auth.service';

const PUBLIC_ENDPOINT_PREFIXES = [
  '/auth/lookup-email',
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/google',
  '/team/invitations/preview/',
  '/team/invitations/accept-register',
  '/team/invitations/accept-login',
  '/team/invitations/activate-email',
];

const STANDARD_REQUEST_TIMEOUT_MS = 30_000;
const HEAVY_REQUEST_TIMEOUT_MS = 90_000;

function isPublicEndpoint(url: string): boolean {
  const cleanUrl = url.split('?')[0];
  // /auth/logout es público, pero /auth/logout-all requiere Bearer token activo
  if (cleanUrl.endsWith('/auth/logout')) {
    return true;
  }
  return PUBLIC_ENDPOINT_PREFIXES.some((fragment) => cleanUrl.includes(fragment));
}

function resolveRequestTimeoutMs(req: HttpRequest<unknown>): number {
  if (
    req.body instanceof FormData ||
    req.responseType === 'blob' ||
    req.url.includes('/generate-ai') ||
    req.url.includes('/download-zip')
  ) {
    return HEAVY_REQUEST_TIMEOUT_MS;
  }
  return STANDARD_REQUEST_TIMEOUT_MS;
}

function mapTimeoutError(err: unknown, url: string): unknown {
  if (err instanceof TimeoutError) {
    return new HttpErrorResponse({
      status: 408,
      statusText: 'Request Timeout',
      url,
      error: {
        detail: 'La conexión tardó demasiado. Comprueba tu señal e inténtalo de nuevo.',
      },
    });
  }
  return err;
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  if (!req.url.startsWith(environment.apiUrl)) {
    return next(req);
  }

  const reqTimeoutMs = resolveRequestTimeoutMs(req);

  if (isPublicEndpoint(req.url)) {
    return next(req).pipe(
      timeout(reqTimeoutMs),
      catchError((err: unknown) => throwError(() => mapTimeoutError(err, req.url)))
    );
  }

  return auth.ensureValidAccessToken(90).pipe(
    switchMap((validToken) => {
      const sentToken = validToken || auth.accessToken();
      const authedReq = sentToken
        ? req.clone({ setHeaders: { Authorization: `Bearer ${sentToken}` } })
        : req;

      return next(authedReq).pipe(
        timeout(reqTimeoutMs),
        catchError((rawError: unknown) => {
          const error = mapTimeoutError(rawError, req.url);

          if (error instanceof HttpErrorResponse && error.status === 401 && auth.refreshToken()) {
            auth.syncFromStorage();
            const latestToken = auth.accessToken();

            // Si otra petición concurrente o pestaña ya renovó el JWT mientras esta petición volaba,
            // reintentar directamente con el nuevo JWT sin golpear /auth/refresh de nuevo.
            if (
              sentToken &&
              latestToken &&
              sentToken !== latestToken &&
              !auth.isAccessTokenExpired(latestToken)
            ) {
              const fastRetry = req.clone({
                setHeaders: { Authorization: `Bearer ${latestToken}` },
              });
              return next(fastRetry).pipe(
                timeout(reqTimeoutMs),
                catchError((retryErr: unknown) =>
                  throwError(() => mapTimeoutError(retryErr, req.url))
                )
              );
            }

            // catchError envuelve ÚNICAMENTE refreshSession() para que un fallo posterior del endpoint
            // de negocio (400, 404, 409, 500...) o un corte temporal de red NUNCA cierre la sesión.
            return auth.refreshSession().pipe(
              catchError((refreshErr: unknown) => {
                if (auth.isDefinitiveAuthError(refreshErr)) {
                  auth.handleSessionInvalidated();
                }
                return throwError(() => mapTimeoutError(refreshErr, req.url));
              }),
              switchMap((res) => {
                const retried = req.clone({
                  setHeaders: { Authorization: `Bearer ${res.tokens.access_token}` },
                });
                return next(retried).pipe(
                  timeout(reqTimeoutMs),
                  catchError((retryErr: unknown) =>
                    throwError(() => mapTimeoutError(retryErr, req.url))
                  )
                );
              })
            );
          }

          return throwError(() => error);
        })
      );
    })
  );
};
