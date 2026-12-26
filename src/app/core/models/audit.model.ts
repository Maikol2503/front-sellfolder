export interface AuditActor {
  id: string;
  full_name: string;
  email: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  actor: AuditActor | null;
  created_at: string;
}
