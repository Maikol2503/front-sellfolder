import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  CreateInvitationRequest,
  Invitation,
  InvitationStatus,
  TeamMember,
  UpdateInvitationPermissionsRequest,
  UpdateMemberPermissionsRequest,
} from '../../core/models/team.model';
import { AuthService } from '../../core/services/auth.service';
import { TeamService } from '../../core/services/team.service';
import { ToastService } from '../../core/services/toast.service';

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
              <div class="checks-title">Permisos del invitado</div>

              <label class="check-item">
                <input
                  type="checkbox"
                  name="canView"
                  [(ngModel)]="canView"
                  (change)="onCreateCheckChanged('can_view')"
                />
                <span>Ver productos y copiar títulos/descripciones</span>
              </label>

              <label class="check-item">
                <input
                  type="checkbox"
                  name="canTake"
                  [(ngModel)]="canTake"
                  [disabled]="!canGrant('can_take')"
                  (change)="onCreateCheckChanged('can_take')"
                />
                <span>Apartar carpetas, marcar publicado/vendido y descargar fotos</span>
              </label>

              <label class="check-item">
                <input
                  type="checkbox"
                  name="canDelete"
                  [(ngModel)]="canDelete"
                  [disabled]="!canGrant('can_delete')"
                  (change)="onCreateCheckChanged('can_delete')"
                />
                <span>Eliminar fotos, carpetas o productos (papelera)</span>
              </label>

              <label class="check-item">
                <input
                  type="checkbox"
                  name="canCreate"
                  [(ngModel)]="canCreate"
                  [disabled]="!canGrant('can_create')"
                  (change)="onCreateCheckChanged('can_create')"
                />
                <span>Subir fotos y crear productos o carpetas nuevas</span>
              </label>

              <label class="check-item">
                <input
                  type="checkbox"
                  name="canEdit"
                  [(ngModel)]="canEdit"
                  [disabled]="!canGrant('can_edit')"
                  (change)="onCreateCheckChanged('can_edit')"
                />
                <span>Editar códigos, títulos, descripciones, precios y usar IA</span>
              </label>

              @if (auth.isOwner()) {
                <label class="check-item">
                  <input
                    type="checkbox"
                    name="canManageTeam"
                    [(ngModel)]="canManageTeam"
                    (change)="onCreateCheckChanged('can_manage_team')"
                  />
                  <span>Gestionar invitados y enviar invitaciones</span>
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
                <p>Marca o desmarca qué puede hacer cada invitado en tiempo real.</p>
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
                        Control total permanente del espacio, productos, carpetas, papelera definitiva y configuración.
                      </div>
                    } @else {
                      <div class="perm-pills-grid">
                        <label class="perm-chip" [class.chip-on]="m.can_view">
                          <input
                            type="checkbox"
                            [checked]="m.can_view"
                            [disabled]="!canModifyMember(m) || savingMemberId() === m.id"
                            (change)="onToggleMemberPerm(m, 'can_view', $event)"
                          />
                          <span>Ver / Copiar</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="m.can_take">
                          <input
                            type="checkbox"
                            [checked]="m.can_take"
                            [disabled]="!canModifyMember(m) || (!m.can_take && !canGrant('can_take')) || savingMemberId() === m.id"
                            (change)="onToggleMemberPerm(m, 'can_take', $event)"
                          />
                          <span>Apartar / Bajar</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="m.can_delete">
                          <input
                            type="checkbox"
                            [checked]="m.can_delete"
                            [disabled]="!canModifyMember(m) || (!m.can_delete && !canGrant('can_delete')) || savingMemberId() === m.id"
                            (change)="onToggleMemberPerm(m, 'can_delete', $event)"
                          />
                          <span>Eliminar</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="m.can_create">
                          <input
                            type="checkbox"
                            [checked]="m.can_create"
                            [disabled]="!canModifyMember(m) || (!m.can_create && !canGrant('can_create')) || savingMemberId() === m.id"
                            (change)="onToggleMemberPerm(m, 'can_create', $event)"
                          />
                          <span>Subir / Crear</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="m.can_edit">
                          <input
                            type="checkbox"
                            [checked]="m.can_edit"
                            [disabled]="!canModifyMember(m) || (!m.can_edit && !canGrant('can_edit')) || savingMemberId() === m.id"
                            (change)="onToggleMemberPerm(m, 'can_edit', $event)"
                          />
                          <span>Editar fichas</span>
                        </label>

                        @if (auth.isOwner() || m.can_manage_team) {
                          <label class="perm-chip" [class.chip-on]="m.can_manage_team">
                            <input
                              type="checkbox"
                              [checked]="m.can_manage_team"
                              [disabled]="!auth.isOwner() || !canModifyMember(m) || savingMemberId() === m.id"
                              (change)="onToggleMemberPerm(m, 'can_manage_team', $event)"
                            />
                            <span>Invitados</span>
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
                        } @else if (auth.isOwner() || !inv.can_manage_team) {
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
                      <div class="perm-pills-grid">
                        <label class="perm-chip" [class.chip-on]="inv.can_view">
                          <input
                            type="checkbox"
                            [checked]="inv.can_view"
                            [disabled]="!canModifyInvite(inv) || savingInviteId() === inv.id"
                            (change)="onToggleInvitePerm(inv, 'can_view', $event)"
                          />
                          <span>Ver / Copiar</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="inv.can_take">
                          <input
                            type="checkbox"
                            [checked]="inv.can_take"
                            [disabled]="!canModifyInvite(inv) || (!inv.can_take && !canGrant('can_take')) || savingInviteId() === inv.id"
                            (change)="onToggleInvitePerm(inv, 'can_take', $event)"
                          />
                          <span>Apartar / Bajar</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="inv.can_delete">
                          <input
                            type="checkbox"
                            [checked]="inv.can_delete"
                            [disabled]="!canModifyInvite(inv) || (!inv.can_delete && !canGrant('can_delete')) || savingInviteId() === inv.id"
                            (change)="onToggleInvitePerm(inv, 'can_delete', $event)"
                          />
                          <span>Eliminar</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="inv.can_create">
                          <input
                            type="checkbox"
                            [checked]="inv.can_create"
                            [disabled]="!canModifyInvite(inv) || (!inv.can_create && !canGrant('can_create')) || savingInviteId() === inv.id"
                            (change)="onToggleInvitePerm(inv, 'can_create', $event)"
                          />
                          <span>Subir / Crear</span>
                        </label>

                        <label class="perm-chip" [class.chip-on]="inv.can_edit">
                          <input
                            type="checkbox"
                            [checked]="inv.can_edit"
                            [disabled]="!canModifyInvite(inv) || (!inv.can_edit && !canGrant('can_edit')) || savingInviteId() === inv.id"
                            (change)="onToggleInvitePerm(inv, 'can_edit', $event)"
                          />
                          <span>Editar fichas</span>
                        </label>

                        @if (auth.isOwner() || inv.can_manage_team) {
                          <label class="perm-chip" [class.chip-on]="inv.can_manage_team">
                            <input
                              type="checkbox"
                              [checked]="inv.can_manage_team"
                              [disabled]="!auth.isOwner() || savingInviteId() === inv.id"
                              (change)="onToggleInvitePerm(inv, 'can_manage_team', $event)"
                            />
                            <span>Invitados</span>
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
      border-radius: 999px;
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
      font-size: 0.75rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      margin-bottom: 0.15rem;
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
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: var(--radius-sm);
      color: #166534;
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
      background: #fffbeb;
      border-color: #fde68a;
      color: #92400e;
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
      gap: 0.75rem;
      background: var(--bg-card);
    }
    .member-paused {
      background: #fafafa;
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
      border-radius: 999px;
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
      border-radius: 10px;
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
      accent-color: #16a34a;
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
      gap: 0.7rem;
      padding: 0.9rem 1rem;
      border: none;
      border-radius: var(--radius-lg);
      background: var(--bg-card);
    }
    .invite-inactive {
      background: #fafafa;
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
        background: #ffffff;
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
        background: #ffffff;
        border-radius: 10px;
      }
      .perm-chip {
        border: none;
        border-radius: 999px;
        background: #ffffff;
        padding: 0.34rem 0.68rem;
      }
      .perm-chip.chip-on {
        background: #dcfce7;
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
  readonly loadingMembers = signal(true);
  readonly loadingInvites = signal(true);
  readonly creatingInvite = signal(false);
  readonly savingMemberId = signal<string | null>(null);
  readonly savingInviteId = signal<string | null>(null);
  readonly deliveryFeedback = signal<{ sent: boolean; title: string; note?: string | null } | null>(
    null
  );

  // Permisos iniciales por defecto para invitados: solo ver/copiar y apartar/publicar/vender
  label = '';
  invitedEmail = '';
  canView = true;
  canTake = true;
  canDelete = false;
  canCreate = false;
  canEdit = false;
  canManageTeam = false;

  ngOnInit(): void {
    if (!this.canGrant('can_take')) this.canTake = false;
    if (!this.canGrant('can_delete')) this.canDelete = false;
    this.loadAll();
  }

  isValidEmail(value: string): boolean {
    const clean = (value || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
  }

  loadAll(): void {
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

  canGrant(
    perm: 'can_view' | 'can_take' | 'can_delete' | 'can_create' | 'can_edit' | 'can_manage_team'
  ): boolean {
    if (this.auth.isOwner()) return true;
    if (perm === 'can_manage_team') return false;
    return this.auth.hasPermission(perm);
  }

  canModifyMember(member: TeamMember): boolean {
    if (member.is_owner) return false;
    if (member.user.id === this.auth.user()?.id) return false;
    if (!this.auth.isOwner() && member.can_manage_team) return false;
    return true;
  }

  canModifyInvite(inv: Invitation): boolean {
    if (inv.status !== 'active') return false;
    if (!this.auth.isOwner() && inv.can_manage_team) return false;
    return true;
  }

  onToggleInvitePerm(
    inv: Invitation,
    field: 'can_view' | 'can_take' | 'can_delete' | 'can_create' | 'can_edit' | 'can_manage_team',
    event: Event
  ): void {
    const input = event.target as HTMLInputElement;
    const checked = input.checked;

    const payload: UpdateInvitationPermissionsRequest = { [field]: checked };
    if (field === 'can_view' && !checked) {
      payload.can_take = false;
      payload.can_delete = false;
      payload.can_create = false;
      payload.can_edit = false;
      payload.can_manage_team = false;
    } else if (field !== 'can_view' && checked && !inv.can_view) {
      payload.can_view = true;
    }

    this.savingInviteId.set(inv.id);
    this.teamService.updateInvitationPermissions(inv.id, payload).subscribe({
      next: (updated) => {
        this.savingInviteId.set(null);
        this.invitations.update((list) =>
          list.map((item) => (item.id === updated.id ? updated : item))
        );
        this.toast.success('Permisos de la invitación actualizados.');
      },
      error: (err: HttpErrorResponse) => {
        this.savingInviteId.set(null);
        input.checked = !checked;
        this.toast.error(err.error?.detail || 'No se pudieron actualizar los permisos.');
      },
    });
  }

  onCreateCheckChanged(changed: string): void {
    if (changed === 'can_view' && !this.canView) {
      this.canTake = false;
      this.canDelete = false;
      this.canCreate = false;
      this.canEdit = false;
      this.canManageTeam = false;
      return;
    }
    if (
      changed !== 'can_view' &&
      (this.canTake || this.canDelete || this.canCreate || this.canEdit || this.canManageTeam)
    ) {
      this.canView = true;
    }
  }

  onCreateInvitation(event: Event): void {
    event.preventDefault();
    if (this.creatingInvite()) return;

    const cleanEmail = this.invitedEmail.trim().toLowerCase();
    if (!this.isValidEmail(cleanEmail)) {
      this.toast.error('Introduce un correo electrónico válido para el invitado.');
      return;
    }

    const payload: CreateInvitationRequest = {
      label: this.label.trim() || null,
      invited_email: cleanEmail,
      can_view: this.canView,
      can_take: this.canTake,
      can_delete: this.canDelete,
      can_create: this.canCreate,
      can_edit: this.canEdit,
      can_manage_team: this.auth.isOwner() ? this.canManageTeam : false,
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

  onToggleMemberPerm(
    member: TeamMember,
    field: 'can_view' | 'can_take' | 'can_delete' | 'can_create' | 'can_edit' | 'can_manage_team',
    event: Event
  ): void {
    const input = event.target as HTMLInputElement;
    const checked = input.checked;

    const payload: UpdateMemberPermissionsRequest = { [field]: checked };
    if (field === 'can_view' && !checked) {
      payload.can_take = false;
      payload.can_delete = false;
      payload.can_create = false;
      payload.can_edit = false;
      payload.can_manage_team = false;
    } else if (field !== 'can_view' && checked && !member.can_view) {
      payload.can_view = true;
    }

    this.savingMemberId.set(member.id);
    this.teamService.updateMemberPermissions(member.id, payload).subscribe({
      next: (updated) => {
        this.savingMemberId.set(null);
        this.members.update((list) => list.map((m) => (m.id === updated.id ? updated : m)));
        this.toast.success(`Permisos de ${updated.user.full_name} actualizados.`);
      },
      error: (err: HttpErrorResponse) => {
        this.savingMemberId.set(null);
        input.checked = !checked;
        this.toast.error(err.error?.detail || 'No se pudieron actualizar los permisos.');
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

  statusText(st: InvitationStatus): string {
    switch (st) {
      case 'active':
        return 'Pendiente';
      case 'used':
        return 'Aceptada';
      case 'revoked':
        return 'Cancelada';
      case 'expired':
        return 'Caducada';
    }
  }

  statusBadgeClass(st: InvitationStatus): string {
    switch (st) {
      case 'active':
        return 'badge badge-success';
      case 'used':
        return 'badge badge-neutral';
      case 'revoked':
        return 'badge badge-danger';
      case 'expired':
        return 'badge badge-warning';
    }
  }
}
