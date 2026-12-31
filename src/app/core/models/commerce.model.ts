export interface TenantMarketplace {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  color_hex: string | null;
  default_commission_pct: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface TenantMarketplaceListResponse {
  items: TenantMarketplace[];
  total: number;
}

export interface TenantCarrier {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  tracking_url_template: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface TenantCarrierListResponse {
  items: TenantCarrier[];
  total: number;
}

export type SaleStatus = 'confirmed' | 'cancelled';
export type SalePriceMode = 'split' | 'individual';
export type SaleAttachmentKind = 'shipping_label' | 'item_reference' | 'package_evidence';

export interface SaleItemInput {
  sku?: string | null;
  product_id?: string | null;
  folder_id?: string | null;
  product_code_snapshot?: string | null;
  product_title_snapshot?: string | null;
  unit_price?: string | null;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  folder_id: string | null;
  product_code_snapshot: string | null;
  product_title_snapshot: string | null;
  unit_price: string;
  position: number;
  cover_photo_id: string | null;
}

export interface SaleAttachment {
  id: string;
  sale_id: string;
  kind: SaleAttachmentKind;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by_user_id: string | null;
  created_at: string;
}

export interface SaleAttachmentSignedUrl {
  attachment_id: string;
  sale_id: string;
  kind: SaleAttachmentKind;
  delivery: 'presigned' | 'proxy';
  url: string;
  expires_in: number;
  expires_at: string;
  mime_type: string;
  original_filename: string;
}

export interface SaleSummary {
  id: string;
  tenant_id: string;
  sale_code: string;
  is_external_product: boolean;
  product_id: string | null;
  folder_id: string | null;
  product_code_snapshot: string | null;
  product_title_snapshot: string | null;
  marketplace_id: string | null;
  marketplace_name_snapshot: string;
  seller_user_id: string | null;
  seller_name_snapshot: string;
  sale_price: string;
  currency: string;
  sold_at: string;
  shipping_label_url: string | null;
  notes: string | null;
  status: SaleStatus;
  is_exported_excel: boolean;
  created_by_user_id: string | null;
  deleted_at: string | null;
  shipment_id: string | null;
  shipment_status: ShipmentStatus | null;
  product_cover_photo_id: string | null;
  is_bundle?: boolean;
  items?: SaleItem[];
  attachments_count: number;
  attachments?: SaleAttachment[];
  created_at: string;
  updated_at: string;
}

export interface SaleSkuLookupResponse {
  found: boolean;
  sku: string;
  product_id: string | null;
  product_code: string | null;
  product_title: string | null;
  product_status: string | null;
  base_price: string | null;
  cover_photo_id: string | null;
  has_active_sale: boolean;
}

export interface SaleDetail extends SaleSummary {
  attachments: SaleAttachment[];
}

export interface SaleListResponse {
  items: SaleSummary[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  next_cursor?: string | null;
}

export interface CreateSaleRequest {
  sale_code?: string | null;
  sku?: string | null;
  is_external_product?: boolean | null;
  product_id?: string | null;
  folder_id?: string | null;
  product_code_snapshot?: string | null;
  product_title_snapshot?: string | null;
  items?: SaleItemInput[] | null;
  price_mode?: SalePriceMode | null;
  marketplace_id?: string | null;
  marketplace_name?: string | null;
  seller_user_id?: string | null;
  seller_name?: string | null;
  sale_price?: string | null;
  currency?: string;
  sold_at?: string | null;
  shipping_label_url?: string | null;
  notes?: string | null;
}

export interface UpdateSaleRequest {
  sale_code?: string;
  product_code_snapshot?: string | null;
  product_title_snapshot?: string | null;
  items?: SaleItemInput[] | null;
  price_mode?: SalePriceMode | null;
  marketplace_id?: string | null;
  marketplace_name?: string | null;
  sale_price?: string;
  currency?: string;
  seller_user_id?: string | null;
  sold_at?: string | null;
  shipping_label_url?: string | null;
  notes?: string | null;
  status?: SaleStatus;
  shipment_status?: ShipmentStatus | null;
  restore_product_available?: boolean;
  is_exported_excel?: boolean;
}

export type ShipmentStatus =
  | 'awaiting_label'
  | 'pending_pack'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'completed'
  | 'returning'
  | 'returned'
  | 'not_collected'
  | 'lost'
  | 'issue'
  | 'cancelled';

export interface ShipmentQueueItem {
  id: string;
  tenant_id: string;
  sale_id: string;
  status: ShipmentStatus;
  carrier_id: string | null;
  carrier_name: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  packer_notes: string | null;
  assigned_packer_user_id: string | null;
  assigned_packer_name: string | null;
  packed_by_user_id: string | null;
  packed_by_name: string | null;
  packed_at: string | null;
  shipped_by_user_id: string | null;
  shipped_by_name: string | null;
  shipped_at: string | null;
  label_printed_at: string | null;
  created_at: string;
  updated_at: string;

  sale_code: string;
  is_external_product: boolean;
  product_id: string | null;
  folder_id: string | null;
  product_code_snapshot: string | null;
  product_title_snapshot: string | null;
  marketplace_name_snapshot: string;
  seller_name_snapshot: string;
  sale_price: string;
  currency: string;
  sold_at: string;
  shipping_label_url: string | null;
  sale_notes: string | null;
  product_cover_photo_id: string | null;
  is_bundle?: boolean;
  items?: SaleItem[];
  attachments: SaleAttachment[];
}

export interface ShipmentListResponse {
  items: ShipmentQueueItem[];
  total: number;
  counts_by_status: Record<string, number>;
  limit: number;
  offset: number;
  has_more: boolean;
  next_cursor?: string | null;
}

export interface UpdateShipmentRequest {
  status?: ShipmentStatus;
  carrier_id?: string | null;
  tracking_number?: string | null;
  packer_notes?: string | null;
  assigned_packer_user_id?: string | null;
}
