import { ShipmentStatus } from '../models/commerce.model';

export interface ShipmentStatusMeta {
  value: ShipmentStatus;
  label: string;
  badgeClass: string;
}

export const SHIPMENT_STATUS_OPTIONS: ShipmentStatusMeta[] = [
  { value: 'awaiting_label', label: 'Sin etiqueta', badgeClass: 'pill-channel' },
  { value: 'pending_pack', label: 'Por empaquetar', badgeClass: 'pill-pending' },
  { value: 'packed', label: 'Empaquetado', badgeClass: 'pill-packed' },
  { value: 'shipped', label: 'Enviado', badgeClass: 'pill-shipped' },
  { value: 'delivered', label: 'Entregado', badgeClass: 'pill-delivered' },
  { value: 'completed', label: 'Completado', badgeClass: 'pill-completed' },
  { value: 'returning', label: 'En devolución', badgeClass: 'pill-warning' },
  { value: 'returned', label: 'Devuelto', badgeClass: 'pill-danger' },
  { value: 'not_collected', label: 'No retirado', badgeClass: 'pill-danger' },
  { value: 'lost', label: 'Extraviado', badgeClass: 'pill-danger' },
  { value: 'issue', label: 'Incidencia', badgeClass: 'pill-danger' },
  { value: 'cancelled', label: 'Cancelado', badgeClass: 'pill-danger' },
];

const STATUS_MAP = new Map<ShipmentStatus, ShipmentStatusMeta>(
  SHIPMENT_STATUS_OPTIONS.map((opt) => [opt.value, opt])
);

export const POST_SHIPPING_STATUSES: ReadonlySet<ShipmentStatus> = new Set<ShipmentStatus>([
  'shipped',
  'delivered',
  'completed',
  'returning',
  'returned',
  'not_collected',
  'lost',
]);

export function shipmentStatusLabel(status: ShipmentStatus): string {
  return STATUS_MAP.get(status)?.label ?? status;
}

export function shipmentBadgeClass(status: ShipmentStatus): string {
  return STATUS_MAP.get(status)?.badgeClass ?? 'pill-channel';
}

export function isPostShippingStatus(status: ShipmentStatus | null | undefined): boolean {
  return !!status && POST_SHIPPING_STATUSES.has(status);
}
