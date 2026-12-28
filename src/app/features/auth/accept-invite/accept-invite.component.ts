import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { InvitationPreviewResponse } from '../../../core/models/team.model';
import { AuthService } from '../../../core/services/auth.service';
import { GoogleIdentityService } from '../../../core/services/google-identity.service';
import { TeamService } from '../../../core/services/team.service';
import { ToastService } from '../../../core/services/toast.service';

@Component({
  selector: 'app-accept-invite',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card card">
        @if (checkingToken()) {
          <div class="state-box">
            <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            <span>Verificando tu invitación...</span>
          </div>
        } @else if (tokenInvalidMsg()) {
          <div class="auth-header">
            <div class="auth-logo">SF</div>
            <h1>Invitación no disponible</h1>
            <p>{{ tokenInvalidMsg() }}</p>
          </div>
          <a routerLink="/login" class="btn btn-primary full-w">Ir a iniciar sesión</a>
        } @else if (preview(); as info) {
          <div class="auth-header">
            <div class="auth-logo">SF</div>
            @if (mode() === 'register') {
              <h1>Asigna tu contraseña</h1>
              <p>
                Has recibido acceso como <strong>invitado</strong> al espacio
                <strong>{{ info.store_name }}</strong>
              </p>
            } @else {
              <h1>Entrar como invitado</h1>
              <p>
                Confirma tu contraseña actual para entrar al espacio
                <strong>{{ info.store_name }}</strong>
              </p>
            }
          </div>

          @if (info.invited_email) {
            <div class="email-verified-chip">
              <span class="mail-icon">✉️</span>
              <span class="mail-addr">{{ info.invited_email }}</span>
            </div>
          }

          @if (errorMsg()) {
            <div class="auth-alert">{{ errorMsg() }}</div>
          }

          <button
            type="button"
            class="google-btn"
            [disabled]="submitting() || googleSubmitting()"
            (click)="onAcceptWithGoogle()"
          >
            @if (googleSubmitting()) {
              <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            } @else {
              <svg class="google-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29a11.99 11.99 0 0 0 0 10.76l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
            }
            <span>{{ googleSubmitting() ? 'Conectando...' : 'Entrar con Google' }}</span>
          </button>

          <div class="or-divider">
            <span>o asigna una contraseña</span>
          </div>

          @if (mode() === 'register') {
            <form [formGroup]="registerForm" (ngSubmit)="onAcceptRegister()" class="auth-form">
              <div class="form-field">
                <label for="reg_name">Tu nombre</label>
                <input
                  id="reg_name"
                  type="text"
                  class="input"
                  formControlName="full_name"
                  placeholder="Ej. Laura, Juan..."
                  autocomplete="name"
                />
              </div>

              @if (!info.invited_email) {
                <div class="form-field">
                  <label for="reg_email">Tu correo electrónico</label>
                  <input
                    id="reg_email"
                    type="email"
                    class="input"
                    formControlName="email"
                    placeholder="tucorreo@ejemplo.com"
                  />
                </div>
              }

              <div class="form-field">
                <label for="reg_pass">Asignar contraseña</label>
                <input
                  id="reg_pass"
                  type="password"
                  class="input"
                  formControlName="password"
                  placeholder="Mínimo 8 caracteres, 1 mayúscula y 1 número"
                  autocomplete="new-password"
                />
              </div>

              <div class="form-field">
                <label for="reg_pass_confirm">Confirmar contraseña</label>
                <input
                  id="reg_pass_confirm"
                  type="password"
                  class="input"
                  formControlName="confirm_password"
                  placeholder="Repite tu contraseña"
                  autocomplete="new-password"
                />
              </div>

              <button
                type="submit"
                class="btn btn-primary full-w"
                [disabled]="registerForm.invalid || submitting()"
              >
                @if (submitting()) {
                  <span class="sf-spinner sf-spinner-xs"></span>
                }
                <span>
                  {{ submitting() ? 'Entrando al espacio...' : 'Guardar contraseña y entrar' }}
                </span>
              </button>
            </form>
          } @else {
            <form [formGroup]="loginForm" (ngSubmit)="onAcceptLogin()" class="auth-form">
              @if (!info.invited_email) {
                <div class="form-field">
                  <label for="log_email">Correo de tu cuenta</label>
                  <input
                    id="log_email"
                    type="email"
                    class="input"
                    formControlName="email"
                  />
                </div>
              }

              <div class="form-field">
                <label for="log_pass">Tu contraseña actual</label>
                <input
                  id="log_pass"
                  type="password"
                  class="input"
                  formControlName="password"
                  placeholder="••••••••"
                  autocomplete="current-password"
                />
              </div>

              <button
                type="submit"
                class="btn btn-primary full-w"
                [disabled]="loginForm.invalid || submitting()"
              >
                @if (submitting()) {
                  <span class="sf-spinner sf-spinner-xs"></span>
                }
                <span>{{ submitting() ? 'Entrando...' : 'Entrar al espacio como invitado' }}</span>
              </button>
            </form>
          }
        }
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
      background:
        radial-gradient(ellipse 80% 50% at 50% -10%, rgba(13, 148, 136, 0.08), transparent),
        #f8fafc;
    }
    .auth-card {
      width: 100%;
      max-width: 416px;
      padding: 2.15rem 2rem;
      border-radius: 16px;
      box-shadow:
        0 1px 2px rgba(15, 23, 42, 0.03),
        0 12px 32px -8px rgba(15, 23, 42, 0.07);
    }
    .state-box {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.6rem;
      text-align: center;
      padding: 1.5rem 0;
      color: var(--text-secondary);
      font-weight: 500;
    }
    .auth-header {
      text-align: center;
      margin-bottom: 1.25rem;
    }
    .auth-logo {
      width: 42px;
      height: 42px;
      border-radius: 11px;
      background: var(--brand);
      color: #ffffff;
      font-weight: 800;
      font-size: 0.92rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 0.75rem;
      box-shadow: var(--shadow-xs);
    }
    .auth-header h1 {
      margin: 0;
      font-size: 1.35rem;
      letter-spacing: -0.02em;
    }
    .auth-header p {
      margin: 0.4rem 0 0;
      color: var(--text-secondary);
      font-size: 0.9rem;
      line-height: 1.45;
    }
    .email-verified-chip {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      padding: 0.52rem 0.85rem;
      margin-bottom: 1.15rem;
      border-radius: var(--radius-pill);
      background: var(--brand-soft);
      border: 1px solid transparent;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--brand-on-soft);
    }
    .mail-addr {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .auth-alert {
      padding: 0.75rem 0.9rem;
      border-radius: var(--radius-sm);
      background: var(--danger-soft);
      color: var(--danger);
      font-size: 0.86rem;
      margin-bottom: 1rem;
      line-height: 1.38;
    }
    .google-btn {
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.65rem;
      padding: 0.68rem 1rem;
      border-radius: 10px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
    }
    .google-btn:hover:not(:disabled) {
      background: #f8fafc;
      border-color: #94a3b8;
    }
    .google-icon {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
    }
    .or-divider {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin: 1.05rem 0;
      color: #94a3b8;
      font-size: 0.76rem;
      font-weight: 500;
    }
    .or-divider::before,
    .or-divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: #e2e8f0;
    }
    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
    }
    .full-w {
      width: 100%;
      padding: 0.72rem;
    }
  `],
})
export class AcceptInviteComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly googleIdentity = inject(GoogleIdentityService);
  private readonly team = inject(TeamService);
  private readonly toast = inject(ToastService);

  private token = '';

  readonly checkingToken = signal(true);
  readonly tokenInvalidMsg = signal<string | null>(null);
  readonly preview = signal<InvitationPreviewResponse | null>(null);
  readonly mode = signal<'register' | 'login'>('register');
  readonly submitting = signal(false);
  readonly googleSubmitting = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly registerForm = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.required, Validators.email]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/^(?=.*[A-Z])(?=.*\d).{8,128}$/),
      ],
    ],
    confirm_password: ['', [Validators.required]],
  });

  readonly loginForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  ngOnInit(): void {
    void this.googleIdentity.warmup();
    this.token = this.route.snapshot.paramMap.get('token') || '';
    if (!this.token) {
      this.checkingToken.set(false);
      this.tokenInvalidMsg.set('El enlace recibido por correo está incompleto.');
      return;
    }

    this.team.previewInvitation(this.token).subscribe({
      next: (info) => {
        this.preview.set(info);
        if (info.invited_email) {
          this.registerForm.patchValue({ email: info.invited_email });
          this.loginForm.patchValue({ email: info.invited_email });
        }
        if (info.invited_label) {
          this.registerForm.patchValue({ full_name: info.invited_label });
        }
        if (info.has_existing_account) {
          this.mode.set('login');
        }
        this.checkingToken.set(false);
      },
      error: (err: unknown) => {
        this.checkingToken.set(false);
        const detail =
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'Esta invitación ya no está disponible.'
            : 'No se pudo verificar la invitación.';
        this.tokenInvalidMsg.set(detail);
      },
    });
  }

  async onAcceptWithGoogle(): Promise<void> {
    if (this.googleSubmitting() || this.submitting()) return;
    this.errorMsg.set(null);
    this.googleSubmitting.set(true);

    try {
      const accessToken = await this.googleIdentity.requestAccessToken();
      this.auth
        .authenticateWithGoogle({
          access_token: accessToken,
          invite_token: this.token,
        })
        .subscribe({
          next: (res) => {
            this.googleSubmitting.set(false);
            if (res.auth) {
              this.toast.success(`Bienvenido a ${res.auth.active_tenant.name}`);
              void this.router.navigate(['/']);
            }
          },
          error: (err: unknown) => {
            this.googleSubmitting.set(false);
            this.errorMsg.set(
              err instanceof HttpErrorResponse
                ? err.error?.detail || 'No se pudo entrar con Google.'
                : 'Error de conexión.'
            );
          },
        });
    } catch (err: unknown) {
      this.googleSubmitting.set(false);
      const msg = err instanceof Error ? err.message : 'No se pudo conectar con Google.';
      if (msg !== 'CLOSED' && !msg.includes('cancelado')) {
        this.errorMsg.set(msg);
      }
    }
  }

  onAcceptRegister(): void {
    if (this.registerForm.invalid || this.submitting()) {
      return;
    }
    const raw = this.registerForm.getRawValue();
    if (raw.password !== raw.confirm_password) {
      this.errorMsg.set('Las contraseñas no coinciden.');
      return;
    }

    this.submitting.set(true);
    this.errorMsg.set(null);

    this.team
      .acceptInvitationRegister({
        token: this.token,
        full_name: raw.full_name.trim(),
        email: raw.email.trim(),
        password: raw.password,
      })
      .subscribe({
        next: (res) => {
          this.submitting.set(false);
          this.toast.success(`Bienvenido a ${res.active_tenant.name}`);
          void this.router.navigate(['/']);
        },
        error: (err: unknown) => {
          this.submitting.set(false);
          if (err instanceof HttpErrorResponse && err.status === 409) {
            this.loginForm.patchValue({ email: raw.email.trim() });
            this.mode.set('login');
            this.errorMsg.set(
              'Ya tienes una cuenta con este correo. Introduce tu contraseña actual para entrar como invitado a este espacio.'
            );
            return;
          }
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo guardar tu contraseña.'
              : 'Error de conexión.'
          );
        },
      });
  }

  onAcceptLogin(): void {
    if (this.loginForm.invalid || this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.errorMsg.set(null);

    this.team
      .acceptInvitationLogin({
        token: this.token,
        ...this.loginForm.getRawValue(),
      })
      .subscribe({
        next: (res) => {
          this.submitting.set(false);
          this.toast.success(`Bienvenido a ${res.active_tenant.name}`);
          void this.router.navigate(['/']);
        },
        error: (err: unknown) => {
          this.submitting.set(false);
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo completar el acceso.'
              : 'Error de conexión.'
          );
        },
      });
  }
}
