export type NotificationEventType = 'GARMENT_SOLD' | 'GARMENT_DELETED';

export interface NotificationItem {
  id: string;
  garment_id: string | null;
  event_type: NotificationEventType | string;
  title: string;
  message: string;
  garment_code: string | null;
  garment_name: string | null;
  group_number: number | null;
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
