import { Component, inject } from '@angular/core';

import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  template: `
    <div class="toast-stack" aria-live="polite">
      @for (toast of toastService.toasts(); track toast.id) {
        <div class="toast-item" [class]="'toast-item toast-' + toast.type">
          <span class="toast-text">{{ toast.text }}</span>
          <button
            type="button"
            class="toast-close"
            (click)="toastService.dismiss(toast.id)"
            aria-label="Cerrar aviso"
          >
            ✕
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .toast-stack {
      position: fixed;
      right: 1.25rem;
      bottom: 1.25rem;
      z-index: 9999;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      max-width: 380px;
    }
    .toast-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.78rem 1rem;
      border-radius: var(--radius-md);
      background: var(--text-primary);
      color: #ffffff;
      box-shadow: var(--shadow-md);
      font-size: 0.88rem;
      font-weight: 500;
    }
    .toast-success {
      background: var(--brand);
    }
    .toast-error {
      background: var(--danger);
    }
    .toast-close {
      background: transparent;
      border: none;
      color: rgba(255, 255, 255, 0.8);
      cursor: pointer;
      padding: 0 0.2rem;
      font-size: 0.9rem;
    }
  `],
})
export class ToastContainerComponent {
  readonly toastService = inject(ToastService);
}
