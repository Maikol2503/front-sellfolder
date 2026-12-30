import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  ActivatedRouteSnapshot,
  ViewTransitionInfo,
  provideRouter,
  withViewTransitions,
} from '@angular/router';

import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { AuthService } from './core/services/auth.service';

const DETAIL_ROUTE_PATTERNS = new Set(['products/:id', 'sales/new']);
let activeVtSequence = 0;

function extractRoutePattern(snapshot: ActivatedRouteSnapshot): string {
  const segments: string[] = [];
  let cursor: ActivatedRouteSnapshot | null = snapshot;
  while (cursor) {
    const path = cursor.routeConfig?.path;
    if (path) {
      segments.push(path);
    }
    cursor = cursor.firstChild;
  }
  return segments.join('/');
}

function onViewTransitionCreated(info: ViewTransitionInfo): void {
  if (typeof document === 'undefined') return;

  const fromPattern = extractRoutePattern(info.from);
  const toPattern = extractRoutePattern(info.to);

  // Evitar parpadeo cuando solo cambian query params o la misma ruta
  if (fromPattern === toPattern) {
    info.transition.skipTransition();
    return;
  }

  const fromIsDetail = DETAIL_ROUTE_PATTERNS.has(fromPattern);
  const toIsDetail = DETAIL_ROUTE_PATTERNS.has(toPattern);

  let mode: 'push' | 'pop' | 'tab' = 'tab';
  if (!fromIsDetail && toIsDetail) {
    mode = 'push';
  } else if (fromIsDetail && !toIsDetail) {
    mode = 'pop';
  }

  const rootEl = document.documentElement;
  const seq = ++activeVtSequence;
  rootEl.dataset['vt'] = mode;

  info.transition.finished.finally(() => {
    if (activeVtSequence === seq) {
      delete rootEl.dataset['vt'];
    }
  });
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideAppInitializer(() => inject(AuthService).bootstrapSession()),
    provideRouter(
      routes,
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated,
      })
    ),
  ],
};
