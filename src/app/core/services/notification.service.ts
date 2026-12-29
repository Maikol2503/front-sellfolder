import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  NotificationItem,
  NotificationListResponse,
  UnreadCountResponse,
} from '../models/notification.model';
import { ToastService } from './toast.service';

export type BrowserNotificationState = NotificationPermission | 'unsupported';

const ALERTED_STORAGE_KEY = 'sf_alerted_notification_ids';
const MAX_STORED_ALERT_IDS = 120;

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly api = `${environment.apiUrl}/notifications`;

  readonly unreadCount = signal(0);
  readonly browserPermission = signal<BrowserNotificationState>(this.readBrowserPermission());
  readonly webPushActive = signal(false);

  private swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
  private pushSubscribePromise: Promise<boolean> | null = null;
  private fetchingNewAlerts = false;
  private webPushSynced = false;

  constructor() {
    if (this.supportsBrowserNotifications()) {
      void this.ensureServiceWorker();
    }
  }

  supportsBrowserNotifications(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  supportsWebPush(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window
    );
  }

  private readBrowserPermission(): BrowserNotificationState {
    if (!this.supportsBrowserNotifications()) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  private async ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return null;
    }
    if (!this.swRegistrationPromise) {
      this.swRegistrationPromise = navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => null);
    }
    return this.swRegistrationPromise;
  }

  private async getReadyServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return null;
    }
    await this.ensureServiceWorker();
    try {
      return await Promise.race<ServiceWorkerRegistration | null>([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
      ]);
    } catch {
      return null;
    }
  }

  async requestBrowserPermission(): Promise<BrowserNotificationState> {
    if (!this.supportsBrowserNotifications()) {
      this.browserPermission.set('unsupported');
      return 'unsupported';
    }
    try {
      await this.ensureServiceWorker();
      const result = await Notification.requestPermission();
      this.browserPermission.set(result);
      if (result === 'granted') {
        const subscribed = await this.subscribeToWebPush(true);
        if (subscribed) {
          this.toast.success('Avisos activados en este dispositivo (incluso con la app cerrada).');
        } else {
          this.toast.success('Avisos activados en este dispositivo.');
        }
      } else if (result === 'denied') {
        this.toast.error('Permiso bloqueado en el navegador. Actívalo en la configuración del sitio.');
      }
      return result;
    } catch {
      const current = this.readBrowserPermission();
      this.browserPermission.set(current);
      return current;
    }
  }

  async sendTestDeviceNotification(): Promise<void> {
    const state = this.readBrowserPermission();
    this.browserPermission.set(state);
    if (state !== 'granted') {
      const next = await this.requestBrowserPermission();
      if (next !== 'granted') return;
    }

    const subscribed = await this.subscribeToWebPush(true);
    if (subscribed) {
      try {
        const res = await firstValueFrom(
          this.http.post<{ sent_count: number }>(`${this.api}/push/test`, {})
        );
        if (res.sent_count > 0) {
          this.toast.success('Notificación push enviada. Si sales de la web te llegará igual.');
          return;
        }
      } catch {
        // Fallback al aviso local si falla la prueba del servidor
      }
    }

    await this.showNativeNotification(
      'SellFolder · Avisos activos',
      'Cuando alguien venda un producto que tienes apartado, te saltará aquí.',
      'sf-test-notification'
    );
  }

  listNotifications(
    onlyUnread = false,
    limit = 30,
    offset = 0
  ): Observable<NotificationListResponse> {
    let params = new HttpParams().set('limit', limit).set('offset', offset);
    if (onlyUnread) {
      params = params.set('only_unread', true);
    }
    return this.http.get<NotificationListResponse>(this.api, { params }).pipe(
      tap((res) => this.unreadCount.set(res.unread_count))
    );
  }

  refreshUnreadCount(): void {
    this.http.get<UnreadCountResponse>(`${this.api}/unread-count`).subscribe({
      next: (res) => {
        this.unreadCount.set(res.unread_count);
        const perm = this.readBrowserPermission();
        this.browserPermission.set(perm);
        if (!this.webPushSynced && perm === 'granted') {
          void this.subscribeToWebPush();
        }
        if (res.unread_count > 0) {
          this.checkAndDispatchNewAlerts();
        }
      },
      error: () => {
        // Silencioso en polling en segundo plano
      },
    });
  }

  private checkAndDispatchNewAlerts(): void {
    if (this.fetchingNewAlerts) return;
    this.fetchingNewAlerts = true;

    const params = new HttpParams().set('limit', 5).set('offset', 0).set('only_unread', true);
    this.http.get<NotificationListResponse>(this.api, { params }).subscribe({
      next: (res) => {
        this.fetchingNewAlerts = false;
        const alerted = this.loadAlertedIds();
        const fresh = res.items.filter((item) => !alerted.has(item.id));
        if (fresh.length === 0) return;

        for (const item of fresh) {
          alerted.add(item.id);
        }
        this.saveAlertedIds(alerted);

        // Mostrar aviso visual en la app y notificación nativa del sistema (PC / móvil)
        for (const item of fresh.slice(0, 3)) {
          this.toast.show(`${item.title}: ${item.message}`, 'info', 6000);
          void this.showNativeNotification(
            item.title,
            item.message,
            `sf-notif-${item.id}`,
            item.thumbnail_data_url || undefined
          );
        }
      },
      error: () => {
        this.fetchingNewAlerts = false;
      },
    });
  }

  private async showNativeNotification(
    title: string,
    body: string,
    tag: string,
    icon?: string
  ): Promise<void> {
    if (!this.supportsBrowserNotifications() || Notification.permission !== 'granted') {
      return;
    }

    const options: NotificationOptions = {
      body,
      icon: icon || '/icon-192.png',
      badge: '/icon-192.png',
      tag,
      data: { url: '/notifications' },
    };

    try {
      const reg = await this.getReadyServiceWorker();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(title, options);
        return;
      }
    } catch {
      // Fallback al constructor estándar en escritorio
    }

    try {
      const notif = new Notification(title, options);
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    } catch {
      // En algunos navegadores móviles solo se permite vía ServiceWorkerRegistration
    }
  }

  private loadAlertedIds(): Set<string> {
    try {
      const raw = localStorage.getItem(ALERTED_STORAGE_KEY);
      if (!raw) return new Set<string>();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set<string>(parsed.map(String)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  }

  private saveAlertedIds(ids: Set<string>): void {
    try {
      const trimmed = Array.from(ids).slice(-MAX_STORED_ALERT_IDS);
      localStorage.setItem(ALERTED_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }

  markRead(notificationId: string): Observable<NotificationItem> {
    return this.http.post<NotificationItem>(`${this.api}/${notificationId}/read`, {}).pipe(
      tap(() => {
        this.unreadCount.update((n) => Math.max(0, n - 1));
      })
    );
  }

  markAllRead(): Observable<{ marked_count: number }> {
    return this.http.post<{ marked_count: number }>(`${this.api}/read-all`, {}).pipe(
      tap(() => this.unreadCount.set(0))
    );
  }

  resetLocalCount(): void {
    this.unreadCount.set(0);
    this.webPushSynced = false;
    this.webPushActive.set(false);
  }

  async subscribeToWebPush(force = false): Promise<boolean> {
    if (!this.supportsWebPush()) return false;
    if (this.readBrowserPermission() !== 'granted') return false;
    if (!force && this.webPushSynced) return this.webPushActive();
    if (this.pushSubscribePromise) return this.pushSubscribePromise;

    this.pushSubscribePromise = (async (): Promise<boolean> => {
      try {
        const reg = await this.getReadyServiceWorker();
        if (!reg?.pushManager) return false;

        const { public_key } = await firstValueFrom(
          this.http.get<{ public_key: string | null }>(`${this.api}/push/vapid-public-key`)
        );
        if (!public_key) return false;

        const expectedKey = this.urlBase64ToUint8Array(public_key);
        let subscription = await reg.pushManager.getSubscription();

        // Si el navegador tenía una suscripción antigua de otra clave VAPID, renovarla
        if (subscription && subscription.options?.applicationServerKey) {
          const currentKey = new Uint8Array(subscription.options.applicationServerKey);
          if (!this.uint8ArraysEqual(currentKey, expectedKey)) {
            await subscription.unsubscribe().catch(() => false);
            subscription = null;
          }
        }

        if (!subscription) {
          subscription = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: expectedKey,
          });
        }

        const json = subscription.toJSON();
        if (!json.endpoint || !json.keys?.['p256dh'] || !json.keys?.['auth']) {
          return false;
        }

        await firstValueFrom(
          this.http.post(`${this.api}/push/subscribe`, {
            endpoint: json.endpoint,
            keys: {
              p256dh: json.keys['p256dh'],
              auth: json.keys['auth'],
            },
          })
        );

        this.webPushSynced = true;
        this.webPushActive.set(true);
        return true;
      } catch {
        this.webPushSynced = false;
        this.webPushActive.set(false);
        return false;
      } finally {
        this.pushSubscribePromise = null;
      }
    })();

    return this.pushSubscribePromise;
  }

  private uint8ArraysEqual(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  private urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const buffer = new ArrayBuffer(rawData.length);
    const outputArray = new Uint8Array(buffer);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }
}
