import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { AuditLog } from '../../core/models/audit.model';
import { AuditService } from '../../core/services/audit.service';
import { ToastService } from '../../core/services/toast.service';

interface ActionDisplay {
  icon: string;
  label: string;
  badgeClass: string;
}

const ACTION_MAP: Record<string, ActionDisplay> = {
  PHOTO_GROUP_TAKEN: {
    icon: '✅',
    label: 'Grupo de fotos marcado como usado',
    badgeClass: 'badge badge-warning',
  },
  PHOTO_GROUP_RELEASED: {
    icon: '↺',
    label: 'Grupo de fotos liberado',
    badgeClass: 'badge badge-success',
  },
  PHOTO_GROUP_ZIP_DOWNLOADED: {
    icon: '📦',
    label: 'ZIP de grupo descargado',
    badgeClass: 'badge badge-neutral',
  },
  GARMENT_ZIP_DOWNLOADED: {
    icon: '📦',
    label: 'ZIP de producto descargado',
    badgeClass: 'badge badge-neutral',
  },
  PHOTOS_UPLOADED: {
    icon: '📸',
    label: 'Fotos subidas',
    badgeClass: 'badge badge-success',
  },
  PHOTOS_MOVED: {
    icon: '⇄',
    label: 'Fotos movidas de colección',
    badgeClass: 'badge badge-neutral',
  },
  PHOTOS_REORDERED: {
    icon: '↕',
    label: 'Orden de fotos cambiado',
    badgeClass: 'badge badge-neutral',
  },
  GARMENT_CREATED: {
    icon: '📦',
    label: 'Nuevo producto creado',
    badgeClass: 'badge badge-success',
  },
  GARMENT_UPDATED: {
    icon: '✏️',
    label: 'Ficha de producto editada',
    badgeClass: 'badge badge-neutral',
  },
  GARMENT_TRASHED: {
    icon: '🗑️',
    label: 'Producto enviado a papelera',
    badgeClass: 'badge badge-danger',
  },
  GARMENT_RESTORED: {
    icon: '↺',
    label: 'Producto restaurado',
    badgeClass: 'badge badge-success',
  },
  GARMENT_PERMANENTLY_DELETED: {
    icon: '🔥',
    label: 'Producto eliminado definitivo',
    badgeClass: 'badge badge-danger',
  },
  PHOTO_GROUP_CREATED: {
    icon: '🗂️',
    label: 'Nuevo grupo de fotos creado',
    badgeClass: 'badge badge-success',
  },
  PHOTO_GROUP_UPDATED: {
    icon: '✏️',
    label: 'Ficha de grupo editada',
    badgeClass: 'badge badge-neutral',
  },
  PHOTO_GROUP_TRASHED: {
    icon: '🗑️',
    label: 'Grupo enviado a papelera',
    badgeClass: 'badge badge-danger',
  },
  PHOTO_GROUP_RESTORED: {
    icon: '↺',
    label: 'Grupo restaurado',
    badgeClass: 'badge badge-success',
  },
  PHOTO_GROUP_PERMANENTLY_DELETED: {
    icon: '🔥',
    label: 'Grupo eliminado definitivo',
    badgeClass: 'badge badge-danger',
  },
  PHOTO_TRASHED: {
    icon: '🗑️',
    label: 'Foto enviada a papelera',
    badgeClass: 'badge badge-danger',
  },
  PHOTO_RESTORED: {
    icon: '↺',
    label: 'Foto restaurada',
    badgeClass: 'badge badge-success',
  },
  PHOTO_PERMANENTLY_DELETED: {
    icon: '🔥',
    label: 'Foto eliminada definitivo',
    badgeClass: 'badge badge-danger',
  },
  INVITATION_CREATED: {
    icon: '✉️',
    label: 'Invitación enviada por correo',
    badgeClass: 'badge badge-neutral',
  },
  INVITATION_RESENT: {
    icon: '↻',
    label: 'Correo de invitación reenviado',
    badgeClass: 'badge badge-neutral',
  },
  INVITATION_REVOKED: {
    icon: '🚫',
    label: 'Invitación cancelada',
    badgeClass: 'badge badge-warning',
  },
  INVITATION_ACCEPTED_REGISTER: {
    icon: '👋',
    label: 'Nuevo invitado unido al espacio',
    badgeClass: 'badge badge-success',
  },
  INVITATION_ACCEPTED_EXISTING: {
    icon: '👋',
    label: 'Invitado unido al espacio',
    badgeClass: 'badge badge-success',
  },
  EMPLOYEE_ACTIVATED_BY_EMAIL: {
    icon: '👋',
    label: 'Invitado activó su contraseña',
    badgeClass: 'badge badge-success',
  },
  MEMBER_PERMISSIONS_UPDATED: {
    icon: '🛡️',
    label: 'Permisos de invitado modificados',
    badgeClass: 'badge badge-warning',
  },
  MEMBER_REMOVED: {
    icon: '🚪',
    label: 'Invitado retirado del espacio',
    badgeClass: 'badge badge-danger',
  },
  LOGIN_SUCCESS: {
    icon: '🔑',
    label: 'Inicio de sesión',
    badgeClass: 'badge badge-neutral',
  },
  GOOGLE_LOGIN_SUCCESS: {
    icon: '🔑',
    label: 'Inicio de sesión con Google',
    badgeClass: 'badge badge-neutral',
  },
  GOOGLE_REGISTER_OWNER: {
    icon: '🗂️',
    label: 'Espacio creado con cuenta Google',
    badgeClass: 'badge badge-success',
  },
  INVITATION_ACCEPTED_GOOGLE: {
    icon: '👋',
    label: 'Invitado unido con Google',
    badgeClass: 'badge badge-success',
  },
  REGISTER_OWNER: {
    icon: '🗂️',
    label: 'Espacio de trabajo creado',
    badgeClass: 'badge badge-success',
  },
  CREATE_OWN_STORE: {
    icon: '🗂️',
    label: 'Nuevo espacio creado',
    badgeClass: 'badge badge-success',
  },
  SETTINGS_UPDATED: {
    icon: '⚙️',
    label: 'Configuración del espacio actualizada',
    badgeClass: 'badge badge-neutral',
  },
};

