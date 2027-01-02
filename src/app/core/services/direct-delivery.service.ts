import { Injectable } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';

const DIRECT_PROBE_TIMEOUT_MS = 6000;
const DIRECT_BROKEN_STORAGE_KEY = 'sf_direct_r2_broken_until';
const DIRECT_BROKEN_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Sonda de conectividad directa a Cloudflare R2 compartida por fotos del
 * catálogo y adjuntos privados de ventas.
 *
 * Si la red no llega al almacén (bloqueos de ISP), todas las imágenes privadas
 * se sirven por el proxy autenticado de la API sin esperar el timeout del
 * navegador por imagen. El resultado se recuerda en localStorage hasta 6 h
 * para no repetir la espera en cada recarga; al caducar se vuelve a sondear
 * y se autocorrige si la red ya llega directa a R2.
 */
@Injectable({ providedIn: 'root' })
export class DirectDeliveryService {
  private probe: Observable<boolean> | null = null;
  private broken = false;

  constructor() {
    try {
      const storedUntil = Number(localStorage.getItem(DIRECT_BROKEN_STORAGE_KEY) || '0');
      this.broken = Number.isFinite(storedUntil) && Date.now() < storedUntil;
    } catch {
      this.broken = false;
    }
  }

  get isBroken(): boolean {
    return this.broken;
  }

  /**
   * Comprueba una sola vez por sesión si el navegador alcanza R2 directamente.
   * Usa la primera URL firmada como muestra con `no-cors`: si la red responde
   * (aunque sea un error HTTP) la vía directa funciona; si el fetch falla o
   * tarda más de 6 s, la red está bloqueando el almacén.
   */
  ensureProbe(sampleUrl: string): Observable<boolean> {
    const existing = this.probe;
    if (existing) {
      return existing;
    }
    const created = new Observable<boolean>((observer) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DIRECT_PROBE_TIMEOUT_MS);
      fetch(sampleUrl, { mode: 'no-cors', signal: controller.signal })
        .then(() => {
          clearTimeout(timer);
          observer.next(true);
          observer.complete();
        })
        .catch(() => {
          clearTimeout(timer);
          this.markBroken();
          observer.next(false);
          observer.complete();
        });
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    }).pipe(shareReplay(1));
    this.probe = created;
    return created;
  }

  markBroken(): void {
    this.broken = true;
    try {
      localStorage.setItem(DIRECT_BROKEN_STORAGE_KEY, String(Date.now() + DIRECT_BROKEN_TTL_MS));
    } catch {
      // Almacenamiento no disponible: la marca queda solo en memoria de la sesión
    }
  }
}
