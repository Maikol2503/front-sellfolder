import { Component, inject } from '@angular/core';

import { AuthService } from '../../core/services/auth.service';
import { LayoutStateService } from '../../core/services/layout-state.service';

@Component({
  selector: 'app-topbar',
  standalone: true,
  template: `
    <header class="mobile-topbar">
      <button
        type="button"
        class="menu-toggle"
        (click)="layout.toggleMobileSidebar()"
        aria-label="Abrir menú"
      >
        ☰
      </button>
      <span class="mobile-brand">{{ auth.activeTenant()?.name || 'SellFolder' }}</span>
    </header>
  `,
  styles: [`
    .mobile-topbar {
      display: none;
    }

    @media (max-width: 960px) {
      .mobile-topbar {
        position: sticky;
        top: 0;
        z-index: 30;
        height: 52px;
        background: rgba(255, 255, 255, 0.94);
        backdrop-filter: blur(10px);
        border-bottom: 1px solid var(--border-color);
        padding: 0 1rem;
        display: flex;
        align-items: center;
        gap: 0.7rem;
      }
      .menu-toggle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: var(--bg-surface);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        width: 34px;
        height: 34px;
        font-size: 1.05rem;
        cursor: pointer;
      }
      .mobile-brand {
        font-weight: 700;
        font-size: 0.94rem;
        color: var(--text-primary);
      }
    }
  `],
})
export class TopbarComponent {
  readonly layout = inject(LayoutStateService);
  readonly auth = inject(AuthService);
}
