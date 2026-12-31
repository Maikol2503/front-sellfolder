import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import {
  ImageOptimizationTestResult,
  ImageOutputFormat,
} from '../../core/models/settings.model';
import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { PhotoService } from '../../core/services/photo.service';
import { SettingsService } from '../../core/services/settings.service';
import { ToastService } from '../../core/services/toast.service';

type SettingsSection = 'photos' | 'general' | 'ai';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <div class="settings-page">
      <header class="page-head">
        <div>
          <h1>Configuración</h1>
          <p class="head-sub">
            Ajustes guardados por espacio de trabajo en base de datos · Preparado para futuros módulos.
          </p>
        </div>

        @if (lastUpdatedAt()) {
          <span class="saved-stamp">
            Último guardado: {{ lastUpdatedAt() | date: 'dd/MM/yyyy HH:mm' }}
          </span>
        }
      </header>

      <!-- PESTAÑAS MODULARES DE CONFIGURACIÓN (PREPARADAS PARA CRECER) -->
      <nav class="settings-tabs">
        <button
          type="button"
          class="sec-tab"
          [class.sec-active]="activeSection() === 'photos'"
          (click)="activeSection.set('photos')"
        >
          📸 Fotos y Almacenamiento
        </button>
        <button
          type="button"
          class="sec-tab"
          [class.sec-active]="activeSection() === 'general'"
          (click)="activeSection.set('general')"
        >
          🗂️ Espacio General
        </button>
        <button
          type="button"
          class="sec-tab"
          [class.sec-active]="activeSection() === 'ai'"
          (click)="activeSection.set('ai')"
        >
          ✨ Prompt de IA
        </button>
      </nav>

      @if (loading()) {
        <div class="sf-page-loader">
          <span class="sf-spinner sf-spinner-dark sf-spinner-lg"></span>
        </div>
      } @else {
        <!-- =============================================================== -->
        <!-- SECCIÓN 1: OPTIMIZACIÓN INTELIGENTE DE FOTOS SIN PERDER CALIDAD -->
        <!-- =============================================================== -->
        @if (activeSection() === 'photos') {
          <div class="photos-settings-grid">
            <form class="main-panel card" (submit)="saveSettings($event)">
              <div class="switch-banner">
                <div class="switch-info">
                  <h2>Reducción inteligente de peso sin perder calidad</h2>
                  <p>
                    Al subir fotos, SellFolder aplica filtro óptico <strong>Lanczos</strong> y
                    color completo <strong>4:4:4</strong> (igual o superior a la resolución final de
                    Vinted, Wallapop, Depop, eBay y Amazon), reduciendo hasta un <strong>90 %</strong>
                    el espacio en Cloudflare R2 sin perder nitidez en etiquetas ni costuras.
                  </p>
                </div>

                <label class="toggle-pill" [class.is-on]="enabled">
                  <input type="checkbox" name="enabled" [(ngModel)]="enabled" />
                  <span>{{ enabled ? 'Activado' : 'Desactivado' }}</span>
                </label>
              </div>

              <!-- PERFILES RÁPIDOS DE 1 CLIC -->
              <div class="block-group" [class.is-disabled]="!enabled">
                <span class="group-title">Perfiles recomendados (1 clic)</span>
                <div class="presets-grid">
                  <button
                    type="button"
                    class="preset-card"
                    [class.preset-active]="isPreset(1600, 88, 'jpeg')"
                    (click)="applyPreset(1600, 88, 'jpeg')"
                  >
                    <strong>✨ Alta nitidez Vinted (Recomendado)</strong>
                    <span>1600 px · Calidad 88 % · JPEG 4:4:4</span>
                    <small>Máxima nitidez en textos/etiquetas tras recompresión de Vinted (~300-500 KB)</small>
                  </button>

                  <button
                    type="button"
                    class="preset-card"
                    [class.preset-active]="isPreset(1200, 86, 'jpeg')"
                    (click)="applyPreset(1200, 86, 'jpeg')"
                  >
                    <strong>⚡ Marketplaces HD (1200 px)</strong>
                    <span>1200 px · Calidad 86 % · JPEG 4:4:4</span>
                    <small>Equilibrio rápido para Vinted, Wallapop y Depop (~220-380 KB)</small>
                  </button>

                  <button
                    type="button"
                    class="preset-card"
                    [class.preset-active]="isPreset(1080, 74, 'webp')"
                    (click)="applyPreset(1080, 74, 'webp')"
                  >
                    <strong>☁️ Máximo ahorro Cloud (WebP)</strong>
                    <span>1080 px · Calidad 74 % · WebP ligero</span>
                    <small>Reduce hasta ~98 % el peso (~35-65 KB/foto)</small>
                  </button>

                  <button
                    type="button"
                    class="preset-card"
                    [class.preset-active]="isPreset(2048, 88, 'jpeg')"
                    (click)="applyPreset(2048, 88, 'jpeg')"
                  >
                    <strong>🔍 Alta resolución / Zoom</strong>
                    <span>2048 px · Calidad 88 % · JPEG universal</span>
                    <small>Detalle alto para productos de lujo (~220-350 KB/foto)</small>
                  </button>
                </div>
              </div>

              <!-- AJUSTES FINOS MANUALES -->
              <div class="fine-controls" [class.is-disabled]="!enabled">
                <div class="controls-row">
                  <div class="form-field">
                    <label for="maxDim">Tamaño máximo (lado más largo)</label>
                    <select
                      id="maxDim"
                      name="maxDimensionPx"
                      class="input"
                      [(ngModel)]="maxDimensionPx"
                    >
                      <option [ngValue]="1600">1600 px (Recomendado · Alta nitidez Vinted ~300-500 KB)</option>
                      <option [ngValue]="1200">1200 px (HD estándar · Vinted / Wallapop)</option>
                      <option [ngValue]="1080">1080 px (Ligero · menor peso)</option>
                      <option [ngValue]="2048">2048 px (Ultra HD · Zoom Amazon)</option>
                      <option [ngValue]="0">Sin límite (mantener píxeles originales)</option>
                    </select>
                  </div>

                  <div class="form-field">
                    <label for="outFmt">Formato de salida</label>
                    <select
                      id="outFmt"
                      name="outputFormat"
                      class="input"
                      [(ngModel)]="outputFormat"
                    >
                      <option value="jpeg">JPEG universal (.jpg · 100 % compatible Vinted/eBay)</option>
                      <option value="webp">WebP moderno (.webp · 25 % menos peso)</option>
                      <option value="original">Mantener formato original (JPG / PNG / WEBP)</option>
                    </select>
                  </div>
                </div>

                <div class="quality-box">
                  <div class="quality-head">
                    <label for="qualRange">Calidad visual de compresión</label>
                    <span class="quality-badge">
                      {{ quality }} % · {{ qualityHint() }}
                    </span>
                  </div>
                  <input
                    id="qualRange"
                    type="range"
                    min="55"
                    max="95"
                    step="1"
                    name="quality"
                    class="quality-slider"
                    [(ngModel)]="quality"
                  />
                  <div class="slider-marks">
                    <span>55 % (Ultraligero ~40 KB)</span>
                    <span>76 % (Estilo Vinted ~60 KB)</span>
                    <span>95 % (Archivo grande)</span>
                  </div>
                </div>
              </div>

              <div class="save-bar">
                <button type="submit" class="btn btn-primary" [disabled]="saving()">
                  @if (saving()) {
                    <span class="sf-spinner sf-spinner-xs"></span>
                  }
                  <span>{{ saving() ? 'Guardando...' : '💾 Guardar configuración de fotos' }}</span>
                </button>
              </div>
            </form>

            <!-- PANEL DERECHO: SIMULADOR / PROBADOR EN VIVO CON UNA FOTO REAL -->
            <aside class="tester-panel card">
              <div class="tester-head">
                <h3>🧪 Probador de calidad en vivo</h3>
                <p>
                  Sube una foto de prueba para ver exactamente cuánto baja su peso y comprobar su
                  nitidez con los ajustes de la izquierda (no se guarda en R2).
                </p>
              </div>

              <label class="tester-dropzone">
                <span>📤 Elegir o soltar una foto de prueba</span>
                <small>Prueba con una foto original del móvil de 4 MB - 10 MB</small>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  (change)="onTestFilePicked($event)"
                  hidden
                />
              </label>

              @if (testingImage()) {
                <div class="test-status">
                  <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                  <span>Procesando muestra...</span>
                </div>
              }

              @if (testResult(); as res) {
                <div class="result-card">
                  <div class="savings-banner">
                    <div>
                      <span class="sav-label">Ahorro conseguido</span>
                      <strong class="sav-pct">-{{ res.savings_percent }} %</strong>
                    </div>
                    <span class="badge badge-success">
                      -{{ formatBytes(res.saved_bytes) }}
                    </span>
                  </div>

                  <div class="compare-grid">
                    <div class="cmp-col">
                      <span class="cmp-tag">ANTES (Original)</span>
                      <strong>{{ formatBytes(res.original_size_bytes) }}</strong>
                      <small>{{ res.original_width }} × {{ res.original_height }} px</small>
                    </div>

                    <div class="cmp-col after">
                      <span class="cmp-tag">DESPUÉS (.{{ res.output_extension }})</span>
                      <strong>{{ formatBytes(res.optimized_size_bytes) }}</strong>
                      <small>{{ res.optimized_width }} × {{ res.optimized_height }} px</small>
                    </div>
                  </div>

                  <div class="preview-frame">
                    <img [src]="res.preview_data_url" alt="Vista previa optimizada" />
                  </div>

                  @if (lastTestedFile) {
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm full-w"
                      [disabled]="testingImage()"
                      (click)="retestCurrentSample()"
                    >
                      ↻ Volver a probar con los ajustes actuales
                    </button>
                  }
                </div>
              }
            </aside>
          </div>
        }

        <!-- =============================================================== -->
        <!-- SECCIÓN 2: DATOS GENERALES DE LA TIENDA                         -->
        <!-- =============================================================== -->
        @if (activeSection() === 'general') {
          <form class="general-panel card" (submit)="saveGeneralSettings($event)">
            <h2>Datos de tu cuenta y espacio</h2>
            <p class="panel-desc">
              Tu nombre de usuario aparece en ventas, envíos y actividad; el nombre del espacio identifica tu tienda.
            </p>

            <div class="form-field max-420">
              <label for="usrName">Tu nombre de usuario</label>
              <input
                id="usrName"
                type="text"
                class="input"
                name="userFullName"
                [(ngModel)]="userFullName"
                minlength="2"
                maxlength="120"
                required
              />
            </div>

            <div class="form-field max-420">
              <label for="stName">Nombre del espacio</label>
              <input
                id="stName"
                type="text"
                class="input"
                name="storeName"
                [(ngModel)]="storeName"
                minlength="2"
                maxlength="120"
                required
              />
            </div>

            <div class="save-bar">
              <button type="submit" class="btn btn-primary" [disabled]="saving()">
                {{ saving() ? 'Guardando...' : '💾 Guardar cambios' }}
              </button>
            </div>
          </form>

          <!-- ZONA PELIGROSA: ELIMINAR ESPACIO DEFINITIVAMENTE -->
          <section class="danger-panel card">
            <div class="danger-head">
              <div>
                <h2>Eliminar espacio de trabajo</h2>
                <p class="panel-desc">
                  Esta acción elimina de forma permanente el espacio
                  <strong>{{ savedStoreName || storeName }}</strong>, todas sus fotos almacenadas en
                  la nube, productos, carpetas, descripciones, invitaciones y conexiones de invitados.
                  No se puede deshacer.
                </p>
              </div>

              @if (!deleteConfirmOpen()) {
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  (click)="openDeleteConfirm()"
                >
                  🗑️ Eliminar espacio
                </button>
              }
            </div>

            @if (deleteConfirmOpen()) {
              <div class="danger-confirm-box">
                <label for="confirmWsDelete">
                  Para confirmar, escribe exactamente
                  <strong>{{ savedStoreName || storeName }}</strong>:
                </label>
                <div class="danger-confirm-row">
                  <input
                    id="confirmWsDelete"
                    type="text"
                    class="input"
                    name="confirmDeleteText"
                    [(ngModel)]="confirmDeleteText"
                    [placeholder]="savedStoreName || storeName"
                    [disabled]="deletingWorkspace()"
                  />
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    [disabled]="deletingWorkspace()"
                    (click)="cancelDeleteConfirm()"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    [disabled]="deletingWorkspace() || !canConfirmWorkspaceDelete()"
                    (click)="confirmDeleteWorkspace()"
                  >
                    @if (deletingWorkspace()) {
                      <span class="sf-spinner sf-spinner-xs"></span>
                    }
                    <span>
                      {{ deletingWorkspace() ? 'Eliminando...' : 'Eliminar definitivamente' }}
                    </span>
                  </button>
                </div>
              </div>
            }
          </section>
        }

        <!-- =============================================================== -->
        <!-- SECCIÓN 3: PROMPT DE IA PERSONALIZADO POR TIENDA                -->
        <!-- =============================================================== -->
        @if (activeSection() === 'ai') {
          <form class="general-panel card" (submit)="saveAiPrompt($event)">
            <div class="ai-prompt-head">
              <div>
                <h2>Prompt de IA para generar títulos y descripciones</h2>
                <p class="panel-desc">
                  Este prompt se guarda en base de datos de forma independiente para tu espacio
                  (<strong>{{ storeName || 'este espacio' }}</strong>). Al pulsar
                  <strong>✨ Generar título y descripción con IA</strong> en una carpeta, se envía una única
                  consulta con las fotos de esa carpeta siguiendo estas reglas.
                </p>
              </div>

              @if (isDefaultAiPrompt()) {
                <span class="badge badge-neutral">Usando prompt por defecto</span>
              } @else {
                <span class="badge badge-success">Prompt personalizado activo</span>
              }
            </div>

            <div class="form-field">
              <div class="prompt-label-row">
                <label for="aiPromptBox">Instrucciones del sistema (Prompt)</label>
                <small class="char-counter">{{ aiPrompt.length }} / 25000 caracteres</small>
              </div>
              <textarea
                id="aiPromptBox"
                name="aiPrompt"
                rows="22"
                maxlength="25000"
                class="input ai-prompt-textarea"
                [(ngModel)]="aiPrompt"
                placeholder="Escribe aquí las instrucciones para que la IA redacte el título y la descripción..."
              ></textarea>
              <small class="prompt-tip">
                Consejo: La primera línea antes del primer salto en blanco se colocará como
                <strong>Título</strong>, y el resto del contenido como <strong>Descripción</strong>.
              </small>
            </div>

            <div class="save-bar ai-actions-bar">
              <button
                type="button"
                class="btn btn-secondary"
                [disabled]="saving() || isPromptEqualToDefault()"
                (click)="restoreDefaultAiPrompt()"
              >
                ↺ Restaurar prompt por defecto
              </button>

              <button type="submit" class="btn btn-primary" [disabled]="saving() || !aiPrompt.trim()">
                @if (saving()) {
                  <span class="sf-spinner sf-spinner-xs"></span>
                }
                <span>{{ saving() ? 'Guardando...' : '💾 Guardar prompt de este espacio' }}</span>
              </button>
            </div>
          </form>
        }
      }
    </div>
  `,
  styles: [`
    .settings-page {
      max-width: 1140px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }
    .page-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .page-head h1 {
      margin: 0;
      font-size: 1.4rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .head-sub {
      margin: 0.2rem 0 0;
      font-size: 0.84rem;
      color: var(--text-muted);
    }
    .saved-stamp {
      font-size: 0.78rem;
      color: var(--text-muted);
    }
    .settings-tabs {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 0.2rem;
      background: var(--bg-subtle);
      padding: 0.22rem;
      border-radius: var(--radius-pill);
      align-self: flex-start;
    }
    .sec-tab {
      border: none;
      background: transparent;
      padding: 0.42rem 0.95rem;
      border-radius: var(--radius-pill);
      font-size: 0.84rem;
      font-weight: 600;
      color: var(--text-secondary);
      cursor: pointer;
    }
    .sec-active {
      background: var(--selected-bg);
      color: var(--selected-text);
      box-shadow: none;
    }
    .loading-box {
      padding: 2.5rem;
      text-align: center;
      color: var(--text-muted);
    }

    .photos-settings-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 355px;
      gap: 1.2rem;
      align-items: start;
    }
    .main-panel,
    .tester-panel,
    .general-panel {
      padding: 0.25rem 0;
      border: none;
      box-shadow: none;
      background: transparent;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }
    .settings-page .input {
      border: 1.5px solid transparent;
      background: var(--bg-card);
      border-radius: var(--radius-md);
      padding: 0.6rem 0.78rem;
    }
    .settings-page .input:focus {
      background: var(--bg-surface);
      border-color: var(--brand);
      box-shadow: none;
    }
    .switch-banner {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 1rem;
      padding-bottom: 1.1rem;
      border-bottom: 1px solid var(--border-subtle);
    }
    .switch-info h2,
    .general-panel h2 {
      margin: 0 0 0.3rem;
      font-size: 1.05rem;
      font-weight: 700;
    }
    .switch-info p,
    .panel-desc {
      margin: 0;
      font-size: 0.84rem;
      line-height: 1.48;
      color: var(--text-secondary);
    }
    .toggle-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.45rem 0.85rem;
      border-radius: 999px;
      background: var(--bg-subtle);
      border: 1px solid var(--border-color);
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--text-secondary);
      cursor: pointer;
      flex-shrink: 0;
    }
    .toggle-pill.is-on {
      background: #dcfce7;
      border-color: #86efac;
      color: #166534;
    }
    .toggle-pill input {
      accent-color: #16a34a;
      margin: 0;
    }

    .is-disabled {
      opacity: 0.48;
      pointer-events: none;
    }
    .group-title {
      display: block;
      font-size: 0.75rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 0.6rem;
    }
    .presets-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.65rem;
    }
    .preset-card {
      text-align: left;
      padding: 0.85rem 0.95rem;
      border-radius: var(--radius-lg);
      border: none;
      background: var(--bg-card);
      display: flex;
      flex-direction: column;
      gap: 0.22rem;
      cursor: pointer;
      transition: background 0.12s ease;
    }
    .preset-card:hover {
      background: var(--bg-card-hover);
    }
    .preset-card.preset-active {
      background: var(--selected-bg);
      color: var(--selected-text);
      box-shadow: none;
    }
    .preset-card strong {
      font-size: 0.85rem;
      color: var(--text-primary);
    }
    .preset-card span {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--brand-hover);
    }
    .preset-card small {
      font-size: 0.74rem;
      color: var(--text-muted);
      line-height: 1.35;
    }

    .fine-controls {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .controls-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.85rem;
    }
    .quality-box {
      padding: 0.95rem 1rem;
      border-radius: var(--radius-lg);
      background: var(--bg-card);
      border: none;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .quality-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .quality-head label {
      font-size: 0.8rem;
      font-weight: 700;
      color: var(--text-secondary);
    }
    .quality-badge {
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--brand-hover);
      background: #ffffff;
      border: 1px solid var(--border-color);
      padding: 0.18rem 0.55rem;
      border-radius: 999px;
    }
    .quality-slider {
      width: 100%;
      accent-color: var(--brand);
      cursor: pointer;
    }
    .slider-marks {
      display: flex;
      justify-content: space-between;
      font-size: 0.72rem;
      color: var(--text-muted);
    }
    .save-bar {
      display: flex;
      justify-content: flex-end;
      padding-top: 0.4rem;
    }

    /* PROBADOR EN VIVO */
    .tester-head h3 {
      margin: 0 0 0.25rem;
      font-size: 0.98rem;
    }
    .tester-head p {
      margin: 0;
      font-size: 0.8rem;
      color: var(--text-muted);
      line-height: 1.42;
    }
    .tester-dropzone {
      border: none;
      border-radius: var(--radius-lg);
      padding: 1.25rem 0.95rem;
      background: var(--bg-card);
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      cursor: pointer;
    }
    .tester-dropzone:hover {
      background: var(--brand-soft);
    }
    .tester-dropzone span {
      font-size: 0.84rem;
      font-weight: 700;
      color: var(--text-primary);
    }
    .tester-dropzone small {
      font-size: 0.74rem;
      color: var(--text-muted);
    }
    .test-status {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text-secondary);
    }
    .result-card {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .savings-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.7rem 0.85rem;
      border-radius: 9px;
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
    }
    .sav-label {
      display: block;
      font-size: 0.71rem;
      font-weight: 700;
      text-transform: uppercase;
      color: #166534;
    }
    .sav-pct {
      font-size: 1.2rem;
      color: #15803d;
    }
    .compare-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.55rem;
    }
    .cmp-col {
      padding: 0.6rem 0.7rem;
      border-radius: 8px;
      background: var(--bg-app);
      border: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 0.12rem;
    }
    .cmp-col.after {
      background: var(--bg-surface);
      border-color: var(--brand-soft);
    }
    .cmp-tag {
      font-size: 0.67rem;
      font-weight: 800;
      color: var(--text-muted);
    }
    .cmp-col strong {
      font-size: 0.92rem;
    }
    .cmp-col small {
      font-size: 0.72rem;
      color: var(--text-muted);
    }
    .preview-frame {
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid var(--border-color);
      background: #f1f5f9;
      max-height: 260px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .preview-frame img {
      width: 100%;
      height: 100%;
      max-height: 260px;
      object-fit: contain;
      display: block;
    }
    .btn-sm {
      padding: 0.44rem 0.75rem;
      font-size: 0.8rem;
    }
    .full-w {
      width: 100%;
    }
    .max-420 {
      max-width: 420px;
    }
    .danger-panel {
      padding: 1.35rem;
      border-color: #fecaca;
      background: #fffafa;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .danger-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 1rem;
    }
    .danger-head h2 {
      margin: 0 0 0.3rem;
      font-size: 1.02rem;
      font-weight: 700;
      color: #991b1b;
    }
    .danger-confirm-box {
      padding-top: 0.9rem;
      border-top: 1px solid #fecaca;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .danger-confirm-box label {
      font-size: 0.84rem;
      color: var(--text-primary);
    }
    .danger-confirm-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.6rem;
    }
    .danger-confirm-row .input {
      flex: 1;
      min-width: 220px;
      max-width: 360px;
    }

    .ai-prompt-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .prompt-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .char-counter {
      font-size: 0.74rem;
      color: var(--text-muted);
    }
    .ai-prompt-textarea {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.82rem;
      line-height: 1.5;
      resize: vertical;
      min-height: 360px;
    }
    .prompt-tip {
      font-size: 0.76rem;
      color: var(--text-muted);
      line-height: 1.4;
    }
    .ai-actions-bar {
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.65rem;
    }

    @media (max-width: 1024px) {
      .photos-settings-grid {
        grid-template-columns: 1fr;
      }
      .presets-grid,
      .controls-row {
        grid-template-columns: 1fr;
      }
    }

    @media (max-width: 980px) {
      .settings-page {
        background: #ffffff;
        padding: 0.75rem 0.9rem 2.2rem;
        min-height: calc(100vh - 54px);
        gap: 0.95rem;
      }
      .page-head h1 {
        font-size: 1.15rem;
      }
      .settings-tabs {
        background: var(--bg-subtle);
        border-radius: var(--radius-pill);
      }
      .main-panel,
      .tester-panel,
      .general-panel {
        border: none;
        box-shadow: none;
        background: transparent;
        padding: 0;
      }
      .danger-panel {
        border: none;
        box-shadow: none;
        background: #fef2f2;
        border-radius: 16px;
        padding: 0.95rem;
      }
      .preset-card,
      .result-card {
        border: none;
        border-radius: var(--radius-lg);
        background: var(--bg-card);
      }
      .preset-card.preset-active {
        background: var(--selected-bg);
        color: var(--selected-text);
        outline: none;
      }
      .settings-page .input {
        border: 1.5px solid transparent;
        background: var(--bg-card);
        border-radius: var(--radius-md);
        padding: 0.6rem 0.78rem;
      }
      .settings-page .input:focus {
        background: var(--bg-surface);
        border-color: var(--brand);
        box-shadow: none;
      }
    }
  `],
})
export class SettingsComponent implements OnInit {
  private readonly settingsService = inject(SettingsService);
  private readonly auth = inject(AuthService);
  private readonly photoService = inject(PhotoService);
  private readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly activeSection = signal<SettingsSection>('photos');
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly lastUpdatedAt = signal<string | null>(null);

  readonly testingImage = signal(false);
  readonly testResult = signal<ImageOptimizationTestResult | null>(null);
  lastTestedFile: File | null = null;

  readonly deleteConfirmOpen = signal(false);
  readonly deletingWorkspace = signal(false);
  savedStoreName = '';
  confirmDeleteText = '';

  userFullName = '';
  storeName = '';
  enabled = true;
  maxDimensionPx = 1600;
  quality = 88;
  outputFormat: ImageOutputFormat = 'jpeg';

  aiPrompt = '';
  defaultAiPrompt = '';
  readonly isDefaultAiPrompt = signal(true);

  ngOnInit(): void {
    this.userFullName = this.auth.user()?.full_name || '';
    this.settingsService.getSettings().subscribe({
      next: (cfg) => {
        this.storeName = cfg.store_name;
        this.savedStoreName = cfg.store_name;
        this.enabled = cfg.image_optimization_enabled;
        this.maxDimensionPx = cfg.image_max_dimension_px;
        this.quality = cfg.image_quality;
        this.outputFormat = cfg.image_output_format;
        this.aiPrompt = cfg.ai_prompt || '';
        this.defaultAiPrompt = cfg.default_ai_prompt || '';
        this.isDefaultAiPrompt.set(cfg.is_default_ai_prompt);
        this.lastUpdatedAt.set(cfg.updated_at);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.toast.error('No se pudo cargar la configuración del espacio.');
      },
    });
  }

  isPreset(px: number, qual: number, fmt: ImageOutputFormat): boolean {
    return this.maxDimensionPx === px && this.quality === qual && this.outputFormat === fmt;
  }

  applyPreset(px: number, qual: number, fmt: ImageOutputFormat): void {
    this.enabled = true;
    this.maxDimensionPx = px;
    this.quality = qual;
    this.outputFormat = fmt;
    if (this.lastTestedFile) {
      this.retestCurrentSample();
    }
  }

  qualityHint(): string {
    if (this.quality >= 85 && this.quality <= 92) {
      return 'Alta nitidez 4:4:4 (~300-500 KB, ideal para Vinted)';
    }
    if (this.quality >= 82 && this.quality < 85) {
      return 'Buena nitidez 4:4:4 (~200-350 KB)';
    }
    if (this.quality > 92) {
      return 'Fidelidad máxima (archivo más pesado)';
    }
    return 'Compresión alta (puede perder nitidez al resubir a Vinted)';
  }

  async saveGeneralSettings(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving()) return;

    const cleanUser = this.userFullName.trim();
    const cleanStore = this.storeName.trim();
    if (cleanUser.length < 2) {
      this.toast.error('El nombre de usuario debe tener al menos 2 caracteres.');
      return;
    }
    if (cleanStore.length < 2) {
      this.toast.error('El nombre del espacio debe tener al menos 2 caracteres.');
      return;
    }

    this.saving.set(true);
    try {
      const updated = await firstValueFrom(
        this.settingsService.updateSettings({ store_name: cleanStore })
      );
      this.savedStoreName = updated.store_name;
      this.storeName = updated.store_name;
      this.lastUpdatedAt.set(updated.updated_at);

      if (cleanUser !== (this.auth.user()?.full_name || '').trim()) {
        const me = await firstValueFrom(this.auth.updateProfile(cleanUser));
        this.userFullName = me.user.full_name;
      } else {
        await firstValueFrom(this.auth.loadMe());
      }

      this.toast.success('Nombre de usuario y espacio guardados.');
    } catch (err: unknown) {
      const detail =
        err instanceof HttpErrorResponse
          ? err.error?.detail
          : null;
      this.toast.error(detail || 'No se pudieron guardar los cambios.');
    } finally {
      this.saving.set(false);
    }
  }

  saveSettings(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;

    this.saving.set(true);
    this.settingsService
      .updateSettings({
        store_name: this.storeName.trim() || undefined,
        image_optimization_enabled: this.enabled,
        image_max_dimension_px: this.maxDimensionPx,
        image_quality: this.quality,
        image_output_format: this.outputFormat,
      })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.savedStoreName = updated.store_name;
          this.lastUpdatedAt.set(updated.updated_at);
          this.toast.success('Configuración guardada en la base de datos.');
        },
        error: (err: HttpErrorResponse) => {
          this.saving.set(false);
          this.toast.error(err.error?.detail || 'No se pudo guardar la configuración.');
        },
      });
  }

  isPromptEqualToDefault(): boolean {
    return this.isDefaultAiPrompt() && this.aiPrompt.trim() === this.defaultAiPrompt.trim();
  }

  saveAiPrompt(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;

    const cleaned = this.aiPrompt.trim();
    if (!cleaned) return;

    this.saving.set(true);
    this.settingsService
      .updateSettings({ ai_custom_prompt: cleaned })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.aiPrompt = updated.ai_prompt;
          this.defaultAiPrompt = updated.default_ai_prompt;
          this.isDefaultAiPrompt.set(updated.is_default_ai_prompt);
          this.lastUpdatedAt.set(updated.updated_at);
          this.toast.success('Prompt de IA guardado para este espacio.');
        },
        error: (err: HttpErrorResponse) => {
          this.saving.set(false);
          this.toast.error(err.error?.detail || 'No se pudo guardar el prompt de IA.');
        },
      });
  }

  restoreDefaultAiPrompt(): void {
    if (this.saving()) return;

    this.saving.set(true);
    this.settingsService
      .updateSettings({ reset_ai_prompt_to_default: true })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.aiPrompt = updated.ai_prompt;
          this.defaultAiPrompt = updated.default_ai_prompt;
          this.isDefaultAiPrompt.set(updated.is_default_ai_prompt);
          this.lastUpdatedAt.set(updated.updated_at);
          this.toast.success('Prompt por defecto restaurado.');
        },
        error: (err: HttpErrorResponse) => {
          this.saving.set(false);
          this.toast.error(err.error?.detail || 'No se pudo restaurar el prompt por defecto.');
        },
      });
  }

  onTestFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.lastTestedFile = file;
    this.runSampleTest(file);
    input.value = '';
  }

  retestCurrentSample(): void {
    if (this.lastTestedFile) {
      this.runSampleTest(this.lastTestedFile);
    }
  }

  private runSampleTest(file: File): void {
    this.testingImage.set(true);
    this.settingsService
      .testImageOptimization(file, {
        enabled: this.enabled,
        max_dimension_px: this.maxDimensionPx,
        quality: this.quality,
        output_format: this.outputFormat,
      })
      .subscribe({
        next: (res) => {
          this.testingImage.set(false);
          this.testResult.set(res);
        },
        error: (err: HttpErrorResponse) => {
          this.testingImage.set(false);
          this.toast.error(err.error?.detail || 'No se pudo procesar la foto de prueba.');
        },
      });
  }

  formatBytes(bytes: number): string {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(0)} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
  }

  openDeleteConfirm(): void {
    this.confirmDeleteText = '';
    this.deleteConfirmOpen.set(true);
  }

  cancelDeleteConfirm(): void {
    this.confirmDeleteText = '';
    this.deleteConfirmOpen.set(false);
  }

  canConfirmWorkspaceDelete(): boolean {
    const target = (this.savedStoreName || this.storeName).trim();
    return !!target && this.confirmDeleteText.trim() === target;
  }

  confirmDeleteWorkspace(): void {
    if (this.deletingWorkspace() || !this.canConfirmWorkspaceDelete()) return;

    this.deletingWorkspace.set(true);
    this.settingsService.deleteWorkspace().subscribe({
      next: (res) => {
        this.deletingWorkspace.set(false);
        this.photoService.clearBlobCache();

        if (res.switched_auth) {
          this.auth.applyAuthResponse(res.switched_auth);
          this.notifications.refreshUnreadCount();
          this.toast.success(
            `Espacio eliminado. Cambiado a "${res.switched_auth.active_tenant.name}".`
          );
          void this.router.navigate(['/']);
          return;
        }

        this.notifications.resetLocalCount();
        this.auth.clearSessionAndRedirect();
        this.toast.success('Espacio de trabajo y todos sus datos eliminados definitivamente.');
      },
      error: (err: HttpErrorResponse) => {
        this.deletingWorkspace.set(false);
        this.toast.error(err.error?.detail || 'No se pudo eliminar el espacio de trabajo.');
      },
    });
  }
}
