export type NotificationEventType = 'PRODUCT_SOLD' | 'PRODUCT_DELETED';

export interface NotificationItem {
  id: string;
  product_id: string | null;
  event_type: NotificationEventType | string;
  title: string;
  message: string;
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
