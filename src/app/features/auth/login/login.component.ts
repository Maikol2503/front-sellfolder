import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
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

type AuthStep =
  | 'login'
  | 'register'
  | 'register-verify'
  | 'register-workspace'
  | 'invited'
  | 'google-workspace'
  | 'pick-workspace';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule],
  template: `
    <div class="saas-auth-shell">
      <div class="saas-auth-box">
        <div class="brand-mark-wrap">
          <div class="brand-mark">SF</div>
        </div>

        <!-- ======================================================= -->
        <!-- VISTA PRINCIPAL: GOOGLE + CORREO Y CONTRASEÑA JUNTOS    -->
        <!-- ======================================================= -->
        @if (step() === 'login') {
          <div class="step-head">
            <h1>Iniciar sesión</h1>
            <p>Accede a tu espacio en SellFolder</p>
          </div>

          @if (errorMsg()) {
            <div class="auth-error">{{ errorMsg() }}</div>
          }

          <button
            type="button"
            class="google-btn"
            [disabled]="loading() || googleLoading()"
            (click)="onContinueWithGoogle()"
          >
            @if (googleLoading()) {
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
            <span>{{ googleLoading() ? 'Conectando con Google...' : 'Continuar con Google' }}</span>
          </button>

          <div class="or-divider">
            <span>o con tu correo</span>
          </div>

          <form [formGroup]="loginForm" (ngSubmit)="onSubmitLogin()" class="step-form">
            <div class="form-field">
              <label for="sf_login_email">Correo electrónico</label>
              <input
                id="sf_login_email"
                type="email"
                class="input input-lg"
                formControlName="email"
                placeholder="nombre@correo.com"
                autocomplete="email"
              />
            </div>

            <div class="form-field">
              <label for="sf_login_pwd">Contraseña</label>
              <div class="pwd-wrap">
                <input
                  id="sf_login_pwd"
                  [type]="showPassword() ? 'text' : 'password'"
                  class="input input-lg pwd-input"
                  formControlName="password"
                  placeholder="••••••••"
                  autocomplete="current-password"
                />
                <button
                  type="button"
                  class="pwd-toggle"
                  (click)="showPassword.set(!showPassword())"
                  [attr.aria-label]="showPassword() ? 'Ocultar contraseña' : 'Ver contraseña'"
                  [title]="showPassword() ? 'Ocultar contraseña' : 'Ver contraseña'"
                >
                  @if (showPassword()) {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  } @else {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                </button>
              </div>
            </div>

            <button
              type="submit"
              class="btn btn-primary submit-lg"
              [disabled]="loginForm.invalid || loading() || googleLoading()"
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Iniciando sesión...' : 'Iniciar sesión' }}</span>
            </button>
          </form>

          <div class="switch-mode-row">
            <span>¿No tienes cuenta?</span>
            <button type="button" class="switch-mode-btn" (click)="goToRegister()">
              Crear cuenta
            </button>
          </div>
        }

        <!-- ======================================================= -->
        <!-- PASO 1 REGISTRO: NOMBRE, APELLIDO, CORREO Y CONTRASEÑA  -->
        <!-- ======================================================= -->
        @if (step() === 'register') {
          <div class="step-head">
            <span class="step-pill">Paso 1 de 3</span>
            <h1>Crear cuenta</h1>
            <p>Te enviaremos un código de verificación a tu correo</p>
          </div>

          @if (errorMsg()) {
            <div class="auth-error">{{ errorMsg() }}</div>
          }

          <button
            type="button"
            class="google-btn"
            [disabled]="loading() || googleLoading()"
            (click)="onContinueWithGoogle()"
          >
            @if (googleLoading()) {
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
            <span>{{ googleLoading() ? 'Conectando con Google...' : 'Registrarse con Google' }}</span>
          </button>

          <div class="or-divider">
            <span>o con tu correo</span>
          </div>

          <form [formGroup]="registerForm" (ngSubmit)="onSubmitRegister()" class="step-form">
            <div class="name-grid">
              <div class="form-field">
                <label for="sf_reg_first_name">Nombre</label>
                <input
                  id="sf_reg_first_name"
                  type="text"
                  class="input input-lg"
                  formControlName="first_name"
                  placeholder="Ej. Maikol"
                  autocomplete="given-name"
                />
              </div>

              <div class="form-field">
                <label for="sf_reg_last_name">Apellido</label>
                <input
                  id="sf_reg_last_name"
                  type="text"
                  class="input input-lg"
                  formControlName="last_name"
                  placeholder="Ej. Pérez"
                  autocomplete="family-name"
                />
              </div>
            </div>

            <div class="form-field">
              <label for="sf_reg_email">Correo electrónico</label>
              <input
                id="sf_reg_email"
                type="email"
                class="input input-lg"
                formControlName="email"
                placeholder="nombre@correo.com"
                autocomplete="email"
              />
            </div>

            <div class="form-field">
              <label for="sf_reg_pwd">Contraseña</label>
              <div class="pwd-wrap">
                <input
                  id="sf_reg_pwd"
                  [type]="showPassword() ? 'text' : 'password'"
                  class="input input-lg pwd-input"
                  formControlName="password"
                  placeholder="Mínimo 8 caracteres, 1 mayúscula y 1 número"
                  autocomplete="new-password"
                />
                <button
                  type="button"
                  class="pwd-toggle"
                  (click)="showPassword.set(!showPassword())"
                  [attr.aria-label]="showPassword() ? 'Ocultar contraseña' : 'Ver contraseña'"
                  [title]="showPassword() ? 'Ocultar contraseña' : 'Ver contraseña'"
                >
                  @if (showPassword()) {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  } @else {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                </button>
              </div>
              <div class="pwd-rules">
                <span [class.ok]="registerForm.controls.password.value.length >= 8">
                  {{ registerForm.controls.password.value.length >= 8 ? '✓' : '•' }} Mínimo 8 caracteres
                </span>
                <span [class.ok]="hasUppercase(registerForm.controls.password.value)">
                  {{ hasUppercase(registerForm.controls.password.value) ? '✓' : '•' }} 1 mayúscula
                </span>
                <span [class.ok]="hasDigit(registerForm.controls.password.value)">
                  {{ hasDigit(registerForm.controls.password.value) ? '✓' : '•' }} 1 número
                </span>
              </div>
            </div>

            <button
              type="submit"
              class="btn btn-primary submit-lg"
              [disabled]="registerForm.invalid || loading() || googleLoading()"
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Enviando código...' : 'Continuar y enviar código' }}</span>
            </button>
          </form>

          <div class="switch-mode-row">
            <span>¿Ya tienes cuenta?</span>
            <button type="button" class="switch-mode-btn" (click)="goToLogin()">
              Iniciar sesión
            </button>
          </div>
        }

        <!-- ======================================================= -->
        <!-- PASO 2 REGISTRO: VERIFICAR CÓDIGO CON TEMPORIZADOR      -->
        <!-- ======================================================= -->
        @if (step() === 'register-verify') {
          <div class="step-head">
            <span class="step-pill">Paso 2 de 3</span>
            <h1>Verifica tu correo</h1>
            <p>Introduce el código de 6 dígitos que enviamos a tu bandeja</p>
          </div>

          <div class="email-chip">
            <span class="chip-mail">{{ activeEmail() }}</span>
            <button type="button" class="chip-change" (click)="backToRegisterEdit()">
              Cambiar
            </button>
          </div>

          <div
            class="code-timer-banner"
            [class.warn]="codeRemainingSeconds() > 0 && codeRemainingSeconds() <= 60"
            [class.expired]="codeRemainingSeconds() === 0"
          >
            @if (codeRemainingSeconds() > 0) {
              <span>⏱ El código expira en <strong>{{ formattedCountdown() }}</strong></span>
            } @else {
              <span>El código ha expirado. Pulsa en reenviar para obtener uno nuevo.</span>
            }
          </div>

          @if (errorMsg()) {
            <div class="auth-error">{{ errorMsg() }}</div>
          }

          <form [formGroup]="verifyCodeForm" (ngSubmit)="onSubmitVerifyCode()" class="step-form">
            <div class="form-field">
              <label for="sf_verify_code">Código de verificación</label>
              <input
                id="sf_verify_code"
                type="text"
                inputmode="numeric"
                maxlength="6"
                class="input input-lg code-otp-input"
                formControlName="code"
                placeholder="000000"
                autocomplete="one-time-code"
                (input)="onCodeInput($event)"
              />
            </div>

            <button
              type="submit"
              class="btn btn-primary submit-lg"
              [disabled]="
                verifyCodeForm.invalid ||
                loading() ||
                resendingCode() ||
                codeRemainingSeconds() === 0
              "
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Verificando...' : 'Verificar código' }}</span>
            </button>
          </form>

          <div class="switch-mode-row">
            <span>¿No recibiste el correo?</span>
            <button
              type="button"
              class="switch-mode-btn"
              [disabled]="resendingCode() || loading()"
              (click)="onResendVerificationCode()"
            >
              {{ resendingCode() ? 'Reenviando...' : 'Reenviar código' }}
            </button>
          </div>
        }

        <!-- ======================================================= -->
        <!-- PASO 3 REGISTRO / REANUDAR: NOMBRE DE ESPACIO DE TRABAJO -->
        <!-- ======================================================= -->
        @if (step() === 'register-workspace') {
          <div class="step-head">
            <span class="step-pill">Paso 3 de 3</span>
            <h1>Ponle nombre a tu espacio</h1>
            <p>
              Hola {{ pendingFullName() || 'bienvenido' }}, elige el nombre de tu espacio de trabajo
            </p>
          </div>

          <div class="email-chip">
            <span class="chip-mail">✓ {{ activeEmail() }}</span>
            <button
              type="button"
              class="chip-change"
              (click)="cancelPendingWorkspaceSetup()"
            >
              Usar otra cuenta
            </button>
          </div>

          @if (errorMsg()) {
            <div class="auth-error">{{ errorMsg() }}</div>
          }

          <form
            [formGroup]="workspaceSetupForm"
            (ngSubmit)="onSubmitCompleteWorkspace()"
            class="step-form"
          >
            <div class="form-field">
              <label for="sf_reg_ws_name">Nombre de tu espacio de trabajo</label>
              <input
                id="sf_reg_ws_name"
                type="text"
                class="input input-lg"
                formControlName="store_name"
                placeholder="Ej. Espacio de Maikol"
              />
            </div>

            <button
              type="submit"
              class="btn btn-primary submit-lg"
              [disabled]="workspaceSetupForm.invalid || loading()"
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Creando espacio...' : 'Crear espacio y entrar' }}</span>
            </button>
          </form>
        }

        <!-- ======================================================= -->
        <!-- VISTA INVITADO DETECTADO POR CORREO                     -->
        <!-- ======================================================= -->
        @if (step() === 'invited') {
          <div class="step-head">
            <h1>Tienes una invitación</h1>
            <p>Asigna tu contraseña para entrar como invitado</p>
          </div>

          <div class="email-chip">
            <span class="chip-mail">{{ activeEmail() }}</span>
            <button type="button" class="chip-change" (click)="goToLogin()">Cambiar</button>
          </div>

          <div class="invite-spotlight">
            <div class="inv-avatar">{{ storeInitials(invitedStoreNames()[0] || 'Espacio') }}</div>
            <div class="inv-text">
              <span class="inv-eyebrow">INVITACIÓN PENDIENTE</span>
              <strong>{{ invitedStoreNames().join(' · ') }}</strong>
            </div>
          </div>

          @if (errorMsg()) {
            <div class="auth-error">{{ errorMsg() }}</div>
          }

          <form [formGroup]="invitedForm" (ngSubmit)="onSubmitInvited()" class="step-form">
            <div class="form-field">
              <label for="sf_inv_name">Tu nombre</label>
              <input
                id="sf_inv_name"
                type="text"
                class="input input-lg"
                formControlName="full_name"
                placeholder="Tu nombre y apellido"
                autocomplete="name"
              />
            </div>

            <div class="form-field">
              <label for="sf_inv_pwd">Asignar contraseña</label>
              <div class="pwd-wrap">
                <input
                  id="sf_inv_pwd"
                  [type]="showPassword() ? 'text' : 'password'"
                  class="input input-lg pwd-input"
                  formControlName="password"
                  placeholder="Mínimo 8 caracteres (letras y números)"
                  autocomplete="new-password"
                />
                <button
                  type="button"
                  class="pwd-toggle"
                  (click)="showPassword.set(!showPassword())"
                  [attr.aria-label]="showPassword() ? 'Ocultar contraseña' : 'Ver contraseña'"
                  [title]="showPassword() ? 'Ocultar contraseña' : 'Ver contraseña'"
                >
                  @if (showPassword()) {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  } @else {
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  }
                </button>
              </div>
              <div class="pwd-rules">
                <span [class.ok]="invitedForm.controls.password.value.length >= 8">
                  {{ invitedForm.controls.password.value.length >= 8 ? '✓' : '•' }} Mínimo 8 caracteres
                </span>
                <span [class.ok]="hasUppercase(invitedForm.controls.password.value)">
                  {{ hasUppercase(invitedForm.controls.password.value) ? '✓' : '•' }} 1 mayúscula
                </span>
                <span [class.ok]="hasDigit(invitedForm.controls.password.value)">
                  {{ hasDigit(invitedForm.controls.password.value) ? '✓' : '•' }} 1 número
                </span>
              </div>
            </div>

            <button
              type="submit"
              class="btn btn-primary submit-lg"
              [disabled]="invitedForm.invalid || loading()"
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Entrando...' : 'Guardar contraseña y entrar' }}</span>
            </button>
          </form>

          <div class="alt-action">
            <button type="button" class="alt-link" (click)="switchToCreateOwnWorkspace()">
              ¿Prefieres crear tu propio espacio independiente?
            </button>
          </div>
        }

        <!-- ======================================================= -->
        <!-- PASO REGISTRO NUEVO CON GOOGLE (SOLO PIDE ESPACIO)      -->
        <!-- ======================================================= -->
        @if (step() === 'google-workspace') {
          <div class="step-head">
            <h1>Crea tu espacio</h1>
            <p>Hola {{ googleVerifiedName() }}, ponle nombre a tu espacio de trabajo</p>
          </div>

          <div class="email-chip">
            <span class="chip-mail">✓ {{ activeEmail() }}</span>
            <button type="button" class="chip-change" (click)="goToLogin()">Cambiar</button>
          </div>

          @if (errorMsg()) {
            <div class="auth-error">{{ errorMsg() }}</div>
          }

          <form
            [formGroup]="googleWorkspaceForm"
            (ngSubmit)="onSubmitGoogleWorkspace()"
            class="step-form"
          >
            <div class="form-field">
              <label for="sf_google_ws">Nombre de tu espacio</label>
              <input
                id="sf_google_ws"
                type="text"
                class="input input-lg"
                formControlName="store_name"
                placeholder="Ej. Maikol o nombre de tu espacio"
              />
            </div>

            <button
              type="submit"
              class="btn btn-primary submit-lg"
              [disabled]="googleWorkspaceForm.invalid || googleLoading()"
            >
              @if (googleLoading()) {
                <span class="sf-spinner sf-spinner-xs"></span>
              }
              <span>{{ googleLoading() ? 'Creando espacio...' : 'Crear espacio y entrar' }}</span>
            </button>
          </form>
        }

        <!-- ======================================================= -->
        <!-- SELECTOR DE ESPACIO (SI PERTENECE A 2 O MÁS ESPACIOS)   -->
        <!-- ======================================================= -->
        @if (step() === 'pick-workspace') {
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
                (click)="enterWorkspace(ws)"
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
        }
      </div>
    </div>
  `,
  styles: [`
    .saas-auth-shell {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      background:
        radial-gradient(ellipse 80% 50% at 50% -10%, rgba(13, 148, 136, 0.08), transparent),
        #f8fafc;
    }
    .saas-auth-box {
      width: 100%;
      max-width: 412px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 2.15rem 2rem;
      box-shadow:
        0 1px 2px rgba(15, 23, 42, 0.03),
        0 12px 32px -8px rgba(15, 23, 42, 0.07);
    }
    .brand-mark-wrap {
      display: flex;
      justify-content: center;
      margin-bottom: 1.25rem;
    }
    .brand-mark {
      width: 42px;
      height: 42px;
      border-radius: 11px;
      background: #0f172a;
      color: #ffffff;
      font-weight: 800;
      font-size: 0.92rem;
      letter-spacing: -0.02em;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.16);
    }
    .step-head {
      text-align: center;
      margin-bottom: 1.35rem;
    }
    .step-head h1 {
      margin: 0;
      font-size: 1.34rem;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: #0f172a;
    }
    .step-head p {
      margin: 0.35rem 0 0;
      font-size: 0.88rem;
      color: #64748b;
      line-height: 1.4;
    }
    .step-pill {
      display: inline-block;
      margin-bottom: 0.5rem;
      padding: 0.18rem 0.62rem;
      border-radius: 999px;
      background: #f0fdfa;
      border: 1px solid #ccfbf1;
      color: #0f766e;
      font-size: 0.72rem;
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .name-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.68rem;
    }
    @media (max-width: 440px) {
      .name-grid {
        grid-template-columns: 1fr;
      }
    }
    .code-timer-banner {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0.52rem 0.75rem;
      margin-bottom: 1rem;
      border-radius: 9px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      color: #475569;
      font-size: 0.81rem;
      text-align: center;
    }
    .code-timer-banner strong {
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .code-timer-banner.warn {
      background: #fffbeb;
      border-color: #fde68a;
      color: #b45309;
    }
    .code-timer-banner.warn strong {
      color: #92400e;
    }
    .code-timer-banner.expired {
      background: #fef2f2;
      border-color: #fecaca;
      color: #dc2626;
      font-weight: 500;
    }
    .code-otp-input {
      text-align: center;
      font-size: 1.4rem;
      font-weight: 700;
      letter-spacing: 0.36em;
      font-variant-numeric: tabular-nums;
      padding-left: 1.15rem;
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
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      transition: background 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
    }
    .google-btn:hover:not(:disabled) {
      background: #f8fafc;
      border-color: #94a3b8;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
    }
    .google-btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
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
      margin: 1.1rem 0;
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

    .email-chip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.48rem 0.75rem;
      margin-bottom: 1.1rem;
      border-radius: 9px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
    }
    .chip-mail {
      font-size: 0.83rem;
      font-weight: 600;
      color: #334155;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chip-change {
      border: none;
      background: transparent;
      color: #0d9488;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
      flex-shrink: 0;
    }
    .chip-change:hover {
      text-decoration: underline;
    }

    .invite-spotlight {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 0.85rem;
      margin-bottom: 1.1rem;
      border-radius: 11px;
      background: #f0fdfa;
      border: 1px solid #99f6e4;
    }
    .inv-avatar {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      background: #0d9488;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.8rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .inv-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .inv-eyebrow {
      font-size: 0.66rem;
      font-weight: 800;
      letter-spacing: 0.05em;
      color: #0f766e;
    }
    .inv-text strong {
      font-size: 0.9rem;
      color: #0f172a;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .auth-error {
      padding: 0.68rem 0.85rem;
      border-radius: 9px;
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #dc2626;
      font-size: 0.84rem;
      font-weight: 500;
      margin-bottom: 1rem;
      line-height: 1.38;
    }

    .step-form {
      display: flex;
      flex-direction: column;
      gap: 0.88rem;
    }
    .input-lg {
      padding: 0.64rem 0.82rem;
      font-size: 0.92rem;
    }
    .pwd-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .pwd-input {
      width: 100%;
      padding-right: 2.6rem;
    }
    .pwd-toggle {
      position: absolute;
      right: 0.55rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 30px;
      border: none;
      border-radius: 7px;
      background: transparent;
      color: #64748b;
      cursor: pointer;
      padding: 0;
      transition: color 0.12s ease, background 0.12s ease;
    }
    .pwd-toggle:hover {
      color: #0f172a;
      background: #f1f5f9;
    }
    .submit-lg {
      width: 100%;
      padding: 0.68rem 1rem;
      font-size: 0.9rem;
      margin-top: 0.25rem;
    }

    .switch-mode-row {
      margin-top: 1.25rem;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      font-size: 0.85rem;
      color: #64748b;
    }
    .switch-mode-btn {
      border: none;
      background: transparent;
      color: #0f172a;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      padding: 0;
    }
    .switch-mode-btn:hover {
      color: #0d9488;
      text-decoration: underline;
    }

    .alt-action {
      margin-top: 1.15rem;
      text-align: center;
    }
    .alt-link {
      border: none;
      background: transparent;
      color: #64748b;
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;
      padding: 0;
    }
    .alt-link:hover {
      color: #0f172a;
      text-decoration: underline;
    }

    .workspaces-list {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }
    .ws-row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.75rem 0.85rem;
      border-radius: 11px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      text-align: left;
      cursor: pointer;
      transition: border-color 0.14s ease, background 0.14s ease, transform 0.14s ease;
    }
    .ws-row:hover:not(:disabled) {
      border-color: #94a3b8;
      background: #f8fafc;
      transform: translateY(-1px);
    }
    .ws-avatar {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      font-size: 0.8rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .pwd-rules {
      display: flex;
      flex-wrap: wrap;
      gap: 0.65rem;
      margin-top: 0.35rem;
      font-size: 0.74rem;
      font-weight: 600;
      color: #64748b;
    }
    .pwd-rules .ok {
      color: #16a34a;
    }
    .ws-meta {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .ws-name {
      font-size: 0.9rem;
      font-weight: 600;
      color: #0f172a;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ws-role {
      font-size: 0.76rem;
      color: #64748b;
    }
    .ws-arrow {
      color: #94a3b8;
      font-weight: 600;
      font-size: 0.95rem;
    }
  `],
})
export class LoginComponent implements OnInit, OnDestroy {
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

  ngOnInit(): void {
    void this.googleIdentity.warmup();
    this.tryRestorePendingWorkspaceSetup();
  }

  ngOnDestroy(): void {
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
