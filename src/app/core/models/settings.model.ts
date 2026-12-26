import { AuthResponse } from './auth.model';

export type ImageOutputFormat = 'jpeg' | 'webp' | 'original';

export interface DeleteWorkspaceResponse {
  deleted_tenant_id: string;
  switched_auth: AuthResponse | null;
}

export interface TenantSettings {
  tenant_id: string;
  store_name: string;
  image_optimization_enabled: boolean;
  image_max_dimension_px: number;
  image_quality: number;
  image_output_format: ImageOutputFormat;
  ai_prompt: string;
  default_ai_prompt: string;
  is_default_ai_prompt: boolean;
  extra_settings: Record<string, unknown>;
  updated_at: string;
}

export interface UpdateTenantSettingsRequest {
  store_name?: string;
  image_optimization_enabled?: boolean;
  image_max_dimension_px?: number;
  image_quality?: number;
  image_output_format?: ImageOutputFormat;
  ai_custom_prompt?: string | null;
  reset_ai_prompt_to_default?: boolean;
  extra_settings?: Record<string, unknown>;
}

export interface ImageOptimizationTestResult {
  original_filename: string;
  original_size_bytes: number;
  optimized_size_bytes: number;
  saved_bytes: number;
  savings_percent: number;
  original_width: number;
  original_height: number;
  optimized_width: number;
  optimized_height: number;
  output_mime_type: string;
  output_extension: string;
  preview_data_url: string;
}
