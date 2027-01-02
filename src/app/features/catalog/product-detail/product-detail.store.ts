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
import { CatalogService, IngestingPhotoDraft } from '../../../core/services/catalog.service';
import { PhotoService } from '../../../core/services/photo.service';
import { SalesService } from '../../../core/services/sales.service';
import { ToastService } from '../../../core/services/toast.service';
import { compressImageForUpload } from '../../../core/utils/image-compressor';
import { MarkSoldSaleSubmitEvent } from './product-mark-sold-modal.component';

const UPLOAD_PHOTOS_BATCH_SIZE = 20;
const UPLOAD_PHOTOS_BATCH_MAX_BYTES = 12 * 1024 * 1024; // Máx. ~12 MB por petición HTTP

export interface PendingPhotoUpload {
  tempId: string;
  folderId: string | null;
  previewUrl: string;
  filename: string;
  file: File | null;
  compressing: boolean;
}

export type UnifiedPhotoTile =
  | { kind: 'saved'; key: string; photo: Photo }
  | { kind: 'pending'; key: string; pending: PendingPhotoUpload };

interface FolderDraftFields {
  groupLabel: string;
  title: string;
  description: string;
  price: string;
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
    if (!grp) return false;
    const activeTotal = grp.photos.length + this.pendingCountForGroup(grp.id);
    if (activeTotal < 2) return false;
    return this.groups().some(
      (other) => other.id !== grp.id && other.photos.length + this.pendingCountForGroup(other.id) === 0
    );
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
  readonly folderOrderMap = signal<Record<string, string[]>>({});
  readonly compressingPhotos = computed(() =>
    this.pendingUploads().some((item) => item.compressing)
  );
  readonly activePendingUploads = computed(() => {
    const grpId = this.activeGroup()?.id ?? null;
    return this.pendingUploads().filter((item) => item.folderId === grpId);
  });
  readonly activeCompressingPhotos = computed(() =>
    this.activePendingUploads().some((item) => item.compressing)
  );
  readonly activeUnifiedPhotos = computed<UnifiedPhotoTile[]>(() => {
    const grpId = this.activeGroup()?.id ?? null;
    return this.buildOrderedTiles(this.currentPhotos(), this.activePendingUploads(), grpId);
  });
  readonly orderedSavedPhotosForActiveGroup = computed<Photo[]>(() =>
    this.activeUnifiedPhotos()
      .filter((tile): tile is Extract<UnifiedPhotoTile, { kind: 'saved' }> => tile.kind === 'saved')
      .map((tile) => tile.photo)
  );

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
  readonly draggingTileKey = signal<string | null>(null);
  readonly hoveredTileDropKey = signal<string | null>(null);
  readonly marqueeBox = signal<{ left: number; top: number; width: number; height: number } | null>(null);

  private marqueeStart: { x: number; y: number } | null = null;
  private marqueeBaseSelection: string[] = [];
  private marqueeBasePendingSelection: string[] = [];
  readonly selectedPhotoIds = signal<string[]>([]);
  readonly selectedPendingIds = signal<string[]>([]);
  readonly totalSelectedCount = computed(
    () => this.selectedPhotoIds().length + this.selectedPendingIds().length
  );
  readonly totalActivePhotosCount = computed(
    () => this.currentPhotos().length + this.activePendingUploads().length
  );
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
    const saved = this.currentPhotos();
    const pending = this.activePendingUploads();
    const total = saved.length + pending.length;
    if (total === 0) return false;
    const selSaved = this.selectedPhotoIds();
    const selPending = this.selectedPendingIds();
    return (
      saved.every((p) => selSaved.includes(p.id)) &&
      pending.every((p) => selPending.includes(p.tempId))
    );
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
  readonly hasCompressingPending = computed(() =>
    this.pendingUploads().some((item) => item.compressing)
  );
  readonly justSavedFicha = signal(false);
  readonly showLeaveConfirmModal = signal(false);
  readonly readyIosShareFiles = signal<File[] | null>(null);
  readonly generatingAiFolderIds = signal<string[]>([]);
  readonly generatingAi = computed(() => {
    const activeId = this.activeGroup()?.id;
    if (!activeId) return false;
    return this.isGroupGeneratingAi(activeId);
  });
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
  private lastSavedProductSnapshot = '';
  private readonly folderDrafts = new Map<string, FolderDraftFields>();

  readonly lightboxPhotos = signal<Photo[] | null>(null);
  readonly lightboxStartIndex = signal(0);

  private draggedPhotoIds: string[] = [];
  private draggedPendingTempIds: string[] = [];
  private touchDragTimer: ReturnType<typeof setTimeout> | null = null;
  private touchDragActive = false;
  private touchDragMoved = false;
  private touchDragTile: UnifiedPhotoTile | null = null;
  private touchDragStart: { x: number; y: number } | null = null;
  private touchMoveGuard: ((e: TouchEvent) => void) | null = null;
  private touchScrollCancelGuard: (() => void) | null = null;
  private suppressNextClick = false;
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;
  private ensuringDefaultGroup = false;
  private materializingPromise: Promise<ProductDetail | null> | null = null;
  private readonly materializedGroupMap = new Map<string, string>();
  private readonly activeIngestPromises = new Set<Promise<void>>();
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

  onPendingMenuSelect(tempId: string, event: MouseEvent): void {
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    this.toggleSelectPendingPhoto(tempId, event);
  }

  moveSinglePhotoToFolder(photoId: string, targetGroupId: string, event: Event): void {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    this.executeMovePhotos([photoId], targetGroupId);
  }

  movePendingPhotoToFolderById(tempId: string, targetGroupId: string, event: Event): void {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    const target = this.groups().find((g) => g.id === targetGroupId);
    if (!target) return;
    this.movePendingPhotosToFolder([tempId], target);
  }

  moveSinglePhotoToNewFolder(photoId: string, event: Event): void {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    void this.moveTileToNewFolder([photoId], []);
  }

  movePendingPhotoToNewFolder(tempId: string, event: Event): void {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    void this.moveTileToNewFolder([], [tempId]);
  }

