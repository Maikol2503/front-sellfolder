export type GarmentStatus = 'available' | 'sold' | 'archived';

export interface Photo {
  id: string;
  garment_id: string;
  group_id: string | null;
  garment_code?: string | null;
  group_number?: number | null;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  width: number;
  height: number;
  position: number;
  deleted_at: string | null;
  created_at: string;
}

export interface TakenByUser {
  id: string;
  full_name: string;
  email: string;
}

export interface PhotoGroup {
  id: string;
  garment_id: string;
  group_number: number;
  label: string | null;
  title: string;
  description: string;
  price: string;
  is_taken: boolean;
  taken_by: TakenByUser | null;
  taken_at: string | null;
  taken_note: string | null;
  times_taken: number;
  is_published: boolean;
  published_at: string | null;
  photos_count: number;
  photos: Photo[];
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GarmentSummary {
  id: string;
  code: string | null;
  name: string | null;
  size: string | null;
  brand: string | null;
  base_price: string | null;
  status: GarmentStatus;
  total_groups_count: number;
  available_groups_count: number;
  loose_photos_count: number;
  cover_photo_id: string | null;
  taken_by_names?: string[];
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GarmentDetail extends GarmentSummary {
  description: string | null;
  notes: string | null;
  loose_photos: Photo[];
  groups: PhotoGroup[];
  groups_total: number;
  groups_limit: number;
  groups_offset: number;
  groups_has_more: boolean;
}

export interface CreateGarmentRequest {
  code?: string | null;
  name?: string | null;
  description?: string | null;
  size?: string | null;
  brand?: string | null;
  base_price?: string | number | null;
  notes?: string | null;
}

export interface UpdateGarmentRequest {
  code?: string | null;
  name?: string | null;
  description?: string | null;
  size?: string | null;
  brand?: string | null;
  base_price?: string | number | null;
  notes?: string | null;
  status?: GarmentStatus;
}

export interface CreatePhotoGroupRequest {
  label?: string | null;
  title?: string;
  description?: string;
  price?: string | number;
}

export interface UpdatePhotoGroupRequest {
  label?: string | null;
  title?: string;
  description?: string;
  price?: string | number;
}

export interface AIGenerateGroupResponse {
  title: string;
  description: string;
  brand: string | null;
  size: string | null;
}