const PAGE_SIZE = 50;

@Component({
  selector: 'app-audit',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <div class="audit-page">
      <header class="page-head">
        <div class="head-left">
          <h1>Actividad del espacio</h1>
          <span class="count-pill">{{ total() }} eventos</span>
        </div>

        <div class="head-right">
          <select
            class="input filter-select"
            [(ngModel)]="selectedAction"
            (change)="loadLogs(false)"
          >
            <option value="">Todas las acciones</option>
            <option value="PHOTO_GROUP_TAKEN">✅ Grupos marcados como usados</option>
            <option value="PHOTO_GROUP_RELEASED">↺ Grupos liberados</option>
            <option value="PHOTO_GROUP_ZIP_DOWNLOADED">📦 Descargas ZIP de grupos</option>
            <option value="PHOTOS_UPLOADED">📸 Subidas de fotos</option>
            <option value="PHOTOS_MOVED">⇄ Movimientos de fotos</option>
            <option value="GARMENT_CREATED">📦 Productos creados</option>
            <option value="GARMENT_TRASHED">🗑️ Productos enviados a papelera</option>
            <option value="INVITATION_CREATED">🔗 Invitaciones creadas</option>
            <option value="MEMBER_PERMISSIONS_UPDATED">🛡️ Cambios de permisos</option>
            <option value="LOGIN_SUCCESS">🔑 Inicios de sesión</option>
          </select>

          <button
            type="button"
            class="btn btn-secondary"
            [disabled]="loading()"
            (click)="loadLogs(false)"
          >
            @if (loading()) {
              <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            }
            <span>{{ loading() ? 'Actualizando' : '↻ Actualizar' }}</span>
          </button>
        </div>
      </header>

      @if (loading() && logs().length === 0) {
        <div class="sf-page-loader">
          <span class="sf-spinner sf-spinner-dark sf-spinner-lg"></span>
        </div>
      } @else if (logs().length === 0) {
        <div class="empty-box card">
          <h3>Sin eventos para este filtro</h3>
          <p>Aquí verás quién cogió grupos de fotos, subió lotes o descargó archivos.</p>
        </div>
      } @else {
        <div class="logs-card card">
          @for (item of logs(); track item.id) {
            <div class="log-row">
              <div class="log-icon">{{ actionMeta(item.action).icon }}</div>

              <div class="log-body">
                <div class="log-top">
                  <span [class]="actionMeta(item.action).badgeClass">
                    {{ actionMeta(item.action).label }}
                  </span>
                  <span class="actor-name">
                    {{ item.actor?.full_name || 'Sistema / Usuario' }}
                  </span>
                  @if (item.actor?.email) {
                    <span class="actor-email">({{ item.actor!.email }})</span>
                  }
                </div>

                @if (formatDetails(item.details); as detailText) {
                  <div class="log-details">{{ detailText }}</div>
                }
              </div>

              <div class="log-time">
                <span>{{ item.created_at | date: 'dd/MM/yyyy HH:mm' }}</span>
                @if (item.ip_address) {
                  <span class="ip-tag">IP {{ item.ip_address }}</span>
                }
              </div>
            </div>
          }
        </div>

        @if (hasMore()) {
          <div class="load-more-row">
            <button
              type="button"
              class="btn btn-secondary"
              [disabled]="loading()"
              (click)="loadLogs(true)"
            >
              {{ loading() ? 'Cargando...' : 'Cargar más actividad' }}
            </button>
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .audit-page {
      max-width: 1040px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }
    .page-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.85rem;
      flex-wrap: wrap;
    }
    .head-left {
      display: flex;
      align-items: center;
      gap: 0.7rem;
    }
    .head-left h1 {
      margin: 0;
      font-size: 1.35rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .count-pill {
      background: var(--bg-subtle);
      color: var(--text-secondary);
      font-size: 0.78rem;
      font-weight: 600;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
    }
    .head-right {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }
    .filter-select {
      width: 265px;
      padding: 0.48rem 0.7rem;
      font-size: 0.84rem;
    }
    .logs-card {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .log-row {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 0.85rem 1.1rem;
      border-bottom: 1px solid var(--border-subtle);
    }
    .log-row:last-child {
      border-bottom: none;
    }
    .log-icon {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      background: var(--bg-app);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.98rem;
      flex-shrink: 0;
    }
    .log-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.22rem;
    }
    .log-top {
      display: flex;
      align-items: center;
      gap: 0.48rem;
      flex-wrap: wrap;
    }
    .actor-name {
      font-weight: 600;
      font-size: 0.87rem;
      color: var(--text-primary);
    }
    .actor-email {
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .log-details {
      font-size: 0.8rem;
      color: var(--text-secondary);
    }
    .log-time {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 0.15rem;
      font-size: 0.77rem;
      color: var(--text-muted);
      white-space: nowrap;
    }
    .ip-tag {
      font-size: 0.71rem;
      color: #94a3b8;
    }
    .empty-box {
      padding: 3rem 1.5rem;
      text-align: center;
    }
    .empty-box h3 {
      margin: 0 0 0.3rem;
      font-size: 1.02rem;
    }
    .empty-box p {
      margin: 0;
      font-size: 0.85rem;
      color: var(--text-muted);
    }
    .load-more-row {
      display: flex;
      justify-content: center;
      padding-top: 0.4rem;
    }

    @media (max-width: 720px) {
      .log-row {
        align-items: flex-start;
        flex-wrap: wrap;
      }
      .log-time {
        width: 100%;
        flex-direction: row;
        justify-content: space-between;
        padding-left: 2.9rem;
      }
      .filter-select {
        width: 100%;
      }
    }
  `],
})
export class AuditComponent implements OnInit {
  private readonly auditService = inject(AuditService);
  private readonly toast = inject(ToastService);

  readonly logs = signal<AuditLog[]>([]);
  readonly total = signal(0);
  readonly hasMore = signal(false);
  readonly loading = signal(false);

  selectedAction = '';

  ngOnInit(): void {
    this.loadLogs(false);
  }

  loadLogs(append: boolean): void {
    const offset = append ? this.logs().length : 0;
    this.loading.set(true);

    this.auditService
      .listLogs({
        action: this.selectedAction || undefined,
        limit: PAGE_SIZE,
        offset,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.logs.set(append ? [...this.logs(), ...res.items] : res.items);
          this.total.set(res.total);
          this.hasMore.set(res.has_more);
        },
        error: () => {
          this.loading.set(false);
          this.toast.error('No se pudo cargar el registro de actividad.');
        },
      });
  }

  actionMeta(action: string): ActionDisplay {
    return (
      ACTION_MAP[action] || {
        icon: '•',
        label: action,
        badgeClass: 'badge badge-neutral',
      }
    );
  }

  formatDetails(details: Record<string, unknown> | null): string {
    if (!details) return '';
    const parts: string[] = [];

    if (details['code']) {
      parts.push(`Código #${details['code']}`);
    }
    if (details['garment_code']) {
      parts.push(`Código #${details['garment_code']}`);
    }
    if (details['name']) {
      parts.push(`"${details['name']}"`);
    }
    if (details['group_number']) {
      parts.push(`Grupo ${details['group_number']}`);
    }
    if (details['uploaded_count']) {
      parts.push(`${details['uploaded_count']} foto(s)`);
    }
    if (details['photos_count']) {
      parts.push(`${details['photos_count']} foto(s)`);
    }
    if (details['count'] !== undefined) {
      parts.push(`${details['count']} foto(s) movidas de grupo`);
    }
    if (details['label']) {
      parts.push(`Etiqueta: ${details['label']}`);
    }
    if (details['invited_email']) {
      parts.push(`Correo: ${details['invited_email']}`);
    }
    if (details['note']) {
      parts.push(`Nota: "${details['note']}"`);
    }
    if (details['status']) {
      parts.push(`Estado: ${details['status'] === 'sold' ? 'Vendida' : 'Disponible'}`);
    }

    return parts.join(' · ');
  }
}
