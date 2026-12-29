import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, firstValueFrom } from 'rxjs';

import {
  AiPromptTemplate,
  Folder,
  Photo,
  ProductDetail,
  ProductStatus,
  UpdateProductRequest,
} from '../../../core/models/catalog.model';
import { AuthService } from '../../../core/services/auth.service';
import { CatalogService } from '../../../core/services/catalog.service';
import { PhotoService } from '../../../core/services/photo.service';
import { SalesService } from '../../../core/services/sales.service';
import { ToastService } from '../../../core/services/toast.service';
import { MarkSoldSaleSubmitEvent } from './product-mark-sold-modal.component';

export interface PendingPhotoUpload {
  tempId: string;
  folderId: string | null;
  previewUrl: string;
  filename: string;
  file: File;
}

@Injectable()
export class ProductDetailStore {
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly catalog = inject(CatalogService);
  private readonly salesService = inject(SalesService);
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
  readonly showMarkSoldModal = signal(false);
  readonly savingMarkSold = signal(false);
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
  readonly aiTemplates = signal<AiPromptTemplate[]>([]);
  selectedAiTemplateId = '';
  aiExtraInstructions = '';
  private bypassLeaveGuard = false;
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

  init(): void {
    if (this.auth.hasPermission('catalog:edit')) {
      this.catalog.listAiPromptTemplates(true).subscribe({
        next: (res) => {
          const items = res.items || [];
          this.aiTemplates.set(items);
          const def = items.find((t) => t.is_default) || items[0];
          if (def && !this.selectedAiTemplateId) {
            this.selectedAiTemplateId = def.id;
          }
        },
        error: () => {
          // Si falla la carga de plantillas, el generador usa la plantilla por defecto del servidor
        },
      });
    }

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

  destroy(): void {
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
      const templateId = this.selectedAiTemplateId || undefined;
      const res =
        pendingFiles.length > 0
          ? await firstValueFrom(
              this.catalog.generateAiPreviewFromFiles(pendingFiles, {
                brand: this.fichaDraft.brand,
                size: this.fichaDraft.size,
                productId: g.id,
                folderId: grp.id,
                extraInstructions: this.aiExtraInstructions,
                templateId,
              })
            )
          : await firstValueFrom(
              this.catalog.generateFolderDetailsWithAi(
                requestedGroupId,
                this.aiExtraInstructions,
                templateId
              )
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

  readonly coverPhotoIdForModal = computed(() => {
    const cur = this.currentPhotos();
    if (cur.length > 0) return cur[0].id;
    const firstGrp = this.groups().find((g) => g.photos.length > 0);
    if (firstGrp) return firstGrp.photos[0].id;
    return this.loosePhotos()[0]?.id ?? null;
  });

  toggleSoldStatus(): void {
    const g = this.garment();
    if (!g || this.togglingSold()) return;
    if (
      g.status !== 'sold' &&
      (this.auth.hasPermission('sales:create') || this.auth.hasPermission('sales:manage'))
    ) {
      this.showMarkSoldModal.set(true);
      return;
    }
    this.executeDirectSoldToggle(g.status === 'sold' ? 'available' : 'sold');
  }

  markSoldOnlyWithoutSale(): void {
    this.showMarkSoldModal.set(false);
    this.executeDirectSoldToggle('sold');
  }

  async confirmMarkSoldWithSale(ev: MarkSoldSaleSubmitEvent): Promise<void> {
    const g = this.garment();
    if (!g || this.savingMarkSold()) return;
    this.savingMarkSold.set(true);
    try {
      const created = await firstValueFrom(this.salesService.createSale(ev.payload));
      if (ev.labelFile) {
        await firstValueFrom(
          this.salesService.uploadAttachment(created.id, 'shipping_label', ev.labelFile)
        );
      }
      if (ev.packagePhotoFile) {
        await firstValueFrom(
          this.salesService.uploadAttachment(created.id, 'package_evidence', ev.packagePhotoFile)
        );
      }
      const activatedPack = !!ev.labelFile || !!ev.payload.shipping_label_url;
      this.showMarkSoldModal.set(false);
      this.reloadGarment(g.id, false);
      this.toast.success(
        activatedPack
          ? 'Venta registrada y activada en la cola de Empaquetado.'
          : 'Venta registrada y producto marcado como vendido.'
      );
    } catch (err: unknown) {
      const detail =
        err instanceof HttpErrorResponse ? err.error?.detail : undefined;
      this.toast.error(detail || 'No se pudo registrar la venta.');
    } finally {
      this.savingMarkSold.set(false);
    }
  }

  private executeDirectSoldToggle(nextStatus: ProductStatus): void {
    const g = this.garment();
    if (!g || this.togglingSold()) return;
    this.togglingSold.set(true);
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
