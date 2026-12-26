import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '../../../core/services/auth.service';
import { TeamService } from '../../../core/services/team.service';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card card">
        <div class="auth-header">
          <div class="auth-logo">SF</div>
          @if (mode() === 'owner') {
            <h1>Crear cuenta y espacio</h1>
            <p>Tendrás tu propio espacio aislado como Propietario</p>
          } @else {
            <h1>Activar acceso de invitado</h1>
            <p>Usa el correo donde recibiste la invitación al espacio</p>
          }
        </div>

        <div class="mode-tabs">
          <button
            type="button"
            class="mode-tab"
            [class.mode-active]="mode() === 'owner'"
            (click)="setMode('owner')"
          >
            🗂️ Crear mi espacio
          </button>
          <button
            type="button"
            class="mode-tab"
            [class.mode-active]="mode() === 'employee'"
            (click)="setMode('employee')"
          >
            👤 Soy invitado
          </button>
        </div>

        @if (errorMsg()) {
          <div class="auth-alert">{{ errorMsg() }}</div>
        }

        @if (mode() === 'owner') {
          <form [formGroup]="form" (ngSubmit)="onSubmitOwner()" class="auth-form">
            <div class="form-field">
              <label for="full_name">Tu nombre</label>
              <input
                id="full_name"
                type="text"
                class="input"
                formControlName="full_name"
                placeholder="Ej. Maikol"
              />
            </div>

            <div class="form-field">
              <label for="store_name">Nombre de tu espacio</label>
              <input
                id="store_name"
                type="text"
                class="input"
                formControlName="store_name"
                placeholder="Ej. Espacio Fotos y Envíos"
              />
            </div>

            <div class="form-field">
              <label for="email">Correo electrónico</label>
              <input
                id="email"
                type="email"
                class="input"
                formControlName="email"
                placeholder="tucorreo@ejemplo.com"
                autocomplete="email"
              />
            </div>

            <div class="form-field">
              <label for="password">Contraseña</label>
              <input
                id="password"
                type="password"
                class="input"
                formControlName="password"
                placeholder="Mínimo 8 caracteres con letras y números"
                autocomplete="new-password"
              />
              <span class="hint">
                Si ya eres invitado en otro espacio con este correo, escribe tu contraseña actual.
              </span>
            </div>

            <button
              type="submit"
              class="btn btn-primary auth-submit"
              [disabled]="form.invalid || loading()"
            >
              {{ loading() ? 'Creando espacio...' : 'Crear mi espacio' }}
            </button>
          </form>
        } @else {
          <form [formGroup]="employeeForm" (ngSubmit)="onSubmitEmployee()" class="auth-form">
            <div class="form-field">
              <label for="emp_email">Tu correo autorizado</label>
              <input
                id="emp_email"
                type="email"
                class="input"
                formControlName="email"
                placeholder="El correo al que te enviaron la invitación"
                autocomplete="email"
              />
            </div>

            <div class="form-field">
              <label for="emp_name">Tu nombre (opcional)</label>
              <input
                id="emp_name"
                type="text"
                class="input"
                formControlName="full_name"
                placeholder="Si lo dejas vacío usamos el nombre asignado"
              />
            </div>

            <div class="form-field">
              <label for="emp_password">Crea tu contraseña</label>
              <input
                id="emp_password"
                type="password"
                class="input"
                formControlName="password"
                placeholder="Mínimo 8 caracteres con letras y números"
                autocomplete="new-password"
              />
              <span class="hint">Al menos 8 caracteres, incluyendo 1 letra y 1 número.</span>
            </div>

            <button
              type="submit"
              class="btn btn-primary auth-submit"
              [disabled]="employeeForm.invalid || loading()"
            >
              {{ loading() ? 'Activando acceso...' : 'Activar mi contraseña y entrar' }}
            </button>
          </form>
        }

        <p class="auth-footer">
          ¿Ya tienes contraseña?
          <a routerLink="/login" class="auth-link">Iniciar sesión</a>
        </p>
      </div>
    </div>
  `,
  styles: [`
    .auth-page {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      background: linear-gradient(135deg, #0f172a 0%, #134e4a 100%);
    }
    .auth-card {
      width: 100%;
      max-width: 460px;
      padding: 2.2rem 2rem;
    }
    .auth-header {
      text-align: center;
      margin-bottom: 1.2rem;
    }
    .auth-logo {
      width: 48px;
      height: 48px;
      border-radius: 12px;
      background: var(--brand);
      color: #ffffff;
      font-weight: 800;
      font-size: 1.15rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 0.75rem;
    }
    .auth-header h1 {
      margin: 0;
      font-size: 1.38rem;
    }
    .auth-header p {
      margin: 0.35rem 0 0;
      color: var(--text-secondary);
      font-size: 0.89rem;
    }
    .mode-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.3rem;
      background: #f1f5f9;
      padding: 0.28rem;
      border-radius: 10px;
      margin-bottom: 1.15rem;
    }
    .mode-tab {
      padding: 0.5rem 0.4rem;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }
    .mode-active {
      background: #ffffff;
      color: var(--text-primary);
      box-shadow: var(--shadow-xs);
    }
    .auth-alert {
      padding: 0.75rem 0.9rem;
      border-radius: var(--radius-sm);
      background: var(--danger-soft);
      color: var(--danger);
      font-size: 0.88rem;
      font-weight: 500;
      margin-bottom: 1.1rem;
    }
    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
    }
    .hint {
      font-size: 0.75rem;
      color: var(--text-muted);
      line-height: 1.35;
    }
    .auth-submit {
      width: 100%;
      padding: 0.75rem;
      margin-top: 0.35rem;
    }
    .auth-footer {
      text-align: center;
      margin: 1.35rem 0 0;
      font-size: 0.88rem;
      color: var(--text-secondary);
    }
    .auth-link {
      color: var(--brand);
      font-weight: 600;
    }
  `],
})
export class RegisterComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly team = inject(TeamService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly mode = signal<'owner' | 'employee'>('owner');
  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    store_name: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.required, Validators.email]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/),
      ],
    ],
  });

  readonly employeeForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    full_name: [''],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/^(?=.*[A-Za-z])(?=.*\d).{8,128}$/),
      ],
    ],
  });

  ngOnInit(): void {
    const qMode = this.route.snapshot.queryParamMap.get('mode');
    if (qMode === 'employee') {
      this.mode.set('employee');
    }
  }

  setMode(next: 'owner' | 'employee'): void {
    this.mode.set(next);
    this.errorMsg.set(null);
  }

  onSubmitOwner(): void {
    if (this.form.invalid || this.loading()) {
      return;
    }

    this.loading.set(true);
    this.errorMsg.set(null);

    this.auth.registerOwner(this.form.getRawValue()).subscribe({
      next: (res) => {
        this.loading.set(false);
        this.toast.success(`¡Espacio "${res.active_tenant.name}" creado con éxito!`);
        void this.router.navigate(['/']);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        const detail =
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'No se pudo completar el registro.'
            : 'Error de conexión con el servidor.';
        this.errorMsg.set(detail);
      },
    });
  }

  onSubmitEmployee(): void {
    if (this.employeeForm.invalid || this.loading()) {
      return;
    }

    this.loading.set(true);
    this.errorMsg.set(null);
    const raw = this.employeeForm.getRawValue();

    this.team
      .activateInvitedEmployeeByEmail({
        email: raw.email.trim(),
        password: raw.password,
        full_name: raw.full_name.trim() || null,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.toast.success(`¡Acceso activado en "${res.active_tenant.name}"!`);
          void this.router.navigate(['/']);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          const detail =
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo activar tu acceso de invitado.'
              : 'Error de conexión con el servidor.';
          this.errorMsg.set(detail);
        },
      });
  }
}
