export type ProductStatus = 'available' | 'sold' | 'archived';

export interface Photo {
  id: string;
  product_id: string;
  folder_id: string | null;
  product_code?: string | null;
  folder_number?: number | null;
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

export interface Folder {
  id: string;
  product_id: string;
  folder_number: number;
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

export interface ProductSummary {
  id: string;
  code: string | null;
  name: string | null;
  size: string | null;
  brand: string | null;
  base_price: string | null;
  status: ProductStatus;
  total_folders_count: number;
  available_folders_count: number;
  loose_photos_count: number;
  cover_photo_id: string | null;
  taken_by_names?: string[];
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductDetail extends ProductSummary {
  description: string | null;
  notes: string | null;
  loose_photos: Photo[];
  folders: Folder[];
  folders_total: number;
  folders_limit: number;
  folders_offset: number;
  folders_has_more: boolean;
}

export interface CreateProductRequest {
  code?: string | null;
  name?: string | null;
  description?: string | null;
  size?: string | null;
  brand?: string | null;
  base_price?: string | null;
  notes?: string | null;
}

export interface UpdateProductRequest {
  code?: string | null;
  name?: string | null;
  description?: string | null;
  size?: string | null;
  brand?: string | null;
  base_price?: string | null;
  notes?: string | null;
  status?: ProductStatus;
}

export interface CreateFolderRequest {
  label?: string | null;
  title?: string;
  description?: string;
  price?: string;
}

export interface UpdateFolderRequest {
  label?: string | null;
  title?: string;
  description?: string;
  price?: string;
}

export interface AIGenerateFolderResponse {
  title: string;
  description: string;
  brand: string | null;
  size: string | null;
}

export interface AiPromptTemplate {
  id: string;
  tenant_id: string;
  name: string;
  channel_type: string;
  prompt_text: string;
  is_default: boolean;
  is_active: boolean;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiPromptTemplateListResponse {
  items: AiPromptTemplate[];
  total: number;
}
