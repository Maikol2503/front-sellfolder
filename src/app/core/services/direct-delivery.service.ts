import { Injectable } from '@angular/core';
import { Observable, defer, from, of } from 'rxjs';

const DIRECT_PROBE_TIMEOUT_MS = 3500;
const LEGACY_BROKEN_STORAGE_KEY = 'sf_direct_r2_broken_until';
const LEGACY_STRIKES_STORAGE_KEY = 'sf_direct_r2_strikes';
const DIRECT_BROKEN_STORAGE_KEY = 'sf_direct_media_broken_until_v2';
const DIRECT_STRIKES_STORAGE_KEY = 'sf_direct_media_strikes_v2';
const FIRST_STRIKE_TTL_MS = 15 * 60 * 1000;
const CONFIRMED_BROKEN_TTL_MS = 6 * 60 * 60 * 1000;
const ACCESS_TOKEN_STORAGE_KEY = 'sf_access_token';
const SAFE_PARTITION_RE = /[^a-zA-Z0-9_-]/g;

/**
 * Sonda inteligente de entrega directa de medios desde Cloudflare (`sellfolder.com/_media/*`
 * conectado al bucket privado de R2), manteniendo el proxy autenticado de Railway como
 * paracaídas automático de emergencia.
 *
 * - Para URLs `/_media/*` verifica con `HEAD` (0 bytes de imagen) y cabecera `x-sf-media-edge: 1`
 *   que el Worker + R2 respondan correctamente antes de dar la vía directa por buena.
 * - Limpia la marca antigua `sf_direct_r2_broken_until` para que los dispositivos en España
 *   usen inmediatamente la nueva puerta propia en Cloudflare sin esperar 6 horas.
 */
@Injectable({ providedIn: 'root' })
export class DirectDeliveryService {
  private status: 'unknown' | 'healthy' | 'broken' = 'unknown';
  private activeProbe: Promise<boolean> | null = null;

  constructor() {
    try {
      localStorage.removeItem(LEGACY_BROKEN_STORAGE_KEY);
      localStorage.removeItem(LEGACY_STRIKES_STORAGE_KEY);
      const storedUntil = Number(localStorage.getItem(DIRECT_BROKEN_STORAGE_KEY) || '0');
      if (Number.isFinite(storedUntil) && Date.now() < storedUntil) {
        this.status = 'broken';
      }
    } catch {
      this.status = 'unknown';
    }
  }

  get isBroken(): boolean {
    return this.status === 'broken';
  }

  get isVerifiedHealthy(): boolean {
    return this.status === 'healthy';
  }

  get needsProbe(): boolean {
    return this.status === 'unknown';
  }

  ensureProbe(sampleUrl: string): Observable<boolean> {
    if (this.status === 'healthy') {
      return of(true);
    }
    if (this.status === 'broken') {
      return of(false);
    }
    return defer(() => from(this.runSingleFlightProbe(sampleUrl)));
  }

  private runSingleFlightProbe(sampleUrl: string): Promise<boolean> {
    if (this.activeProbe) {
      return this.activeProbe;
    }

    let task: Promise<boolean> | null = null;
    const run = async (): Promise<boolean> => {
      if (this.isDeviceOffline()) {
        return false;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DIRECT_PROBE_TIMEOUT_MS);
      try {
        const isEdgeMediaUrl = sampleUrl.includes('/_media/');
        if (isEdgeMediaUrl) {
          const resp = await fetch(sampleUrl, {
            method: 'HEAD',
            mode: 'cors',
            signal: controller.signal,
          });
          clearTimeout(timer);
          const edgeVerified = resp.ok && resp.headers.get('x-sf-media-edge') === '1';
          if (edgeVerified) {
            this.markHealthy();
            return true;
          }
          this.markBroken();
          return false;
        }

        await fetch(sampleUrl, { mode: 'no-cors', signal: controller.signal });
        clearTimeout(timer);
        this.markHealthy();
        return true;
      } catch {
        clearTimeout(timer);
        if (!this.isDeviceOffline()) {
          this.markBroken();
        }
        return false;
      } finally {
        if (this.activeProbe === task) {
          this.activeProbe = null;
        }
      }
    };

    task = run();
    this.activeProbe = task;
    return task;
  }

  markHealthy(): void {
    this.status = 'healthy';
    try {
      localStorage.removeItem(DIRECT_BROKEN_STORAGE_KEY);
      localStorage.removeItem(DIRECT_STRIKES_STORAGE_KEY);
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  markBroken(): void {
    if (this.isDeviceOffline()) {
      return;
    }
    this.status = 'broken';
    try {
      const prevStrikes = Number(localStorage.getItem(DIRECT_STRIKES_STORAGE_KEY) || '0');
      const nextStrikes = Number.isFinite(prevStrikes) && prevStrikes >= 1 ? prevStrikes + 1 : 1;
      const ttlMs = nextStrikes >= 2 ? CONFIRMED_BROKEN_TTL_MS : FIRST_STRIKE_TTL_MS;
      localStorage.setItem(DIRECT_STRIKES_STORAGE_KEY, String(nextStrikes));
      localStorage.setItem(DIRECT_BROKEN_STORAGE_KEY, String(Date.now() + ttlMs));
    } catch {
      // Almacenamiento no disponible: la marca queda en memoria de la sesión
    }
  }

  getCachePartitionKey(): string | null {
    try {
      const token = localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
      if (!token) return null;
      const parts = token.split('.');
      if (parts.length !== 3 || typeof atob !== 'function') return null;
      const base64Url = parts[1];
      const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
      const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(base64)) as { sub?: unknown; tid?: unknown };
      const sub =
        typeof payload.sub === 'string' ? payload.sub.slice(0, 8).replace(SAFE_PARTITION_RE, '') : '';
      const tid =
        typeof payload.tid === 'string' ? payload.tid.slice(0, 8).replace(SAFE_PARTITION_RE, '') : '';
      if (!sub || !tid) return null;
      return `${sub}_${tid}`;
    } catch {
      return null;
    }
  }

  private isDeviceOffline(): boolean {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }
}
