import { DatePipe, Location, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, firstValueFrom } from 'rxjs';

import {
  ProductDetail,
  ProductStatus,
  Photo,
  Folder,
  UpdateProductRequest,
} from '../../../core/models/catalog.model';
import { AuthService } from '../../../core/services/auth.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { PhotoService } from '../../../core/services/photo.service';
import { ToastService } from '../../../core/services/toast.service';
import { PhotoLightboxComponent } from '../../../shared/components/photo-lightbox/photo-lightbox.component';
import { SecureImgComponent } from '../../../shared/components/secure-img/secure-img.component';

interface PendingPhotoUpload {
  tempId: string;
  folderId: string | null;
  previewUrl: string;
  filename: string;
  file: File;
}

@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [RouterLink, FormsModule, DatePipe, NgTemplateOutlet, SecureImgComponent, PhotoLightboxComponent],
  template: `
    @if (loading()) {
      <div class="sf-page-loader">
        <span class="sf-spinner sf-spinner-dark sf-spinner-lg"></span>
      </div>
    } @else if (!garment()) {
      <div class="state-box card">
        <p>No se encontró este producto.</p>
        <a routerLink="/" class="btn btn-secondary">← Volver a Productos</a>
      </div>
    } @else {
      <!-- BARRA SUPERIOR DEL PRODUCTO -->
      <header class="garment-topbar">
        <div class="topbar-left">
          <button
            type="button"
            class="back-link"
            title="Volver a Productos"
            aria-label="Volver"
            (click)="onBackClick()"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div class="garment-heading">
            @if (editingInlineCode()) {
              <form class="inline-code-form" (submit)="saveInlineCode($event)">
                <input
                  id="inline-code-input"
                  type="text"
                  class="inline-code-input"
                  [(ngModel)]="inlineCodeDraft"
                  name="inlineCode"
                  placeholder="Ej. 1234"
                  maxlength="64"
                  (keydown.escape)="cancelInlineCode()"
                />
                <button
                  type="submit"
                  class="inline-code-btn is-save"
                  [disabled]="savingInlineCode()"
                  title="Guardar código"
                >
                  @if (savingInlineCode()) {
                    <span class="sf-spinner sf-spinner-xs"></span>
                  } @else {
                    ✓
                  }
                </button>
                <button
                  type="button"
                  class="inline-code-btn"
                  [disabled]="savingInlineCode()"
                  (click)="cancelInlineCode()"
                  title="Cancelar"
                >
                  ✕
                </button>
              </form>
            } @else {
              @if (garment()!.code) {
                <span
                  class="code-heading"
                  [class.is-clickable]="auth.hasPermission('can_edit')"
                  (click)="auth.hasPermission('can_edit') && startInlineCode()"
                  title="Clic para cambiar código"
                >
                  <span>#{{ garment()!.code }}</span>
                  @if (auth.hasPermission('can_edit')) {
                    <svg class="edit-pencil" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  }
                </span>
              } @else if (auth.hasPermission('can_edit')) {
                <h1
                  class="assign-code-hint"
                  (click)="startInlineCode()"
                  title="Clic para asignar un código al producto"
                >
                  <span>Asigna un código</span>
                  <svg class="edit-pencil" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                </h1>
              }
            }
            @if (garment()!.status === 'sold') {
              <span class="badge badge-danger">VENDIDO</span>
            } @else {
              <span class="badge badge-success desktop-only-badge">Disponible</span>
            }
          </div>
        </div>

        <div class="topbar-actions desktop-topbar-actions">
          @if ((auth.hasPermission('can_take') || auth.hasPermission('can_edit')) && !garment()!.id.startsWith('draft-')) {
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              [disabled]="togglingSold()"
              (click)="toggleSoldStatus()"
            >
              @if (togglingSold()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              }
              <span>{{ garment()!.status === 'sold' ? '↺ Marcar disponible' : '💰 Marcar vendido' }}</span>
            </button>
          }
          @if (auth.hasPermission('can_delete') && !garment()!.id.startsWith('draft-')) {
            <button
              type="button"
              class="btn btn-danger trash-icon-btn"
              [disabled]="trashingGarment()"
              title="Eliminar producto"
              aria-label="Eliminar producto"
              (click)="trashWholeGarment()"
            >
              @if (trashingGarment()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              } @else {
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  <path d="M10 11v6" />
                  <path d="M14 11v6" />
                  <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                </svg>
              }
            </button>
          }
        </div>

        <div class="topbar-right-controls">
          @if (auth.hasPermission('can_edit') || auth.hasPermission('can_create')) {
            <div class="mobile-topbar-save">
              <button
                type="button"
                class="btn btn-secondary btn-sm mobile-save-btn save-details-btn"
                [class.is-unchanged]="!hasAnyPendingChanges() && !savingFicha()"
                [disabled]="savingFicha() || !hasAnyPendingChanges()"
                [title]="
                  hasAnyPendingChanges()
                    ? 'Guardar cambios y seguir aquí'
                    : 'No hay fotos ni detalles pendientes por guardar'
                "
                (click)="saveFicha(undefined, false, false)"
              >
                @if (savingFicha()) {
                  <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                }
                <span>{{ savingFicha() ? 'Guardando...' : 'Guardar' }}</span>
              </button>
              <button
                type="button"
                class="btn btn-primary btn-sm mobile-save-btn save-details-btn"
                [class.is-unchanged]="!hasAnyPendingChanges() && !savingFicha()"
                [disabled]="savingFicha() || !hasAnyPendingChanges()"
                [title]="
                  hasAnyPendingChanges()
                    ? 'Guardar cambios y volver al catálogo'
                    : 'No hay fotos ni detalles pendientes por guardar'
                "
                (click)="saveFicha(undefined, false, true)"
              >
                @if (savingFicha()) {
                  <span class="sf-spinner sf-spinner-xs"></span>
                }
                <span>{{ savingFicha() ? 'Guardando...' : 'Guardar y salir' }}</span>
              </button>
            </div>
          }

          <!-- Acciones (botón 3 puntos a la derecha del todo) -->
          <div class="m-sf-top-actions" (click)="$event.stopPropagation()">
            <button
              type="button"
              class="m-sf-icon-btn"
              aria-label="Más opciones"
              title="Más opciones"
              (click)="toggleMobileActionsMenu($event)"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="12" cy="5" r="1.9" />
                <circle cx="12" cy="12" r="1.9" />
                <circle cx="12" cy="19" r="1.9" />
              </svg>
            </button>

            @if (mobileActionsMenuOpen()) {
              <div class="m-sf-popover">
                @if (auth.hasPermission('can_edit') && activeGroup()) {
                  <button
                    type="button"
                    class="m-sf-menu-item"
                    (click)="onMobileRenameActiveFolder($event)"
                  >
                    <span>✎ Renombrar carpeta</span>
                  </button>
                }
                @if (canShowAutoSplit()) {
                  <button
                    type="button"
                    class="m-sf-menu-item"
                    [disabled]="distributing()"
                    (click)="mobileActionsMenuOpen.set(false); autoDistributeCurrentGroupPhotos()"
                  >
                    <span>🪄 Repartir fotos en carpetas</span>
                  </button>
                }
                @if ((auth.hasPermission('can_take') || auth.hasPermission('can_edit')) && !garment()!.id.startsWith('draft-')) {
                  <button
                    type="button"
                    class="m-sf-menu-item"
                    [disabled]="togglingSold()"
                    (click)="mobileActionsMenuOpen.set(false); toggleSoldStatus()"
                  >
                    <span>{{ garment()!.status === 'sold' ? '↺ Marcar disponible' : '💰 Marcar vendido' }}</span>
                  </button>
                }
                @if (activeGroup() && groups().length > 1 && auth.hasPermission('can_delete') && !activeGroup()!.id.startsWith('draft-')) {
                  <button
                    type="button"
                    class="m-sf-menu-item is-danger"
                    (click)="mobileActionsMenuOpen.set(false); onCloseGroupTab(activeGroup()!, $event)"
                  >
                    <span>Cerrar carpeta actual</span>
                  </button>
                }
                @if (auth.hasPermission('can_delete') && !garment()!.id.startsWith('draft-')) {
                  <button
                    type="button"
                    class="m-sf-menu-item is-danger"
                    [disabled]="trashingGarment()"
                    (click)="mobileActionsMenuOpen.set(false); trashWholeGarment()"
                  >
                    <span>🗑 Eliminar producto</span>
                  </button>
                }
              </div>
            }
          </div>
        </div>
      </header>

      <!-- =================================================================== -->
      <!-- VENTANA ESTILO GOOGLE CHROME: CARPETA 1 POR DEFECTO + NUEVAS PESTAÑAS -->
      <!-- =================================================================== -->
      <div class="chrome-shell">
        <!-- 1. BARRA DE VIÑETAS / PESTAÑAS ARRIBA ESTILO GOOGLE CHROME -->
        <div class="chrome-tabstrip" role="tablist">
          <div class="chrome-tabs-track">
            @for (grp of groups(); track grp.id) {
              <div
                role="tab"
                tabindex="0"
                class="chrome-tab"
                [class.is-active]="activeGroup()?.id === grp.id"
                [class.is-drop-target]="hoveredDropTarget() === grp.id"
                (click)="selectGroupTab(grp)"
                (keydown.enter)="editingGroupId() !== grp.id && selectGroupTab(grp)"
                (dragover)="onTabDragOver($event, grp.id)"
                (dragleave)="onTabDragLeave(grp.id)"
                (drop)="onDropOntoTab($event, grp)"
                [title]="
                  groupDisplayName(grp) +
                  (grp.is_taken
                    ? grp.is_published
                      ? ' · Apartada y ya publicada'
                      : ' · Apartada (pendiente por publicar)'
                    : ' · Libre para publicar')
                "
              >
                <span
                  class="tab-dot"
                  [class.dot-free]="!grp.is_taken"
                  [class.dot-taken]="grp.is_taken && !grp.is_published"
                  [class.dot-published]="grp.is_taken && grp.is_published"
                ></span>

                @if (editingGroupId() === grp.id) {
                  <input
                    [id]="'tab-rename-' + grp.id"
                    type="text"
                    class="tab-rename-input"
                    [placeholder]="'Carpeta ' + grp.folder_number"
                    [(ngModel)]="inlineGroupNameDraft"
                    [disabled]="savingGroupName()"
                    maxlength="60"
                    (click)="$event.stopPropagation()"
                    (keydown.enter)="saveEditingGroupName(grp, $event)"
                    (keydown.escape)="cancelEditingGroupName($event)"
                  />
                  <button
                    type="button"
                    class="tab-action-btn is-save"
                    title="Guardar nombre"
                    [disabled]="savingGroupName()"
                    (mousedown)="$event.preventDefault()"
                    (click)="saveEditingGroupName(grp, $event)"
                  >
                    @if (savingGroupName()) {
                      <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                    } @else {
                      ✓
                    }
                  </button>
                  <button
                    type="button"
                    class="tab-action-btn is-cancel"
                    title="Cancelar"
                    [disabled]="savingGroupName()"
                    (mousedown)="$event.preventDefault()"
                    (click)="cancelEditingGroupName($event)"
                  >
                    ✕
                  </button>
                } @else {
                  <span class="tab-title">{{ groupDisplayName(grp) }}</span>

                  @if (auth.hasPermission('can_edit')) {
                    <button
                      type="button"
                      class="tab-edit-btn"
                      title="Renombrar carpeta"
                      (click)="startEditingGroupName(grp, $event)"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </button>
                  }

                  @if (groups().length > 1 && auth.hasPermission('can_delete') && !grp.id.startsWith('draft-')) {
                    <button
                      type="button"
                      class="tab-close"
                      title="Cerrar y enviar esta carpeta a la papelera"
                      (click)="onCloseGroupTab(grp, $event)"
                    >
                      ✕
                    </button>
                  }
                }
              </div>
            }

            <!-- Fallback solo si un usuario sin permiso de crear abre un producto antiguo sin carpetas -->
            @if (groups().length === 0) {
              <div role="tab" class="chrome-tab is-active">
                <span class="tab-dot dot-free"></span>
                <span class="tab-title">Carpeta 1</span>
              </div>
            }

            <!-- Botón '+' estilo Google Chrome para abrir Carpeta 2, Carpeta 3... -->
            @if (auth.hasPermission('can_create')) {
              <button
                type="button"
                class="chrome-new-tab"
                [class.is-drop-target]="hoveredDropTarget() === 'new'"
                [disabled]="creatingGroup()"
                title="Abrir nueva carpeta (también puedes arrastrar fotos encima)"
                (click)="createFolderAndActivate()"
                (dragover)="onTabDragOver($event, 'new')"
                (dragleave)="onTabDragLeave('new')"
                (drop)="onDropOntoNewTabButton($event)"
              >
                @if (creatingGroup()) {
                  <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                } @else {
                  ＋
                }
              </button>
            }
          </div>

          @if (canShowAutoSplit()) {
            <button
              type="button"
              class="chrome-strip-action"
              [disabled]="distributing()"
              (click)="autoDistributeCurrentGroupPhotos()"
              title="Reparte en partes iguales las fotos de esta pestaña entre las pestañas vacías"
            >
              @if (distributing()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              }
              <span>{{ distributing() ? 'Repartiendo...' : '🪄 Repartir fotos en carpetas' }}</span>
            </button>
          }
        </div>

        <!-- 2. CUERPO DE LA VENTANA: FOTOS A LA IZQUIERDA + DETALLES A LA DERECHA LISTOS PARA COPIAR -->
        <ng-template #groupTakeControls>
          @if (activeGroup(); as grp) {
            <label
              class="group-take-pill"
              [class.is-taken]="grp.is_taken"
              [class.is-disabled]="!canToggleTaken(grp) || takingGroupBusy()"
              [title]="
                grp.is_taken && !canToggleTaken(grp)
                  ? 'Solo la persona que apartó esta carpeta (o el propietario) puede liberarla'
                  : ''
              "
            >
              @if (takingGroupBusy()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              } @else {
                <input
                  type="checkbox"
                  [checked]="grp.is_taken"
                  [disabled]="!canToggleTaken(grp)"
                  (change)="grp.is_taken ? releaseGroup(grp, $event) : toggleTakenGroup(grp)"
                />
              }
              @if (!grp.is_taken) {
                <span>Apartar esta carpeta</span>
              } @else {
                <span>
                  Apartada por <strong>{{ grp.taken_by?.full_name || 'equipo' }}</strong>
                </span>
                @if (grp.taken_at) {
                  <small class="taken-stamp">{{ grp.taken_at | date: 'dd/MM HH:mm' }}</small>
                }
              }
            </label>

            @if (grp.is_taken) {
              <label
                class="group-publish-pill"
                [class.is-published]="grp.is_published"
                [class.is-disabled]="!canTogglePublished(grp) || publishingGroupBusy()"
                [title]="
                  canTogglePublished(grp)
                    ? 'Marca cuando ya hayas publicado este producto a la venta'
                    : 'Solo la persona que apartó esta carpeta (o el propietario) puede marcarla'
                "
              >
                @if (publishingGroupBusy()) {
                  <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                } @else {
                  <input
                    type="checkbox"
                    [checked]="grp.is_published"
                    [disabled]="!canTogglePublished(grp)"
                    (change)="togglePublishedGroup(grp)"
                  />
                }
                @if (!grp.is_published) {
                  <span>Ya publicado</span>
                } @else {
                  <span>Publicado en venta</span>
                  @if (grp.published_at) {
                    <small class="published-stamp">{{ grp.published_at | date: 'dd/MM HH:mm' }}</small>
                  }
                }
              </label>
            }
          }
        </ng-template>

        <div class="chrome-window-body">
          <!-- ================================================= -->
          <!-- PANEL IZQUIERDO: FOTOS DE LA CARPETA ACTIVA           -->
          <!-- ================================================= -->
          <section
            class="window-photos-pane"
            [class.is-marquee-selecting]="marqueeBox() !== null"
            (mousedown)="onPhotosPaneMouseDown($event)"
            (dragover)="onWorkspaceDragOver($event)"
            (drop)="onWorkspaceFileDrop($event)"
          >
            @if (activeGroup(); as mGrp) {
              <div class="m-sf-subbar">
                <div class="m-sf-status-chips">
                  <button
                    type="button"
                    class="m-status-chip"
                    [class.is-taken]="mGrp.is_taken"
                    [disabled]="!canToggleTaken(mGrp) || takingGroupBusy()"
                    (click)="mGrp.is_taken ? releaseGroup(mGrp, $event) : toggleTakenGroup(mGrp)"
                  >
                    @if (takingGroupBusy()) {
                      <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                    } @else {
                      <span class="m-chip-dot" [class.is-on]="mGrp.is_taken"></span>
                    }
                    @if (!mGrp.is_taken) {
                      <span>Apartar</span>
                    } @else {
                      <span>Apartada · {{ mGrp.taken_by?.full_name || 'equipo' }}</span>
                    }
                  </button>

                  @if (mGrp.is_taken) {
                    <button
                      type="button"
                      class="m-status-chip"
                      [class.is-published]="mGrp.is_published"
                      [disabled]="!canTogglePublished(mGrp) || publishingGroupBusy()"
                      (click)="togglePublishedGroup(mGrp)"
                    >
                      @if (publishingGroupBusy()) {
                        <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                      } @else if (mGrp.is_published) {
                        <span>✓ Publicado</span>
                      } @else {
                        <span>Marcar publicado</span>
                      }
                    </button>
                  }
                </div>

                <div class="m-sf-right-chips">
                  @if (auth.hasPermission('can_create') && (currentPhotos().length > 0 || activePendingUploads().length > 0)) {
                    <label class="m-status-chip m-add-chip desktop-add-chip">
                      <span>＋ Agregar fotos</span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        (change)="onFilePicker($event)"
                        hidden
                      />
                    </label>
                  }

                  @if (currentPhotos().length > 0) {
                    <button
                      type="button"
                      class="m-status-chip m-download-chip"
                      [disabled]="downloadingZip()"
                      title="Descargar fotos de esta carpeta"
                      (click)="downloadAllCurrentPhotos()"
                    >
                      @if (downloadingZip()) {
                        <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                      } @else {
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                          <polyline points="7 10 12 15 17 10" />
                          <line x1="12" y1="15" x2="12" y2="3" />
                        </svg>
                      }
                      <span>{{ downloadingZip() ? 'Descargando...' : 'Descargar' }}</span>
                    </button>
                  }
                </div>
              </div>
            }

            <!-- Cabecera exclusiva del panel de fotos (sin robar espacio arriba de Detalles) -->
            <div class="chrome-toolbar">
              <div class="toolbar-left-check">
                <div class="toolbar-take-desktop">
                  <ng-container *ngTemplateOutlet="groupTakeControls" />
                </div>

                @if (auth.hasPermission('can_create') && (currentPhotos().length > 0 || activePendingUploads().length > 0)) {
                  <label class="btn btn-secondary btn-sm upload-btn">
                    <span>＋ Agregar más fotos</span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      (change)="onFilePicker($event)"
                      hidden
                    />
                  </label>
                }

                @if (currentPhotos().length > 0) {
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    [disabled]="downloadingZip()"
                    (click)="downloadAllCurrentPhotos()"
                  >
                    @if (downloadingZip()) {
                      <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                    }
                    <span>{{ downloadingZip() ? 'Descargando...' : '⬇ Descargar todo' }}</span>
                  </button>
                }
              </div>

              <div class="toolbar-actions">
                @if (uploadingPending() && pendingUploads().length > 0) {
                  <span class="uploading-tag">
                    <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                    <span>Subiendo {{ pendingUploads().length }}</span>
                  </span>
                }
              </div>
            </div>

            <!-- Barra superior de acciones cuando hay fotos seleccionadas -->
            @if (selectedPhotoIds().length > 0) {
              <div class="selection-bar">
                <div class="selection-info">
                  <strong>{{ selectedPhotoIds().length }}</strong>
                  <span>{{ selectedPhotoIds().length === 1 ? 'foto seleccionada' : 'fotos seleccionadas' }}</span>
                  @if (!allCurrentSelected()) {
                    <button type="button" class="sel-link" (click)="selectAllCurrent()">
                      Seleccionar todas ({{ currentPhotos().length }})
                    </button>
                  }
                </div>

                <div class="selection-targets">
                  @if (auth.hasPermission('can_create') && otherGroups().length > 0) {
                    <div class="move-dropdown-wrap">
                      <button
                        type="button"
                        class="sel-chip"
                        [disabled]="bulkActionBusy()"
                        (click)="toggleMoveMenu($event)"
                      >
                        → Mover ▾
                      </button>

                      @if (moveMenuOpen()) {
                        <div class="move-dropdown-menu" (click)="$event.stopPropagation()">
                          <div class="move-menu-title">Mover a carpeta:</div>
                          @for (grp of otherGroups(); track grp.id) {
                            <button
                              type="button"
                              class="move-menu-item"
                              (click)="onPickMoveTarget(grp.id)"
                            >
                              <span
                                class="tab-dot"
                                [class.dot-free]="!grp.is_taken"
                                [class.dot-taken]="grp.is_taken"
                              ></span>
                              <span class="move-item-name">{{ groupDisplayName(grp) }}</span>
                              <span class="move-item-count">{{ grp.photos.length }}</span>
                            </button>
                          }
                        </div>
                      }
                    </div>
                  }

                  <button
                    type="button"
                    class="sel-chip"
                    [disabled]="bulkActionBusy()"
                    (click)="downloadSelectedPhotos()"
                  >
                    @if (bulkActionBusy()) {
                      <span class="sf-spinner sf-spinner-xs"></span>
                    }
                    <span>⬇ Descargar</span>
                  </button>

                  @if (auth.hasPermission('can_delete')) {
                    <button
                      type="button"
                      class="sel-chip sel-danger"
                      [disabled]="bulkActionBusy()"
                      (click)="trashSelectedPhotos()"
                    >
                      🗑 Eliminar
                    </button>
                  }

                  <button type="button" class="sel-clear" (click)="clearSelection()">
                    Cancelar
                  </button>
                </div>
              </div>
            }

            @if (currentPhotos().length === 0 && activePendingUploads().length === 0) {
              @if (auth.hasPermission('can_create')) {
                <label class="window-dropzone">
                  <div class="drop-icon">📸</div>
                  <strong>
                    Suelta aquí las fotos para {{ activeGroup() ? groupDisplayName(activeGroup()!) : 'Carpeta 1' }}
                  </strong>
                  <span>
                    Haz clic o arrastra imágenes JPG, PNG o WEBP
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    (change)="onFilePicker($event)"
                    hidden
                  />
                </label>
              } @else {
                <div class="window-dropzone is-readonly">
                  <div class="drop-icon">📷</div>
                  <strong>Esta carpeta aún no tiene fotos</strong>
                  <span>Pide a un miembro con permiso de subida que agregue las fotos.</span>
                </div>
              }
            } @else {
              <div class="photos-grid">
                @for (photo of currentPhotos(); track photo.id; let idx = $index) {
                  <div
                    class="photo-tile"
                    [attr.data-photo-id]="photo.id"
                    [class.is-selected]="isSelected(photo.id)"
                    [class.has-menu-open]="openPhotoMenuId() === photo.id"
                    [class.is-dragging]="isPhotoBeingDragged(photo.id)"
                    [class.is-reorder-target]="hoveredPhotoDropId() === photo.id"
                    [draggable]="auth.hasPermission('can_edit') || auth.hasPermission('can_create')"
                    (dragstart)="onPhotoDragStart($event, photo)"
                    (dragend)="onPhotoDragEnd()"
                    (dragover)="onPhotoTileDragOver($event, photo)"
                    (dragleave)="onPhotoTileDragLeave(photo.id)"
                    (drop)="onPhotoTileDrop($event, photo)"
                    (click)="onPhotoTileClick(photo, idx, $event)"
                  >
                    <div
                      class="sf-card-head"
                      title="Clic aquí para seleccionar esta foto"
                      (click)="toggleSelectPhoto(photo.id, $event)"
                    >
                      <span class="sf-file-icon" aria-hidden="true">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3.5 5.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM5 17h14l-4.5-6-3.5 4.5-2.5-3L5 17z" />
                        </svg>
                      </span>
                      <span class="sf-file-label">{{ idx === 0 ? 'Portada' : 'Foto ' + (idx + 1) }}</span>
                      @if (isSelected(photo.id)) {
                        <span class="sf-selected-pill" aria-hidden="true">✓</span>
                      }
                      <button
                        type="button"
                        class="sf-card-check"
                        title="Opciones de la foto"
                        aria-label="Opciones de la foto"
                        (click)="togglePhotoCardMenu(photo.id, $event)"
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="12" cy="5" r="1.8" />
                          <circle cx="12" cy="12" r="1.8" />
                          <circle cx="12" cy="19" r="1.8" />
                        </svg>
                      </button>

                      @if (openPhotoMenuId() === photo.id) {
                        <div class="photo-card-menu" (click)="$event.stopPropagation()">
                          @if (!photoMenuShowMove()) {
                            <button
                              type="button"
                              class="photo-menu-item"
                              (click)="onPhotoMenuSelect(photo.id, $event)"
                            >
                              <span>{{ isSelected(photo.id) ? '✓ Deseleccionar' : '☐ Seleccionar' }}</span>
                            </button>

                            @if (auth.hasPermission('can_create') && otherGroups().length > 0) {
                              <button
                                type="button"
                                class="photo-menu-item has-sub"
                                (click)="photoMenuShowMove.set(true)"
                              >
                                <span>→ Mover a</span>
                                <span class="menu-chevron">›</span>
                              </button>
                            }

                            @if (auth.hasPermission('can_delete')) {
                              <button
                                type="button"
                                class="photo-menu-item is-danger"
                                (click)="trashSinglePhoto(photo, $event)"
                              >
                                <span>🗑 Eliminar</span>
                              </button>
                            }
                          } @else {
                            <button
                              type="button"
                              class="photo-menu-back"
                              (click)="photoMenuShowMove.set(false)"
                            >
                              ‹ Mover a carpeta...
                            </button>
                            @for (grp of otherGroups(); track grp.id) {
                              <button
                                type="button"
                                class="photo-menu-item"
                                (click)="moveSinglePhotoToFolder(photo.id, grp.id, $event)"
                              >
                                <span
                                  class="tab-dot"
                                  [class.dot-free]="!grp.is_taken"
                                  [class.dot-taken]="grp.is_taken && !grp.is_published"
                                  [class.dot-published]="grp.is_taken && grp.is_published"
                                ></span>
                                <span class="photo-menu-folder-name">{{ groupDisplayName(grp) }}</span>
                                <span class="photo-menu-folder-count">{{ grp.photos.length }}</span>
                              </button>
                            }
                          }
                        </div>
                      }
                    </div>

                    <div class="photo-media-box">
                      <app-secure-img [photoId]="photo.id" [alt]="photo.original_filename" />
                    </div>

                    @if (idx === 0) {
                      <span class="badge-order is-cover">1 · Portada</span>
                    } @else {
                      <span class="badge-order">{{ idx + 1 }}</span>
                    }

                    <button
                      type="button"
                      class="tile-select"
                      [class.checked]="isSelected(photo.id)"
                      title="Seleccionar foto"
                      (click)="toggleSelectPhoto(photo.id, $event)"
                    >
                      {{ isSelected(photo.id) ? '✓' : '' }}
                    </button>
                  </div>
                }

                <!-- Fotos locales pendientes hasta pulsar "Guardar" (y con spinner al subir) -->
                @for (pending of activePendingUploads(); track pending.tempId) {
                  <div
                    class="photo-tile"
                    [class.is-uploading]="uploadingPending()"
                    [title]="uploadingPending() ? 'Subiendo ' + pending.filename + '...' : pending.filename + ' (pendiente de guardar)'"
                  >
                    <div class="sf-card-head">
                      <span class="sf-file-icon is-draft" aria-hidden="true">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3.5 5.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM5 17h14l-4.5-6-3.5 4.5-2.5-3L5 17z" />
                        </svg>
                      </span>
                      <span class="sf-file-label">{{ uploadingPending() ? 'Subiendo...' : 'Sin guardar' }}</span>
                      @if (!uploadingPending()) {
                        <button
                          type="button"
                          class="sf-card-check is-remove"
                          title="Quitar foto"
                          (click)="removePendingUpload(pending.tempId, $event)"
                        >✕</button>
                      }
                    </div>

                    <div class="photo-media-box">
                      <img
                        [src]="pending.previewUrl"
                        [alt]="pending.filename"
                        [class]="uploadingPending() ? 'pending-blur-img' : 'pending-draft-img'"
                      />
                      @if (uploadingPending()) {
                        <div class="upload-overlay">
                          <span class="upload-spinner"></span>
                        </div>
                      }
                    </div>
                    @if (!uploadingPending()) {
                      <span class="badge-order is-draft-badge">Sin guardar</span>
                      <button
                        type="button"
                        class="tile-remove-pending"
                        title="Quitar foto antes de guardar"
                        (click)="removePendingUpload(pending.tempId, $event)"
                      >
                        ✕
                      </button>
                    }
                  </div>
                }
              </div>
            }
          </section>

          <!-- ================================================= -->
          <!-- PANEL DERECHO: DETALLES EDITABLES + COPIAR        -->
          <!-- ================================================= -->
          <aside class="window-details-pane">
            <div class="mobile-take-bar">
              <ng-container *ngTemplateOutlet="groupTakeControls" />
            </div>

            <div class="details-header">
              <div class="details-header-left">
                @if (savingFicha()) {
                  <span class="saving-status">
                    <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                    <span>Guardando</span>
                  </span>
                } @else if (justSavedFicha()) {
                  <span class="saved-status">✓ Guardado</span>
                } @else if (hasAnyPendingChanges()) {
                  <span class="saving-status">Sin guardar</span>
                }
              </div>

              @if (auth.hasPermission('can_edit') && activeGroup()) {
                <button
                  type="button"
                  class="ai-subtle-btn"
                  [disabled]="generatingAi() || (currentPhotos().length === 0 && activePendingUploads().length === 0)"
                  [title]="
                    currentPhotos().length === 0 && activePendingUploads().length === 0
                      ? 'Añade al menos una foto en esta carpeta para generar con IA'
                      : 'Analizar las fotos de esta carpeta con IA (1 sola consulta)'
                  "
                  (click)="generateDetailsWithAi()"
                >
                  @if (generatingAi()) {
                    <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                    <span>Generando...</span>
                  } @else if (fichaDraft.title.trim() || fichaDraft.description.trim()) {
                    <span>✨ Regenerar con IA</span>
                  } @else {
                    <span>✨ Generar título y descripción con IA</span>
                  }
                </button>
              }
            </div>

            @if (auth.hasPermission('can_edit') && activeGroup()) {
              <div class="ai-extra-row">
                <input
                  type="text"
                  class="input ai-extra-input"
                  [(ngModel)]="aiExtraInstructions"
                  name="aiExtraInstructions"
                  maxlength="500"
                  placeholder="Indicaciones extra para la IA (ej. pequeña mancha en manga, tejido 100% lino)..."
                />
              </div>
            }

            <form class="edit-form" (submit)="saveFicha($event)">
              <div class="form-field">
                <div class="label-with-copy">
                  <label>Título</label>
                  @if (fichaDraft.title.trim()) {
                    <button
                      type="button"
                      class="icon-copy-btn"
                      [class.is-copied]="copiedKey() === 'title'"
                      [title]="copiedKey() === 'title' ? 'Título copiado' : 'Copiar título'"
                      [attr.aria-label]="copiedKey() === 'title' ? 'Título copiado' : 'Copiar título'"
                      (click)="copyField('title', fichaDraft.title.trim(), 'Título copiado')"
                    >
                      @if (copiedKey() === 'title') {
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      } @else {
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                      }
                    </button>
                  }
                </div>
                <input
                  type="text"
                  class="input minimal-input"
                  [class.input-dup-warn]="duplicateTitleGroupNumber() !== null"
                  [(ngModel)]="fichaDraft.title"
                  name="title"
                  [readonly]="!auth.hasPermission('can_edit')"
                  placeholder="Título para publicar..."
                />
                @if (duplicateTitleGroupNumber(); as dupNum) {
                  <span class="dup-warn-msg">
                    ⚠️ Idéntico al de la Carpeta {{ dupNum }}. Cámbialo para evitar contenido duplicado.
                  </span>
                }
              </div>

              <div class="form-field">
                <div class="label-with-copy">
                  <label>Descripción</label>
                  @if (fichaDraft.description.trim()) {
                    <button
                      type="button"
                      class="icon-copy-btn"
                      [class.is-copied]="copiedKey() === 'desc'"
                      [title]="copiedKey() === 'desc' ? 'Descripción copiada' : 'Copiar descripción'"
                      [attr.aria-label]="copiedKey() === 'desc' ? 'Descripción copiada' : 'Copiar descripción'"
                      (click)="copyField('desc', fichaDraft.description.trim(), 'Descripción copiada')"
                    >
                      @if (copiedKey() === 'desc') {
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      } @else {
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                      }
                    </button>
                  }
                </div>
                <textarea
                  rows="6"
                  class="input minimal-input minimal-textarea"
                  [class.input-dup-warn]="duplicateDescGroupNumber() !== null"
                  [(ngModel)]="fichaDraft.description"
                  name="description"
                  [readonly]="!auth.hasPermission('can_edit')"
                  placeholder="Descripción lista para copiar y pegar..."
                ></textarea>
                @if (duplicateDescGroupNumber(); as dupDescNum) {
                  <span class="dup-warn-msg">
                    ⚠️ Idéntica a la de la Carpeta {{ dupDescNum }}. Varía el texto para evitar contenido duplicado.
                  </span>
                }
              </div>

              <div class="copy-grid-2">
                <div class="form-field">
                  <label>Precio (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    class="input minimal-input"
                    [(ngModel)]="fichaDraft.price"
                    name="price"
                    [readonly]="!auth.hasPermission('can_edit')"
                    placeholder="15.00"
                  />
                </div>

                <div class="form-field">
                  <label>Talla</label>
                  <input
                    type="text"
                    class="input minimal-input"
                    [(ngModel)]="fichaDraft.size"
                    name="size"
                    [readonly]="!auth.hasPermission('can_edit')"
                    placeholder="Ej. M"
                  />
                </div>
              </div>

              <div class="copy-grid-2">
                <div class="form-field">
                  <label>Marca</label>
                  <input
                    type="text"
                    class="input minimal-input"
                    [(ngModel)]="fichaDraft.brand"
                    name="brand"
                    [readonly]="!auth.hasPermission('can_edit')"
                    placeholder="Ej. Zara"
                  />
                </div>

                <div class="form-field">
                  <label>Nota interna</label>
                  <input
                    type="text"
                    class="input minimal-input"
                    [(ngModel)]="fichaDraft.notes"
                    name="notes"
                    [readonly]="!auth.hasPermission('can_edit')"
                    placeholder="Ej. Estante 2"
                  />
                </div>
              </div>
            </form>
          </aside>
        </div>
      </div>

      <!-- FAB '+' abajo a la derecha minimalista (solo móvil) -->
      @if (auth.hasPermission('can_create')) {
        <label class="m-sf-fab" aria-label="Agregar fotos" title="Agregar fotos">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            (change)="onFilePicker($event)"
            hidden
          />
        </label>
      }

      @if (auth.hasPermission('can_edit') || auth.hasPermission('can_create')) {
        <div
          class="chrome-footer-save"
          [class.has-pending]="hasAnyPendingChanges() || savingFicha()"
          [class.with-fab]="auth.hasPermission('can_create')"
        >
          @if (hasAnyPendingChanges() && !savingFicha()) {
            <span class="footer-pending-hint">● Hay fotos o detalles sin guardar</span>
          }
          <button
            type="button"
            class="btn btn-secondary btn-sm save-details-btn"
            [class.is-unchanged]="!hasAnyPendingChanges() && !savingFicha()"
            [disabled]="savingFicha() || !hasAnyPendingChanges()"
            [title]="
              hasAnyPendingChanges()
                ? 'Guardar cambios y seguir aquí'
                : 'No hay fotos ni detalles pendientes por guardar'
            "
            (click)="saveFicha(undefined, false, false)"
          >
            @if (savingFicha()) {
              <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            }
            <span>{{ savingFicha() ? 'Guardando...' : '💾 Guardar' }}</span>
          </button>

          <button
            type="button"
            class="btn btn-primary btn-sm save-details-btn"
            [class.is-unchanged]="!hasAnyPendingChanges() && !savingFicha()"
            [disabled]="savingFicha() || !hasAnyPendingChanges()"
            [title]="
              hasAnyPendingChanges()
                ? 'Guardar cambios y volver al catálogo'
                : 'No hay fotos ni detalles pendientes por guardar'
            "
            (click)="saveFicha(undefined, false, true)"
          >
            @if (savingFicha()) {
              <span class="sf-spinner sf-spinner-xs"></span>
            }
            <span>{{ savingFicha() ? 'Guardando...' : 'Guardar y salir' }}</span>
          </button>
        </div>
      }
    }

    @if (showLeaveConfirmModal()) {
      <div class="leave-backdrop" (click)="showLeaveConfirmModal.set(false)">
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
              [disabled]="savingFicha()"
              (click)="showLeaveConfirmModal.set(false)"
            >
              Seguir aquí
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              [disabled]="savingFicha()"
              (click)="confirmDiscardAndLeave()"
            >
              Salir sin guardar
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              [disabled]="savingFicha()"
              (click)="saveAndLeave()"
            >
              {{ savingFicha() ? 'Guardando...' : '💾 Guardar y salir' }}
            </button>
          </div>
        </div>
      </div>
    }

    @if (marqueeBox(); as box) {
      <div
        class="marquee-selection-box"
        [style.left.px]="box.left"
        [style.top.px]="box.top"
        [style.width.px]="box.width"
        [style.height.px]="box.height"
      ></div>
    }

    @if (lightboxPhotos()) {
      <app-photo-lightbox
        [photos]="lightboxPhotos()!"
        [startIndex]="lightboxStartIndex()"
        (closed)="lightboxPhotos.set(null)"
      />
    }
  `,
  styles: [`
    .state-box {
      padding: 2.5rem;
      text-align: center;
      color: var(--text-secondary);
    }
    .btn-sm {
      padding: 0.42rem 0.78rem;
      font-size: 0.81rem;
    }
    .full-w {
      width: 100%;
    }

    .garment-topbar {
      max-width: 1280px;
      width: 100%;
      margin: 0 auto 0.9rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .topbar-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .back-link {
      width: 36px;
      height: 36px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--text-primary);
      border-radius: var(--radius-pill);
      background: transparent;
      border: none;
      cursor: pointer;
      transition: background 0.12s ease;
    }
    .back-link:hover {
      background: var(--bg-card);
    }
    .garment-heading {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .garment-heading h1 {
      margin: 0;
      font-size: 1.24rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
    }
    .garment-heading h1.assign-code-hint {
      color: var(--text-muted);
      cursor: pointer;
    }
    .garment-heading h1.assign-code-hint:hover {
      color: var(--brand);
    }
    .code-heading {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      color: var(--text-primary);
      font-size: 1.28rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      padding: 0.1rem 0.25rem;
      border-radius: 6px;
    }
    .code-heading.is-clickable {
      cursor: pointer;
    }
    .code-heading.is-clickable:hover {
      color: var(--brand);
    }
    .edit-pencil {
      color: #94a3b8;
      flex-shrink: 0;
      transition: color 0.12s ease;
    }
    .code-heading.is-clickable:hover .edit-pencil,
    .garment-heading h1.assign-code-hint:hover .edit-pencil {
      color: var(--brand);
    }
    .inline-code-form {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
    }
    .inline-code-input {
      width: 145px;
      padding: 0.28rem 0.6rem;
      border-radius: 7px;
      border: 1.5px solid #0f172a;
      background: #ffffff;
      font-size: 0.88rem;
      font-weight: 600;
      outline: none;
    }
    .inline-code-btn {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      border: 1px solid var(--border-color);
      background: #ffffff;
      color: var(--text-secondary);
      font-size: 0.8rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .inline-code-btn.is-save {
      background: #0f172a;
      border-color: #0f172a;
      color: #ffffff;
    }
    .inline-code-btn:disabled {
      opacity: 0.6;
      cursor: wait;
    }
    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      margin-left: auto;
    }
    .trash-icon-btn {
      width: 34px;
      height: 34px;
      padding: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 9px;
      margin-left: auto;
      flex-shrink: 0;
    }

    .desktop-only-badge,
    .desktop-topbar-actions,
    .chrome-toolbar,
    .mobile-take-bar,
    .badge-order,
    .tile-select,
    .tile-remove-pending {
      display: none !important;
    }

    .topbar-right-controls {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      margin-left: auto;
      flex-shrink: 0;
    }
    .m-sf-top-actions {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 0.15rem;
      flex-shrink: 0;
    }
    .m-sf-icon-btn {
      width: 38px;
      height: 38px;
      border: none;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .m-sf-icon-btn:hover {
      background: var(--bg-card);
      color: var(--text-primary);
    }
    .m-sf-popover {
      position: absolute;
      top: calc(100% + 4px);
      right: 0;
      min-width: 215px;
      background: var(--bg-surface);
      border-radius: 14px;
      box-shadow: var(--shadow-md);
      border: 1px solid var(--border-subtle);
      padding: 0.35rem;
      z-index: 60;
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
    }
    .m-sf-menu-item {
      width: 100%;
      border: none;
      background: transparent;
      padding: 0.56rem 0.75rem;
      border-radius: 10px;
      text-align: left;
      font-size: 0.85rem;
      font-weight: 500;
      color: var(--text-primary);
      cursor: pointer;
    }
    .m-sf-menu-item:hover {
      background: var(--bg-card);
    }
    .m-sf-menu-item.is-danger {
      color: var(--danger);
    }

    .chrome-shell {
      max-width: 1280px;
      width: 100%;
      margin: 0 auto;
      border-radius: 0;
      border: none;
      background: transparent;
      box-shadow: none;
      overflow: visible;
    }

    .chrome-tabstrip {
      background: var(--bg-card);
      border-radius: 16px 16px 0 0;
      padding: 0.42rem 0.65rem 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .chrome-tabs-track {
      display: flex;
      align-items: flex-end;
      gap: 0.22rem;
      overflow-x: auto;
      scrollbar-width: none;
      flex: 1;
      min-width: 0;
    }
    .chrome-tabs-track::-webkit-scrollbar {
      display: none;
    }

    .chrome-tab {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      height: 38px;
      padding: 0 0.85rem;
      border-radius: 10px 10px 0 0;
      background: transparent;
      color: #475569;
      font-size: 0.83rem;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .chrome-tab:hover:not(.is-active) {
      background: rgba(255, 255, 255, 0.55);
      color: #0f172a;
    }
    .chrome-tab:not(.is-active)::after {
      content: '';
      position: absolute;
      right: -2px;
      top: 9px;
      bottom: 9px;
      width: 1px;
      background: rgba(100, 116, 139, 0.28);
    }
    .chrome-tab.is-active {
      background: #ffffff;
      color: #0f172a;
      box-shadow: 0 -1px 4px rgba(15, 23, 42, 0.06);
      z-index: 2;
    }
    .chrome-tab.is-drop-target {
      background: var(--selected-bg) !important;
      color: var(--selected-text) !important;
      outline: 2px dashed var(--brand);
      outline-offset: -2px;
    }
    .tab-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    .dot-free {
      background: #16a34a;
    }
    .dot-taken {
      background: #f59e0b;
    }
    .tab-title {
      max-width: 150px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tab-close {
      border: none;
      background: transparent;
      color: #64748b;
      width: 18px;
      height: 18px;
      border-radius: 999px;
      font-size: 0.68rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      margin-left: 0.1rem;
      padding: 0;
    }
    .tab-close:hover {
      background: #fee2e2;
      color: #dc2626;
    }
    .tab-edit-btn {
      border: none;
      background: transparent;
      color: #64748b;
      width: 20px;
      height: 20px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      opacity: 0.6;
    }
    .chrome-tab.is-active .tab-edit-btn,
    .chrome-tab:hover .tab-edit-btn {
      opacity: 0.95;
    }
    .tab-edit-btn:hover {
      background: #e2e8f0;
      color: #0f172a;
      opacity: 1;
    }
    .tab-rename-input {
      width: 115px;
      height: 24px;
      padding: 0 0.4rem;
      border: 1px solid var(--brand);
      border-radius: 6px;
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 600;
      outline: none;
    }
    .tab-action-btn {
      border: none;
      width: 20px;
      height: 20px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
    }
    .tab-action-btn.is-save {
      background: #dcfce7;
      color: #15803d;
    }
    .tab-action-btn.is-save:hover:not(:disabled) {
      background: #bbf7d0;
    }
    .tab-action-btn.is-cancel {
      background: #f1f5f9;
      color: #475569;
    }
    .tab-action-btn.is-cancel:hover:not(:disabled) {
      background: #fee2e2;
      color: #dc2626;
    }

    .chrome-new-tab {
      width: 30px;
      height: 30px;
      margin: 0 0 4px 4px;
      border-radius: 999px;
      border: none;
      background: transparent;
      color: #334155;
      font-size: 1.05rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .chrome-new-tab:hover {
      background: rgba(255, 255, 255, 0.7);
      color: #0f172a;
    }
    .chrome-new-tab.is-drop-target {
      background: var(--selected-bg);
      color: var(--selected-text);
      transform: scale(1.08);
    }

    .chrome-strip-action {
      margin-bottom: 5px;
      border: none;
      background: var(--bg-surface);
      color: var(--brand);
      font-size: 0.76rem;
      font-weight: 700;
      padding: 0.3rem 0.65rem;
      border-radius: 999px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .chrome-strip-action:hover {
      background: #ffffff;
    }

    .chrome-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.65rem;
      margin-bottom: 0.95rem;
    }
    .toolbar-left-check {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
      min-width: 0;
    }
    .group-take-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.36rem 0.78rem;
      border-radius: 999px;
      border: 1px solid #bbf7d0;
      background: #f0fdf4;
      color: #166534;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      user-select: none;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .group-take-pill:hover:not(.is-disabled) {
      border-color: #16a34a;
    }
    .group-take-pill.is-taken {
      background: #fffbeb;
      border-color: #fde68a;
      color: #92400e;
    }
    .group-take-pill.is-disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }
    .group-take-pill input {
      width: 15px;
      height: 15px;
      margin: 0;
      accent-color: var(--brand);
      cursor: pointer;
    }
    .taken-stamp {
      font-size: 0.73rem;
      color: #b45309;
      font-weight: 500;
    }
    .toolbar-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }
    .upload-btn {
      cursor: pointer;
    }
    .uploading-tag {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text-secondary);
    }

    .chrome-window-body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 360px;
      min-height: 520px;
      background: #ffffff;
    }

    .window-photos-pane {
      padding: 0.95rem 1rem 1rem 0.2rem;
      min-width: 0;
    }
    .m-sf-subbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 0.85rem;
    }
    .m-sf-status-chips,
    .m-sf-right-chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
    }
    .m-status-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.38rem;
      height: 32px;
      padding: 0 0.8rem;
      border: none;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-secondary);
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.12s ease;
    }
    .m-status-chip:hover:not(:disabled) {
      background: var(--bg-card-hover);
      color: var(--text-primary);
    }
    .m-status-chip.is-taken {
      background: var(--warning-soft);
      color: var(--warning);
    }
    .m-status-chip.is-published {
      background: var(--selected-bg);
      color: var(--selected-text);
    }
    .m-status-chip:disabled {
      opacity: 0.65;
    }
    .m-chip-dot {
      width: 13px;
      height: 13px;
      border-radius: var(--radius-pill);
      border: 1.6px solid #94a3b8;
      background: transparent;
      flex-shrink: 0;
    }
    .m-chip-dot.is-on {
      border-color: var(--warning);
      background: var(--warning);
    }
    .selection-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.6rem;
      padding: 0.55rem 0.9rem;
      margin-bottom: 0.9rem;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 0.81rem;
    }
    .selection-info {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }
    .sel-link {
      border: none;
      background: transparent;
      color: var(--brand);
      font-size: 0.76rem;
      font-weight: 600;
      text-decoration: underline;
      cursor: pointer;
      padding: 0 0.2rem;
    }
    .selection-targets {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.38rem;
    }
    .move-dropdown-wrap {
      position: relative;
    }
    .move-dropdown-menu {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      min-width: 195px;
      background: #ffffff;
      color: var(--text-primary);
      border: 1px solid var(--border-color);
      border-radius: 10px;
      box-shadow: var(--shadow-md);
      padding: 0.35rem;
      z-index: 30;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }
    .move-menu-title {
      padding: 0.3rem 0.55rem 0.2rem;
      font-size: 0.69rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }
    .move-menu-item {
      border: none;
      background: transparent;
      width: 100%;
      padding: 0.45rem 0.55rem;
      border-radius: 7px;
      display: flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text-primary);
      cursor: pointer;
      text-align: left;
    }
    .move-menu-item:hover {
      background: var(--bg-subtle);
    }
    .move-item-name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .move-item-count {
      font-size: 0.72rem;
      color: var(--text-muted);
      background: var(--bg-app);
      padding: 0.08rem 0.4rem;
      border-radius: 999px;
    }
    .sel-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-primary);
      padding: 0.28rem 0.72rem;
      border-radius: var(--radius-pill);
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
    }
    .sel-chip:hover:not(:disabled) {
      background: var(--selected-bg);
      border-color: transparent;
      color: var(--selected-text);
    }
    .sel-chip.sel-danger {
      background: var(--danger-soft);
      border-color: var(--danger-border);
      color: var(--danger);
    }
    .sel-chip.sel-danger:hover:not(:disabled) {
      background: var(--danger);
      color: #ffffff;
    }
    .sel-chip:disabled {
      opacity: 0.55;
      cursor: wait;
    }
    .sel-clear {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0.2rem 0.35rem;
    }
    .sel-clear:hover {
      color: var(--text-primary);
    }

    .window-dropzone {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 0.45rem;
      min-height: 320px;
      padding: 2.2rem 1.25rem;
      border: none;
      border-radius: 18px;
      background: var(--bg-card);
      cursor: pointer;
    }
    .window-dropzone:hover {
      background: var(--bg-card-hover);
    }
    .window-dropzone.is-readonly {
      cursor: default;
    }
    .window-dropzone.is-readonly:hover {
      background: var(--bg-card);
    }
    .drop-icon {
      font-size: 1.9rem;
    }
    .window-dropzone span {
      font-size: 0.8rem;
      color: var(--text-muted);
      max-width: 420px;
    }

    .photos-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
      gap: 0.8rem;
    }
    .photo-tile {
      position: relative;
      aspect-ratio: auto;
      overflow: visible;
      border: none;
      border-radius: var(--radius-lg);
      background: var(--bg-card);
      padding: 0.52rem 0.55rem 0.58rem;
      display: flex;
      flex-direction: column;
      gap: 0.48rem;
      cursor: pointer;
      transition: background 0.12s ease;
    }
    .photo-tile:hover {
      background: var(--bg-card-hover);
    }
    .photo-tile.has-menu-open {
      z-index: 30;
    }
    .photo-tile.is-selected {
      background: var(--selected-bg);
      color: var(--selected-text);
      outline: none;
    }
    .photo-tile.is-dragging {
      opacity: 0.42;
      transform: scale(0.97);
    }
    .photo-tile.is-reorder-target {
      outline: 3px dashed var(--brand);
      outline-offset: 2px;
      transform: scale(1.02);
    }
    .photo-tile.is-uploading {
      cursor: progress;
      pointer-events: none;
    }
    .pending-draft-img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .is-draft-badge { background: rgba(15, 23, 42, 0.78); color: #fde68a; }
    .tile-remove-pending {
      position: absolute; top: 0.4rem; right: 0.4rem; width: 24px; height: 24px;
      border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.85);
      background: rgba(15, 23, 42, 0.72); color: #fff; font-size: 0.72rem; font-weight: 700;
      display: flex; align-items: center; justify-content: center; cursor: pointer;
    }
    .tile-remove-pending:hover { background: #dc2626; }
    .pending-blur-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
      filter: blur(5px) brightness(0.88);
      transform: scale(1.06);
    }
    .upload-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(15, 23, 42, 0.22);
    }
    .upload-spinner {
      width: 30px;
      height: 30px;
      border-radius: 999px;
      border: 3px solid rgba(255, 255, 255, 0.35);
      border-top-color: #ffffff;
      animation: sf-spin 0.75s linear infinite;
    }
    @keyframes sf-spin {
      to {
        transform: rotate(360deg);
      }
    }
    .badge-order {
      position: absolute;
      bottom: 0.4rem;
      left: 0.4rem;
      padding: 0.14rem 0.45rem;
      border-radius: 5px;
      font-size: 0.66rem;
      font-weight: 700;
      background: rgba(15, 23, 42, 0.74);
      color: #ffffff;
      pointer-events: none;
    }
    .badge-order.is-cover {
      background: var(--brand);
    }
    .tile-select {
      position: absolute;
      top: 0.4rem;
      left: 0.4rem;
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: 1.5px solid #ffffff;
      background: rgba(15, 23, 42, 0.4);
      color: #ffffff;
      font-size: 0.72rem;
      font-weight: 800;
      cursor: pointer;
      opacity: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .photo-tile:hover .tile-select,
    .tile-select.checked {
      opacity: 1;
    }
    .tile-select.checked {
      background: var(--brand);
      border-color: var(--brand);
    }

    .photo-media-box {
      position: relative;
      width: 100%;
      height: auto;
      aspect-ratio: 4 / 5;
      border-radius: 10px;
      overflow: hidden;
      background: var(--bg-media);
    }
    .sf-card-head {
      position: relative;
      display: flex;
      align-items: center;
      gap: 0.42rem;
      min-width: 0;
      padding: 0.08rem 0.1rem;
      cursor: pointer;
    }
    .sf-file-icon {
      width: 19px;
      height: 19px;
      border-radius: 5px;
      background: var(--file-badge);
      color: #ffffff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .sf-file-icon.is-draft {
      background: #f59e0b;
    }
    .sf-file-label {
      flex: 1;
      min-width: 0;
      font-size: 0.8rem;
      font-weight: 500;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sf-selected-pill {
      width: 18px;
      height: 18px;
      border-radius: var(--radius-pill);
      background: var(--brand);
      color: #ffffff;
      font-size: 0.68rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .sf-card-check {
      width: 24px;
      height: 24px;
      border: none;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.75rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      padding: 0;
    }
    .sf-card-check:hover {
      background: rgba(31, 31, 31, 0.07);
    }
    .sf-card-check.is-remove {
      color: var(--danger);
    }
    .photo-card-menu {
      position: absolute;
      top: calc(100% + 4px);
      right: 0;
      min-width: 186px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-md);
      padding: 0.3rem;
      z-index: 50;
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
    }
    .photo-menu-item,
    .photo-menu-back {
      width: 100%;
      border: none;
      background: transparent;
      padding: 0.5rem 0.62rem;
      border-radius: 8px;
      display: flex;
      align-items: center;
      gap: 0.42rem;
      text-align: left;
      font-size: 0.82rem;
      font-weight: 500;
      color: var(--text-primary);
      cursor: pointer;
    }
    .photo-menu-item:hover,
    .photo-menu-back:hover {
      background: var(--bg-card);
    }
    .photo-menu-item.has-sub {
      justify-content: space-between;
    }
    .photo-menu-item.is-danger {
      color: var(--danger);
    }
    .photo-menu-back {
      font-weight: 700;
      font-size: 0.78rem;
      color: var(--text-secondary);
      border-bottom: 1px solid var(--border-subtle);
      border-radius: 8px 8px 0 0;
      margin-bottom: 0.1rem;
    }
    .menu-chevron {
      color: var(--text-muted);
      font-size: 1rem;
      line-height: 1;
    }
    .photo-menu-folder-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .photo-menu-folder-count {
      font-size: 0.72rem;
      color: var(--text-muted);
      background: var(--bg-card);
      padding: 0.05rem 0.36rem;
      border-radius: var(--radius-pill);
    }

    .m-sf-fab {
      display: none;
    }

    .window-details-pane {
      border-left: 1px solid var(--border-subtle);
      background: transparent;
      padding: 0.95rem 0.2rem 1rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.72rem;
    }

    .details-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .details-header-left {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-width: 0;
    }
    .ai-subtle-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.32rem 0.76rem;
      border-radius: var(--radius-pill);
      border: none;
      background: var(--brand-soft);
      color: var(--brand-on-soft);
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.14s ease;
    }
    .ai-subtle-btn:hover:not(:disabled) {
      background: var(--selected-bg);
      color: var(--selected-text);
    }
    .ai-subtle-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .ai-extra-row {
      margin: -0.15rem 0 0.75rem;
    }
    .ai-extra-input {
      width: 100%;
      font-size: 0.8rem;
      padding: 0.46rem 0.72rem;
      background: var(--bg-subtle);
      border: 1px solid transparent;
      border-radius: 10px;
      box-shadow: none;
    }
    .ai-extra-input:focus {
      background: var(--bg-surface);
      border-color: var(--brand);
      box-shadow: none;
    }

    .saving-status {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--text-muted);
    }
    .saved-status {
      font-size: 0.75rem;
      font-weight: 700;
      color: #16a34a;
    }
    .label-with-copy {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
      min-height: 28px;
    }
    .icon-copy-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      color: #64748b;
      cursor: pointer;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .icon-copy-btn:hover {
      background: #f1f5f9;
      border-color: #e2e8f0;
      color: #0f172a;
    }
    .icon-copy-btn.is-copied {
      background: #f0fdf4;
      border-color: #bbf7d0;
      color: #15803d;
    }
    .copy-grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.6rem;
    }

    .edit-form {
      display: flex;
      flex-direction: column;
      gap: 0.58rem;
    }
    .edit-form .form-field label {
      font-size: 0.72rem;
      font-weight: 600;
      color: #64748b;
    }
    .minimal-input {
      border: 1.5px solid transparent;
      background: var(--bg-card);
      border-radius: var(--radius-md);
      font-size: 0.87rem;
      padding: 0.58rem 0.76rem;
      box-shadow: none;
    }
    .minimal-input:focus {
      background: var(--bg-surface);
      border-color: var(--brand);
      box-shadow: none;
    }
    .minimal-textarea {
      line-height: 1.42;
      resize: vertical;
    }
    .save-details-btn.is-unchanged,
    .save-details-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
      box-shadow: none;
    }
    .mobile-topbar-save {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      flex-shrink: 0;
    }
    .chrome-footer-save {
      display: none;
    }
    .footer-pending-hint {
      font-size: 0.8rem;
      font-weight: 600;
      color: #b45309;
    }
    .leave-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 90;
    }
    .leave-modal {
      width: 100%;
      max-width: 440px;
      padding: 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .leave-modal h3 {
      margin: 0;
      font-size: 1.06rem;
      font-weight: 700;
    }
    .leave-modal p {
      margin: 0;
      font-size: 0.86rem;
      color: var(--text-secondary);
      line-height: 1.45;
    }
    .leave-actions {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: 0.5rem;
      padding-top: 0.35rem;
    }

    .toolbar-take-desktop {
      display: contents;
    }
    .mobile-take-bar {
      display: none;
    }

    .marquee-selection-box {
      position: fixed;
      z-index: 65;
      pointer-events: none;
      border: 1.5px solid #2563eb;
      background: rgba(37, 99, 235, 0.14);
      border-radius: 4px;
    }
    .window-photos-pane.is-marquee-selecting {
      user-select: none;
    }

    @media (max-width: 980px) {
      .desktop-add-chip,
      .chrome-strip-action {
        display: none !important;
      }

      /* Barra superior limpia minimalista sobre #f0f4f9 */
      .garment-topbar {
        position: sticky;
        top: 0;
        z-index: 35;
        height: 56px;
        margin: 0;
        padding: 0 0.5rem 0 0.4rem;
        background: var(--bg-card);
        flex-wrap: nowrap;
        gap: 0.35rem;
      }
      .topbar-left {
        flex: 1;
        min-width: 0;
        flex-wrap: nowrap;
        gap: 0.35rem;
      }
      .back-link {
        width: 38px;
        height: 38px;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: #1f2937;
        flex-shrink: 0;
      }
      .garment-heading {
        min-width: 0;
        flex-wrap: nowrap;
        gap: 0.4rem;
      }
      .code-heading,
      .garment-heading h1 {
        font-size: 1.15rem;
        font-weight: 500;
        color: #1f2937;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .m-sf-top-actions {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 0.15rem;
        flex-shrink: 0;
      }
      .m-sf-icon-btn {
        width: 40px;
        height: 40px;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: #374151;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .m-sf-icon-btn:active {
        background: rgba(15, 23, 42, 0.07);
      }
      .m-sf-icon-btn:disabled {
        opacity: 0.38;
      }
      .m-sf-popover {
        position: absolute;
        top: calc(100% + 4px);
        right: 0.25rem;
        min-width: 215px;
        background: #ffffff;
        border-radius: 14px;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
        border: 1px solid #e5e7eb;
        padding: 0.35rem;
        z-index: 60;
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
      }
      .m-sf-menu-item {
        width: 100%;
        border: none;
        background: transparent;
        padding: 0.6rem 0.75rem;
        border-radius: 10px;
        text-align: left;
        font-size: 0.86rem;
        font-weight: 500;
        color: #1f2937;
        cursor: pointer;
      }
      .m-sf-menu-item:active {
        background: #f3f5f9;
      }
      .m-sf-menu-item.is-danger {
        color: #dc2626;
      }

      /* Tira de viñetas arriba estilo Google Chrome sobre el fondo #f0f4f9 */
      .chrome-shell {
        border: none;
        border-radius: 0;
        background: transparent;
        box-shadow: none;
        overflow: visible;
      }
      .chrome-tabstrip {
        background: var(--bg-card);
        padding: 0.15rem 0.7rem 0;
      }
      .chrome-tab {
        height: 36px;
        padding: 0 0.78rem;
        border-radius: 12px 12px 0 0;
        font-size: 0.82rem;
      }
      .chrome-tab.is-active {
        box-shadow: none;
      }

      /* Sub-barra superior dentro de la hoja blanca: Chips Apartar / Publicado + Descargar */
      .m-sf-subbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.45rem;
        margin-bottom: 0.8rem;
      }
      .m-download-chip {
        flex-shrink: 0;
        color: #1f2937;
      }

      /* Chips suaves de Apartar / Publicado sin bordes ni cajas */
      .m-sf-status-chips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.38rem;
        flex: 1;
        min-width: 0;
      }
      .m-status-chip {
        display: inline-flex;
        align-items: center;
        gap: 0.38rem;
        height: 30px;
        padding: 0 0.72rem;
        border: none;
        border-radius: var(--radius-pill);
        background: var(--bg-card);
        color: var(--text-secondary);
        font-size: 0.78rem;
        font-weight: 500;
        cursor: pointer;
      }
      .m-status-chip.is-taken {
        background: var(--warning-soft);
        color: var(--warning);
      }
      .m-status-chip.is-published {
        background: var(--selected-bg);
        color: var(--selected-text);
      }
      .m-status-chip:disabled {
        opacity: 0.65;
      }
      .m-chip-dot {
        width: 13px;
        height: 13px;
        border-radius: 999px;
        border: 1.6px solid #94a3b8;
        background: transparent;
        flex-shrink: 0;
      }
      .m-chip-dot.is-on {
        border-color: #d97706;
        background: #d97706;
      }

      .chrome-window-body {
        grid-template-columns: 1fr;
        min-height: calc(100vh - 94px);
        background: #ffffff;
        border-radius: 20px 20px 0 0;
        padding: 0.85rem 0.95rem 5.8rem;
        align-content: start;
      }
      .window-photos-pane {
        padding: 0;
      }

      /* Tarjetas de fotos en 2 columnas minimalistas */
      .photos-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
      }
      .photo-tile {
        aspect-ratio: auto;
        overflow: visible;
        border: none;
        border-radius: var(--radius-lg);
        background: var(--bg-card);
        padding: 0.52rem 0.55rem 0.58rem;
        display: flex;
        flex-direction: column;
        gap: 0.48rem;
      }
      .photo-tile.has-menu-open {
        z-index: 30;
      }
      .photo-tile.is-selected {
        background: var(--selected-bg);
        color: var(--selected-text);
        outline: none;
      }
      .sf-card-head {
        position: relative;
        display: flex;
        align-items: center;
        gap: 0.42rem;
        min-width: 0;
        padding: 0.1rem 0.1rem;
        cursor: pointer;
      }
      .sf-selected-pill {
        width: 18px;
        height: 18px;
        border-radius: var(--radius-pill);
        background: var(--brand);
        color: #ffffff;
        font-size: 0.68rem;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .photo-card-menu {
        position: absolute;
        top: calc(100% + 4px);
        right: 0;
        min-width: 182px;
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
        padding: 0.3rem;
        z-index: 50;
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
      }
      .photo-menu-item,
      .photo-menu-back {
        width: 100%;
        border: none;
        background: transparent;
        padding: 0.5rem 0.62rem;
        border-radius: 8px;
        display: flex;
        align-items: center;
        gap: 0.42rem;
        text-align: left;
        font-size: 0.82rem;
        font-weight: 500;
        color: #1f2937;
        cursor: pointer;
      }
      .photo-menu-item:active,
      .photo-menu-back:active {
        background: #f3f5f9;
      }
      .photo-menu-item.has-sub {
        justify-content: space-between;
      }
      .photo-menu-item.is-danger {
        color: #dc2626;
      }
      .photo-menu-back {
        font-weight: 700;
        font-size: 0.78rem;
        color: #4b5563;
        border-bottom: 1px solid #f1f5f9;
        border-radius: 8px 8px 0 0;
        margin-bottom: 0.1rem;
      }
      .menu-chevron {
        color: #9ca3af;
        font-size: 1rem;
        line-height: 1;
      }
      .photo-menu-folder-name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .photo-menu-folder-count {
        font-size: 0.72rem;
        color: #6b7280;
        background: #f3f4f6;
        padding: 0.05rem 0.36rem;
        border-radius: 999px;
      }
      .sf-file-icon {
        width: 19px;
        height: 19px;
        border-radius: 5px;
        background: var(--file-badge);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .sf-file-icon.is-draft {
        background: #f59e0b;
      }
      .sf-file-label {
        flex: 1;
        min-width: 0;
        font-size: 0.8rem;
        font-weight: 500;
        color: #1f2937;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sf-card-check {
        width: 24px;
        height: 24px;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: #4b5563;
        font-size: 0.75rem;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        cursor: pointer;
        padding: 0;
      }
      .sf-card-check.checked {
        background: #495579;
        color: #ffffff;
      }
      .sf-card-check.is-remove {
        color: #dc2626;
      }
      .photo-media-box {
        width: 100%;
        height: auto;
        aspect-ratio: 4 / 5;
        border-radius: 10px;
        overflow: hidden;
        background: var(--bg-media);
      }

      .window-dropzone {
        min-height: 230px;
        border: none;
        border-radius: 18px;
        background: var(--bg-card);
      }

      /* Vista de detalles siempre abajo del todo, limpia sin bordes ni cajas */
      .window-photos-pane {
        order: 1;
        padding: 0;
      }
      .window-details-pane {
        order: 2;
        border: none;
        background: transparent;
        padding: 1.15rem 0 0;
        margin-top: 0.35rem;
        gap: 0.75rem;
      }
      .minimal-input {
        border: 1.5px solid transparent;
        background: var(--bg-card);
        border-radius: var(--radius-md);
        font-size: 0.88rem;
        padding: 0.62rem 0.78rem;
      }
      .minimal-input:focus {
        background: var(--bg-surface);
        border-color: var(--brand);
        box-shadow: none;
      }

      /* FAB '+' minimalista abajo a la derecha */
      .m-sf-fab {
        position: fixed;
        right: 1.1rem;
        bottom: 1.25rem;
        z-index: 40;
        width: 58px;
        height: 58px;
        border-radius: 18px;
        background: var(--brand-soft);
        color: var(--brand);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: var(--shadow-md);
        cursor: pointer;
      }
      .m-sf-fab:active {
        transform: scale(0.96);
      }

      /* En móvil, los botones Guardar / Guardar y salir van arriba en la barra */
      .mobile-topbar-save {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        flex-shrink: 0;
      }
      .mobile-save-btn {
        padding: 0.36rem 0.6rem;
        font-size: 0.76rem;
        border-radius: 999px;
        white-space: nowrap;
      }
      .chrome-footer-save,
      .chrome-footer-save.has-pending {
        display: none !important;
      }
    }
  `],
})
export class ProductDetailComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly catalog = inject(CatalogService);
  readonly photos = inject(PhotoService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly garment = signal<ProductDetail | null>(null);
  readonly loosePhotos = signal<Photo[]>([]);
  readonly groups = signal<Folder[]>([]);

  readonly activeGroupId = signal<string | null>(null);
  readonly activeGroup = computed(() => {
    const list = this.groups();
    if (!list.length) return null;
    const id = this.activeGroupId();
    return list.find((g) => g.id === id) || list[0];
  });

  readonly currentPhotos = computed(() => {
    const grp = this.activeGroup();
    return grp ? grp.photos : this.loosePhotos();
  });

  readonly canShowAutoSplit = computed(() => {
    if (!this.auth.hasPermission('can_create')) return false;
    const grp = this.activeGroup();
    if (!grp || grp.photos.length < 2) return false;
    return this.groups().some((other) => other.id !== grp.id && other.photos.length === 0);
  });

  readonly displayedTitle = computed(() => {
    const grp = this.activeGroup();
    if (grp && grp.title) {
      return grp.title;
    }
    const g = this.garment();
    if (!g || this.isUntitledName(g.name)) return null;
    return g.name;
  });

  readonly displayedPrice = computed(() => {
    const grp = this.activeGroup();
    if (grp && grp.price && grp.price !== '0.00') {
      return grp.price;
    }
    return this.garment()?.base_price || null;
  });

  readonly displayedDescription = computed(() => {
    const grp = this.activeGroup();
    if (grp && grp.description) {
      return grp.description;
    }
    return this.garment()?.description || null;
  });

  readonly garmentDisplayTitle = computed(() => {
    const g = this.garment();
    if (!g) return '';
    if (!this.isUntitledName(g.name)) return g.name;
    const firstTitle = this.groups()[0]?.title;
    if (firstTitle) return firstTitle;
    return g.code ? '' : 'Asigna un código';
  });

  isUntitledName(name: string | null | undefined): boolean {
    return !name || name === 'Prenda sin título' || name === 'Producto sin título';
  }

  readonly pendingUploads = signal<PendingPhotoUpload[]>([]);
  readonly activePendingUploads = computed(() => {
    const grpId = this.activeGroup()?.id ?? null;
    return this.pendingUploads().filter((item) => item.folderId === grpId);
  });

  readonly distributing = signal(false);
  readonly creatingGroup = signal(false);
  readonly downloadingZip = signal(false);
  readonly takingGroupBusy = signal(false);
  readonly publishingGroupBusy = signal(false);
  readonly togglingSold = signal(false);
  readonly trashingGarment = signal(false);
  readonly hoveredDropTarget = signal<string | null>(null);
  readonly draggingPhotoId = signal<string | null>(null);
  readonly hoveredPhotoDropId = signal<string | null>(null);
  readonly marqueeBox = signal<{ left: number; top: number; width: number; height: number } | null>(null);

  private marqueeStart: { x: number; y: number } | null = null;
  private marqueeBaseSelection: string[] = [];
  readonly selectedPhotoIds = signal<string[]>([]);
  readonly bulkActionBusy = signal(false);
  readonly moveMenuOpen = signal(false);
  readonly mobileActionsMenuOpen = signal(false);
  readonly openPhotoMenuId = signal<string | null>(null);
  readonly photoMenuShowMove = signal(false);
  readonly otherGroups = computed(() => {
    const activeId = this.activeGroup()?.id;
    return this.groups().filter((g) => g.id !== activeId);
  });
  readonly allCurrentSelected = computed(() => {
    const list = this.currentPhotos();
    const sel = this.selectedPhotoIds();
    return list.length > 0 && list.every((p) => sel.includes(p.id));
  });
  readonly copiedKey = signal<string | null>(null);

  readonly editingInlineCode = signal(false);
  readonly savingInlineCode = signal(false);
  inlineCodeDraft = '';

  readonly editingGroupId = signal<string | null>(null);
  readonly savingGroupName = signal(false);
  inlineGroupNameDraft = '';

  readonly savingFicha = signal(false);
  readonly uploadingPending = signal(false);
  readonly justSavedFicha = signal(false);
  readonly showLeaveConfirmModal = signal(false);
  readonly generatingAi = signal(false);
  aiExtraInstructions = '';
  private bypassLeaveGuard = false;
  protected readonly String = String;
  fichaDraft = {
    groupLabel: '',
    title: '',
    price: '',
    description: '',
    size: '',
    code: '',
    brand: '',
    notes: '',
  };
  private lastSavedDraftSnapshot = '';

  readonly lightboxPhotos = signal<Photo[] | null>(null);
  readonly lightboxStartIndex = signal(0);

  private draggedPhotoIds: string[] = [];
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  private ensuringDefaultGroup = false;
  private materializingPromise: Promise<ProductDetail | null> | null = null;
  private routeSub: Subscription | null = null;
  private currentRouteId: string | null = null;

  @HostListener('document:click')
  onDocumentClickCloseMenus(): void {
    if (this.mobileActionsMenuOpen()) {
      this.mobileActionsMenuOpen.set(false);
    }
    if (this.moveMenuOpen()) {
      this.moveMenuOpen.set(false);
    }
    if (this.openPhotoMenuId()) {
      this.openPhotoMenuId.set(null);
      this.photoMenuShowMove.set(false);
    }
  }

  togglePhotoCardMenu(photoId: string, event: Event): void {
    event.stopPropagation();
    this.mobileActionsMenuOpen.set(false);
    this.moveMenuOpen.set(false);
    if (this.openPhotoMenuId() === photoId) {
      this.openPhotoMenuId.set(null);
      this.photoMenuShowMove.set(false);
    } else {
      this.photoMenuShowMove.set(false);
      this.openPhotoMenuId.set(photoId);
    }
  }

  onPhotoMenuSelect(photoId: string, event: MouseEvent): void {
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    this.toggleSelectPhoto(photoId, event);
  }

  moveSinglePhotoToFolder(photoId: string, targetGroupId: string, event: Event): void {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    this.executeMovePhotos([photoId], targetGroupId);
  }

  toggleMobileActionsMenu(event: Event): void {
    event.stopPropagation();
    this.mobileActionsMenuOpen.update((open) => !open);
  }

  onMobileRenameActiveFolder(event: Event): void {
    this.mobileActionsMenuOpen.set(false);
    const grp = this.activeGroup();
    if (!grp) return;
    this.startEditingGroupName(grp, event);
  }

  @HostListener('window:beforeunload', ['$event'])
  onWindowBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasAnyPendingChanges()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  canLeaveRoute(): boolean {
    if (!this.auth.isAuthenticated() || this.bypassLeaveGuard || !this.hasAnyPendingChanges()) {
      this.bypassLeaveGuard = false;
      return true;
    }
    return window.confirm(
      'Tienes fotos o detalles sin guardar en este producto. ¿Seguro que quieres salir sin guardar?'
    );
  }

  onBackClick(): void {
    if (!this.hasAnyPendingChanges()) {
      void this.router.navigate(['/']);
      return;
    }
    this.showLeaveConfirmModal.set(true);
  }

  confirmDiscardAndLeave(): void {
    this.showLeaveConfirmModal.set(false);
    this.bypassLeaveGuard = true;
    void this.router.navigate(['/']);
  }

  async saveAndLeave(): Promise<void> {
    await this.saveFicha(undefined, true);
    if (!this.hasAnyPendingChanges() && !this.savingFicha()) {
      this.showLeaveConfirmModal.set(false);
      this.bypassLeaveGuard = true;
      void this.router.navigate(['/']);
    }
  }

  ngOnInit(): void {
    this.routeSub = this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (!id || id === this.currentRouteId) {
        if (!id) {
          this.loading.set(false);
        }
        return;
      }
      this.currentRouteId = id;
      this.resetStateForRouteSwitch();

      if (id.startsWith('draft-')) {
        const draftFiles = this.catalog.consumeVirtualDraft(id);
        if (!draftFiles?.length) {
          this.loading.set(false);
          void this.router.navigate(['/']);
          return;
        }
        this.openVirtualDraftImmediately(id, draftFiles);
        return;
      }

      this.reloadGarment(id, true);
    });
  }

  private resetStateForRouteSwitch(): void {
    for (const item of this.pendingUploads()) {
      URL.revokeObjectURL(item.previewUrl);
    }
    this.pendingUploads.set([]);
    this.selectedPhotoIds.set([]);
    this.moveMenuOpen.set(false);
    this.editingInlineCode.set(false);
    this.activeGroupId.set(null);
    this.loosePhotos.set([]);
    this.groups.set([]);
    this.garment.set(null);
    this.generatingAi.set(false);
    this.savingFicha.set(false);
    this.uploadingPending.set(false);
    this.justSavedFicha.set(false);
    this.ensuringDefaultGroup = false;
    this.materializingPromise = null;
  }

  private openVirtualDraftImmediately(draftId: string, files: File[]): void {
    const nowIso = new Date().toISOString();
    const draftGroupId = `${draftId}-group-1`;

    const virtualGroup: Folder = {
      id: draftGroupId,
      product_id: draftId,
      folder_number: 1,
      label: null,
      title: '',
      description: '',
      price: '0.00',
      is_taken: false,
      taken_by: null,
      taken_at: null,
      taken_note: null,
      times_taken: 0,
      is_published: false,
      published_at: null,
      photos_count: 0,
      photos: [],
      deleted_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const virtualGarment: ProductDetail = {
      id: draftId,
      code: null,
      name: null,
      size: null,
      brand: null,
      base_price: null,
      status: 'available',
      total_folders_count: 1,
      available_folders_count: 1,
      loose_photos_count: 0,
      cover_photo_id: null,
      deleted_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      description: null,
      notes: null,
      loose_photos: [],
      folders: [virtualGroup],
      folders_total: 1,
      folders_limit: 100,
      folders_offset: 0,
      folders_has_more: false,
    };

    const queue: PendingPhotoUpload[] = files.map((file, idx) => ({
      tempId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
      folderId: draftGroupId,
      previewUrl: URL.createObjectURL(file),
      filename: file.name,
      file,
    }));

    // 0 ms: muestra el producto virtual y las fotos en borrador local SIN guardar nada en el servidor todavía
    this.garment.set(virtualGarment);
    this.groups.set([virtualGroup]);
    this.activeGroupId.set(draftGroupId);
    this.syncFichaDraft();
    this.pendingUploads.set(queue);
    this.loading.set(false);
    setTimeout(() => this.maybeAutoGenerateDraftAi(draftGroupId), 0);
  }

  private async materializeVirtualDraft(
    draftGroupId: string
  ): Promise<ProductDetail | null> {
    try {
      const initialCode = this.fichaDraft.code.trim() || null;
      const createdGarment = await firstValueFrom(
        this.catalog.createProduct({ code: initialCode })
      );
      const realGroup = await firstValueFrom(
        this.catalog.createFolder(createdGarment.id, {})
      );

      const materialized: ProductDetail = {
        ...createdGarment,
        folders: [realGroup],
        folders_total: 1,
        total_folders_count: 1,
        available_folders_count: 1,
      };

      this.garment.set(materialized);
      this.groups.update((list) =>
        list.map((g) => (g.id === draftGroupId ? realGroup : g))
      );
      if (this.activeGroupId() === draftGroupId) {
        this.activeGroupId.set(realGroup.id);
      }

      this.pendingUploads.update((prev) =>
        prev.map((p) => (p.folderId === draftGroupId ? { ...p, folderId: realGroup.id } : p))
      );

      this.currentRouteId = createdGarment.id;
      this.location.replaceState(`/products/${createdGarment.id}`);
      return materialized;
    } catch (err: unknown) {
      this.toast.error(
        err instanceof HttpErrorResponse
          ? err.error?.detail || 'No se pudo crear el producto en el servidor.'
          : 'No se pudo crear el producto en el servidor.'
      );
      return null;
    } finally {
      this.materializingPromise = null;
    }
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    for (const item of this.pendingUploads()) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }

  pendingCountForGroup(folderId: string): number {
    return this.pendingUploads().filter((item) => item.folderId === folderId).length;
  }

  groupDisplayName(grp: Folder): string {
    return grp.label || `Carpeta ${grp.folder_number}`;
  }

  private reloadGarment(productId: string, initialLoad = false): void {
    if (initialLoad) {
      this.loading.set(true);
    }
    this.catalog.getProduct(productId, 100, 0).subscribe({
      next: (detail) => {
        void this.hydrateAndEnsureDefaultGroup(detail);
      },
      error: () => {
        this.garment.set(null);
        this.loading.set(false);
      },
    });
  }

  /**
   * Garantiza que todo producto tenga siempre 'Carpeta 1' como pestaña por defecto,
   * absorbiendo automáticamente cualquier foto suelta de productos anteriores.
   */
  private async hydrateAndEnsureDefaultGroup(detail: ProductDetail): Promise<void> {
    if (this.auth.hasPermission('can_create') && !this.ensuringDefaultGroup) {
      if (detail.folders.length === 0) {
        this.ensuringDefaultGroup = true;
        try {
          const initialTitle =
            detail.name && detail.name !== 'Prenda sin título' ? detail.name : '';
          const createdGroup = await firstValueFrom(
            this.catalog.createFolder(detail.id, {
              title: initialTitle,
              description: detail.description || '',
              price: detail.base_price || '0.00',
            })
          );
          if (detail.loose_photos?.length) {
            await firstValueFrom(
              this.photos.movePhotos(
                detail.id,
                detail.loose_photos.map((p) => p.id),
                createdGroup.id
              )
            );
          }
          const refreshed = await firstValueFrom(this.catalog.getProduct(detail.id, 100, 0));
          this.ensuringDefaultGroup = false;
          this.applyDetailState(refreshed);
          return;
        } catch {
          this.ensuringDefaultGroup = false;
        }
      } else if (detail.loose_photos?.length) {
        this.ensuringDefaultGroup = true;
        try {
          await firstValueFrom(
            this.photos.movePhotos(
              detail.id,
              detail.loose_photos.map((p) => p.id),
              detail.folders[0].id
            )
          );
          const refreshed = await firstValueFrom(this.catalog.getProduct(detail.id, 100, 0));
          this.ensuringDefaultGroup = false;
          this.applyDetailState(refreshed);
          return;
        } catch {
          this.ensuringDefaultGroup = false;
        }
      }
    }

    this.applyDetailState(detail);
  }

  private applyDetailState(detail: ProductDetail): void {
    this.garment.set(detail);
    this.loosePhotos.set(detail.loose_photos || []);
    this.groups.set(detail.folders || []);

    const currentId = this.activeGroupId();
    if (!currentId || !detail.folders.some((g) => g.id === currentId)) {
      this.activeGroupId.set(detail.folders[0]?.id ?? null);
    }
    this.syncFichaDraft();
    this.loading.set(false);

    // Si venimos de crear el producto eligiendo fotos desde la galería, las mostramos difuminadas de inmediato y subimos en segundo plano
    const queuedFiles = this.catalog.takePendingUploadFiles(detail.id);
    if (queuedFiles.length > 0) {
      const targetGroup = this.activeGroup() || detail.folders[0] || null;
      this.uploadFilesToTarget(queuedFiles, targetGroup);
    }
  }

  selectGroupTab(grp: Folder): void {
    if (this.editingGroupId() && this.editingGroupId() !== grp.id) {
      this.editingGroupId.set(null);
    }
    this.activeGroupId.set(grp.id);
    this.syncFichaDraft();
    this.clearSelection();
  }

  startEditingGroupName(grp: Folder, event: Event): void {
    event.stopPropagation();
    if (!this.auth.hasPermission('can_edit')) return;
    this.inlineGroupNameDraft = grp.label || '';
    this.editingGroupId.set(grp.id);
    setTimeout(() => {
      const el = document.getElementById(`tab-rename-${grp.id}`) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    }, 0);
  }

  cancelEditingGroupName(event?: Event): void {
    event?.stopPropagation();
    this.editingGroupId.set(null);
  }

  async saveEditingGroupName(grp: Folder, event: Event): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    if (this.savingGroupName()) return;

    const cleanLabel = this.inlineGroupNameDraft.trim() || null;
    if (cleanLabel === (grp.label || null)) {
      this.editingGroupId.set(null);
      return;
    }

    if (grp.id.startsWith('draft-')) {
      this.groups.update((list) =>
        list.map((g) => (g.id === grp.id ? { ...g, label: cleanLabel } : g))
      );
      if (this.activeGroup()?.id === grp.id) {
        this.fichaDraft.groupLabel = cleanLabel || '';
      }
      this.editingGroupId.set(null);
      return;
    }

    this.savingGroupName.set(true);
    try {
      const updated = await firstValueFrom(
        this.catalog.updateFolder(grp.id, { label: cleanLabel })
      );
      this.replaceGroup(updated);
      if (this.activeGroup()?.id === grp.id) {
        this.fichaDraft.groupLabel = updated.label || '';
        this.lastSavedDraftSnapshot = this.buildFichaSnapshot();
      }
      this.editingGroupId.set(null);
      this.toast.success(
        cleanLabel
          ? `Carpeta renombrada a "${cleanLabel}".`
          : `Nombre restablecido a "Carpeta ${grp.folder_number}".`
      );
    } catch (err: unknown) {
      this.toast.error(
        err instanceof HttpErrorResponse
          ? err.error?.detail || 'No se pudo renombrar la carpeta.'
          : 'Error al renombrar la carpeta.'
      );
    } finally {
      this.savingGroupName.set(false);
    }
  }

  // ---------------- EDICIÓN DE DETALLES ----------------

  startInlineCode(): void {
    const g = this.garment();
    if (!g || !this.auth.hasPermission('can_edit')) return;
    this.inlineCodeDraft = g.code || '';
    this.editingInlineCode.set(true);
    setTimeout(() => {
      const el = document.getElementById('inline-code-input') as HTMLInputElement | null;
      el?.focus();
      el?.select();
    }, 0);
  }

  cancelInlineCode(): void {
    this.editingInlineCode.set(false);
  }

  async saveInlineCode(event: Event): Promise<void> {
    event.preventDefault();
    if (this.savingInlineCode()) return;

    this.savingInlineCode.set(true);
    if (this.materializingPromise) {
      await this.materializingPromise;
    }

    const gBefore = this.garment();
    if (!gBefore) {
      this.savingInlineCode.set(false);
      return;
    }
    const cleanCode = this.inlineCodeDraft.trim() || null;
    if (gBefore.id.startsWith('draft-')) {
      this.garment.set({ ...gBefore, code: cleanCode });
      this.fichaDraft.code = cleanCode || '';
      this.editingInlineCode.set(false);
      this.savingInlineCode.set(false);
      return;
    }
    const g = gBefore;
    try {
      const updated = await firstValueFrom(
        this.catalog.updateProduct(g.id, { code: cleanCode })
      );
      this.garment.set(updated);
      this.fichaDraft.code = updated.code || '';
      this.lastSavedDraftSnapshot = this.buildFichaSnapshot();
      this.editingInlineCode.set(false);
      this.toast.success(cleanCode ? `Código #${cleanCode} guardado.` : 'Código quitado.');
    } catch (err: unknown) {
      this.toast.error(
        err instanceof HttpErrorResponse
          ? err.error?.detail || 'No se pudo guardar el código.'
          : 'Error al guardar el código.'
      );
    } finally {
      this.savingInlineCode.set(false);
    }
  }

  syncFichaDraft(): void {
    const g = this.garment();
    if (!g) return;
    const grp = this.activeGroup();

    this.fichaDraft = {
      groupLabel: grp?.label || '',
      title: grp?.title || '',
      price:
        grp && grp.price && grp.price !== '0.00'
          ? grp.price
          : g.base_price || '',
      description: grp?.description || '',
      size: g.size || '',
      code: g.code || '',
      brand: g.brand || '',
      notes: g.notes || '',
    };
    this.lastSavedDraftSnapshot = this.buildFichaSnapshot();
  }

  private buildFichaSnapshot(): string {
    return JSON.stringify({
      groupLabel: (this.fichaDraft.groupLabel ?? '').trim(),
      title: (this.fichaDraft.title ?? '').trim(),
      price: String(this.fichaDraft.price ?? '').trim(),
      description: (this.fichaDraft.description ?? '').trim(),
      size: (this.fichaDraft.size ?? '').trim(),
      code: (this.fichaDraft.code ?? '').trim(),
      brand: (this.fichaDraft.brand ?? '').trim(),
      notes: (this.fichaDraft.notes ?? '').trim(),
    });
  }

  hasUnsavedFichaChanges(): boolean {
    if (!this.auth.hasPermission('can_edit') || !this.lastSavedDraftSnapshot) return false;
    return this.buildFichaSnapshot() !== this.lastSavedDraftSnapshot;
  }

  hasAnyPendingChanges(): boolean {
    const hasPendingPhotos =
      this.auth.hasPermission('can_create') && this.pendingUploads().length > 0;
    return hasPendingPhotos || this.hasUnsavedFichaChanges();
  }

  removePendingUpload(tempId: string, event: Event): void {
    event.stopPropagation();
    const target = this.pendingUploads().find((p) => p.tempId === tempId);
    if (target) {
      URL.revokeObjectURL(target.previewUrl);
    }
    this.pendingUploads.update((list) => list.filter((p) => p.tempId !== tempId));
  }

  private normalizeCompare(text: string | null | undefined): string {
    return (text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  duplicateTitleGroupNumber(): number | null {
    const active = this.activeGroup();
    const current = this.normalizeCompare(this.fichaDraft.title);
    if (!active || !current) return null;
    const match = this.groups().find(
      (other) => other.id !== active.id && this.normalizeCompare(other.title) === current
    );
    return match ? match.folder_number : null;
  }

  duplicateDescGroupNumber(): number | null {
    const active = this.activeGroup();
    const current = this.normalizeCompare(this.fichaDraft.description);
    if (!active || !current) return null;
    const match = this.groups().find(
      (other) => other.id !== active.id && this.normalizeCompare(other.description) === current
    );
    return match ? match.folder_number : null;
  }

  async generateDetailsWithAi(): Promise<void> {
    if (!this.auth.hasPermission('can_edit') || this.generatingAi()) return;

    const g = this.garment();
    const grp = this.activeGroup();
    const pendingFiles = this.activePendingUploads().map((p) => p.file);
    if (!g || !grp) return;
    if (this.currentPhotos().length === 0 && pendingFiles.length === 0) {
      this.toast.info('Añade primero al menos una foto en esta carpeta.');
      return;
    }

    const requestedGroupId = grp.id;
    this.generatingAi.set(true);
    try {
      // UNA SOLA CONSULTA: funciona tanto con fotos locales sin guardar como con fotos ya guardadas
      const res =
        pendingFiles.length > 0
          ? await firstValueFrom(
              this.catalog.generateAiPreviewFromFiles(pendingFiles, {
                brand: this.fichaDraft.brand,
                size: this.fichaDraft.size,
                productId: g.id,
                folderId: grp.id,
                extraInstructions: this.aiExtraInstructions,
              })
            )
          : await firstValueFrom(
              this.catalog.generateFolderDetailsWithAi(requestedGroupId, this.aiExtraInstructions)
            );

      if (this.activeGroup()?.id === requestedGroupId) {
        this.fichaDraft.title = res.title || '';
        this.fichaDraft.description = res.description || '';
        if (!this.fichaDraft.brand.trim() && res.brand) {
          this.fichaDraft.brand = res.brand;
        }
        if (!this.fichaDraft.size.trim() && res.size) {
          this.fichaDraft.size = res.size;
        }
        this.justSavedFicha.set(false);
      }
      this.toast.info('✨ Detalles generados. Pulsa "Guardar" cuando quieras guardar y volver al catálogo.');
    } catch (err: unknown) {
      const detail =
        err instanceof HttpErrorResponse
          ? err.error?.detail || 'No se pudo generar con IA. Pulsa de nuevo para volver a intentarlo.'
          : 'No se pudo generar con IA. Pulsa de nuevo para volver a intentarlo.';
      this.toast.error(detail);
    } finally {
      this.generatingAi.set(false);
    }
  }

  async saveFicha(event?: Event, silent = false, exitAfterSave = false): Promise<void> {
    event?.preventDefault();
    if (!this.auth.hasPermission('can_edit') && !this.auth.hasPermission('can_create')) return;
    if (this.savingFicha()) return;

    const dupTitleNum = this.duplicateTitleGroupNumber();
    if (dupTitleNum !== null) {
      this.toast.error(
        `El título no puede ser igual al de la Carpeta ${dupTitleNum} para evitar contenido duplicado.`
      );
      return;
    }
    const dupDescNum = this.duplicateDescGroupNumber();
    if (dupDescNum !== null) {
      this.toast.error(
        `La descripción no puede ser igual a la de la Carpeta ${dupDescNum} para evitar contenido duplicado.`
      );
      return;
    }

    this.savingFicha.set(true);
    this.justSavedFicha.set(false);

    try {
      // 1. Si era un borrador virtual nuevo, crear primero producto + Carpeta 1 en MySQL
      if (this.garment()?.id.startsWith('draft-')) {
        const draftGroupId = this.groups()[0]?.id;
        if (!draftGroupId) {
          this.savingFicha.set(false);
          return;
        }
        const materialized = await this.materializeVirtualDraft(draftGroupId);
        if (!materialized) {
          this.savingFicha.set(false);
          return;
        }
      }

      const g = this.garment();
      if (!g || g.id.startsWith('draft-')) {
        this.savingFicha.set(false);
        return;
      }

      // 2. Subir las fotos pendientes si el usuario añadió fotos nuevas
      let uploadedNewPhotos = false;
      const queuedToUpload = [...this.pendingUploads()];
      if (queuedToUpload.length > 0 && this.auth.hasPermission('can_create')) {
        this.uploadingPending.set(true);
        try {
          const uploadedCount = await this.processUploadQueue(g.id, queuedToUpload);
          uploadedNewPhotos = uploadedCount > 0;
        } finally {
          this.uploadingPending.set(false);
        }
      }

      // 3. Guardar detalles de la carpeta y del producto
      if (this.auth.hasPermission('can_edit')) {
        const grp = this.activeGroup();
        const cleanTitle = this.fichaDraft.title.trim();
        const cleanDesc = this.fichaDraft.description.trim();
        const cleanPrice =
          this.fichaDraft.price !== '' && this.fichaDraft.price !== null
            ? String(this.fichaDraft.price)
            : null;

        if (grp) {
          const garmentPatch: UpdateProductRequest = {
            size: this.fichaDraft.size.trim() || null,
            brand: this.fichaDraft.brand.trim() || null,
            notes: this.fichaDraft.notes.trim() || null,
          };

          const isFirstGroup = this.groups()[0]?.id === grp.id;
          if (cleanPrice && (isFirstGroup || !g.base_price)) {
            garmentPatch.base_price = cleanPrice;
          }

          const [updatedGroup, updatedGarment] = await Promise.all([
            firstValueFrom(
              this.catalog.updateFolder(grp.id, {
                label: this.fichaDraft.groupLabel.trim() || null,
                title: cleanTitle,
                description: cleanDesc,
                price: cleanPrice ?? '0.00',
              })
            ),
            firstValueFrom(this.catalog.updateProduct(g.id, garmentPatch)),
          ]);
          this.replaceGroup(updatedGroup);
          this.garment.set(updatedGarment);
        } else {
          const updatedGarment = await firstValueFrom(
            this.catalog.updateProduct(g.id, {
              description: cleanDesc || null,
              base_price: cleanPrice,
              size: this.fichaDraft.size.trim() || null,
              brand: this.fichaDraft.brand.trim() || null,
              notes: this.fichaDraft.notes.trim() || null,
            })
          );
          this.garment.set(updatedGarment);
        }
      }

      this.lastSavedDraftSnapshot = this.buildFichaSnapshot();
      this.savingFicha.set(false);
      const hasRemainingFailedUploads = this.pendingUploads().length > 0;
      if (!hasRemainingFailedUploads) {
        this.justSavedFicha.set(true);
        setTimeout(() => this.justSavedFicha.set(false), 1800);
        if (!silent) {
          this.toast.success('Guardado correctamente');
        }
        if (exitAfterSave) {
          this.bypassLeaveGuard = true;
          void this.router.navigate(['/']);
        }
      }
    } catch (err: unknown) {
      this.uploadingPending.set(false);
      this.savingFicha.set(false);
      this.toast.error(
        err instanceof HttpErrorResponse
          ? err.error?.detail || 'No se pudieron guardar los cambios.'
          : 'Error al guardar.'
      );
    }
  }

  // ---------------- SUBIDA DE FOTOS ----------------

  onFilePicker(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.uploadFilesToTarget(Array.from(input.files), this.activeGroup());
      input.value = '';
    }
  }

  onWorkspaceDragOver(event: DragEvent): void {
    if (!this.auth.hasPermission('can_create')) return;
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  onWorkspaceFileDrop(event: DragEvent): void {
    if (!this.auth.hasPermission('can_create')) return;
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    event.preventDefault();
    this.uploadFilesToTarget(Array.from(files), this.activeGroup());
  }

  private uploadFilesToTarget(rawFiles: File[], targetGroup: Folder | null): void {
    const g = this.garment();
    if (!g) return;

    const valid = rawFiles.filter((f) =>
      ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
    );
    if (!valid.length) {
      this.toast.error('Solo se admiten fotos JPG, PNG o WEBP.');
      return;
    }

    const targetGroupId = targetGroup ? targetGroup.id : null;
    const queue: PendingPhotoUpload[] = valid.map((file, idx) => ({
      tempId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
      folderId: targetGroupId,
      previewUrl: URL.createObjectURL(file),
      filename: file.name,
      file,
    }));

    // Mostrar al instante en borrador local; NO se suben al servidor hasta pulsar Guardar
    this.pendingUploads.update((prev) => [...prev, ...queue]);
    this.maybeAutoGenerateDraftAi(targetGroupId);
  }

  private maybeAutoGenerateDraftAi(targetGroupId: string | null): void {
    const isTargetingActive = !targetGroupId || this.activeGroup()?.id === targetGroupId;
    if (
      isTargetingActive &&
      this.auth.hasPermission('can_edit') &&
      !this.generatingAi() &&
      !this.fichaDraft.title.trim() &&
      !this.fichaDraft.description.trim() &&
      !this.fichaDraft.size.trim()
    ) {
      void this.generateDetailsWithAi();
    }
  }

  private async processUploadQueue(productId: string, queue: PendingPhotoUpload[]): Promise<number> {
    const CONCURRENCY = 3;
    let cursor = 0;
    let uploadedCount = 0;
    let failedCount = 0;
    let lastErrorDetail = '';

    const worker = async (): Promise<void> => {
      while (cursor < queue.length) {
        const item = queue[cursor++];
        try {
          const uploaded = item.folderId
            ? await firstValueFrom(this.photos.uploadPhotos(item.folderId, [item.file]))
            : await firstValueFrom(this.photos.uploadLoosePhotos(productId, [item.file]));

          uploadedCount += uploaded.length;

          if (item.folderId) {
            this.groups.update((list) =>
              list.map((grp) =>
                grp.id === item.folderId
                  ? {
                      ...grp,
                      photos: [...grp.photos, ...uploaded],
                      photos_count: grp.photos.length + uploaded.length,
                    }
                  : grp
              )
            );
          } else {
            this.loosePhotos.update((prev) => [...prev, ...uploaded]);
          }
          URL.revokeObjectURL(item.previewUrl);
          this.pendingUploads.update((prev) =>
            prev.filter((pending) => pending.tempId !== item.tempId)
          );
        } catch (err: unknown) {
          failedCount += 1;
          if (err instanceof HttpErrorResponse && err.error?.detail) {
            lastErrorDetail = String(err.error.detail);
          }
        }
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => worker());
    await Promise.all(workers);

    if (failedCount > 0) {
      this.toast.error(
        lastErrorDetail ||
          `No se pudieron subir ${failedCount} foto(s). Quedan listas en pantalla para reintentar al pulsar Guardar.`
      );
    }
    return uploadedCount;
  }

  /**
   * Si es la primera vez que se suben fotos a una carpeta (sin título ni descripción todavía),
   * genera título y descripción con IA en una sola consulta y los guarda en base de datos.
   */
  private async autoGenerateAndSaveGroupDetailsIfEmpty(
    productId: string,
    folderId: string
  ): Promise<void> {
    if (!this.auth.hasPermission('can_edit') || this.generatingAi()) return;

    const grp = this.groups().find((item) => item.id === folderId);
    const g = this.garment();
    if (!grp || !g || g.id !== productId || g.id.startsWith('draft-') || grp.id.startsWith('draft-')) {
      return;
    }
    if (grp.photos.length === 0) return;

    // Si ya tiene título o descripción guardados, NO regenerar al subir más fotos
    if (grp.title.trim() || grp.description.trim()) {
      return;
    }
    if (
      this.activeGroup()?.id === folderId &&
      (this.fichaDraft.title.trim() || this.fichaDraft.description.trim())
    ) {
      return;
    }

    this.generatingAi.set(true);
    try {
      const res = await firstValueFrom(this.catalog.generateFolderDetailsWithAi(folderId));
      const nextTitle = (res.title || '').trim();
      const nextDesc = (res.description || '').trim();
      if (!nextTitle && !nextDesc) {
        return;
      }

      const currentPrice =
        grp.price && grp.price !== '0.00'
          ? grp.price
          : g.base_price || '0.00';

      const updatedGroup = await firstValueFrom(
        this.catalog.updateFolder(folderId, {
          title: nextTitle,
          description: nextDesc,
          price: currentPrice,
        })
      );
      this.replaceGroup(updatedGroup);

      const garmentPatch: UpdateProductRequest = {};
      if (!g.brand && res.brand) garmentPatch.brand = res.brand;
      if (!g.size && res.size) garmentPatch.size = res.size;
      if (Object.keys(garmentPatch).length > 0) {
        const updatedGarment = await firstValueFrom(
          this.catalog.updateProduct(productId, garmentPatch)
        );
        this.garment.set(updatedGarment);
      }

      if (this.activeGroup()?.id === folderId) {
        this.fichaDraft.title = updatedGroup.title || '';
        this.fichaDraft.description = updatedGroup.description || '';
        if (!this.fichaDraft.brand.trim() && res.brand) {
          this.fichaDraft.brand = res.brand;
        }
        if (!this.fichaDraft.size.trim() && res.size) {
          this.fichaDraft.size = res.size;
        }
        this.lastSavedDraftSnapshot = this.buildFichaSnapshot();
        this.justSavedFicha.set(true);
        setTimeout(() => this.justSavedFicha.set(false), 2000);
      }
      this.toast.success('✨ Título y descripción generados y guardados.');
    } catch (err: unknown) {
      const detail =
        err instanceof HttpErrorResponse
          ? err.error?.detail ||
            'No se pudo autogenerar con IA. Pulsa "Generar detalles con IA" para reintentar.'
          : 'No se pudo autogenerar con IA. Pulsa "Generar detalles con IA" para reintentar.';
      this.toast.error(detail);
    } finally {
      this.generatingAi.set(false);
    }
  }

  // ---------------- PESTAÑAS ESTILO CHROME Y DRAG & DROP ----------------

  async createFolderAndActivate(): Promise<void> {
    if (this.creatingGroup()) return;
    if (this.materializingPromise) {
      await this.materializingPromise;
    }
    const g = this.garment();
    if (!g || g.id.startsWith('draft-')) return;
    this.creatingGroup.set(true);
    this.catalog.createFolder(g.id, {}).subscribe({
      next: (created) => {
        this.creatingGroup.set(false);
        this.groups.update((prev) => [...prev, created]);
        this.selectGroupTab(created);
        this.toast.info(`Pestaña Carpeta ${created.folder_number} abierta.`);
      },
      error: () => {
        this.creatingGroup.set(false);
        this.toast.error('No se pudo crear la carpeta.');
      },
    });
  }

  onDropOntoNewTabButton(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.hoveredDropTarget.set(null);

    const g = this.garment();
    if (!g || !this.auth.hasPermission('can_create')) return;

    const droppedFiles = event.dataTransfer?.files?.length
      ? Array.from(event.dataTransfer.files)
      : [];
    const movedIds = [...this.draggedPhotoIds];
    this.draggedPhotoIds = [];

    if (!droppedFiles.length && !movedIds.length) return;

    this.catalog.createFolder(g.id, {}).subscribe({
      next: (created) => {
        this.groups.update((prev) => [...prev, created]);
        this.selectGroupTab(created);
        if (droppedFiles.length) {
          this.uploadFilesToTarget(droppedFiles, created);
        } else if (movedIds.length) {
          this.executeMovePhotos(movedIds, created.id);
        }
      },
      error: () => this.toast.error('No se pudo crear la nueva carpeta.'),
    });
  }

  onCloseGroupTab(grp: Folder, event: MouseEvent): void {
    event.stopPropagation();
    this.trashFolder(grp);
  }

  async autoDistributeCurrentGroupPhotos(): Promise<void> {
    const g = this.garment();
    const source = this.activeGroup();
    if (!g || !source || source.photos.length < 2 || this.distributing()) return;

    const emptyTargets = this.groups().filter(
      (other) => other.id !== source.id && other.photos.length === 0
    );
    if (!emptyTargets.length) return;

    this.distributing.set(true);
    try {
      const totalBuckets = emptyTargets.length + 1;
      const perBucket = Math.floor(source.photos.length / totalBuckets);
      if (perBucket < 1) {
        this.distributing.set(false);
        return;
      }

      let cursor = perBucket; // deja las primeras 'perBucket' fotos en la carpeta actual
      for (const dst of emptyTargets) {
        const sliceIds = source.photos.slice(cursor, cursor + perBucket).map((p) => p.id);
        cursor += perBucket;
        if (sliceIds.length > 0) {
          await firstValueFrom(this.photos.movePhotos(g.id, sliceIds, dst.id));
        }
      }
      this.distributing.set(false);
      this.reloadGarment(g.id, false);
      this.toast.success('Fotos repartidas entre las pestañas.');
    } catch {
      this.distributing.set(false);
      this.toast.error('No se pudieron repartir las fotos.');
    }
  }

  onPhotoDragStart(event: DragEvent, photo: Photo): void {
    const currentSel = this.selectedPhotoIds();
    this.draggedPhotoIds = currentSel.includes(photo.id) ? [...currentSel] : [photo.id];
    // Diferimos el cambio visual (.is-dragging con scale/opacity) al siguiente frame
    // para que Chrome/Safari no aborte el dragstart nativo al mutar el elemento arrastrado.
    requestAnimationFrame(() => {
      if (this.draggedPhotoIds.length > 0) {
        this.draggingPhotoId.set(photo.id);
      }
    });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copyMove';
      event.dataTransfer.setData(
        'application/x-sellfolder-photos',
        JSON.stringify(this.draggedPhotoIds)
      );

      if (this.draggedPhotoIds.length > 1) {
        const ghost = document.createElement('div');
        ghost.textContent = `📸 ${this.draggedPhotoIds.length} fotos`;
        ghost.style.cssText =
          'position:fixed;top:-1000px;left:-1000px;padding:6px 12px;border-radius:999px;background:#0f172a;color:#fff;font-size:12px;font-weight:700;box-shadow:0 4px 12px rgba(15,23,42,0.25);';
        document.body.appendChild(ghost);
        event.dataTransfer.setDragImage(ghost, 20, 16);
        setTimeout(() => ghost.remove(), 0);
      }
    }
  }

  isPhotoBeingDragged(photoId: string): boolean {
    if (!this.draggingPhotoId()) return false;
    return this.draggingPhotoId() === photoId || this.draggedPhotoIds.includes(photoId);
  }

  onPhotosPaneMouseDown(event: MouseEvent): void {
    if (event.button !== 0 || this.currentPhotos().length === 0) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(
        '.photo-tile, button, input, label, a, .selection-bar, .chrome-toolbar, .move-menu'
      )
    ) {
      return;
    }

    this.marqueeStart = { x: event.clientX, y: event.clientY };
    this.marqueeBaseSelection =
      event.shiftKey || event.metaKey || event.ctrlKey ? [...this.selectedPhotoIds()] : [];
  }

  @HostListener('window:mousemove', ['$event'])
  onWindowMouseMove(event: MouseEvent): void {
    if (!this.marqueeStart) return;
    const left = Math.min(this.marqueeStart.x, event.clientX);
    const top = Math.min(this.marqueeStart.y, event.clientY);
    const width = Math.abs(event.clientX - this.marqueeStart.x);
    const height = Math.abs(event.clientY - this.marqueeStart.y);

    if (width < 6 && height < 6 && !this.marqueeBox()) {
      return;
    }

    const box = { left, top, width, height };
    this.marqueeBox.set(box);

    const right = left + width;
    const bottom = top + height;
    const tiles = document.querySelectorAll<HTMLElement>('.photos-grid .photo-tile[data-photo-id]');
    const hitIds: string[] = [];
    tiles.forEach((tile) => {
      const rect = tile.getBoundingClientRect();
      if (rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top) {
        const pid = tile.dataset['photoId'];
        if (pid) hitIds.push(pid);
      }
    });

    this.selectedPhotoIds.set(Array.from(new Set([...this.marqueeBaseSelection, ...hitIds])));
  }

  @HostListener('window:mouseup')
  onWindowMouseUp(): void {
    if (!this.marqueeStart) return;
    const hadBox = this.marqueeBox() !== null;
    if (!hadBox && this.marqueeBaseSelection.length === 0) {
      this.clearSelection();
    }
    this.marqueeStart = null;
    this.marqueeBox.set(null);
  }

  onPhotoDragEnd(): void {
    this.draggingPhotoId.set(null);
    this.hoveredPhotoDropId.set(null);
    this.hoveredDropTarget.set(null);
    this.draggedPhotoIds = [];
  }

  onPhotoTileDragOver(event: DragEvent, targetPhoto: Photo): void {
    if (!this.auth.hasPermission('can_create')) return;
    if (event.dataTransfer?.types.includes('Files')) return;
    const sourceId = this.draggingPhotoId();
    if (!sourceId || sourceId === targetPhoto.id) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.hoveredPhotoDropId.set(targetPhoto.id);
  }

  onPhotoTileDragLeave(photoId: string): void {
    if (this.hoveredPhotoDropId() === photoId) {
      this.hoveredPhotoDropId.set(null);
    }
  }

  onPhotoTileDrop(event: DragEvent, targetPhoto: Photo): void {
    if (!this.auth.hasPermission('can_create')) return;
    if (event.dataTransfer?.files?.length) {
      return; // Deja que onWorkspaceFileDrop gestione archivos soltados desde el sistema
    }
    event.preventDefault();
    event.stopPropagation();

    const sourceId = this.draggingPhotoId();
    this.hoveredPhotoDropId.set(null);
    this.draggingPhotoId.set(null);
    this.draggedPhotoIds = [];

    if (!sourceId || sourceId === targetPhoto.id) return;

    const grp = this.activeGroup();
    if (!grp) return;

    const list = [...grp.photos];
    const fromIndex = list.findIndex((p) => p.id === sourceId);
    const toIndex = list.findIndex((p) => p.id === targetPhoto.id);
    if (fromIndex === -1 || toIndex === -1) return;

    const [moved] = list.splice(fromIndex, 1);
    list.splice(toIndex, 0, moved);

    const reorderedPhotos = list.map((p, i) => ({ ...p, position: i + 1 }));
    const previousPhotos = grp.photos;

    // Actualización optimista inmediata en pantalla
    this.groups.update((all) =>
      all.map((item) => (item.id === grp.id ? { ...item, photos: reorderedPhotos } : item))
    );

    const orderedIds = reorderedPhotos.map((p) => p.id);
    this.photos.reorderPhotos(grp.id, orderedIds).subscribe({
      next: (saved) => {
        this.groups.update((all) =>
          all.map((item) => (item.id === grp.id ? { ...item, photos: saved } : item))
        );
        if (toIndex === 0) {
          this.toast.success('Nueva foto de portada guardada.');
        }
      },
      error: () => {
        this.groups.update((all) =>
          all.map((item) => (item.id === grp.id ? { ...item, photos: previousPhotos } : item))
        );
        this.toast.error('No se pudo guardar el nuevo orden de fotos.');
      },
    });
  }

  onTabDragOver(event: DragEvent, targetKey: string): void {
    if (event.dataTransfer?.types.includes('Files') || this.draggedPhotoIds.length > 0) {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = event.dataTransfer.types.includes('Files') ? 'copy' : 'move';
      }
      this.hoveredDropTarget.set(targetKey);
    }
  }

  onTabDragLeave(targetKey: string): void {
    if (this.hoveredDropTarget() === targetKey) {
      this.hoveredDropTarget.set(null);
    }
  }

  onDropOntoTab(event: DragEvent, targetGroup: Folder): void {
    event.preventDefault();
    event.stopPropagation();
    this.hoveredDropTarget.set(null);

    if (event.dataTransfer?.files?.length) {
      this.uploadFilesToTarget(Array.from(event.dataTransfer.files), targetGroup);
      return;
    }

    if (this.draggedPhotoIds.length > 0) {
      if (targetGroup.id === this.activeGroup()?.id) {
        this.draggedPhotoIds = [];
        return;
      }
      const ids = [...this.draggedPhotoIds];
      this.draggedPhotoIds = [];
      this.executeMovePhotos(ids, targetGroup.id);
    }
  }

  moveSelectedPhotosTo(targetGroupId: string): void {
    const ids = this.selectedPhotoIds();
    if (!ids.length) return;
    this.executeMovePhotos(ids, targetGroupId);
  }

  private executeMovePhotos(photoIds: string[], targetGroupId: string): void {
    const g = this.garment();
    if (!g || !photoIds.length) return;

    this.photos.movePhotos(g.id, photoIds, targetGroupId).subscribe({
      next: () => {
        this.clearSelection();
        this.reloadGarment(g.id, false);
        this.toast.success('Fotos movidas a la pestaña.');
      },
      error: (err: unknown) => {
        this.toast.error(
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'No se pudieron mover las fotos.'
            : 'Error al mover.'
        );
      },
    });
  }

  // ---------------- SELECCIÓN Y ACCIONES MASIVAS ----------------

  isSelected(photoId: string): boolean {
    return this.selectedPhotoIds().includes(photoId);
  }

  onPhotoTileClick(photo: Photo, index: number, event?: MouseEvent): void {
    if (event && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      this.toggleSelectPhoto(photo.id, event);
      return;
    }
    if (this.selectedPhotoIds().length > 0) {
      this.toggleSelectPhoto(photo.id, event!);
      return;
    }
    this.openLightbox(this.currentPhotos(), index);
  }

  toggleSelectPhoto(photoId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.selectedPhotoIds.update((list) =>
      list.includes(photoId) ? list.filter((id) => id !== photoId) : [...list, photoId]
    );
  }

  selectAllCurrent(): void {
    this.selectedPhotoIds.set(this.currentPhotos().map((p) => p.id));
  }

  toggleSelectAllCurrent(): void {
    if (this.allCurrentSelected()) {
      this.clearSelection();
    } else {
      this.selectAllCurrent();
    }
  }

  toggleMoveMenu(event: MouseEvent): void {
    event.stopPropagation();
    this.moveMenuOpen.update((open) => !open);
  }

  onPickMoveTarget(targetGroupId: string): void {
    this.moveMenuOpen.set(false);
    this.moveSelectedPhotosTo(targetGroupId);
  }

  clearSelection(): void {
    this.moveMenuOpen.set(false);
    this.selectedPhotoIds.set([]);
  }

  async downloadSelectedPhotos(): Promise<void> {
    const ids = this.selectedPhotoIds();
    if (!ids.length || this.bulkActionBusy()) return;

    const current = this.currentPhotos();
    const targets = current.filter((p) => ids.includes(p.id));
    if (!targets.length) return;

    const g = this.garment();
    const grp = this.activeGroup();
    const prefix = `${g?.code || 'producto'}_g${grp?.folder_number ?? 1}`;

    this.bulkActionBusy.set(true);
    try {
      await this.photos.downloadPhotosIndividually(targets, prefix);
      this.toast.success(`${targets.length} foto(s) descargadas.`);
    } catch {
      this.toast.error('No se pudieron descargar todas las fotos seleccionadas.');
    } finally {
      this.bulkActionBusy.set(false);
    }
  }

  async trashSelectedPhotos(): Promise<void> {
    if (!this.auth.hasPermission('can_delete')) return;
    const ids = [...this.selectedPhotoIds()];
    if (!ids.length || this.bulkActionBusy()) return;

    if (!confirm(`¿Enviar ${ids.length} foto(s) seleccionadas a la papelera?`)) {
      return;
    }

    await this.executeTrashPhotoIds(ids, true);
  }

  async trashSinglePhoto(photo: Photo, event: Event): Promise<void> {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    if (!this.auth.hasPermission('can_delete') || this.bulkActionBusy()) return;

    if (!confirm('¿Enviar esta foto a la papelera?')) {
      return;
    }

    await this.executeTrashPhotoIds([photo.id], false);
  }

  private async executeTrashPhotoIds(ids: string[], clearAllSelection: boolean): Promise<void> {
    this.bulkActionBusy.set(true);
    try {
      await Promise.all(ids.map((id) => firstValueFrom(this.photos.trashPhoto(id))));

      const idSet = new Set(ids);
      const grp = this.activeGroup();
      if (grp) {
        this.groups.update((list) =>
          list.map((g) =>
            g.id === grp.id
              ? {
                  ...g,
                  photos: g.photos.filter((p) => !idSet.has(p.id)),
                  photos_count: Math.max(0, g.photos.length - ids.length),
                }
              : g
          )
        );
      } else {
        this.loosePhotos.update((list) => list.filter((p) => !idSet.has(p.id)));
      }
      if (clearAllSelection) {
        this.clearSelection();
      } else {
        this.selectedPhotoIds.update((list) => list.filter((id) => !idSet.has(id)));
      }
      this.toast.success(
        ids.length === 1
          ? 'Foto enviada a la papelera.'
          : `${ids.length} foto(s) enviadas a la papelera.`
      );
    } catch {
      this.toast.error('No se pudieron eliminar las fotos seleccionadas.');
    } finally {
      this.bulkActionBusy.set(false);
    }
  }

  // ---------------- CHECK USADO, ZIP, COPIADO EN 1 CLIC Y PAPELERA ----------------

  takeAndZipGroup(grp: Folder): void {
    if (this.takingGroupBusy()) return;
    this.takingGroupBusy.set(true);
    this.catalog.takeFolder(grp.id).subscribe({
      next: (updated) => {
        this.replaceGroup(updated);
        this.toast.success(`Carpeta ${grp.folder_number} apartada a tu nombre.`);
        if (updated.photos.length > 0) {
          this.photos
            .downloadFolderZip(
              grp.id,
              `${this.garment()?.code || 'producto'}_carpeta${grp.folder_number}.zip`
            )
            .subscribe({
              next: () => this.takingGroupBusy.set(false),
              error: () => this.takingGroupBusy.set(false),
            });
        } else {
          this.takingGroupBusy.set(false);
        }
      },
      error: (err: unknown) => {
        this.takingGroupBusy.set(false);
        this.toast.error(
          err instanceof HttpErrorResponse ? err.error?.detail || 'Ya fue apartado' : 'Error'
        );
        if (this.garment()) this.reloadGarment(this.garment()!.id, false);
      },
    });
  }

  toggleTakenGroup(grp: Folder): void {
    if (this.takingGroupBusy()) return;
    this.takingGroupBusy.set(true);
    this.catalog.takeFolder(grp.id).subscribe({
      next: (updated) => {
        this.takingGroupBusy.set(false);
        this.replaceGroup(updated);
        this.toast.success(`Carpeta ${grp.folder_number} apartada a tu nombre.`);
      },
      error: (err: unknown) => {
        this.takingGroupBusy.set(false);
        this.toast.error(
          err instanceof HttpErrorResponse ? err.error?.detail || 'Ya fue apartado' : 'Error'
        );
        if (this.garment()) this.reloadGarment(this.garment()!.id, false);
      },
    });
  }

  canToggleTaken(grp: Folder): boolean {
    if (!this.auth.hasPermission('can_take')) return false;
    if (!grp.is_taken) {
      return this.garment()?.status !== 'sold';
    }
    const currentUserId = this.auth.user()?.id;
    const isHolder = !!currentUserId && grp.taken_by?.id === currentUserId;
    return isHolder || this.auth.hasPermission('can_manage_team');
  }

  releaseGroup(grp: Folder, event?: Event): void {
    if (this.takingGroupBusy() || !this.canToggleTaken(grp)) return;

    const currentUserId = this.auth.user()?.id;
    const isOtherHolder = !!grp.taken_by && grp.taken_by.id !== currentUserId;
    if (isOtherHolder) {
      const holderName = grp.taken_by?.full_name || 'otra persona';
      if (!confirm(`Esta carpeta está apartada por ${holderName}. ¿Seguro que deseas quitar su selección?`)) {
        const inputEl = event?.target as HTMLInputElement | null;
        if (inputEl) {
          inputEl.checked = true;
        }
        return;
      }
    }

    this.takingGroupBusy.set(true);
    this.catalog.releaseFolder(grp.id).subscribe({
      next: (updated) => {
        this.takingGroupBusy.set(false);
        this.replaceGroup(updated);
        this.toast.info(`Carpeta ${grp.folder_number} libre de nuevo.`);
      },
      error: (err: unknown) => {
        this.takingGroupBusy.set(false);
        this.toast.error(
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'No se pudo liberar la carpeta.'
            : 'No se pudo liberar la carpeta.'
        );
        if (this.garment()) this.reloadGarment(this.garment()!.id, false);
      },
    });
  }

  canTogglePublished(grp: Folder): boolean {
    if (!grp.is_taken || !this.auth.hasPermission('can_take')) return false;
    if (!grp.is_published && this.garment()?.status === 'sold') return false;
    const currentUserId = this.auth.user()?.id;
    const isHolder = !!currentUserId && grp.taken_by?.id === currentUserId;
    return isHolder || this.auth.hasPermission('can_manage_team');
  }

  togglePublishedGroup(grp: Folder): void {
    if (this.publishingGroupBusy() || !this.canTogglePublished(grp)) return;
    const nextPublished = !grp.is_published;
    this.publishingGroupBusy.set(true);
    this.catalog.setFolderPublished(grp.id, nextPublished).subscribe({
      next: (updated) => {
        this.publishingGroupBusy.set(false);
        this.replaceGroup(updated);
        this.toast.success(
          nextPublished
            ? `Carpeta ${grp.folder_number} marcada como ya publicada.`
            : `Carpeta ${grp.folder_number} devuelta a pendiente por publicar.`
        );
      },
      error: (err: unknown) => {
        this.publishingGroupBusy.set(false);
        this.toast.error(
          err instanceof HttpErrorResponse
            ? err.error?.detail || 'No se pudo actualizar el estado de publicación.'
            : 'Error al actualizar estado.'
        );
      },
    });
  }

  async downloadAllCurrentPhotos(): Promise<void> {
    const g = this.garment();
    if (!g || this.downloadingZip()) return;
    const grp = this.activeGroup();
    const list = this.currentPhotos();
    if (!list.length) return;

    const prefix = `${g.code || 'producto'}_g${grp?.folder_number ?? 1}`;

    this.downloadingZip.set(true);
    try {
      // Descarga directa foto por foto (tanto en ordenador como en móvil, sin ZIP ni menú intermedio)
      await this.photos.downloadPhotosIndividually(list, prefix);
      this.toast.success(`${list.length} foto(s) descargadas.`);
    } catch {
      this.toast.error('No se pudieron descargar las fotos.');
    } finally {
      this.downloadingZip.set(false);
    }
  }

  toggleSoldStatus(): void {
    const g = this.garment();
    if (!g || this.togglingSold()) return;
    this.togglingSold.set(true);
    const nextStatus: ProductStatus = g.status === 'sold' ? 'available' : 'sold';
    this.catalog.updateProductStatus(g.id, nextStatus).subscribe({
      next: (updated) => {
        this.togglingSold.set(false);
        this.garment.set(updated);
      },
      error: () => {
        this.togglingSold.set(false);
        this.toast.error('No se pudo cambiar el estado.');
      },
    });
  }

  async copyField(key: string, text: string, msg: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.copiedKey.set(key);
      if (this.copiedTimer) {
        clearTimeout(this.copiedTimer);
      }
      this.copiedTimer = setTimeout(() => {
        this.copiedKey.set(null);
      }, 1500);
      this.toast.success(msg);
    } catch {
      this.toast.error('No se pudo copiar.');
    }
  }

  trashPhoto(photo: Photo, event: MouseEvent): void {
    event.stopPropagation();
    this.photos.trashPhoto(photo.id).subscribe({
      next: () => {
        if (photo.folder_id) {
          this.groups.update((list) =>
            list.map((g) =>
              g.id === photo.folder_id
                ? {
                    ...g,
                    photos: g.photos.filter((p) => p.id !== photo.id),
                    photos_count: Math.max(0, g.photos.length - 1),
                  }
                : g
            )
          );
        } else {
          this.loosePhotos.update((list) => list.filter((p) => p.id !== photo.id));
        }
      },
    });
  }

  trashFolder(grp: Folder): void {
    if (!confirm(`¿Cerrar y enviar "${this.groupDisplayName(grp)}" a la papelera?`)) {
      return;
    }
    this.catalog.trashFolder(grp.id).subscribe({
      next: () => {
        const remaining = this.groups().filter((item) => item.id !== grp.id);
        this.groups.set(remaining);
        if (this.activeGroupId() === grp.id) {
          this.activeGroupId.set(remaining[0]?.id ?? null);
        }
      },
    });
  }

  trashWholeGarment(): void {
    const g = this.garment();
    if (!g || this.trashingGarment()) return;
    if (!confirm('¿Enviar este producto a la papelera?')) return;
    this.trashingGarment.set(true);
    this.catalog.trashProduct(g.id).subscribe({
      next: () => void this.router.navigate(['/']),
      error: () => {
        this.trashingGarment.set(false);
        this.toast.error('No se pudo enviar a la papelera.');
      },
    });
  }

  openLightbox(list: Photo[], index: number): void {
    this.lightboxPhotos.set(list);
    this.lightboxStartIndex.set(index);
  }

  private replaceGroup(updated: Folder): void {
    this.groups.update((list) => list.map((g) => (g.id === updated.id ? updated : g)));
  }
}
