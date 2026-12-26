import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { GoogleOAuthConfigResponse } from '../models/auth.model';
import { AuthService } from './auth.service';

interface GisTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleAccountsNamespace {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        prompt?: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GisTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleAccountsNamespace;
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

@Injectable({ providedIn: 'root' })
export class GoogleIdentityService {
  private readonly auth = inject(AuthService);

  private configCache: GoogleOAuthConfigResponse | null = null;
  private configPromise: Promise<GoogleOAuthConfigResponse> | null = null;
  private scriptPromise: Promise<void> | null = null;

  readonly ready = signal(false);
  readonly enabled = signal(true);

  /**
   * Precarga el Client ID del backend y el script oficial de Google en segundo plano
   * para que al hacer clic en "Continuar con Google" la ventana emergente se abra sin bloqueos.
   */
  async warmup(): Promise<void> {
    try {
      const cfg = await this.loadConfig();
      this.enabled.set(cfg.enabled && !!cfg.client_id);
      if (cfg.enabled && cfg.client_id) {
        await this.ensureGisScript();
        this.ready.set(true);
      }
    } catch {
      // Si no hay conexión aún, se reintentará al pulsar el botón
    }
  }

  private loadConfig(): Promise<GoogleOAuthConfigResponse> {
    if (this.configCache) {
      return Promise.resolve(this.configCache);
    }
    if (!this.configPromise) {
      this.configPromise = firstValueFrom(this.auth.getGoogleConfig())
        .then((res) => {
          this.configCache = res;
          return res;
        })
        .catch((err) => {
          this.configPromise = null;
          throw err;
        });
    }
    return this.configPromise;
  }

  private ensureGisScript(): Promise<void> {
    if (typeof window !== 'undefined' && window.google?.accounts?.oauth2) {
      return Promise.resolve();
    }
    if (this.scriptPromise) {
      return this.scriptPromise;
    }

    this.scriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${GIS_SCRIPT_URL}"]`
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => {
            this.scriptPromise = null;
            reject(new Error('No se pudo cargar Google Identity Services.'));
          },
          { once: true }
        );
        return;
      }

      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        this.scriptPromise = null;
        reject(new Error('No se pudo conectar con los servicios de Google.'));
      };
      document.head.appendChild(script);
    });

    return this.scriptPromise;
  }

  async requestAccessToken(): Promise<string> {
    const cfg = this.configCache ?? (await this.loadConfig());
    if (!cfg.enabled || !cfg.client_id) {
      throw new Error(
        'Falta configurar GOOGLE_CLIENT_ID en back/.env para activar el acceso con Google.'
      );
    }

    if (!window.google?.accounts?.oauth2) {
      await this.ensureGisScript();
    }

    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('El servicio de inicio de sesión de Google no está disponible.');
    }

    return new Promise<string>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: cfg.client_id!,
        scope: 'openid email profile',
        prompt: 'select_account',
        callback: (resp: GisTokenResponse) => {
          if (resp.error || !resp.access_token) {
            reject(new Error('Inicio de sesión con Google cancelado.'));
            return;
          }
          resolve(resp.access_token);
        },
        error_callback: (err) => {
          if (err?.type === 'popup_closed') {
            reject(new Error('CLOSED'));
            return;
          }
          reject(new Error('No se pudo abrir la ventana de acceso de Google.'));
        },
      });

      client.requestAccessToken({ prompt: 'select_account' });
    });
  }
}