  onPickMoveToNewFolder(): void {
    this.moveMenuOpen.set(false);
    const savedIds = [...this.selectedPhotoIds()];
    const pendingIds = [...this.selectedPendingIds()];
    if (!savedIds.length && !pendingIds.length) return;
    void this.moveTileToNewFolder(savedIds, pendingIds);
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

  canUseAi(): boolean {
    return this.auth.hasPermission('can_edit') || this.auth.hasPermission('can_create');
  }

  isGroupGeneratingAi(folderId: string): boolean {
    return this.generatingAiFolderIds().some(
      (id) => id === folderId || this.materializedGroupMap.get(id) === folderId
    );
  }

  init(): void {
    if (this.canUseAi()) {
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
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    this.pendingUploads.set([]);
    this.folderOrderMap.set({});
    this.draggingTileKey.set(null);
    this.hoveredTileDropKey.set(null);
    this.draggedPhotoIds = [];
    this.draggedPendingTempIds = [];
    this.cancelTouchDragState();
    this.selectedPhotoIds.set([]);
    this.selectedPendingIds.set([]);
    this.moveMenuOpen.set(false);
    this.editingInlineCode.set(false);
    this.activeGroupId.set(null);
    this.loosePhotos.set([]);
    this.groups.set([]);
    this.garment.set(null);
    this.generatingAiFolderIds.set([]);
    this.savingFicha.set(false);
    this.uploadingPending.set(false);
    this.justSavedFicha.set(false);
    this.readyIosShareFiles.set(null);
    this.ensuringDefaultGroup = false;
    this.materializingPromise = null;
    this.materializedGroupMap.clear();
    this.activeIngestPromises.clear();
    this.folderDrafts.clear();
    this.lastSavedDraftSnapshot = '';
    this.lastSavedProductSnapshot = '';
  }

  private openVirtualDraftImmediately(draftId: string, draftEntries: IngestingPhotoDraft[]): void {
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

    // 0 ms: abre la ficha virtual mientras termina la compresión inmediata de las fotos en el front,
    // y lanza la IA justo cuando las fotos ya están comprimidas.
    this.garment.set(virtualGarment);
    this.groups.set([virtualGroup]);
    this.activeGroupId.set(draftGroupId);
    this.syncFichaDraft();
    this.loading.set(false);
    this.ingestPhotoDrafts(draftEntries, draftGroupId);
  }

  private async materializeVirtualDraft(
    draftGroupId: string
  ): Promise<ProductDetail | null> {
    try {
      this.stashActiveFolderDraft();
      const initialCode = this.fichaDraft.code.trim() || null;
      const initialSize = this.fichaDraft.size.trim() || null;
      const initialBrand = this.fichaDraft.brand.trim() || null;
      const initialNotes = this.fichaDraft.notes.trim() || null;

      const draftFolders = this.groups().filter((f) => f.id.startsWith('draft-'));
      const firstFolderDraft = draftFolders[0]
        ? this.effectiveFolderDraft(draftFolders[0])
        : {
            groupLabel: this.fichaDraft.groupLabel,
            title: this.fichaDraft.title,
            description: this.fichaDraft.description,
            price: String(this.fichaDraft.price ?? ''),
          };
      const initialBasePrice =
        String(firstFolderDraft.price ?? '').trim() ||
        String(this.fichaDraft.price ?? '').trim() ||
        null;

      const createdGarment = await firstValueFrom(
        this.catalog.createProduct({
          code: initialCode,
          size: initialSize,
          brand: initialBrand,
          base_price: initialBasePrice,
          notes: initialNotes,
        })
      );

      const activeBefore = this.activeGroupId();
      const idMap = new Map<string, string>();
      const realFolders: Folder[] = [];

      for (const df of draftFolders) {
        const fd = this.effectiveFolderDraft(df);
        const cleanPrice = String(fd.price ?? '').trim();
        const createdFolder = await firstValueFrom(
          this.catalog.createFolder(createdGarment.id, {
            label: fd.groupLabel.trim() || null,
            title: fd.title.trim(),
            description: fd.description.trim(),
            price: cleanPrice || '0.00',
          })
        );
        idMap.set(df.id, createdFolder.id);
        this.materializedGroupMap.set(df.id, createdFolder.id);
        this.folderDrafts.delete(df.id);
        realFolders.push(createdFolder);
      }

      if (realFolders.length === 0) {
        const cleanPrice = String(this.fichaDraft.price ?? '').trim();
        const fallbackFolder = await firstValueFrom(
          this.catalog.createFolder(createdGarment.id, {
            label: this.fichaDraft.groupLabel.trim() || null,
            title: this.fichaDraft.title.trim(),
            description: this.fichaDraft.description.trim(),
            price: cleanPrice || '0.00',
          })
        );
        idMap.set(draftGroupId, fallbackFolder.id);
        this.materializedGroupMap.set(draftGroupId, fallbackFolder.id);
        this.folderDrafts.delete(draftGroupId);
        realFolders.push(fallbackFolder);
      }

      const materialized: ProductDetail = {
        ...createdGarment,
        folders: realFolders,
        folders_total: realFolders.length,
        total_folders_count: realFolders.length,
        available_folders_count: realFolders.length,
      };

      this.garment.set(materialized);
      this.groups.set(realFolders);
      const mappedActive = activeBefore ? idMap.get(activeBefore) : null;
      this.activeGroupId.set(mappedActive || realFolders[0].id);

      this.pendingUploads.update((prev) =>
        prev.map((p) =>
          p.folderId && idMap.has(p.folderId) ? { ...p, folderId: idMap.get(p.folderId)! } : p
        )
      );

      this.folderOrderMap.update((prev) => {
        const next: Record<string, string[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          next[idMap.get(k) ?? k] = v;
        }
        return next;
      });

      this.loadActiveFolderDraft();
      this.lastSavedProductSnapshot = this.buildProductSnapshot();
      this.lastSavedDraftSnapshot = this.buildFichaSnapshot();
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
    this.cancelTouchDragState();
    for (const item of this.pendingUploads()) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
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
    const isInitialLoad = !this.lastSavedProductSnapshot;
    if (!isInitialLoad) {
      this.stashActiveFolderDraft();
    }
    this.garment.set(detail);
    this.loosePhotos.set(detail.loose_photos || []);
    this.groups.set(detail.folders || []);

    const currentId = this.activeGroupId();
    if (!currentId || !detail.folders.some((g) => g.id === currentId)) {
      this.activeGroupId.set(this.pickDefaultGroupId(detail.folders || []));
    }
    if (isInitialLoad) {
      this.syncFichaDraft();
    } else {
      this.loadActiveFolderDraft();
    }
    this.loading.set(false);

    // Si venimos de crear el producto eligiendo fotos desde la galería, las mostramos difuminadas de inmediato y subimos en segundo plano
    const queuedFiles = this.catalog.takePendingUploadFiles(detail.id);
    if (queuedFiles.length > 0) {
      const targetGroup = this.activeGroup() || detail.folders[0] || null;
      this.uploadFilesToTarget(queuedFiles, targetGroup);
    }
  }

  private pickDefaultGroupId(folders: Folder[]): string | null {
    if (!folders.length) return null;
    const currentUserId = this.auth.user()?.id;
    if (currentUserId) {
      const takenByMe = folders.find((g) => g.is_taken && g.taken_by?.id === currentUserId);
      if (takenByMe) return takenByMe.id;
    }
    const firstFree = folders.find((g) => !g.is_taken);
    if (firstFree) return firstFree.id;
    return folders[0].id;
  }

  selectGroupTab(grp: Folder): void {
    if (this.editingGroupId() && this.editingGroupId() !== grp.id) {
      this.editingGroupId.set(null);
    }
    if (this.activeGroup()?.id === grp.id) {
      return;
    }
    // Conservar los cambios sin guardar de la pestaña actual antes de cambiar a otra
    this.stashActiveFolderDraft();
    this.activeGroupId.set(grp.id);
    this.loadActiveFolderDraft();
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
      if (this.folderDrafts.has(grp.id)) {
        const existing = this.folderDrafts.get(grp.id)!;
        this.folderDrafts.set(grp.id, { ...existing, groupLabel: cleanLabel || '' });
      }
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
      if (this.folderDrafts.has(grp.id)) {
        const existing = this.folderDrafts.get(grp.id)!;
        this.folderDrafts.set(grp.id, { ...existing, groupLabel: updated.label || '' });
      }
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
      this.lastSavedProductSnapshot = this.buildProductSnapshot();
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

  private serverFolderDraft(grp: Folder | null): FolderDraftFields {
    const g = this.garment();
    return {
      groupLabel: grp?.label || '',
      title: grp?.title || '',
      price:
        grp && grp.price && grp.price !== '0.00'
          ? grp.price
          : g?.base_price || '',
      description: grp?.description || '',
    };
  }

  private normalizeFolderDraft(d: FolderDraftFields): string {
    return JSON.stringify({
      groupLabel: (d.groupLabel ?? '').trim(),
      title: (d.title ?? '').trim(),
      price: String(d.price ?? '').trim(),
      description: (d.description ?? '').trim(),
    });
  }

  private buildProductSnapshot(): string {
    return JSON.stringify({
      size: (this.fichaDraft.size ?? '').trim(),
      code: (this.fichaDraft.code ?? '').trim(),
      brand: (this.fichaDraft.brand ?? '').trim(),
      notes: (this.fichaDraft.notes ?? '').trim(),
    });
  }

  private currentActiveFolderDraft(): FolderDraftFields {
    return {
      groupLabel: this.fichaDraft.groupLabel ?? '',
      title: this.fichaDraft.title ?? '',
      price: String(this.fichaDraft.price ?? ''),
      description: this.fichaDraft.description ?? '',
    };
  }

  private stashActiveFolderDraft(): void {
    const active = this.activeGroup();
    if (!active) return;
    const current = this.currentActiveFolderDraft();
    const server = this.serverFolderDraft(active);
    if (this.normalizeFolderDraft(current) !== this.normalizeFolderDraft(server)) {
      this.folderDrafts.set(active.id, current);
    } else {
      this.folderDrafts.delete(active.id);
    }
  }

  private loadActiveFolderDraft(): void {
    const grp = this.activeGroup();
    const source = grp ? (this.folderDrafts.get(grp.id) ?? this.serverFolderDraft(grp)) : this.serverFolderDraft(null);
    this.fichaDraft.groupLabel = source.groupLabel;
    this.fichaDraft.title = source.title;
    this.fichaDraft.price = source.price;
    this.fichaDraft.description = source.description;
  }

  private effectiveFolderDraft(grp: Folder): FolderDraftFields {
    if (this.activeGroup()?.id === grp.id) {
      return this.currentActiveFolderDraft();
    }
    return this.folderDrafts.get(grp.id) ?? this.serverFolderDraft(grp);
  }

  private isFolderDirty(grp: Folder): boolean {
    const effective = this.effectiveFolderDraft(grp);
    const server = this.serverFolderDraft(grp);
    return this.normalizeFolderDraft(effective) !== this.normalizeFolderDraft(server);
  }

  private hasUnsavedProductChanges(): boolean {
    if (!this.lastSavedProductSnapshot) return false;
    return this.buildProductSnapshot() !== this.lastSavedProductSnapshot;
  }

  syncFichaDraft(): void {
    const g = this.garment();
    if (!g) return;
    const grp = this.activeGroup();
    const folderFields = grp
      ? (this.folderDrafts.get(grp.id) ?? this.serverFolderDraft(grp))
      : this.serverFolderDraft(null);

    this.fichaDraft = {
      groupLabel: folderFields.groupLabel,
      title: folderFields.title,
      price: folderFields.price,
      description: folderFields.description,
      size: g.size || '',
      code: g.code || '',
      brand: g.brand || '',
      notes: g.notes || '',
    };
    this.lastSavedProductSnapshot = this.buildProductSnapshot();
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
    if (this.hasUnsavedProductChanges()) return true;
    const list = this.groups();
    if (list.length > 0) {
      return list.some((grp) => this.isFolderDirty(grp));
    }
    return this.buildFichaSnapshot() !== this.lastSavedDraftSnapshot;
  }

  hasUnsavedOrderChanges(): boolean {
    const map = this.folderOrderMap();
    for (const [folderKey, customKeys] of Object.entries(map)) {
      if (folderKey === '__loose__' || folderKey.startsWith('draft-')) continue;
      const grp = this.groups().find((g) => g.id === folderKey);
      if (!grp || grp.photos.length < 2) continue;
      const savedIdsInCustom = customKeys
        .filter((k) => k.startsWith('saved:'))
        .map((k) => k.slice(6))
        .filter((id) => grp.photos.some((p) => p.id === id));
      const serverIds = grp.photos.map((p) => p.id);
      if (
        savedIdsInCustom.length === serverIds.length &&
        savedIdsInCustom.some((id, idx) => id !== serverIds[idx])
      ) {
        return true;
      }
    }
    return false;
  }

  hasAnyPendingChanges(): boolean {
    const hasPendingPhotos =
      this.auth.hasPermission('can_create') && this.pendingUploads().length > 0;
    return hasPendingPhotos || this.hasUnsavedOrderChanges() || this.hasUnsavedFichaChanges();
  }

  removePendingUpload(tempId: string, event: Event): void {
    event.stopPropagation();
    this.removePendingUploadsByIds([tempId]);
  }

  private removePendingUploadsByIds(tempIds: string[]): void {
    if (!tempIds.length) return;
    const idSet = new Set(tempIds);
    for (const target of this.pendingUploads()) {
      if (idSet.has(target.tempId) && target.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
    }
    this.pendingUploads.update((list) => list.filter((p) => !idSet.has(p.tempId)));
    this.selectedPendingIds.update((list) => list.filter((id) => !idSet.has(id)));
    const removedKeys = new Set(tempIds.map((id) => `pending:${id}`));
    this.folderOrderMap.update((prev) => {
      let changed = false;
      const next: Record<string, string[]> = {};
      for (const [k, keys] of Object.entries(prev)) {
        const filtered = keys.filter((entry) => !removedKeys.has(entry));
        if (filtered.length !== keys.length) changed = true;
        if (filtered.length > 0) next[k] = filtered;
      }
      return changed ? next : prev;
    });
  }

  private normalizeCompare(text: string | null | undefined): string {
    return (text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  duplicateTitleGroupNumber(): number | null {
    const active = this.activeGroup();
    const current = this.normalizeCompare(this.fichaDraft.title);
    if (!active || !current) return null;
    const match = this.groups().find(
      (other) =>
        other.id !== active.id &&
        this.normalizeCompare(this.effectiveFolderDraft(other).title) === current
    );
    return match ? match.folder_number : null;
  }

  duplicateDescGroupNumber(): number | null {
    const active = this.activeGroup();
    const current = this.normalizeCompare(this.fichaDraft.description);
    if (!active || !current) return null;
    const match = this.groups().find(
      (other) =>
        other.id !== active.id &&
        this.normalizeCompare(this.effectiveFolderDraft(other).description) === current
    );
    return match ? match.folder_number : null;
  }

  private async waitForPendingCompressions(): Promise<void> {
    while (this.activeIngestPromises.size > 0) {
      await Promise.all(Array.from(this.activeIngestPromises));
    }
  }

  async generateDetailsWithAi(): Promise<void> {
    if (!this.canUseAi()) return;

    const initialGarment = this.garment();
    const initialGroup = this.activeGroup();
    if (!initialGarment || !initialGroup) return;

    const requestedGroupId = initialGroup.id;
    if (this.isGroupGeneratingAi(requestedGroupId)) return;

    // Capturar opciones e instrucciones de ESTA carpeta antes de cualquier espera/cambio de pestaña
    const requestedBrand = this.fichaDraft.brand;
    const requestedSize = this.fichaDraft.size;
    const requestedTemplateId = this.selectedAiTemplateId || undefined;
    const requestedExtraBase = this.aiExtraInstructions.trim();

    this.generatingAiFolderIds.update((list) =>
      list.includes(requestedGroupId) ? list : [...list, requestedGroupId]
    );

    try {
      // Esperar si aún hay compresión en curso para fotos recién agregadas
      await this.waitForPendingCompressions();

      const effectiveAtStart =
        this.materializedGroupMap.get(requestedGroupId) || requestedGroupId;
      const g = this.garment();
      const targetGroupAtStart =
        this.groups().find((item) => item.id === effectiveAtStart) ?? null;
      if (!g || !targetGroupAtStart) return;

      const folderPending = this.pendingUploads().filter(
        (item) => item.folderId === effectiveAtStart || item.folderId === requestedGroupId
      );
      const orderedTiles = this.buildOrderedTiles(
        targetGroupAtStart.photos,
        folderPending,
        effectiveAtStart
      );
      const pendingFiles = orderedTiles
        .filter((tile): tile is Extract<UnifiedPhotoTile, { kind: 'pending' }> => tile.kind === 'pending')
        .map((tile) => tile.pending.file)
        .filter((f): f is File => f !== null);

      if (targetGroupAtStart.photos.length === 0 && pendingFiles.length === 0) {
        this.toast.info('Añade primero al menos una foto en esta carpeta.');
        return;
      }

      // Si hay otras carpetas en borrador con título ya redactado, añadir aviso anti-duplicados
      const siblingDraftTitles = this.groups()
        .filter((other) => other.id !== effectiveAtStart)
        .map((other) => this.effectiveFolderDraft(other).title.trim())
        .filter((t) => t.length > 0);
      let combinedExtra = requestedExtraBase;
      if (siblingDraftTitles.length > 0 && (g.id.startsWith('draft-') || pendingFiles.length > 0)) {
        const avoidHint = `No repitas estos títulos ya usados en otras carpetas: ${siblingDraftTitles.slice(0, 3).join(' | ')}`;
        combinedExtra = combinedExtra ? `${combinedExtra}\n${avoidHint}` : avoidHint;
      }

      // UNA SOLA CONSULTA: funciona tanto con fotos locales sin guardar como con fotos ya guardadas
      const res =
        pendingFiles.length > 0
          ? await firstValueFrom(
              this.catalog.generateAiPreviewFromFiles(pendingFiles, {
                brand: requestedBrand,
                size: requestedSize,
                productId: g.id,
                folderId: effectiveAtStart,
                extraInstructions: combinedExtra,
                templateId: requestedTemplateId,
              })
            )
          : await firstValueFrom(
              this.catalog.generateFolderDetailsWithAi(
                effectiveAtStart,
                combinedExtra,
                requestedTemplateId
              )
            );

      const effectiveGroupId =
        this.materializedGroupMap.get(requestedGroupId) || effectiveAtStart;
      if (!this.fichaDraft.brand.trim() && res.brand) {
        this.fichaDraft.brand = res.brand;
      }
      if (!this.fichaDraft.size.trim() && res.size) {
        this.fichaDraft.size = res.size;
      }
      if (this.activeGroup()?.id === effectiveGroupId) {
        this.fichaDraft.title = res.title || '';
        this.fichaDraft.description = res.description || '';
        this.stashActiveFolderDraft();
        this.justSavedFicha.set(false);
        this.toast.info('✨ Detalles generados. Pulsa "Guardar" cuando quieras guardar y volver al catálogo.');
      } else {
        const targetGrp = this.groups().find((item) => item.id === effectiveGroupId) ?? null;
        if (targetGrp) {
          const prevDraft = this.folderDrafts.get(effectiveGroupId) ?? this.serverFolderDraft(targetGrp);
          this.folderDrafts.set(effectiveGroupId, {
            ...prevDraft,
            title: res.title || '',
            description: res.description || '',
          });
          this.justSavedFicha.set(false);
          this.toast.info(
            `✨ Detalles generados en ${this.groupDisplayName(targetGrp)}. Pulsa "Guardar" para guardar todas las carpetas.`
          );
        }
      }
    } catch (err: unknown) {
      const detail =
        err instanceof HttpErrorResponse
          ? err.error?.detail || 'No se pudo generar con IA. Pulsa de nuevo para volver a intentarlo.'
          : 'No se pudo generar con IA. Pulsa de nuevo para volver a intentarlo.';
      this.toast.error(detail);
    } finally {
      const mappedId = this.materializedGroupMap.get(requestedGroupId);
      this.generatingAiFolderIds.update((list) =>
        list.filter((id) => id !== requestedGroupId && (!mappedId || id !== mappedId))
      );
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
      // Guardar en memoria los cambios de la pestaña activa antes de persistir todas las pestañas
      this.stashActiveFolderDraft();

      // 1. Si era un borrador virtual nuevo, crear primero producto + TODAS las carpetas virtuales con sus cambios
      let wasJustMaterialized = false;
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
        wasJustMaterialized = true;
      }

      const g = this.garment();
      if (!g || g.id.startsWith('draft-')) {
        this.savingFicha.set(false);
        return;
      }

      // 2. Asegurar que cualquier compresión inicial en el front haya terminado y subir los archivos ya comprimidos
      await this.waitForPendingCompressions();
      const queuedToUpload = this.pendingUploads().filter((item) => item.file !== null);
      if (queuedToUpload.length > 0 && this.auth.hasPermission('can_create')) {
        this.uploadingPending.set(true);
        try {
          await this.processUploadQueue(g.id, queuedToUpload);
        } finally {
          this.uploadingPending.set(false);
        }
      }

      // 2.5. Si el usuario intercaló fotos nuevas con fotos ya guardadas o reordenó antes de guardar,
      // persistir el orden final exacto (1..N) en una sola petición por carpeta afectada.
      await this.persistPendingFolderOrders();

      // 3. Guardar TODAS las carpetas con cambios sin guardar + datos generales del producto
      this.stashActiveFolderDraft();
      const dirtyFolders = this.groups().filter(
        (folder) => !folder.id.startsWith('draft-') && this.isFolderDirty(folder)
      );
      const needsProductPatch =
        !wasJustMaterialized &&
        (this.hasUnsavedProductChanges() ||
          (this.groups().length === 0 && this.hasUnsavedFichaChanges()));

      if (this.auth.hasPermission('can_edit') && (dirtyFolders.length > 0 || needsProductPatch)) {
        const tasks: Promise<void>[] = [];

        for (const folder of dirtyFolders) {
          const fd = this.effectiveFolderDraft(folder);
          const cleanPrice = String(fd.price ?? '').trim();
          tasks.push(
            firstValueFrom(
              this.catalog.updateFolder(folder.id, {
                label: fd.groupLabel.trim() || null,
                title: fd.title.trim(),
                description: fd.description.trim(),
                price: cleanPrice || '0.00',
              })
            ).then((updatedFolder) => {
              this.replaceGroup(updatedFolder);
              this.folderDrafts.delete(folder.id);
            })
          );
        }

        const firstGroup = this.groups()[0] ?? null;
        const firstGroupDirty = firstGroup ? dirtyFolders.some((f) => f.id === firstGroup.id) : false;
        const firstGroupPrice = firstGroup
          ? String(this.effectiveFolderDraft(firstGroup).price ?? '').trim()
          : String(this.fichaDraft.price ?? '').trim();
        const shouldSyncBasePrice = Boolean(firstGroupPrice) && (firstGroupDirty || !g.base_price);

        if (needsProductPatch || shouldSyncBasePrice) {
          const garmentPatch: UpdateProductRequest = {
            size: this.fichaDraft.size.trim() || null,
            brand: this.fichaDraft.brand.trim() || null,
            notes: this.fichaDraft.notes.trim() || null,
          };
          if (this.groups().length === 0) {
            garmentPatch.description = this.fichaDraft.description.trim() || null;
          }
          if (shouldSyncBasePrice) {
            garmentPatch.base_price = firstGroupPrice;
          }
          tasks.push(
            firstValueFrom(this.catalog.updateProduct(g.id, garmentPatch)).then((updatedGarment) => {
              this.garment.set(updatedGarment);
            })
          );
        }

        await Promise.all(tasks);
      }

      this.loadActiveFolderDraft();
      this.lastSavedProductSnapshot = this.buildProductSnapshot();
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

    // Comprime inmediatamente en cuanto el usuario selecciona/suelta las fotos en el front
    const entries: IngestingPhotoDraft[] = valid.map((file) => ({
      originalName: file.name,
      compressedPromise: compressImageForUpload(file),
    }));

    const targetGroupId = targetGroup ? targetGroup.id : null;
    this.ingestPhotoDrafts(entries, targetGroupId);
  }

  private ingestPhotoDrafts(
    entries: IngestingPhotoDraft[],
    targetGroupId: string | null
  ): void {
    if (!entries.length) return;

    const placeholders: PendingPhotoUpload[] = entries.map((entry, idx) => ({
      tempId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
      folderId: targetGroupId,
      previewUrl: '',
      filename: entry.originalName,
      file: null,
      compressing: true,
    }));

    this.pendingUploads.update((prev) => [...prev, ...placeholders]);

    const perItemTasks = entries.map(async (entry, idx) => {
      const tempId = placeholders[idx].tempId;
      let compressedFile: File;
      try {
        compressedFile = await entry.compressedPromise;
      } catch {
        this.removePendingUploadsByIds([tempId]);
        this.toast.error(`No se pudo preparar la foto "${entry.originalName}".`);
        return;
      }

      const stillExists = this.pendingUploads().some((p) => p.tempId === tempId);
      if (!stillExists) {
        return;
      }

      const previewUrl = URL.createObjectURL(compressedFile);
      let applied = false;
      this.pendingUploads.update((list) =>
        list.map((item) => {
          if (item.tempId !== tempId) return item;
          applied = true;
          return {
            ...item,
            filename: compressedFile.name,
            file: compressedFile,
            previewUrl,
            compressing: false,
          };
        })
      );
      if (!applied) {
        URL.revokeObjectURL(previewUrl);
      }
    });

    const batchPromise = Promise.all(perItemTasks).then(() => void 0);
    this.activeIngestPromises.add(batchPromise);
    void batchPromise.finally(() => {
      this.activeIngestPromises.delete(batchPromise);
    });
  }

  private applyUploadedBatchToState(
    folderId: string | null,
    items: PendingPhotoUpload[],
    uploaded: Photo[]
  ): void {
    if (folderId) {
      this.groups.update((list) =>
        list.map((grp) =>
          grp.id === folderId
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

    if (uploaded.length > 0) {
      this.garment.update((curr) =>
        curr && !curr.cover_photo_id ? { ...curr, cover_photo_id: uploaded[0].id } : curr
      );
    }

    // Sustituir en sitio 'pending:<tempId>' por 'saved:<photoId>' dentro del orden personalizado
    // para que no haya saltos visuales y luego persistPendingFolderOrders calcule el índice exacto.
    const orderKey = this.folderOrderKey(folderId);
    if (uploaded.length === items.length) {
      const replacementByKey = new Map<string, string>();
      for (let i = 0; i < items.length; i++) {
        replacementByKey.set(`pending:${items[i].tempId}`, `saved:${uploaded[i].id}`);
      }
      this.folderOrderMap.update((prev) => {
        const existing = prev[orderKey];
        if (!existing) return prev;
        return {
          ...prev,
          [orderKey]: existing.map((key) => replacementByKey.get(key) ?? key),
        };
      });
    }

    const doneIds = new Set(items.map((item) => item.tempId));
    for (const item of items) {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    }
    this.pendingUploads.update((prev) => prev.filter((pending) => !doneIds.has(pending.tempId)));
  }

  private sortPendingItemsByCustomOrder(
    folderId: string | null,
    items: PendingPhotoUpload[]
  ): PendingPhotoUpload[] {
    const customKeys = this.folderOrderMap()[this.folderOrderKey(folderId)];
    if (!customKeys?.length) {
      return items;
    }
    const orderIndex = new Map<string, number>();
    customKeys.forEach((key, idx) => orderIndex.set(key, idx));
    return [...items].sort((a, b) => {
      const ia = orderIndex.get(`pending:${a.tempId}`) ?? Number.MAX_SAFE_INTEGER;
      const ib = orderIndex.get(`pending:${b.tempId}`) ?? Number.MAX_SAFE_INTEGER;
      return ia - ib;
    });
  }

  private async persistPendingFolderOrders(): Promise<void> {
    const snapshot = { ...this.folderOrderMap() };
    for (const [folderKey, customKeys] of Object.entries(snapshot)) {
      if (folderKey === '__loose__' || folderKey.startsWith('draft-')) {
        continue;
      }
      const grp = this.groups().find((g) => g.id === folderKey);
      if (!grp) {
        this.folderOrderMap.update((prev) => {
          const next = { ...prev };
          delete next[folderKey];
          return next;
        });
        continue;
      }

      const validIds = new Set(grp.photos.map((p) => p.id));
      const orderedSavedIds: string[] = [];
      for (const key of customKeys) {
        if (!key.startsWith('saved:')) continue;
        const pid = key.slice(6);
        if (validIds.has(pid) && !orderedSavedIds.includes(pid)) {
          orderedSavedIds.push(pid);
        }
      }
      for (const photo of grp.photos) {
        if (!orderedSavedIds.includes(photo.id)) {
          orderedSavedIds.push(photo.id);
        }
      }

      const currentServerIds = grp.photos.map((p) => p.id);
      const needsServerReorder =
        orderedSavedIds.length > 1 &&
        orderedSavedIds.length === currentServerIds.length &&
        orderedSavedIds.some((id, idx) => id !== currentServerIds[idx]);

      if (needsServerReorder) {
        const saved = await firstValueFrom(this.photos.reorderPhotos(grp.id, orderedSavedIds));
        this.groups.update((all) =>
          all.map((item) => (item.id === grp.id ? { ...item, photos: saved } : item))
        );
        if (this.groups()[0]?.id === grp.id && saved[0]) {
          this.garment.update((curr) =>
            curr ? { ...curr, cover_photo_id: saved[0].id } : curr
          );
        }
      }

      const stillHasPending = this.pendingUploads().some((p) => p.folderId === folderKey);
      if (!stillHasPending) {
        this.folderOrderMap.update((prev) => {
          if (!(folderKey in prev)) return prev;
          const next = { ...prev };
          delete next[folderKey];
          return next;
        });
      }
    }
  }

  private async processUploadQueue(productId: string, queue: PendingPhotoUpload[]): Promise<number> {
    if (!queue.length) return 0;

    // Agrupar por destino (carpeta o sueltas) conservando el orden exacto de selección
    const byTarget = new Map<string, { folderId: string | null; items: PendingPhotoUpload[] }>();
    for (const item of queue) {
      const resolvedFolderId = item.folderId
        ? this.materializedGroupMap.get(item.folderId) || item.folderId
        : null;
      const key = resolvedFolderId ?? '__loose__';
      const bucket = byTarget.get(key);
      if (bucket) {
        bucket.items.push(item);
      } else {
        byTarget.set(key, { folderId: resolvedFolderId, items: [item] });
      }
    }

    let uploadedCount = 0;
    let failedCount = 0;
    let lastErrorDetail = '';

    const buildUploadBatches = (items: PendingPhotoUpload[]): PendingPhotoUpload[][] => {
      const batches: PendingPhotoUpload[][] = [];
      let current: PendingPhotoUpload[] = [];
      let currentBytes = 0;
      for (const item of items) {
        if (!item.file) continue;
        const size = item.file.size || 0;
        if (
          current.length > 0 &&
          (current.length >= UPLOAD_PHOTOS_BATCH_SIZE ||
            currentBytes + size > UPLOAD_PHOTOS_BATCH_MAX_BYTES)
        ) {
          batches.push(current);
          current = [];
          currentBytes = 0;
        }
        current.push(item);
        currentBytes += size;
      }
      if (current.length > 0) {
        batches.push(current);
      }
      return batches;
    };

    const uploadTargetBuckets = async (
      folderId: string | null,
      rawTargetItems: PendingPhotoUpload[]
    ): Promise<void> => {
      // Subir en el orden exacto elegido por el usuario (drag & drop) en 1 sola petición de hasta 20 fotos / 12 MB
      const targetItems = this.sortPendingItemsByCustomOrder(folderId, rawTargetItems);
      const batches = buildUploadBatches(targetItems);
      for (const batch of batches) {
        if (!batch.length) continue;
        // Los archivos ya fueron comprimidos al subirlos al front: envío inmediato sin recomprimir
        const readyFiles = batch.map((item) => item.file!);

        try {
          const uploaded = folderId
            ? await firstValueFrom(this.photos.uploadPhotos(folderId, readyFiles))
            : await firstValueFrom(this.photos.uploadLoosePhotos(productId, readyFiles));

          uploadedCount += uploaded.length;
          this.applyUploadedBatchToState(folderId, batch, uploaded);
        } catch (err: unknown) {
          const isClientFileError =
            err instanceof HttpErrorResponse && [400, 413, 415, 422].includes(err.status);

          if (batch.length > 1 && isClientFileError) {
            // Si 1 archivo del lote era inválido, aislar subiendo los válidos individualmente
            for (let idx = 0; idx < batch.length; idx++) {
              const singleItem = batch[idx];
              const singleFile = readyFiles[idx];
              try {
                const singleUploaded = folderId
                  ? await firstValueFrom(this.photos.uploadPhotos(folderId, [singleFile]))
                  : await firstValueFrom(this.photos.uploadLoosePhotos(productId, [singleFile]));
                uploadedCount += singleUploaded.length;
                this.applyUploadedBatchToState(folderId, [singleItem], singleUploaded);
              } catch (singleErr: unknown) {
                failedCount += 1;
                if (singleErr instanceof HttpErrorResponse && singleErr.error?.detail) {
                  lastErrorDetail = String(singleErr.error.detail);
                }
              }
            }
          } else {
            failedCount += batch.length;
            if (err instanceof HttpErrorResponse && err.error?.detail) {
              lastErrorDetail = String(err.error.detail);
            }
          }
        }
      }
    };

    const targets = Array.from(byTarget.values());
    const TARGET_CONCURRENCY = 4;
    let targetCursor = 0;
    const targetWorkers = Array.from(
      { length: Math.min(TARGET_CONCURRENCY, targets.length) },
      async () => {
        while (targetCursor < targets.length) {
          const current = targets[targetCursor++];
          await uploadTargetBuckets(current.folderId, current.items);
        }
      }
    );
    await Promise.all(targetWorkers);

    if (failedCount > 0) {
      this.toast.error(
        lastErrorDetail ||
          `No se pudieron subir ${failedCount} foto(s). Quedan listas en pantalla para reintentar al pulsar Guardar.`
      );
    }
    return uploadedCount;
  }

  // ---------------- PESTAÑAS ESTILO CHROME Y DRAG & DROP ----------------

  private createVirtualDraftFolder(draftProductId: string): Folder {
    const nowIso = new Date().toISOString();
    const maxNum = this.groups().reduce((m, f) => Math.max(m, f.folder_number || 0), 0);
    const nextNum = maxNum + 1;
    const virtualFolder: Folder = {
      id: `${draftProductId}-group-${nextNum}`,
      product_id: draftProductId,
      folder_number: nextNum,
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
    this.groups.update((prev) => [...prev, virtualFolder]);
    this.selectGroupTab(virtualFolder);
    return virtualFolder;
  }

  async createFolderAndActivate(): Promise<void> {
    if (this.creatingGroup()) return;
    if (this.materializingPromise) {
      await this.materializingPromise;
    }
    const g = this.garment();
    if (!g) return;
    if (g.id.startsWith('draft-')) {
      const created = this.createVirtualDraftFolder(g.id);
      this.toast.info(`Pestaña Carpeta ${created.folder_number} abierta.`);
      return;
    }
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
    const movedPendingIds = [...this.draggedPendingTempIds];
    this.draggedPhotoIds = [];
    this.draggedPendingTempIds = [];

    if (!droppedFiles.length && !movedIds.length && !movedPendingIds.length) return;

    if (g.id.startsWith('draft-')) {
      const created = this.createVirtualDraftFolder(g.id);
      if (droppedFiles.length) {
        this.uploadFilesToTarget(droppedFiles, created);
      } else if (movedPendingIds.length) {
        this.movePendingPhotosToFolder(movedPendingIds, created);
      }
      return;
    }

    this.catalog.createFolder(g.id, {}).subscribe({
      next: (created) => {
        this.groups.update((prev) => [...prev, created]);
        this.selectGroupTab(created);
        if (droppedFiles.length) {
          this.uploadFilesToTarget(droppedFiles, created);
        } else {
          if (movedPendingIds.length) {
            this.movePendingPhotosToFolder(movedPendingIds, created);
          }
          if (movedIds.length) {
            this.executeMovePhotos(movedIds, created.id);
          }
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
    const unified = this.activeUnifiedPhotos();
    if (!g || !source || unified.length < 2 || this.distributing()) return;

    const emptyTargets = this.groups().filter(
      (other) =>
        other.id !== source.id && other.photos.length + this.pendingCountForGroup(other.id) === 0
    );
    if (!emptyTargets.length) return;

    this.distributing.set(true);
    try {
      const totalBuckets = emptyTargets.length + 1;
      const perBucket = Math.floor(unified.length / totalBuckets);
      if (perBucket < 1) {
        this.distributing.set(false);
        return;
      }

      let cursor = perBucket; // deja las primeras 'perBucket' fotos en la carpeta actual
      let movedAnySaved = false;
      for (const dst of emptyTargets) {
        const slice = unified.slice(cursor, cursor + perBucket);
        cursor += perBucket;
        const sliceSavedIds = slice
          .filter((t): t is Extract<UnifiedPhotoTile, { kind: 'saved' }> => t.kind === 'saved')
          .map((t) => t.photo.id);
        const slicePendingIds = slice
          .filter((t): t is Extract<UnifiedPhotoTile, { kind: 'pending' }> => t.kind === 'pending')
          .map((t) => t.pending.tempId);

        if (slicePendingIds.length > 0) {
          this.movePendingPhotosToFolder(slicePendingIds, dst, true);
        }
        if (sliceSavedIds.length > 0) {
          await firstValueFrom(this.photos.movePhotos(g.id, sliceSavedIds, dst.id));
          movedAnySaved = true;
        }
      }
      this.distributing.set(false);
      this.clearSelection();
      if (movedAnySaved) {
        this.reloadGarment(g.id, false);
      }
      this.toast.success('Fotos repartidas entre las pestañas.');
    } catch {
      this.distributing.set(false);
      this.toast.error('No se pudieron repartir las fotos.');
    }
  }

  private folderOrderKey(folderId: string | null): string {
    return folderId ?? '__loose__';
  }

  private buildOrderedTiles(
    saved: Photo[],
    pending: PendingPhotoUpload[],
    folderId: string | null
  ): UnifiedPhotoTile[] {
    const natural: UnifiedPhotoTile[] = [
      ...saved.map((photo): UnifiedPhotoTile => ({ kind: 'saved', key: `saved:${photo.id}`, photo })),
      ...pending.map(
        (item): UnifiedPhotoTile => ({ kind: 'pending', key: `pending:${item.tempId}`, pending: item })
      ),
    ];

    const customKeys = this.folderOrderMap()[this.folderOrderKey(folderId)];
    if (!customKeys?.length) {
      return natural;
    }

    const byKey = new Map<string, UnifiedPhotoTile>();
    for (const tile of natural) {
      byKey.set(tile.key, tile);
    }

    const ordered: UnifiedPhotoTile[] = [];
    const seen = new Set<string>();
    for (const key of customKeys) {
      const tile = byKey.get(key);
      if (tile && !seen.has(key)) {
        ordered.push(tile);
        seen.add(key);
      }
    }
    for (const tile of natural) {
      if (!seen.has(tile.key)) {
        ordered.push(tile);
      }
    }
    return ordered;
  }

  canDragTile(tile: UnifiedPhotoTile): boolean {
    if (!this.auth.hasPermission('can_edit') && !this.auth.hasPermission('can_create')) {
      return false;
    }
    if (this.uploadingPending()) return false;
    if (tile.kind === 'pending' && tile.pending.compressing) return false;
    return true;
  }

  onTileDragStart(event: DragEvent, tile: UnifiedPhotoTile): void {
    if (!this.canDragTile(tile)) {
      event.preventDefault();
      return;
    }

    if (tile.kind === 'saved') {
      const currentSel = this.selectedPhotoIds();
      const inSelection = currentSel.includes(tile.photo.id);
      this.draggedPhotoIds = inSelection ? [...currentSel] : [tile.photo.id];
      this.draggedPendingTempIds = inSelection ? [...this.selectedPendingIds()] : [];
    } else {
      const currentPendingSel = this.selectedPendingIds();
      const inSelection = currentPendingSel.includes(tile.pending.tempId);
      this.draggedPendingTempIds = inSelection ? [...currentPendingSel] : [tile.pending.tempId];
      this.draggedPhotoIds = inSelection ? [...this.selectedPhotoIds()] : [];
    }

    const totalDragged = this.draggedPhotoIds.length + this.draggedPendingTempIds.length;

    // Diferimos el cambio visual (.is-dragging con scale/opacity) al siguiente frame
    // para que Chrome/Safari no aborte el dragstart nativo al mutar el elemento arrastrado.
    requestAnimationFrame(() => {
      if (this.draggedPhotoIds.length > 0 || this.draggedPendingTempIds.length > 0) {
        this.draggingTileKey.set(tile.key);
      }
    });

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copyMove';
      event.dataTransfer.setData('application/x-sellfolder-tile', tile.key);
      if (this.draggedPhotoIds.length > 0) {
        event.dataTransfer.setData(
          'application/x-sellfolder-photos',
          JSON.stringify(this.draggedPhotoIds)
        );
      }

      if (totalDragged > 1) {
        const ghost = document.createElement('div');
        ghost.textContent = `📸 ${totalDragged} fotos`;
        ghost.style.cssText =
          'position:fixed;top:-1000px;left:-1000px;padding:6px 12px;border-radius:999px;background:#0f172a;color:#fff;font-size:12px;font-weight:700;box-shadow:0 4px 12px rgba(15,23,42,0.25);';
        document.body.appendChild(ghost);
        event.dataTransfer.setDragImage(ghost, 20, 16);
        setTimeout(() => ghost.remove(), 0);
      }
    }
  }

  isTileBeingDragged(tile: UnifiedPhotoTile): boolean {
    const activeKey = this.draggingTileKey();
    if (!activeKey) return false;
    if (activeKey === tile.key) return true;
    if (tile.kind === 'saved') {
      return this.draggedPhotoIds.includes(tile.photo.id);
    }
    return this.draggedPendingTempIds.includes(tile.pending.tempId);
  }

  onTileDragEnd(): void {
    this.draggingTileKey.set(null);
    this.hoveredTileDropKey.set(null);
    this.hoveredDropTarget.set(null);
    this.draggedPhotoIds = [];
    this.draggedPendingTempIds = [];
  }

  onTileDragOver(event: DragEvent, targetTile: UnifiedPhotoTile): void {
    if (!this.auth.hasPermission('can_create') && !this.auth.hasPermission('can_edit')) return;
    if (event.dataTransfer?.types.includes('Files')) return;
    const sourceKey = this.draggingTileKey();
    if (!sourceKey || sourceKey === targetTile.key) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.hoveredTileDropKey.set(targetTile.key);
  }

  onTileDragLeave(tileKey: string): void {
    if (this.hoveredTileDropKey() === tileKey) {
      this.hoveredTileDropKey.set(null);
    }
  }

  onTileDrop(event: DragEvent, targetTile: UnifiedPhotoTile): void {
    if (!this.auth.hasPermission('can_create') && !this.auth.hasPermission('can_edit')) return;
    if (event.dataTransfer?.files?.length) {
      return; // Deja que onWorkspaceFileDrop gestione archivos soltados desde el sistema
    }
    event.preventDefault();
    event.stopPropagation();

    const sourceKey = this.draggingTileKey();
    this.hoveredTileDropKey.set(null);
    this.draggingTileKey.set(null);
    this.draggedPhotoIds = [];
    this.draggedPendingTempIds = [];

    if (!sourceKey || sourceKey === targetTile.key) return;
    this.reorderUnifiedTiles(sourceKey, targetTile.key);
  }

  // Soporte táctil inteligente (pulsación larga 220ms):
  // - Si mantienes y arrastras -> drag & drop directo (reordenar o mover a carpeta) sin necesidad de seleccionar antes
  // - Si mantienes y sueltas en el sitio -> seleccionar / deseleccionar la foto
  onTileTouchStart(event: TouchEvent, tile: UnifiedPhotoTile): void {
    if (event.touches.length !== 1) return;
    const canDrag = this.canDragTile(tile);
    const canSelect = tile.kind === 'saved' || (tile.kind === 'pending' && !this.uploadingPending());
    if (!canDrag && !canSelect) return;

    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest('button, .photo-card-menu')) return;

    const touch = event.touches[0];
    this.cancelTouchDragState();
    this.touchDragStart = { x: touch.clientX, y: touch.clientY };
    this.touchDragTile = tile;
    this.touchDragMoved = false;
    this.attachTouchScrollCancelGuard();
    this.touchDragTimer = setTimeout(() => {
      this.touchDragTimer = null;
      this.detachTouchScrollCancelGuard();
      this.touchDragActive = true;
      if (canDrag) {
        this.draggingTileKey.set(tile.key);
        this.attachTouchMoveGuard();
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(12);
        } catch {
          // Ignorar navegadores sin vibración
        }
      }
    }, 550);
  }

  onTileTouchMove(event: TouchEvent): void {
    if (event.touches.length !== 1) {
      this.cancelTouchDragState();
      return;
    }
    const touch = event.touches[0];

    if (this.touchDragTimer && this.touchDragStart) {
      const dx = Math.abs(touch.clientX - this.touchDragStart.x);
      const dy = Math.abs(touch.clientY - this.touchDragStart.y);
      if (dx > 6 || dy > 6 || !event.cancelable) {
        // El usuario está haciendo scroll normal: cancelar pulsación larga de inmediato
        this.cancelTouchDragState();
      }
      return;
    }

    if (!this.touchDragActive) return;
    const tile = this.touchDragTile;
    if (!tile || !this.canDragTile(tile)) return;

    if (event.cancelable) {
      event.preventDefault();
    }

    if (this.touchDragStart) {
      const dist = Math.hypot(
        touch.clientX - this.touchDragStart.x,
        touch.clientY - this.touchDragStart.y
      );
      if (dist >= 10) {
        this.touchDragMoved = true;
      }
    }

    const sourceKey = this.draggingTileKey();
    const els = document.elementsFromPoint(touch.clientX, touch.clientY);
    let hitKey: string | null = null;
    let hitFolderId: string | null = null;
    for (const el of els) {
      const hEl = el as HTMLElement;
      const tabEl = hEl.closest?.<HTMLElement>('.chrome-tab[data-folder-id]');
      if (tabEl?.dataset['folderId']) {
        hitFolderId = tabEl.dataset['folderId'];
        break;
      }
      const newTabEl = hEl.closest?.<HTMLElement>('.chrome-new-tab[data-drop-new]');
      if (newTabEl) {
        hitFolderId = 'new';
        break;
      }
      const tileEl = hEl.closest?.<HTMLElement>('.photo-tile[data-tile-key]');
      if (tileEl?.dataset['tileKey']) {
        hitKey = tileEl.dataset['tileKey'];
        break;
      }
    }
    this.hoveredDropTarget.set(
      hitFolderId && hitFolderId !== this.activeGroup()?.id ? hitFolderId : null
    );
    this.hoveredTileDropKey.set(
      !hitFolderId && hitKey && hitKey !== sourceKey ? hitKey : null
    );
  }

  onTileTouchEnd(): void {
    const sourceKey = this.draggingTileKey();
    const targetKey = this.hoveredTileDropKey();
    const dropFolderId = this.hoveredDropTarget();
    const wasActive = this.touchDragActive;
    const wasMoved = this.touchDragMoved;
    const touchedTile = this.touchDragTile;
    this.cancelTouchDragState();

    if (wasActive) {
      this.suppressNextClick = true;
      setTimeout(() => {
        this.suppressNextClick = false;
      }, 350);

      // Si mantuvo pulsado SIN arrastrar -> interpretar como selección inteligente
      if (!wasMoved) {
        if (touchedTile?.kind === 'saved') {
          const photoId = touchedTile.photo.id;
          this.selectedPhotoIds.update((list) =>
            list.includes(photoId) ? list.filter((id) => id !== photoId) : [...list, photoId]
          );
        } else if (touchedTile?.kind === 'pending') {
          const tempId = touchedTile.pending.tempId;
          this.selectedPendingIds.update((list) =>
            list.includes(tempId) ? list.filter((id) => id !== tempId) : [...list, tempId]
          );
        }
        return;
      }

      if (sourceKey && dropFolderId) {
        if (dropFolderId === 'new') {
          if (sourceKey.startsWith('saved:')) {
            const photoId = sourceKey.slice(6);
            const currentSel = this.selectedPhotoIds();
            const inSel = currentSel.includes(photoId);
            const ids = inSel ? [...currentSel] : [photoId];
            const pendIds = inSel ? [...this.selectedPendingIds()] : [];
            void this.moveTileToNewFolder(ids, pendIds);
          } else if (sourceKey.startsWith('pending:')) {
            const tempId = sourceKey.slice(8);
            const currentPendSel = this.selectedPendingIds();
            const inSel = currentPendSel.includes(tempId);
            const pendIds = inSel ? [...currentPendSel] : [tempId];
            const ids = inSel ? [...this.selectedPhotoIds()] : [];
            void this.moveTileToNewFolder(ids, pendIds);
          }
          return;
        }
        const targetGroup = this.groups().find((g) => g.id === dropFolderId);
        if (targetGroup && targetGroup.id !== this.activeGroup()?.id) {
          if (sourceKey.startsWith('saved:')) {
            const photoId = sourceKey.slice(6);
            const currentSel = this.selectedPhotoIds();
            const inSel = currentSel.includes(photoId);
            const ids = inSel ? [...currentSel] : [photoId];
            const pendIds = inSel ? [...this.selectedPendingIds()] : [];
            if (pendIds.length) {
              this.movePendingPhotosToFolder(pendIds, targetGroup, true);
            }
            this.executeMovePhotos(ids, targetGroup.id);
          } else if (sourceKey.startsWith('pending:')) {
            const tempId = sourceKey.slice(8);
            const currentPendSel = this.selectedPendingIds();
            const inSel = currentPendSel.includes(tempId);
            const pendIds = inSel ? [...currentPendSel] : [tempId];
            const ids = inSel ? [...this.selectedPhotoIds()] : [];
            this.movePendingPhotosToFolder(pendIds, targetGroup, ids.length > 0);
            if (ids.length) {
              this.executeMovePhotos(ids, targetGroup.id);
            }
          }
          return;
        }
      }

      if (sourceKey && targetKey && sourceKey !== targetKey) {
        this.reorderUnifiedTiles(sourceKey, targetKey);
      }
    }
  }

  private async moveTileToNewFolder(
    photoIds: string[],
    pendingTempIds: string[]
  ): Promise<void> {
    if (!this.auth.hasPermission('can_create') || this.creatingGroup()) return;
    if (this.materializingPromise) {
      await this.materializingPromise;
    }
    const g = this.garment();
    if (!g) return;
    const ids = [...photoIds];
    const pendIds = [...pendingTempIds];

    if (g.id.startsWith('draft-')) {
      const created = this.createVirtualDraftFolder(g.id);
      if (pendIds.length > 0) {
        this.movePendingPhotosToFolder(pendIds, created);
      }
      this.clearSelection();
      return;
    }
    this.creatingGroup.set(true);
    this.catalog.createFolder(g.id, {}).subscribe({
      next: (created) => {
        this.creatingGroup.set(false);
        this.groups.update((prev) => [...prev, created]);
        this.selectGroupTab(created);
        if (pendIds.length > 0) {
          this.movePendingPhotosToFolder(pendIds, created, ids.length > 0);
        }
        if (ids.length > 0) {
          this.executeMovePhotos(ids, created.id);
        } else {
          this.clearSelection();
        }
      },
      error: () => {
        this.creatingGroup.set(false);
        this.toast.error('No se pudo crear la carpeta.');
      },
    });
  }

  onTileTouchCancel(): void {
    this.cancelTouchDragState();
  }

  onTileContextMenu(event: Event): void {
    if (this.touchDragActive || this.draggingTileKey()) {
      event.preventDefault();
    }
  }

  private attachTouchMoveGuard(): void {
    if (typeof window === 'undefined' || this.touchMoveGuard) return;
    this.touchMoveGuard = (ev: TouchEvent) => {
      if (this.touchDragActive && ev.cancelable) {
        ev.preventDefault();
      }
    };
    window.addEventListener('touchmove', this.touchMoveGuard, { passive: false });
  }

  private detachTouchMoveGuard(): void {
    if (typeof window !== 'undefined' && this.touchMoveGuard) {
      window.removeEventListener('touchmove', this.touchMoveGuard);
      this.touchMoveGuard = null;
    }
  }

  private attachTouchScrollCancelGuard(): void {
    if (typeof window === 'undefined' || this.touchScrollCancelGuard) return;
    this.touchScrollCancelGuard = () => {
      if (this.touchDragTimer) {
        this.cancelTouchDragState();
      }
    };
    window.addEventListener('scroll', this.touchScrollCancelGuard, { passive: true, capture: true });
  }

  private detachTouchScrollCancelGuard(): void {
    if (typeof window !== 'undefined' && this.touchScrollCancelGuard) {
      window.removeEventListener('scroll', this.touchScrollCancelGuard, { capture: true });
      this.touchScrollCancelGuard = null;
    }
  }

  private cancelTouchDragState(): void {
    if (this.touchDragTimer) {
      clearTimeout(this.touchDragTimer);
      this.touchDragTimer = null;
    }
    this.detachTouchScrollCancelGuard();
    this.detachTouchMoveGuard();
    this.touchDragActive = false;
    this.touchDragMoved = false;
    this.touchDragTile = null;
    this.touchDragStart = null;
    this.draggingTileKey.set(null);
    this.hoveredTileDropKey.set(null);
    this.hoveredDropTarget.set(null);
  }

  private reorderUnifiedTiles(sourceKey: string, targetKey: string): void {
    const grp = this.activeGroup();
    const folderId = grp?.id ?? null;
    const tiles = [...this.activeUnifiedPhotos()];
    const fromIndex = tiles.findIndex((t) => t.key === sourceKey);
    const toIndex = tiles.findIndex((t) => t.key === targetKey);
    if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;

    const [moved] = tiles.splice(fromIndex, 1);
    tiles.splice(toIndex, 0, moved);

    // Reordenamiento 100% instantáneo en memoria (sin llamadas al backend mientras arrastras);
    // el orden final exacto (1..N) se persiste una sola vez al pulsar Guardar.
    const nextKeys = tiles.map((t) => t.key);
    const orderKey = this.folderOrderKey(folderId);
    this.folderOrderMap.update((prev) => ({
      ...prev,
      [orderKey]: nextKeys,
    }));

    // Sincronizar también el orden relativo en pendingUploads para esta carpeta
    const pendingOrder = tiles
      .filter((t): t is Extract<UnifiedPhotoTile, { kind: 'pending' }> => t.kind === 'pending')
      .map((t) => t.pending);
    if (pendingOrder.length > 0) {
      this.pendingUploads.update((all) => {
        const others = all.filter((item) => item.folderId !== folderId);
        return [...others, ...pendingOrder];
      });
    }
    this.justSavedFicha.set(false);
  }

  private movePendingPhotosToFolder(
    tempIds: string[],
    targetGroup: Folder,
    silent = false
  ): void {
    const idSet = new Set(tempIds);
    const toMove = this.pendingUploads().filter(
      (p) => idSet.has(p.tempId) && p.folderId !== targetGroup.id
    );
    if (!toMove.length) return;

    const movedIdSet = new Set(toMove.map((p) => p.tempId));
    const movedKeys = toMove.map((p) => `pending:${p.tempId}`);
    const movedKeySet = new Set(movedKeys);
    const sourceOrderKeys = new Set(toMove.map((p) => this.folderOrderKey(p.folderId)));

    this.pendingUploads.update((list) =>
      list.map((p) => (movedIdSet.has(p.tempId) ? { ...p, folderId: targetGroup.id } : p))
    );
    this.selectedPendingIds.update((list) => list.filter((id) => !movedIdSet.has(id)));

    this.folderOrderMap.update((prev) => {
      const next = { ...prev };
      for (const srcKey of sourceOrderKeys) {
        if (next[srcKey]) {
          const filtered = next[srcKey].filter((k) => !movedKeySet.has(k));
          if (filtered.length > 0) next[srcKey] = filtered;
          else delete next[srcKey];
        }
      }
      const targetOrderKey = this.folderOrderKey(targetGroup.id);
      if (next[targetOrderKey]) {
        const added = movedKeys.filter((k) => !next[targetOrderKey].includes(k));
        if (added.length > 0) {
          next[targetOrderKey] = [...next[targetOrderKey], ...added];
        }
      }
      return next;
    });

    if (!silent) {
      this.toast.info(
        toMove.length === 1
          ? `Foto movida a ${this.groupDisplayName(targetGroup)}.`
          : `${toMove.length} fotos movidas a ${this.groupDisplayName(targetGroup)}.`
      );
    }
  }

  onPhotosPaneMouseDown(event: MouseEvent): void {
    if (event.button !== 0 || this.totalActivePhotosCount() === 0) return;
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
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    this.marqueeBaseSelection = additive ? [...this.selectedPhotoIds()] : [];
    this.marqueeBasePendingSelection = additive ? [...this.selectedPendingIds()] : [];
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
    const tiles = document.querySelectorAll<HTMLElement>('.photos-grid .photo-tile');
    const hitSavedIds: string[] = [];
    const hitPendingIds: string[] = [];
    tiles.forEach((tile) => {
      const rect = tile.getBoundingClientRect();
      if (rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top) {
        const pid = tile.dataset['photoId'];
        const pendingId = tile.dataset['pendingId'];
        if (pid) hitSavedIds.push(pid);
        else if (pendingId) hitPendingIds.push(pendingId);
      }
    });

    this.selectedPhotoIds.set(Array.from(new Set([...this.marqueeBaseSelection, ...hitSavedIds])));
    this.selectedPendingIds.set(
      Array.from(new Set([...this.marqueeBasePendingSelection, ...hitPendingIds]))
    );
  }

  onWindowMouseUp(): void {
    if (!this.marqueeStart) return;
    const hadBox = this.marqueeBox() !== null;
    if (
      !hadBox &&
      this.marqueeBaseSelection.length === 0 &&
      this.marqueeBasePendingSelection.length === 0
    ) {
      this.clearSelection();
    }
    this.marqueeStart = null;
    this.marqueeBox.set(null);
  }

  onTabDragOver(event: DragEvent, targetKey: string): void {
    if (
      event.dataTransfer?.types.includes('Files') ||
      this.draggedPhotoIds.length > 0 ||
      this.draggedPendingTempIds.length > 0
    ) {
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

    const pendingIds = [...this.draggedPendingTempIds];
    const savedIds = [...this.draggedPhotoIds];
    this.draggedPendingTempIds = [];
    this.draggedPhotoIds = [];
    this.draggingTileKey.set(null);

    if (targetGroup.id === this.activeGroup()?.id) {
      return;
    }
    if (pendingIds.length > 0) {
      this.movePendingPhotosToFolder(pendingIds, targetGroup, savedIds.length > 0);
    }
    if (savedIds.length > 0) {
      this.executeMovePhotos(savedIds, targetGroup.id);
    }
  }

  moveSelectedPhotosTo(targetGroupId: string): void {
    const savedIds = [...this.selectedPhotoIds()];
    const pendingIds = [...this.selectedPendingIds()];
    if (!savedIds.length && !pendingIds.length) return;

    const targetGroup = this.groups().find((g) => g.id === targetGroupId) ?? null;
    if (pendingIds.length > 0 && targetGroup) {
      this.movePendingPhotosToFolder(pendingIds, targetGroup, savedIds.length > 0);
    }
    if (savedIds.length > 0) {
      this.executeMovePhotos(savedIds, targetGroupId);
    } else {
      this.clearSelection();
    }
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

  isPendingSelected(tempId: string): boolean {
    return this.selectedPendingIds().includes(tempId);
  }

  onPhotoTileClick(photo: Photo, event?: MouseEvent): void {
    if (this.suppressNextClick) return;
    if (event && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      this.toggleSelectPhoto(photo.id, event);
      return;
    }
    if (this.totalSelectedCount() > 0) {
      this.toggleSelectPhoto(photo.id, event!);
      return;
    }
    const orderedSaved = this.orderedSavedPhotosForActiveGroup();
    const savedIndex = orderedSaved.findIndex((p) => p.id === photo.id);
    this.openLightbox(orderedSaved, savedIndex >= 0 ? savedIndex : 0);
  }

  onPendingTileClick(pending: PendingPhotoUpload, event?: MouseEvent): void {
    if (this.suppressNextClick || this.uploadingPending()) return;
    if (event && (event.shiftKey || event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      this.toggleSelectPendingPhoto(pending.tempId, event);
      return;
    }
    if (this.totalSelectedCount() > 0 && event) {
      this.toggleSelectPendingPhoto(pending.tempId, event);
    }
  }

  toggleSelectPhoto(photoId: string, event: Event): void {
    event.stopPropagation();
    this.selectedPhotoIds.update((list) =>
      list.includes(photoId) ? list.filter((id) => id !== photoId) : [...list, photoId]
    );
  }

  toggleSelectPendingPhoto(tempId: string, event: Event): void {
    event.stopPropagation();
    if (this.uploadingPending()) return;
    this.selectedPendingIds.update((list) =>
      list.includes(tempId) ? list.filter((id) => id !== tempId) : [...list, tempId]
    );
  }

  selectAllCurrent(): void {
    this.selectedPhotoIds.set(this.currentPhotos().map((p) => p.id));
    this.selectedPendingIds.set(this.activePendingUploads().map((p) => p.tempId));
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
    this.selectedPendingIds.set([]);
  }

  isTakenByOther(grp: Folder | null): boolean {
    if (!grp || !grp.is_taken) return false;
    const currentUserId = this.auth.user()?.id;
    return !currentUserId || grp.taken_by?.id !== currentUserId;
  }

  canDownloadActiveFolder(): boolean {
    const grp = this.activeGroup();
    if (!this.isTakenByOther(grp)) return true;
    return this.auth.isOwner();
  }

  private confirmOwnerOverrideIfTakenByOther(actionDescription: string): boolean {
    const grp = this.activeGroup();
    if (!this.isTakenByOther(grp)) return true;
    const holderName = grp?.taken_by?.full_name || 'otra persona';
    if (!this.auth.isOwner()) {
      this.toast.error(`Esta carpeta está apartada por ${holderName}.`);
      return false;
    }
    return confirm(
      `⚠️ Esta carpeta está apartada por ${holderName}. ¿Seguro que quieres ${actionDescription} de todas formas?`
    );
  }

  async downloadSinglePhotoFromMenu(photo: Photo, event: Event): Promise<void> {
    event.stopPropagation();
    this.openPhotoMenuId.set(null);
    this.photoMenuShowMove.set(false);
    if (this.bulkActionBusy()) return;
    if (!this.confirmOwnerOverrideIfTakenByOther('descargar esta foto')) return;

    const g = this.garment();
    const grp = this.activeGroup();
    const prefix = `${g?.code || 'producto'}_g${grp?.folder_number ?? 1}`;

    this.bulkActionBusy.set(true);
    try {
      await this.executePhotoDownloadOrIosShare([photo], prefix);
    } catch {
      this.toast.error('No se pudo descargar la foto.');
    } finally {
      this.bulkActionBusy.set(false);
    }
  }

  async downloadSelectedPhotos(): Promise<void> {
    const ids = this.selectedPhotoIds();
    if (!ids.length || this.bulkActionBusy()) return;
    if (!this.confirmOwnerOverrideIfTakenByOther('descargar estas fotos')) return;

    const current = this.currentPhotos();
    const targets = current.filter((p) => ids.includes(p.id));
    if (!targets.length) return;

    const g = this.garment();
    const grp = this.activeGroup();
    const prefix = `${g?.code || 'producto'}_g${grp?.folder_number ?? 1}`;

    this.bulkActionBusy.set(true);
    try {
      await this.executePhotoDownloadOrIosShare(targets, prefix);
    } catch {
      this.toast.error('No se pudieron descargar todas las fotos seleccionadas.');
    } finally {
      this.bulkActionBusy.set(false);
    }
  }

  private async executePhotoDownloadOrIosShare(targets: Photo[], prefix: string): Promise<void> {
    // En iPhone/iPad, usar la hoja nativa "Guardar N imágenes" para guardarlas directo al Carrete
    if (this.photos.isIosDevice() && this.photos.canShareMobileFiles()) {
      const files = await this.photos.preparePhotoFiles(targets, prefix);
      const outcome = await this.photos.sharePreparedFiles(files);
      if (outcome === 'shared') {
        this.toast.success(`${files.length} foto(s) listas en Fotos.`);
        return;
      }
      if (outcome === 'cancelled') {
        return;
      }
      if (outcome === 'gesture_expired') {
        // iOS exige un toque reciente para abrir el menú compartir: mostramos botón instantáneo (0 ms)
        this.readyIosShareFiles.set(files);
        return;
      }
    }

    await this.photos.downloadPhotosIndividually(targets, prefix);
    this.toast.success(`${targets.length} foto(s) descargadas.`);
  }

  async confirmIosShareReadyFiles(): Promise<void> {
    const files = this.readyIosShareFiles();
    if (!files?.length) return;
    this.readyIosShareFiles.set(null);
    try {
      const outcome = await this.photos.sharePreparedFiles(files);
      if (outcome === 'shared') {
        this.toast.success(`${files.length} foto(s) listas en Fotos.`);
      } else if (outcome === 'unsupported') {
        this.toast.error('Tu navegador no permite guardar varias fotos a la vez.');
      }
    } catch {
      this.toast.error('No se pudo abrir el menú de guardar en Fotos.');
    }
  }

  dismissIosShareModal(): void {
    this.readyIosShareFiles.set(null);
  }

  async trashSelectedPhotos(): Promise<void> {
    const savedIds = [...this.selectedPhotoIds()];
    const pendingIds = [...this.selectedPendingIds()];
    const total = savedIds.length + pendingIds.length;
    if (!total || this.bulkActionBusy()) return;
    if (savedIds.length > 0 && !this.auth.hasPermission('can_delete')) return;

    if (savedIds.length > 0) {
      if (!confirm(`¿Eliminar ${total} foto(s) seleccionadas?`)) {
        return;
      }
    }

    if (pendingIds.length > 0) {
      this.removePendingUploadsByIds(pendingIds);
    }
    if (savedIds.length > 0) {
      await this.executeTrashPhotoIds(savedIds, true);
    } else {
      this.clearSelection();
      this.toast.info(
        pendingIds.length === 1
          ? 'Foto sin guardar quitada.'
          : `${pendingIds.length} fotos sin guardar quitadas.`
      );
    }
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
    if (this.takingGroupBusy()) {
      this.toast.info('Espera un momento, se está guardando el estado de la carpeta.');
      return;
    }
    this.takingGroupBusy.set(true);
    this.catalog.takeFolder(grp.id).subscribe({
      next: (updated) => {
        this.replaceGroup(updated);
        this.toast.success(`Carpeta ${grp.folder_number} apartada a tu nombre.`);
        if (updated.photos.length > 0) {
          this.photos
            .downloadFolderZip(grp.id)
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
    if (this.takingGroupBusy()) {
      this.toast.info('Espera un momento, se está guardando el estado de la carpeta.');
      return;
    }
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
    return isHolder || this.auth.isOwner();
  }

  releaseGroup(grp: Folder, event?: Event): void {
    if (this.takingGroupBusy()) {
      this.toast.info('Espera un momento, se está guardando el estado de la carpeta.');
      return;
    }
    if (!this.canToggleTaken(grp)) return;

    const currentUserId = this.auth.user()?.id;
    const isOtherHolder = !!grp.taken_by && grp.taken_by.id !== currentUserId;
    const holderName = grp.taken_by?.full_name || 'otra persona';
    const confirmMessage = isOtherHolder
      ? `Esta carpeta está apartada por ${holderName}. ¿Seguro que deseas quitar su selección?`
      : '¿Seguro que quieres liberar esta carpeta? Se quitará tu apartado.';
    if (!confirm(confirmMessage)) {
      const inputEl = event?.target as HTMLInputElement | null;
      if (inputEl) {
        inputEl.checked = true;
      }
      return;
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
    return isHolder || this.auth.isOwner();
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
    if (!this.confirmOwnerOverrideIfTakenByOther('descargar las fotos de esta carpeta')) return;
    const grp = this.activeGroup();
    const list = this.currentPhotos();
    if (!list.length) return;

    const prefix = `${g.code || 'producto'}_g${grp?.folder_number ?? 1}`;

    this.downloadingZip.set(true);
    try {
      await this.executePhotoDownloadOrIosShare(list, prefix);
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
      const uploads: Array<Promise<unknown>> = [];
      if (ev.labelFile) {
        uploads.push(
          firstValueFrom(
            this.salesService.uploadAttachment(created.id, 'shipping_label', ev.labelFile)
          )
        );
      }
      if (ev.packagePhotoFile) {
        uploads.push(
          firstValueFrom(
            this.salesService.uploadAttachment(created.id, 'package_evidence', ev.packagePhotoFile)
          )
        );
      }
      for (const extraFile of ev.extraPhotoFiles ?? []) {
        uploads.push(
          firstValueFrom(
            this.salesService.uploadAttachment(created.id, 'package_evidence', extraFile)
          )
        );
      }
      if (uploads.length > 0) {
        await Promise.all(uploads);
      }
      const activatedPack = !!ev.labelFile || !!ev.payload.shipping_label_url;
      this.showMarkSoldModal.set(false);
      this.reloadGarment(g.id, false);
      this.toast.success(
        activatedPack
          ? 'Venta registrada y activada en la cola de Envíos.'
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
        this.folderDrafts.delete(grp.id);
        const remaining = this.groups().filter((item) => item.id !== grp.id);
        this.groups.set(remaining);
        if (this.activeGroupId() === grp.id) {
          this.activeGroupId.set(remaining[0]?.id ?? null);
          this.loadActiveFolderDraft();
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
