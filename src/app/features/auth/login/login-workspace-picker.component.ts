import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { MembershipSummary } from '../../../core/models/auth.model';

@Component({
  selector: 'app-login-workspace-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="step-head">
      <h1>Selecciona un espacio</h1>
      <p>Elige el espacio de trabajo al que quieres entrar</p>
    </div>

    <div class="workspaces-list">
      @for (ws of workspaces(); track ws.tenant.id) {
        <button
          type="button"
          class="ws-row"
          [disabled]="loading()"
          (click)="selectWorkspace.emit(ws)"
        >
          <div class="ws-avatar">{{ storeInitials(ws.tenant.name) }}</div>
          <div class="ws-meta">
            <span class="ws-name">{{ ws.tenant.name }}</span>
            <span class="ws-role">
              {{ ws.permissions.is_owner ? 'Propietario' : 'Invitado' }}
            </span>
          </div>
          <span class="ws-arrow">→</span>
        </button>
      }
    </div>
  `,
  styles: [`
    .step-head {
      text-align: center;
      margin-bottom: 1.5rem;
    }
    .step-head h1 {
      margin: 0 0 0.45rem;
      font-size: 1.48rem;
      font-weight: 700;
      color: var(--text-primary);
      letter-spacing: -0.02em;
    }
    .step-head p {
      margin: 0;
      color: var(--text-muted);
      font-size: 0.9rem;
      line-height: 1.45;
    }
    .workspaces-list {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .ws-row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 0.78rem 0.9rem;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      cursor: pointer;
      text-align: left;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .ws-row:hover:not(:disabled) {
      background: var(--bg-card);
      border-color: var(--brand);
    }
    .ws-avatar {
      width: 38px;
      height: 38px;
      border-radius: var(--radius-md);
      background: var(--brand-soft);
      color: var(--brand-on-soft);
      font-weight: 700;
      font-size: 0.88rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ws-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .ws-name {
      font-weight: 600;
      color: var(--text-primary);
      font-size: 0.94rem;
    }
    .ws-role {
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .ws-arrow {
      color: var(--text-muted);
      font-weight: 600;
    }
  `],
})
export class LoginWorkspacePickerComponent {
  readonly workspaces = input<MembershipSummary[]>([]);
  readonly loading = input(false);
  readonly selectWorkspace = output<MembershipSummary>();

  storeInitials(name: string): string {
    return (name || 'SF')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  }
}
