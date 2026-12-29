import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { PermissionScope } from '../../core/models/auth.model';
import {
  CreateInvitationRequest,
  Invitation,
  InvitationStatus,
  TeamMember,
  TenantRoleTemplate,
  UpdateInvitationPermissionsRequest,
  UpdateMemberPermissionsRequest,
} from '../../core/models/team.model';
import { AuthService } from '../../core/services/auth.service';
import { TeamService } from '../../core/services/team.service';
import { ToastService } from '../../core/services/toast.service';

interface ScopeOption {
  code: PermissionScope;
  module: 'catalog' | 'sales' | 'fulfillment' | 'team';
  shortLabel: string;
  fullLabel: string;
  ownerOnly?: boolean;
}

const SCOPE_OPTIONS: ScopeOption[] = [
  {
    code: 'catalog:view',
    module: 'catalog',
    shortLabel: 'Ver catálogo',
    fullLabel: 'Ver productos y copiar títulos/descripciones',
  },
  {
    code: 'catalog:take',
    module: 'catalog',
    shortLabel: 'Apartar / Bajar',
    fullLabel: 'Apartar carpetas, marcar publicado/vendido y descargar fotos',
  },
  {
    code: 'catalog:create',
    module: 'catalog',
    shortLabel: 'Subir / Crear',
    fullLabel: 'Subir fotos y crear productos o carpetas nuevas',
  },
  {
    code: 'catalog:edit',
    module: 'catalog',
    shortLabel: 'Editar fichas',
    fullLabel: 'Editar códigos, títulos, descripciones, precios y usar IA',
  },
  {
    code: 'catalog:delete',
    module: 'catalog',
    shortLabel: 'Eliminar',
    fullLabel: 'Eliminar fotos, carpetas o productos (papelera)',
  },
  {
    code: 'sales:view',
    module: 'sales',
    shortLabel: 'Ver ventas',
    fullLabel: 'Ver historial y detalle de ventas',
  },
  {
    code: 'sales:create',
    module: 'sales',
    shortLabel: 'Registrar venta',
    fullLabel: 'Registrar nuevas ventas internas o externas',
  },
  {
    code: 'sales:manage',
    module: 'sales',
    shortLabel: 'Gestionar ventas',
    fullLabel: 'Editar, cancelar y administrar ventas',
  },
  {
    code: 'fulfillment:view',
    module: 'fulfillment',
    shortLabel: 'Ver empaquetado',
    fullLabel: 'Ver cola de empaquetado y envíos',
  },
  {
    code: 'fulfillment:pack',
    module: 'fulfillment',
    shortLabel: 'Empaquetar',
    fullLabel: 'Marcar paquetes como empaquetados/enviados y añadir notas',
  },
  {
    code: 'fulfillment:print_label',
    module: 'fulfillment',
    shortLabel: 'Etiquetas',
    fullLabel: 'Ver e imprimir etiquetas de envío privadas',
  },
  {
    code: 'team:manage',
    module: 'team',
    shortLabel: 'Invitados',
    fullLabel: 'Gestionar invitados y enviar invitaciones',
    ownerOnly: true,
  },
];

const MODULE_VIEW_DEP: Partial<Record<PermissionScope, PermissionScope>> = {
  'catalog:take': 'catalog:view',
  'catalog:create': 'catalog:view',
  'catalog:edit': 'catalog:view',
  'catalog:delete': 'catalog:view',
  'sales:create': 'sales:view',
  'sales:manage': 'sales:view',
  'fulfillment:pack': 'fulfillment:view',
  'fulfillment:print_label': 'fulfillment:view',
};

const VIEW_TO_DEPENDENTS: Partial<Record<PermissionScope, PermissionScope[]>> = {
  'catalog:view': ['catalog:take', 'catalog:create', 'catalog:edit', 'catalog:delete'],
  'sales:view': ['sales:create', 'sales:manage'],
  'fulfillment:view': ['fulfillment:pack', 'fulfillment:print_label'],
};

