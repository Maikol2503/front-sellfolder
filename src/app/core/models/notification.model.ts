export type NotificationEntityType = 'product' | 'sale' | 'shipment';

export type NotificationEventType =
  | 'PRODUCT_SOLD'
  | 'PRODUCT_DELETED'
  | 'SALE_REGISTERED'
  | 'SHIPMENT_PACKED'
  | 'SHIPMENT_SHIPPED';

export interface NotificationItem {
  id: string;
  entity_type?: NotificationEntityType | string;
  product_id: string | null;
  sale_id?: string | null;
  shipment_id?: string | null;
  event_type: NotificationEventType | string;
  title: string;
  message: string;
  reference_code?: string | null;
  reference_title?: string | null;
  reference_subtitle?: string | null;
  product_code: string | null;
  product_name: string | null;
  folder_number: number | null;
  actor_name: string | null;
  cover_photo_id: string | null;
  thumbnail_data_url: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  total: number;
  unread_count: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface UnreadCountResponse {
  unread_count: number;
}
