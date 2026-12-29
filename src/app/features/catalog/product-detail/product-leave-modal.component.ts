import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-product-leave-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="leave-backdrop" (click)="stay.emit()">
      <div class="leave-modal card" (click)="$event.stopPropagation()">
        <h3>¿Salir sin guardar?</h3>
        <p>
          Tienes fotos o detalles sin guardar en este producto. Si sales ahora, se perderán los
          cambios pendientes.
        </p>
        <div class="leave-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            [disabled]="saving()"
            (click)="stay.emit()"
          >
            Seguir aquí
          </button>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            [disabled]="saving()"
            (click)="discardAndLeave.emit()"
          >
            Salir sin guardar
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            [disabled]="saving()"
            (click)="saveAndLeave.emit()"
          >
            {{ saving() ? 'Guardando...' : '💾 Guardar y salir' }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .leave-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.42);
      backdrop-filter: blur(2px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1200;
    }
    .leave-modal {
      width: 100%;
      max-width: 440px;
      background: var(--bg-surface);
      border-radius: var(--radius-lg);
      padding: 1.35rem 1.45rem;
      box-shadow: var(--shadow-md);
    }
    .leave-modal h3 {
      margin: 0 0 0.45rem;
      font-size: 1.08rem;
      color: var(--text-primary);
    }
    .leave-modal p {
      margin: 0 0 1.15rem;
      font-size: 0.88rem;
      color: var(--text-secondary);
      line-height: 1.45;
    }
    .leave-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .btn-sm {
      padding: 0.42rem 0.85rem;
      font-size: 0.82rem;
    }
  `],
})
export class ProductLeaveModalComponent {
  readonly saving = input(false);
  readonly stay = output<void>();
  readonly discardAndLeave = output<void>();
  readonly saveAndLeave = output<void>();
}