@Component({
  selector: 'app-team',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <div class="team-page">
      <header class="page-head">
        <div class="head-left">
          <h1>Invitados del espacio</h1>
          <span class="count-pill">{{ members().length }} con acceso</span>
        </div>
      </header>

      <div class="team-grid">
        <!-- COLUMNA IZQUIERDA: ENVIAR INVITACIÓN EXCLUSIVAMENTE POR CORREO -->
        <section class="invite-panel card">
          <div class="panel-head">
            <h2>Invitar por correo electrónico</h2>
            <p>
              El invitado recibirá un correo con un botón para asignar su contraseña personal y
              entrar directamente a este espacio de trabajo.
            </p>
          </div>

          <form class="invite-form" (submit)="onCreateInvitation($event)">
            <div class="form-field">
              <label for="guestLabel">Nombre del invitado</label>
              <input
                id="guestLabel"
                type="text"
                class="input"
                name="label"
                [(ngModel)]="label"
                placeholder="Ej. Laura, Juan..."
                maxlength="80"
              />
            </div>

            <div class="form-field">
              <label for="guestEmail">Correo electrónico del invitado *</label>
              <input
                id="guestEmail"
                type="email"
                class="input"
                name="invitedEmail"
                [(ngModel)]="invitedEmail"
                placeholder="invitado@correo.com"
                required
              />
            </div>

            <div class="checks-box">
              <div class="checks-title">Plantillas rápidas de rol (1 clic)</div>
              @if (roleTemplates().length > 0) {
                <div class="role-templates-row">
                  @for (role of roleTemplates(); track role.id) {
                    <button
                      type="button"
                      class="role-pill-btn"
                      [class.role-pill-active]="matchesRole(createScopes(), role)"
                      [title]="role.description || role.name"
                      (click)="applyRoleToCreate(role)"
                    >
                      {{ role.name }}
                    </button>
                  }
                </div>
              }

              <div class="checks-title checks-subhead">Permisos individuales</div>

              @for (opt of visibleScopeOptions(); track opt.code) {
                <label class="check-item">
                  <input
                    type="checkbox"
                    [checked]="hasInSet(createScopes(), opt.code)"
                    [disabled]="!canGrantScope(opt.code)"
                    (change)="onToggleCreateScope(opt.code, $event)"
                  />
                  <span>{{ opt.fullLabel }}</span>
                </label>
              }
            </div>

            <button
              type="submit"
              class="btn btn-primary full-btn"
              [disabled]="creatingInvite() || !isValidEmail(invitedEmail)"
            >
              @if (creatingInvite()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>
                {{ creatingInvite() ? 'Enviando correo...' : '✉️ Enviar invitación por correo' }}
              </span>
            </button>
          </form>

          @if (deliveryFeedback(); as fb) {
            <div class="mail-feedback" [class.mail-feedback-warn]="!fb.sent">
              <strong>{{ fb.title }}</strong>
              @if (fb.note) {
                <p>{{ fb.note }}</p>
              }
            </div>
          }
        </section>

        <!-- COLUMNA DERECHA: PERSONAS CON ACCESO + INVITACIONES POR CORREO -->
        <div class="right-stack">
          <!-- PERSONAS CON ACCESO -->
          <section class="members-panel card">
            <div class="panel-head row-between">
              <div>
                <h2>Personas con acceso al espacio</h2>
                <p>
                  Aplica una plantilla de rol en 1 clic o ajusta permisos individuales en tiempo real.
                </p>
              </div>
            </div>

            @if (loadingMembers()) {
              <div class="sf-page-loader">
                <span class="sf-spinner sf-spinner-dark"></span>
              </div>
            } @else {
              <div class="members-list">
                @for (m of members(); track m.id) {
                  <div class="member-card" [class.member-paused]="!m.is_active">
                    <div class="member-top">
                      <div class="member-identity">
                        <div class="member-avatar">{{ initials(m.user.full_name) }}</div>
                        <div class="member-meta">
                          <div class="member-name-row">
                            <span class="member-name">{{ m.user.full_name }}</span>
                            @if (m.is_owner) {
                              <span class="badge badge-success">Propietario</span>
                            } @else if (m.is_active) {
                              <span class="badge badge-neutral">Invitado</span>
                            } @else {
                              <span class="badge badge-warning">Acceso pausado</span>
                            }
                          </div>
                          <span class="member-email">{{ m.user.email }}</span>
                        </div>
                      </div>

                      @if (canModifyMember(m)) {
                        <div class="member-actions">
                          <button
                            type="button"
                            class="btn btn-secondary btn-xs"
                            [disabled]="savingMemberId() === m.id"
                            (click)="toggleMemberActive(m)"
                          >
                            {{ m.is_active ? '⏸ Pausar' : '▶ Reactivar' }}
                          </button>
                          <button
                            type="button"
                            class="btn btn-danger btn-xs"
                            [disabled]="savingMemberId() === m.id"
                            (click)="removeMember(m)"
                          >
                            Quitar
                          </button>
                        </div>
                      }
                    </div>

                    @if (m.is_owner) {
                      <div class="owner-perms-note">
                        Control total permanente del espacio, productos, carpetas, ventas,
                        empaquetado, papelera definitiva y configuración.
                      </div>
                    } @else {
                      @if (canModifyMember(m) && roleTemplates().length > 0) {
                        <div class="role-templates-row role-templates-inline">
                          <span class="role-row-label">Rol rápido:</span>
                          @for (role of roleTemplates(); track role.id) {
                            <button
                              type="button"
                              class="role-pill-btn role-pill-sm"
                              [class.role-pill-active]="matchesRole(memberScopes(m), role)"
                              [disabled]="savingMemberId() === m.id"
                              [title]="role.description || role.name"
                              (click)="applyRoleToMember(m, role)"
                            >
                              {{ role.name }}
                            </button>
                          }
                        </div>
                      }

                      <div class="perm-pills-grid">
                        @for (opt of scopeOptionsForMember(m); track opt.code) {
                          <label
                            class="perm-chip"
                            [class.chip-on]="hasInSet(memberScopes(m), opt.code)"
                          >
                            <input
                              type="checkbox"
                              [checked]="hasInSet(memberScopes(m), opt.code)"
                              [disabled]="
                                !canModifyMember(m) ||
                                (!hasInSet(memberScopes(m), opt.code) && !canGrantScope(opt.code)) ||
                                (opt.ownerOnly && !auth.isOwner()) ||
                                savingMemberId() === m.id
                              "
                              (change)="onToggleMemberScope(m, opt.code, $event)"
                            />
                            <span>{{ opt.shortLabel }}</span>
                          </label>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </section>

          <!-- INVITACIONES POR CORREO -->
          <section class="invites-history card">
            <div class="panel-head">
              <h2>Invitaciones enviadas por correo</h2>
              <p>
                Puedes ajustar permisos mientras la invitación está pendiente, reenviar el correo o
                cancelarla en cualquier momento.
              </p>
            </div>

            @if (loadingInvites()) {
              <div class="sf-page-loader">
                <span class="sf-spinner sf-spinner-dark"></span>
              </div>
            } @else if (invitations().length === 0) {
              <div class="empty-msg">Aún no has enviado invitaciones por correo en este espacio.</div>
            } @else {
              <div class="invites-list">
                @for (inv of invitations(); track inv.id) {
                  <div class="invite-card" [class.invite-inactive]="inv.status !== 'active'">
                    <div class="invite-row-top">
                      <div class="invite-info">
                        <div class="invite-title-row">
                          <span class="invite-label">
                            {{ inv.label || inv.invited_email || 'Invitación por correo' }}
                          </span>
                          <span class="badge" [class]="statusBadgeClass(inv.status)">
                            {{ statusText(inv.status) }}
                          </span>
                        </div>
                        <div class="invite-sub">
                          @if (inv.invited_email) {
                            <span>✉️ {{ inv.invited_email }} · </span>
                          }
                          <span>Enviada: {{ inv.created_at | date: 'dd/MM/yyyy HH:mm' }}</span>
                          @if (inv.accepted_at) {
                            <span> · Aceptada: {{ inv.accepted_at | date: 'dd/MM/yyyy HH:mm' }}</span>
                          }
                        </div>
                      </div>

                      <div class="invite-actions">
                        @if (inv.status === 'active') {
                          @if (inv.invited_email) {
                            <button
                              type="button"
                              class="btn btn-secondary btn-xs"
                              [disabled]="savingInviteId() === inv.id"
                              (click)="resendInvite(inv)"
                            >
                              ↻ Reenviar correo
                            </button>
                          }
                          <button
                            type="button"
                            class="btn btn-danger btn-xs"
                            [disabled]="savingInviteId() === inv.id"
                            (click)="revokeInvite(inv)"
                          >
                            Cancelar
                          </button>
                        } @else if (auth.isOwner() || !hasInSet(inviteScopes(inv), 'team:manage')) {
                          @if (inv.status !== 'used' && inv.invited_email) {
                            <button
                              type="button"
                              class="btn btn-secondary btn-xs"
                              [disabled]="savingInviteId() === inv.id"
                              (click)="resendInvite(inv)"
                            >
                              ↻ Reactivar y reenviar
                            </button>
                          }
                          <button
                            type="button"
                            class="btn btn-danger btn-xs"
                            [disabled]="savingInviteId() === inv.id"
                            (click)="deleteInvite(inv)"
                          >
                            🗑 Borrar
                          </button>
                        }
                      </div>
                    </div>

                    @if (inv.status === 'active') {
                      @if (canModifyInvite(inv) && roleTemplates().length > 0) {
                        <div class="role-templates-row role-templates-inline">
                          <span class="role-row-label">Rol rápido:</span>
                          @for (role of roleTemplates(); track role.id) {
                            <button
                              type="button"
                              class="role-pill-btn role-pill-sm"
                              [class.role-pill-active]="matchesRole(inviteScopes(inv), role)"
                              [disabled]="savingInviteId() === inv.id"
                              [title]="role.description || role.name"
                              (click)="applyRoleToInvite(inv, role)"
                            >
                              {{ role.name }}
                            </button>
                          }
                        </div>
                      }

                      <div class="perm-pills-grid">
                        @for (opt of scopeOptionsForInvite(inv); track opt.code) {
                          <label
                            class="perm-chip"
                            [class.chip-on]="hasInSet(inviteScopes(inv), opt.code)"
                          >
                            <input
                              type="checkbox"
                              [checked]="hasInSet(inviteScopes(inv), opt.code)"
                              [disabled]="
                                !canModifyInvite(inv) ||
                                (!hasInSet(inviteScopes(inv), opt.code) && !canGrantScope(opt.code)) ||
                                (opt.ownerOnly && !auth.isOwner()) ||
                                savingInviteId() === inv.id
                              "
                              (change)="onToggleInviteScope(inv, opt.code, $event)"
                            />
                            <span>{{ opt.shortLabel }}</span>
                          </label>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </section>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .team-page {
      max-width: 1140px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .page-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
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
      border-radius: var(--radius-pill);
    }
    .team-grid {
      display: grid;
      grid-template-columns: 380px minmax(0, 1fr);
      gap: 1.25rem;
      align-items: start;
    }
    .invite-panel,
    .members-panel,
    .invites-history {
      padding: 0.2rem 0;
      border: none;
      box-shadow: none;
      background: transparent;
    }
    .right-stack {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .panel-head {
      margin-bottom: 1rem;
    }
    .panel-head h2 {
      margin: 0 0 0.22rem;
      font-size: 1.02rem;
      font-weight: 700;
    }
    .panel-head p {
      margin: 0;
      font-size: 0.82rem;
      color: var(--text-muted);
      line-height: 1.42;
    }
    .invite-form {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }
    .invite-panel .input {
      border: 1.5px solid transparent;
      background: var(--bg-card);
      border-radius: var(--radius-md);
      padding: 0.6rem 0.78rem;
    }
    .invite-panel .input:focus {
      background: var(--bg-surface);
      border-color: var(--brand);
      box-shadow: none;
    }
    .checks-box {
      background: var(--bg-card);
      border: none;
      border-radius: var(--radius-lg);
      padding: 0.9rem;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }
    .checks-title {
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      margin-bottom: 0.1rem;
    }
    .checks-subhead {
      margin-top: 0.35rem;
    }
    .role-templates-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.42rem;
    }
    .role-templates-inline {
      margin-bottom: 0.1rem;
    }
    .role-row-label {
      font-size: 0.74rem;
      font-weight: 600;
      color: var(--text-muted);
      margin-right: 0.15rem;
    }
    .role-pill-btn {
      border: none;
      border-radius: var(--radius-pill);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.78rem;
      font-weight: 600;
      padding: 0.34rem 0.75rem;
      cursor: pointer;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .role-pill-btn:hover:not(:disabled) {
      background: var(--brand-soft);
      color: var(--brand-on-soft);
    }
    .role-pill-btn.role-pill-active {
      background: var(--selected-bg);
      color: var(--selected-text);
    }
    .role-pill-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .role-pill-sm {
      font-size: 0.74rem;
      padding: 0.26rem 0.65rem;
    }
    .check-item {
      display: flex;
      align-items: flex-start;
      gap: 0.55rem;
      font-size: 0.84rem;
      color: var(--text-primary);
      cursor: pointer;
      line-height: 1.35;
    }
    .check-item input {
      margin-top: 0.15rem;
      accent-color: var(--brand);
      cursor: pointer;
    }
    .full-btn {
      width: 100%;
    }
    .mail-feedback {
      margin-top: 1rem;
      padding: 0.85rem 0.95rem;
      background: var(--success-soft);
      border: 1px solid var(--success-border);
      border-radius: var(--radius-md);
      color: var(--success);
      font-size: 0.81rem;
      line-height: 1.42;
    }
    .mail-feedback strong {
      display: block;
      font-size: 0.83rem;
    }
    .mail-feedback p {
      margin: 0.3rem 0 0;
    }
    .mail-feedback-warn {
      background: var(--warning-soft);
      border-color: var(--warning-border);
      color: var(--warning);
    }
    .members-list {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }
    .member-card {
      border: none;
      border-radius: var(--radius-lg);
      padding: 0.95rem 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
      background: var(--bg-card);
    }
    .member-paused {
      background: var(--bg-app);
      opacity: 0.78;
    }
    .member-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .member-identity {
      display: flex;
      align-items: center;
      gap: 0.7rem;
    }
    .member-avatar {
      width: 36px;
      height: 36px;
      border-radius: var(--radius-pill);
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-weight: 700;
      font-size: 0.8rem;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .member-meta {
      display: flex;
      flex-direction: column;
    }
    .member-name-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .member-name {
      font-weight: 600;
      font-size: 0.9rem;
    }
    .member-email {
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .member-actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .btn-xs {
      padding: 0.34rem 0.65rem;
      font-size: 0.78rem;
    }
    .owner-perms-note {
      font-size: 0.8rem;
      color: var(--text-muted);
      background: var(--bg-surface);
      padding: 0.5rem 0.75rem;
      border-radius: var(--radius-md);
    }
    .perm-pills-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
    }
    .perm-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.38rem;
      padding: 0.34rem 0.7rem;
      border-radius: var(--radius-pill);
      border: none;
      background: var(--bg-surface);
      font-size: 0.78rem;
      font-weight: 500;
      color: var(--text-secondary);
      cursor: pointer;
      user-select: none;
    }
    .perm-chip.chip-on {
      background: var(--success-soft);
      color: var(--success);
      font-weight: 600;
    }
    .perm-chip input {
      margin: 0;
      accent-color: var(--success);
      cursor: pointer;
    }
    .invites-list {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .invite-card {
      display: flex;
      flex-direction: column;
      gap: 0.68rem;
      padding: 0.9rem 1rem;
      border: none;
      border-radius: var(--radius-lg);
      background: var(--bg-card);
    }
    .invite-inactive {
      background: var(--bg-app);
      opacity: 0.78;
    }
    .invite-row-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .invite-actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .invite-title-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-bottom: 0.18rem;
    }
    .invite-label {
      font-weight: 600;
      font-size: 0.88rem;
    }
    .invite-sub {
      font-size: 0.77rem;
      color: var(--text-muted);
    }
    .empty-msg {
      padding: 1.1rem 0;
      text-align: center;
      color: var(--text-muted);
      font-size: 0.86rem;
    }

    @media (max-width: 1024px) {
      .team-grid {
        grid-template-columns: 1fr;
      }
    }

    @media (max-width: 980px) {
      .team-page {
        background: var(--bg-surface);
        padding: 0.75rem 0.9rem 2.2rem;
        min-height: calc(100vh - 54px);
        gap: 1rem;
      }
      .head-left h1 {
        font-size: 1.15rem;
      }
      .invite-panel,
      .members-panel,
      .invites-history {
        border: none;
        box-shadow: none;
        background: transparent;
        padding: 0;
      }
      .invite-panel .input {
        border: 1.5px solid transparent;
        background: var(--bg-card);
        border-radius: var(--radius-md);
        padding: 0.6rem 0.78rem;
      }
      .invite-panel .input:focus {
        background: var(--bg-surface);
        border-color: var(--brand);
        box-shadow: none;
      }
      .checks-box,
      .member-card,
      .invite-card {
        border: none;
        border-radius: var(--radius-lg);
        background: var(--bg-card);
        padding: 0.85rem;
      }
      .owner-perms-note {
        background: var(--bg-surface);
        border-radius: var(--radius-md);
      }
      .perm-chip {
        border: none;
        border-radius: var(--radius-pill);
        background: var(--bg-surface);
        padding: 0.34rem 0.68rem;
      }
      .perm-chip.chip-on {
        background: var(--success-soft);
      }
    }
  `],
})
export class TeamComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly teamService = inject(TeamService);
  private readonly toast = inject(ToastService);

  readonly members = signal<TeamMember[]>([]);
  readonly invitations = signal<Invitation[]>([]);
  readonly roleTemplates = signal<TenantRoleTemplate[]>([]);
  readonly loadingMembers = signal(true);
  readonly loadingInvites = signal(true);
  readonly creatingInvite = signal(false);
  readonly savingMemberId = signal<string | null>(null);
  readonly savingInviteId = signal<string | null>(null);
  readonly deliveryFeedback = signal<{ sent: boolean; title: string; note?: string | null } | null>(
    null
  );

  // Scopes iniciales por defecto para nuevas invitaciones: ver catálogo y apartar/publicar
  readonly createScopes = signal<PermissionScope[]>(['catalog:view', 'catalog:take']);

  label = '';
  invitedEmail = '';

  ngOnInit(): void {
    const initial = this.createScopes().filter((s) => this.canGrantScope(s));
    this.createScopes.set(initial);
    this.loadAll();
  }

  isValidEmail(value: string): boolean {
    const clean = (value || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  }

  loadAll(): void {
    this.teamService.getRbacMeta().subscribe({
      next: (meta) => {
        this.roleTemplates.set(meta.roles || []);
      },
      error: () => {
        // Mantiene controles individuales operativos incluso si falla metadata de plantillas
      },
    });

    this.loadingMembers.set(true);
    this.teamService.listMembers(100, 0).subscribe({
      next: (res) => {
        this.members.set(res.items);
        this.loadingMembers.set(false);
      },
      error: () => {
        this.loadingMembers.set(false);
        this.toast.error('No se pudo cargar la lista de invitados.');
      },
    });

    this.loadingInvites.set(true);
    this.teamService.listInvitations(50, 0).subscribe({
      next: (res) => {
        this.invitations.set(res.items);
        this.loadingInvites.set(false);
      },
      error: () => {
        this.loadingInvites.set(false);
      },
    });
  }

  visibleScopeOptions(): ScopeOption[] {
    return SCOPE_OPTIONS.filter((opt) => !opt.ownerOnly || this.auth.isOwner());
  }

  scopeOptionsForMember(member: TeamMember): ScopeOption[] {
    const current = this.memberScopes(member);
    return SCOPE_OPTIONS.filter(
      (opt) => !opt.ownerOnly || this.auth.isOwner() || current.includes(opt.code)
    );
  }

  scopeOptionsForInvite(inv: Invitation): ScopeOption[] {
    const current = this.inviteScopes(inv);
    return SCOPE_OPTIONS.filter(
      (opt) => !opt.ownerOnly || this.auth.isOwner() || current.includes(opt.code)
    );
  }

  memberScopes(member: TeamMember): PermissionScope[] {
    if (Array.isArray(member.scopes)) {
      return member.scopes;
    }
    return this.legacyFlagsToScopes(member);
  }

  inviteScopes(inv: Invitation): PermissionScope[] {
    if (Array.isArray(inv.scopes)) {
      return inv.scopes;
    }
    return this.legacyFlagsToScopes(inv);
  }

  private legacyFlagsToScopes(obj: {
    can_view: boolean;
    can_take: boolean;
    can_delete: boolean;
    can_create: boolean;
    can_edit: boolean;
    can_manage_team: boolean;
  }): PermissionScope[] {
    const list: PermissionScope[] = [];
    if (obj.can_view) list.push('catalog:view');
    if (obj.can_take) list.push('catalog:take');
    if (obj.can_create) list.push('catalog:create');
    if (obj.can_edit) list.push('catalog:edit');
    if (obj.can_delete) list.push('catalog:delete');
    if (obj.can_manage_team) list.push('team:manage');
    return list;
  }

  hasInSet(scopes: PermissionScope[], code: PermissionScope): boolean {
    return scopes.includes(code);
  }

  matchesRole(currentScopes: PermissionScope[], role: TenantRoleTemplate): boolean {
    if (currentScopes.length !== role.scopes.length) return false;
    const set = new Set(currentScopes);
    return role.scopes.every((s) => set.has(s));
  }

  canGrantScope(scope: PermissionScope): boolean {
    if (this.auth.isOwner()) return true;
    if (scope === 'team:manage') return false;
    return this.auth.hasScope(scope);
  }

  canModifyMember(member: TeamMember): boolean {
    if (member.is_owner) return false;
    if (member.user.id === this.auth.user()?.id) return false;
    if (!this.auth.isOwner() && this.memberScopes(member).includes('team:manage')) return false;
    return true;
  }

  canModifyInvite(inv: Invitation): boolean {
    if (inv.status !== 'active') return false;
    if (!this.auth.isOwner() && this.inviteScopes(inv).includes('team:manage')) return false;
    return true;
  }

  private computeNextScopes(
    current: PermissionScope[],
    toggled: PermissionScope,
    checked: boolean
  ): PermissionScope[] {
    const next = new Set<PermissionScope>(current);
    if (checked) {
      next.add(toggled);
      const requiredView = MODULE_VIEW_DEP[toggled];
      if (requiredView) {
        next.add(requiredView);
      }
    } else {
      next.delete(toggled);
      const dependents = VIEW_TO_DEPENDENTS[toggled];
      if (dependents) {
        for (const dep of dependents) {
          next.delete(dep);
        }
      }
    }
    return SCOPE_OPTIONS.map((o) => o.code).filter((code) => next.has(code));
  }

  applyRoleToCreate(role: TenantRoleTemplate): void {
    const grantable = role.scopes.filter((s) => this.canGrantScope(s));
    this.createScopes.set(grantable);
  }

  onToggleCreateScope(scope: PermissionScope, event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = this.computeNextScopes(this.createScopes(), scope, input.checked);
    this.createScopes.set(next);
  }

  applyRoleToMember(member: TeamMember, role: TenantRoleTemplate): void {
    const targetScopes = role.scopes.filter(
      (s) => this.canGrantScope(s) || this.memberScopes(member).includes(s)
    );
    this.saveMemberScopes(member, targetScopes, `Rol "${role.name}" aplicado a ${member.user.full_name}.`);
  }

  onToggleMemberScope(member: TeamMember, scope: PermissionScope, event: Event): void {
    const input = event.target as HTMLInputElement;
    const checked = input.checked;
    const nextScopes = this.computeNextScopes(this.memberScopes(member), scope, checked);
    this.saveMemberScopes(
      member,
      nextScopes,
      `Permisos de ${member.user.full_name} actualizados.`,
      () => {
        input.checked = !checked;
      }
    );
  }

  private saveMemberScopes(
    member: TeamMember,
    scopes: PermissionScope[],
    successMsg: string,
    onRevert?: () => void
  ): void {
    const payload: UpdateMemberPermissionsRequest = { scopes };
    this.savingMemberId.set(member.id);
    this.teamService.updateMemberPermissions(member.id, payload).subscribe({
      next: (updated) => {
        this.savingMemberId.set(null);
        this.members.update((list) => list.map((m) => (m.id === updated.id ? updated : m)));
        this.toast.success(successMsg);
      },
      error: (err: HttpErrorResponse) => {
        this.savingMemberId.set(null);
        onRevert?.();
        this.toast.error(err.error?.detail || 'No se pudieron actualizar los permisos.');
      },
    });
  }

  applyRoleToInvite(inv: Invitation, role: TenantRoleTemplate): void {
    const targetScopes = role.scopes.filter(
      (s) => this.canGrantScope(s) || this.inviteScopes(inv).includes(s)
    );
    this.saveInviteScopes(inv, targetScopes, `Rol "${role.name}" aplicado a la invitación.`);
  }

  onToggleInviteScope(inv: Invitation, scope: PermissionScope, event: Event): void {
    const input = event.target as HTMLInputElement;
    const checked = input.checked;
    const nextScopes = this.computeNextScopes(this.inviteScopes(inv), scope, checked);
    this.saveInviteScopes(inv, nextScopes, 'Permisos de la invitación actualizados.', () => {
      input.checked = !checked;
    });
  }

  private saveInviteScopes(
    inv: Invitation,
    scopes: PermissionScope[],
    successMsg: string,
    onRevert?: () => void
  ): void {
    const payload: UpdateInvitationPermissionsRequest = { scopes };
    this.savingInviteId.set(inv.id);
    this.teamService.updateInvitationPermissions(inv.id, payload).subscribe({
      next: (updated) => {
        this.savingInviteId.set(null);
        this.invitations.update((list) =>
          list.map((item) => (item.id === updated.id ? updated : item))
        );
        this.toast.success(successMsg);
      },
      error: (err: HttpErrorResponse) => {
        this.savingInviteId.set(null);
        onRevert?.();
        this.toast.error(err.error?.detail || 'No se pudieron actualizar los permisos.');
      },
    });
  }

  onCreateInvitation(event: Event): void {
    event.preventDefault();
    if (this.creatingInvite()) return;

    const cleanEmail = this.invitedEmail.trim().toLowerCase();
    if (!this.isValidEmail(cleanEmail)) {
      this.toast.error('Introduce un correo electrónico válido para el invitado.');
      return;
    }

    const scopes = this.createScopes().filter((s) => this.canGrantScope(s));
    const payload: CreateInvitationRequest = {
      label: this.label.trim() || null,
      invited_email: cleanEmail,
      scopes,
    };

    this.creatingInvite.set(true);
    this.deliveryFeedback.set(null);

    this.teamService.createInvitation(payload).subscribe({
      next: (created) => {
        this.creatingInvite.set(false);
        this.label = '';
        this.invitedEmail = '';

        this.invitations.update((list) => {
          const rest = list.filter((item) => item.id !== created.invitation.id);
          return [created.invitation, ...rest];
        });

        if (created.invitation.status === 'used') {
          this.loadAll();
          this.deliveryFeedback.set({
            sent: created.email_sent,
            title: created.email_sent
              ? `✅ ${cleanEmail} agregado como invitado y notificado por correo`
              : `✅ ${cleanEmail} ya tenía cuenta y fue agregado como invitado`,
            note: created.email_delivery_note,
          });
          this.toast.success('Invitado agregado directamente al espacio.');
          return;
        }

        if (created.email_sent) {
          this.deliveryFeedback.set({
            sent: true,
            title: `✉️ Correo de invitación enviado a ${cleanEmail}`,
            note: 'El invitado solo tiene que pulsar el botón en su correo para asignar su contraseña.',
          });
          this.toast.success(`Correo de invitación enviado a ${cleanEmail}.`);
        } else {
          this.deliveryFeedback.set({
            sent: false,
            title: `Invitación preparada para ${cleanEmail}`,
            note: created.email_delivery_note,
          });
          this.toast.info(`Invitación registrada para ${cleanEmail}.`);
        }
      },
      error: (err: HttpErrorResponse) => {
        this.creatingInvite.set(false);
        this.toast.error(err.error?.detail || 'No se pudo enviar la invitación.');
      },
    });
  }

  resendInvite(inv: Invitation): void {
    this.savingInviteId.set(inv.id);
    this.teamService.resendInvitationEmail(inv.id).subscribe({
      next: (res) => {
        this.savingInviteId.set(null);
        this.invitations.update((list) =>
          list.map((item) => (item.id === res.invitation.id ? res.invitation : item))
        );
        if (res.email_sent) {
          this.toast.success(`Correo reenviado a ${res.invitation.invited_email}.`);
        } else {
          this.deliveryFeedback.set({
            sent: false,
            title: `Invitación renovada para ${res.invitation.invited_email}`,
            note: res.email_delivery_note,
          });
          this.toast.info(res.email_delivery_note || 'Invitación actualizada.');
        }
      },
      error: (err: HttpErrorResponse) => {
        this.savingInviteId.set(null);
        this.toast.error(err.error?.detail || 'No se pudo reenviar el correo.');
      },
    });
  }

  toggleMemberActive(member: TeamMember): void {
    this.savingMemberId.set(member.id);
    this.teamService
      .updateMemberPermissions(member.id, { is_active: !member.is_active })
      .subscribe({
        next: (updated) => {
          this.savingMemberId.set(null);
          this.members.update((list) => list.map((m) => (m.id === updated.id ? updated : m)));
          this.toast.info(
            updated.is_active
              ? `Acceso reactivado para ${updated.user.full_name}.`
              : `Acceso pausado para ${updated.user.full_name}.`
          );
        },
        error: (err: HttpErrorResponse) => {
          this.savingMemberId.set(null);
          this.toast.error(err.error?.detail || 'No se pudo cambiar el estado del invitado.');
        },
      });
  }

  removeMember(member: TeamMember): void {
    if (!confirm(`¿Quitar el acceso de invitado a ${member.user.full_name} en este espacio?`)) {
      return;
    }
    this.savingMemberId.set(member.id);
    this.teamService.removeMember(member.id).subscribe({
      next: () => {
        this.savingMemberId.set(null);
        this.members.update((list) => list.filter((m) => m.id !== member.id));
        this.toast.success(`${member.user.full_name} ya no tiene acceso a este espacio.`);
      },
      error: (err: HttpErrorResponse) => {
        this.savingMemberId.set(null);
        this.toast.error(err.error?.detail || 'No se pudo quitar al invitado.');
      },
    });
  }

  revokeInvite(inv: Invitation): void {
    this.savingInviteId.set(inv.id);
    this.teamService.revokeInvitation(inv.id).subscribe({
      next: () => {
        this.savingInviteId.set(null);
        this.invitations.update((list) =>
          list.map((item) => (item.id === inv.id ? { ...item, status: 'revoked' } : item))
        );
        this.toast.info('Invitación cancelada.');
      },
      error: (err: HttpErrorResponse) => {
        this.savingInviteId.set(null);
        this.toast.error(err.error?.detail || 'No se pudo cancelar la invitación.');
      },
    });
  }

  deleteInvite(inv: Invitation): void {
    this.savingInviteId.set(inv.id);
    this.teamService.deleteInvitation(inv.id).subscribe({
      next: () => {
        this.savingInviteId.set(null);
        this.invitations.update((list) => list.filter((item) => item.id !== inv.id));
        this.toast.success('Invitación eliminada del historial.');
      },
      error: (err: HttpErrorResponse) => {
        this.savingInviteId.set(null);
        this.toast.error(err.error?.detail || 'No se pudo borrar la invitación.');
      },
    });
  }

  initials(fullName: string): string {
    return (fullName || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
  }

  statusText(status: InvitationStatus): string {
    switch (status) {
      case 'active':
        return 'Pendiente';
      case 'used':
        return 'Aceptada';
      case 'expired':
        return 'Caducada';
      case 'revoked':
        return 'Cancelada';
    }
  }

  statusBadgeClass(status: InvitationStatus): string {
    switch (status) {
      case 'active':
        return 'badge-success';
      case 'used':
        return 'badge-neutral';
      case 'expired':
        return 'badge-warning';
      case 'revoked':
        return 'badge-danger';
    }
  }
}
