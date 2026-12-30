import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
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
    shortLabel: 'Ver envíos',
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
  templateUrl: './team.component.html',
  styleUrl: './team.component.css',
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

  // Organización responsive: pestañas en móvil + desplegables en PC y por tarjeta
  readonly mobileTab = signal<'members' | 'invite' | 'invites'>('members');
  readonly membersSectionOpen = signal(true);
  readonly invitesSectionOpen = signal(false);
  readonly expandedMemberIds = signal<string[]>([]);
  readonly expandedInviteIds = signal<string[]>([]);
  readonly memberSearch = signal('');
  readonly inviteFilter = signal<'all' | 'active' | 'history'>('all');

  readonly pendingInvitesCount = computed(
    () => this.invitations().filter((inv) => inv.status === 'active').length
  );

  readonly filteredMembers = computed(() => {
    const q = this.memberSearch().trim().toLowerCase();
    if (!q) return this.members();
    return this.members().filter(
      (m) =>
        m.user.full_name.toLowerCase().includes(q) ||
        m.user.email.toLowerCase().includes(q)
    );
  });

  readonly filteredInvitations = computed(() => {
    const filter = this.inviteFilter();
    const list = this.invitations();
    if (filter === 'active') return list.filter((i) => i.status === 'active');
    if (filter === 'history') return list.filter((i) => i.status !== 'active');
    return list;
  });

  // Scopes iniciales por defecto para nuevas invitaciones: ver catálogo y apartar/publicar
  readonly createScopes = signal<PermissionScope[]>(['catalog:view', 'catalog:take']);

  label = '';
  invitedEmail = '';

  ngOnInit(): void {
    const initial = this.createScopes().filter((s) => this.canGrantScope(s));
    this.createScopes.set(initial);
    this.loadAll();
  }

  onMemberSearchInput(event: Event): void {
    this.memberSearch.set((event.target as HTMLInputElement).value);
  }

  isMemberExpanded(memberId: string): boolean {
    return this.expandedMemberIds().includes(memberId);
  }

  toggleMemberExpanded(memberId: string): void {
    this.expandedMemberIds.update((list) =>
      list.includes(memberId) ? list.filter((id) => id !== memberId) : [...list, memberId]
    );
  }

  isInviteExpanded(inviteId: string): boolean {
    return this.expandedInviteIds().includes(inviteId);
  }

  toggleInviteExpanded(inviteId: string): void {
    this.expandedInviteIds.update((list) =>
      list.includes(inviteId) ? list.filter((id) => id !== inviteId) : [...list, inviteId]
    );
  }

  memberSummaryLabel(member: TeamMember): string {
    if (member.is_owner) return 'Control total';
    return this.summarizeScopes(this.memberScopes(member));
  }

  inviteSummaryLabel(inv: Invitation): string {
    return this.summarizeScopes(this.inviteScopes(inv));
  }

  private summarizeScopes(scopes: PermissionScope[]): string {
    const matched = this.roleTemplates().filter((r) => this.matchesRole(scopes, r));
    if (matched.length > 0) {
      return matched.map((r) => r.name).join(' + ');
    }
    return `${scopes.length} ${scopes.length === 1 ? 'permiso' : 'permisos'}`;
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
    if (!role.scopes.length) return false;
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

  private computeToggledRoleScopes(
    current: PermissionScope[],
    role: TenantRoleTemplate,
    preserveExisting: boolean
  ): { scopes: PermissionScope[]; added: boolean } {
    const isActive = this.matchesRole(current, role);
    const next = new Set<PermissionScope>(current);

    if (!isActive) {
      for (const s of role.scopes) {
        if (this.canGrantScope(s) || (preserveExisting && current.includes(s))) {
          next.add(s);
        }
      }
    } else {
      const keptByOtherActiveRoles = new Set<PermissionScope>();
      for (const other of this.roleTemplates()) {
        if (other.id !== role.id && this.matchesRole(current, other)) {
          for (const s of other.scopes) {
            keptByOtherActiveRoles.add(s);
          }
        }
      }
      for (const s of role.scopes) {
        if (!keptByOtherActiveRoles.has(s)) {
          next.delete(s);
        }
      }
    }

    return {
      scopes: SCOPE_OPTIONS.map((o) => o.code).filter((code) => next.has(code)),
      added: !isActive,
    };
  }

  applyRoleToCreate(role: TenantRoleTemplate): void {
    const { scopes } = this.computeToggledRoleScopes(this.createScopes(), role, false);
    this.createScopes.set(scopes);
  }

  onToggleCreateScope(scope: PermissionScope, event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = this.computeNextScopes(this.createScopes(), scope, input.checked);
    this.createScopes.set(next);
  }

  applyRoleToMember(member: TeamMember, role: TenantRoleTemplate): void {
    const { scopes, added } = this.computeToggledRoleScopes(this.memberScopes(member), role, true);
    this.saveMemberScopes(
      member,
      scopes,
      added
        ? `Rol "${role.name}" añadido a ${member.user.full_name}.`
        : `Rol "${role.name}" quitado de ${member.user.full_name}.`
    );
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
    const { scopes, added } = this.computeToggledRoleScopes(this.inviteScopes(inv), role, true);
    this.saveInviteScopes(
      inv,
      scopes,
      added
        ? `Rol "${role.name}" añadido a la invitación.`
        : `Rol "${role.name}" quitado de la invitación.`
    );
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
          this.membersSectionOpen.set(true);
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

        this.invitesSectionOpen.set(true);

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
        this.expandedMemberIds.update((list) => list.filter((id) => id !== member.id));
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
        this.expandedInviteIds.update((list) => list.filter((id) => id !== inv.id));
        this.toast.success('Invitación quitada del historial (el usuario mantiene su acceso).');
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
