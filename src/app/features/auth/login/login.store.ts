import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { Router } from '@angular/router';

import {
  MembershipSummary,
  PendingWorkspaceSetupState,
  RegisterStartRequest,
} from '../../../core/models/auth.model';
import { AuthService } from '../../../core/services/auth.service';
import { GoogleIdentityService } from '../../../core/services/google-identity.service';
import { TeamService } from '../../../core/services/team.service';
import { ToastService } from '../../../core/services/toast.service';

const PENDING_WORKSPACE_SETUP_KEY = 'sf_pending_workspace_setup';

export type AuthStep =
  | 'login'
  | 'register'
  | 'register-verify'
  | 'register-workspace'
  | 'invited'
  | 'google-workspace'
  | 'pick-workspace';

@Injectable()
export class LoginStore {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly googleIdentity = inject(GoogleIdentityService);
  private readonly team = inject(TeamService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly step = signal<AuthStep>('login');
  readonly activeEmail = signal('');
  readonly invitedStoreNames = signal<string[]>([]);
  readonly workspaces = signal<MembershipSummary[]>([]);
  readonly loading = signal(false);
  readonly resendingCode = signal(false);
  readonly googleLoading = signal(false);
  readonly showPassword = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly googleVerifiedName = signal('');
  private pendingGoogleAccessToken: string | null = null;
  private googleRequestSeq = 0;

  readonly pendingFullName = signal('');
  private pendingSetupToken: string | null = null;
  private lastRegisterPayload: RegisterStartRequest | null = null;

  readonly codeRemainingSeconds = signal(0);
  readonly formattedCountdown = computed(() => {
    const total = Math.max(0, this.codeRemainingSeconds());
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  });
  private countdownTimerId: ReturnType<typeof setInterval> | null = null;

  readonly loginForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });

  readonly registerForm = this.fb.nonNullable.group({
    first_name: ['', [Validators.required, Validators.minLength(2)]],
    last_name: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.required, Validators.email]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/^(?=.*[A-Z])(?=.*\d).{8,128}$/),
      ],
    ],
  });

  readonly verifyCodeForm = this.fb.nonNullable.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });

  readonly workspaceSetupForm = this.fb.nonNullable.group({
    store_name: ['', [Validators.required, Validators.minLength(2)]],
  });

  readonly invitedForm = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    password: [
      '',
      [
        Validators.required,
        Validators.minLength(8),
        Validators.pattern(/^(?=.*[A-Z])(?=.*\d).{8,128}$/),
      ],
    ],
  });

  hasUppercase(value: string): boolean {
    return /[A-Z]/.test(value);
  }

  hasDigit(value: string): boolean {
    return /\d/.test(value);
  }

  readonly googleWorkspaceForm = this.fb.nonNullable.group({
    store_name: ['', [Validators.required, Validators.minLength(2)]],
  });

  init(): void {
    void this.googleIdentity.warmup();
    this.tryRestorePendingWorkspaceSetup();
  }

  destroy(): void {
    this.clearCountdownTimer();
  }

  private startCountdown(seconds: number): void {
    this.clearCountdownTimer();
    this.codeRemainingSeconds.set(Math.max(0, Math.floor(seconds)));
    if (seconds <= 0) return;

    this.countdownTimerId = setInterval(() => {
      const next = this.codeRemainingSeconds() - 1;
      if (next <= 0) {
        this.codeRemainingSeconds.set(0);
        this.clearCountdownTimer();
      } else {
        this.codeRemainingSeconds.set(next);
      }
    }, 1000);
  }

  private clearCountdownTimer(): void {
    if (this.countdownTimerId !== null) {
      clearInterval(this.countdownTimerId);
      this.countdownTimerId = null;
    }
  }

  private savePendingWorkspaceState(state: PendingWorkspaceSetupState): void {
    try {
      localStorage.setItem(PENDING_WORKSPACE_SETUP_KEY, JSON.stringify(state));
    } catch {
      // Ignora restricciones de almacenamiento privado
    }
  }

  private clearPendingWorkspaceState(): void {
    this.pendingSetupToken = null;
    try {
      localStorage.removeItem(PENDING_WORKSPACE_SETUP_KEY);
    } catch {
      // Ignora restricciones de almacenamiento privado
    }
  }

  private activateWorkspaceSetupStep(state: PendingWorkspaceSetupState): void {
    this.clearCountdownTimer();
    this.savePendingWorkspaceState(state);
    this.pendingSetupToken = state.setup_token;
    this.activeEmail.set(state.email);
    this.pendingFullName.set(state.full_name);
    this.workspaceSetupForm.reset({
      store_name: state.suggested_store_name || '',
    });
    this.errorMsg.set(null);
    this.step.set('register-workspace');
    setTimeout(() => document.getElementById('sf_reg_ws_name')?.focus(), 0);
  }

  private tryRestorePendingWorkspaceSetup(): void {
    if (this.auth.isAuthenticated()) {
      return;
    }
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(PENDING_WORKSPACE_SETUP_KEY);
    } catch {
      return;
    }
    if (!raw) return;

    let parsed: PendingWorkspaceSetupState | null = null;
    try {
      parsed = JSON.parse(raw) as PendingWorkspaceSetupState;
    } catch {
      this.clearPendingWorkspaceState();
      return;
    }
    if (!parsed?.setup_token || !parsed.email) {
      this.clearPendingWorkspaceState();
      return;
    }

    // Abre inmediatamente donde se quedó y valida el token contra el backend en segundo plano
    this.pendingSetupToken = parsed.setup_token;
    this.activeEmail.set(parsed.email);
    this.pendingFullName.set(parsed.full_name || '');
    this.workspaceSetupForm.reset({
      store_name: parsed.suggested_store_name || '',
    });
    this.step.set('register-workspace');

    this.auth.checkRegistrationResumeStatus(parsed.setup_token).subscribe({
      next: (status) => {
        if (!status.valid) {
          this.clearPendingWorkspaceState();
          if (this.step() === 'register-workspace') {
            this.step.set('login');
          }
          return;
        }
        if (status.email) {
          this.activeEmail.set(status.email);
        }
        if (status.full_name) {
          this.pendingFullName.set(status.full_name);
        }
        if (
          status.suggested_store_name &&
          !this.workspaceSetupForm.controls.store_name.dirty &&
          !this.workspaceSetupForm.controls.store_name.value
        ) {
          this.workspaceSetupForm.patchValue({
            store_name: status.suggested_store_name,
          });
        }
      },
      error: () => {
        // Si hay un corte puntual de red, conservamos la vista local para no perder su estado
      },
    });
  }

  cancelPendingWorkspaceSetup(): void {
    this.clearPendingWorkspaceState();
    this.errorMsg.set(null);
    const currentEmail = this.activeEmail();
    if (currentEmail) {
      this.loginForm.patchValue({ email: currentEmail });
    }
    this.step.set('login');
  }

  backToRegisterEdit(): void {
    this.clearCountdownTimer();
    this.errorMsg.set(null);
    this.step.set('register');
  }

  onCodeInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digitsOnly = (input.value || '').replace(/\D+/g, '').slice(0, 6);
    if (input.value !== digitsOnly) {
      input.value = digitsOnly;
    }
    this.verifyCodeForm.controls.code.setValue(digitsOnly, { emitEvent: true });
  }

  goToRegister(): void {
    this.errorMsg.set(null);
    const typedEmail = this.loginForm.getRawValue().email.trim();
    if (typedEmail) {
      this.registerForm.patchValue({ email: typedEmail });
    }
    this.step.set('register');
  }

  goToLogin(): void {
    this.clearCountdownTimer();
    this.errorMsg.set(null);
    this.pendingGoogleAccessToken = null;
    const regEmail = this.registerForm.getRawValue().email.trim();
    if (regEmail && !this.loginForm.getRawValue().email) {
      this.loginForm.patchValue({ email: regEmail });
    }
    this.step.set('login');
  }

  switchToCreateOwnWorkspace(): void {
    this.errorMsg.set(null);
    const currentName = (this.invitedForm.getRawValue().full_name || '').trim();
    const parts = currentName ? currentName.split(/\s+/) : [];
    const firstName = parts[0] || '';
    const lastName = parts.slice(1).join(' ');
    this.registerForm.patchValue({
      email: this.activeEmail(),
      first_name: firstName,
      last_name: lastName,
    });
    this.step.set('register');
  }

  async onContinueWithGoogle(): Promise<void> {
    if (this.googleLoading() || this.loading()) return;
    const reqId = ++this.googleRequestSeq;
    this.errorMsg.set(null);

    try {
      const accessToken = await this.googleIdentity.requestAccessToken();
      if (reqId !== this.googleRequestSeq) return;

      this.googleLoading.set(true);
      this.pendingGoogleAccessToken = accessToken;

      this.auth.authenticateWithGoogle({ access_token: accessToken }).subscribe({
        next: (res) => {
          this.googleLoading.set(false);
          if (res.status === 'authenticated' && res.auth) {
            const stores = res.auth.available_stores || [];
            if (stores.length > 1) {
              this.workspaces.set(stores);
              this.step.set('pick-workspace');
              return;
            }
            this.toast.success(`Bienvenido a ${res.auth.active_tenant.name}`);
            void this.router.navigate(['/']);
            return;
          }

          this.activeEmail.set(res.google_email || '');
          this.googleVerifiedName.set(res.google_name || 'bienvenido');
          this.googleWorkspaceForm.reset({
            store_name: res.suggested_store_name || '',
          });
          this.step.set('google-workspace');
          setTimeout(() => document.getElementById('sf_google_ws')?.focus(), 0);
        },
        error: (err: unknown) => {
          this.googleLoading.set(false);
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo completar el acceso con Google.'
              : 'Error de conexión con el servidor.'
          );
        },
      });
    } catch (err: unknown) {
      if (reqId !== this.googleRequestSeq) return;
      this.googleLoading.set(false);
      const msg = err instanceof Error ? err.message : 'No se pudo conectar con Google.';
      if (msg !== 'CLOSED' && !msg.includes('cancelado')) {
        this.errorMsg.set(msg);
      }
    }
  }

  onSubmitGoogleWorkspace(): void {
    if (
      this.googleWorkspaceForm.invalid ||
      this.googleLoading() ||
      !this.pendingGoogleAccessToken
    ) {
      return;
    }

    this.googleLoading.set(true);
    this.errorMsg.set(null);
    const storeName = this.googleWorkspaceForm.getRawValue().store_name.trim();

    this.auth
      .authenticateWithGoogle({
        access_token: this.pendingGoogleAccessToken,
        store_name: storeName,
      })
      .subscribe({
        next: (res) => {
          this.googleLoading.set(false);
          this.pendingGoogleAccessToken = null;
          if (res.auth) {
            this.toast.success(`Espacio "${res.auth.active_tenant.name}" listo.`);
            void this.router.navigate(['/']);
          }
        },
        error: (err: unknown) => {
          this.googleLoading.set(false);
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo crear el espacio.'
              : 'Error de conexión.'
          );
        },
      });
  }

  onSubmitLogin(): void {
    if (this.loginForm.invalid || this.loading()) return;

    const raw = this.loginForm.getRawValue();
    const email = raw.email.trim().toLowerCase();
    this.loading.set(true);
    this.errorMsg.set(null);

    this.auth
      .login({
        email,
        password: raw.password,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          const stores = res.available_stores || [];
          if (stores.length > 1) {
            this.workspaces.set(stores);
            this.step.set('pick-workspace');
            return;
          }
          void this.router.navigate(['/']);
        },
        error: (err: unknown) => {
          // Si ya había verificado su correo pero cerró antes de poner nombre a su espacio, retoma ahí
          if (
            err instanceof HttpErrorResponse &&
            err.status === 428 &&
            err.error?.detail?.code === 'NEEDS_WORKSPACE_SETUP' &&
            err.error?.detail?.setup_token
          ) {
            this.loading.set(false);
            const detail = err.error.detail;
            this.activateWorkspaceSetupStep({
              setup_token: detail.setup_token,
              email: detail.email || email,
              full_name: detail.full_name || '',
              suggested_store_name: detail.suggested_store_name || null,
            });
            return;
          }

          // Si es un invitado que aún no había asignado su contraseña, detecta su invitación
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.auth.lookupEmail(email).subscribe({
              next: (lookup) => {
                this.loading.set(false);
                if (lookup.next_step === 'invited') {
                  this.activeEmail.set(lookup.email);
                  this.invitedStoreNames.set(lookup.invited_store_names || []);
                  this.invitedForm.reset({
                    full_name: lookup.suggested_name || '',
                    password: '',
                  });
                  this.step.set('invited');
                  return;
                }
                this.errorMsg.set(
                  typeof err.error?.detail === 'string'
                    ? err.error.detail
                    : 'Correo o contraseña incorrectos.'
                );
              },
              error: () => {
                this.loading.set(false);
                this.errorMsg.set(
                  typeof err.error?.detail === 'string'
                    ? err.error.detail
                    : 'Correo o contraseña incorrectos.'
                );
              },
            });
            return;
          }

          this.loading.set(false);
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? typeof err.error?.detail === 'string'
                ? err.error.detail
                : 'Correo o contraseña incorrectos.'
              : 'Error de conexión.'
          );
        },
      });
  }

  onSubmitRegister(): void {
    if (this.registerForm.invalid || this.loading()) return;

    this.loading.set(true);
    this.errorMsg.set(null);
    const raw = this.registerForm.getRawValue();
    const payload: RegisterStartRequest = {
      first_name: raw.first_name.trim(),
      last_name: raw.last_name.trim(),
      email: raw.email.trim().toLowerCase(),
      password: raw.password,
    };
    this.lastRegisterPayload = payload;

    this.auth.startRegistration(payload).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.status === 'needs_workspace' && res.setup_token) {
          this.activateWorkspaceSetupStep({
            setup_token: res.setup_token,
            email: res.email,
            full_name: res.full_name,
            suggested_store_name: res.suggested_store_name || null,
          });
          return;
        }

        this.activeEmail.set(res.email);
        this.pendingFullName.set(res.full_name);
        this.verifyCodeForm.reset({ code: '' });
        this.startCountdown(res.expires_in_seconds || 600);
        this.step.set('register-verify');
        this.toast.success('Código enviado a tu correo.');
        setTimeout(() => document.getElementById('sf_verify_code')?.focus(), 0);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.errorMsg.set(
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'No se pudo enviar el código de verificación.'
            : 'Error de conexión.'
        );
      },
    });
  }

  onResendVerificationCode(): void {
    if (this.resendingCode() || this.loading() || !this.lastRegisterPayload) {
      if (!this.lastRegisterPayload) {
        this.backToRegisterEdit();
      }
      return;
    }

    this.resendingCode.set(true);
    this.errorMsg.set(null);

    this.auth.startRegistration(this.lastRegisterPayload).subscribe({
      next: (res) => {
        this.resendingCode.set(false);
        if (res.status === 'needs_workspace' && res.setup_token) {
          this.activateWorkspaceSetupStep({
            setup_token: res.setup_token,
            email: res.email,
            full_name: res.full_name,
            suggested_store_name: res.suggested_store_name || null,
          });
          return;
        }
        this.verifyCodeForm.reset({ code: '' });
        this.startCountdown(res.expires_in_seconds || 600);
        this.toast.success('Te hemos enviado un nuevo código.');
        setTimeout(() => document.getElementById('sf_verify_code')?.focus(), 0);
      },
      error: (err: unknown) => {
        this.resendingCode.set(false);
        this.errorMsg.set(
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'No se pudo reenviar el código.'
            : 'Error de conexión.'
        );
      },
    });
  }

  onSubmitVerifyCode(): void {
    if (
      this.verifyCodeForm.invalid ||
      this.loading() ||
      this.codeRemainingSeconds() === 0
    ) {
      return;
    }

    this.loading.set(true);
    this.errorMsg.set(null);
    const code = this.verifyCodeForm.getRawValue().code.trim();

    this.auth
      .verifyRegistrationCode({
        email: this.activeEmail(),
        code,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.lastRegisterPayload = null;
          this.toast.success('Correo verificado.');
          this.activateWorkspaceSetupStep({
            setup_token: res.setup_token,
            email: res.email,
            full_name: res.full_name,
            suggested_store_name: res.suggested_store_name || null,
          });
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (err instanceof HttpErrorResponse && err.status === 410) {
            this.codeRemainingSeconds.set(0);
            this.clearCountdownTimer();
          }
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'Código inválido.'
              : 'Error de conexión.'
          );
        },
      });
  }

  onSubmitCompleteWorkspace(): void {
    if (
      this.workspaceSetupForm.invalid ||
      this.loading() ||
      !this.pendingSetupToken
    ) {
      return;
    }

    this.loading.set(true);
    this.errorMsg.set(null);
    const storeName = this.workspaceSetupForm.getRawValue().store_name.trim();

    this.auth
      .completeRegistrationWorkspace({
        setup_token: this.pendingSetupToken,
        store_name: storeName,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.clearPendingWorkspaceState();
          this.toast.success(`Espacio "${res.active_tenant.name}" listo.`);
          void this.router.navigate(['/']);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (err instanceof HttpErrorResponse && err.status === 401) {
            this.clearPendingWorkspaceState();
            this.step.set('login');
          }
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo crear el espacio.'
              : 'Error de conexión.'
          );
        },
      });
  }

  onSubmitInvited(): void {
    if (this.invitedForm.invalid || this.loading()) return;

    this.loading.set(true);
    this.errorMsg.set(null);
    const raw = this.invitedForm.getRawValue();

    this.team
      .activateInvitedEmployeeByEmail({
        email: this.activeEmail(),
        full_name: raw.full_name.trim(),
        password: raw.password,
      })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.toast.success(`Bienvenido a ${res.active_tenant.name}`);
          void this.router.navigate(['/']);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.errorMsg.set(
            err instanceof HttpErrorResponse
              ? err.error?.detail || 'No se pudo completar el acceso.'
              : 'Error de conexión.'
          );
        },
      });
  }

  enterWorkspace(ws: MembershipSummary): void {
    if (this.loading()) return;
    if (this.auth.activeTenant()?.id === ws.tenant.id) {
      void this.router.navigate(['/']);
      return;
    }

    this.loading.set(true);
    this.auth.switchTenant(ws.tenant.id).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigate(['/']);
      },
      error: () => {
        this.loading.set(false);
        this.toast.error('No se pudo abrir ese espacio.');
      },
    });
  }

  storeInitials(name: string): string {
    return (name || 'E')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
  }
}
