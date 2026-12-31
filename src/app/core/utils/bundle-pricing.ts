/**
 * Divide un importe total en `count` partes iguales con ajuste exacto de céntimos
 * (la suma siempre coincide al céntimo con el total).
 */
export function splitTotalEvenly(rawTotal: string | number, count: number): string[] {
  if (count <= 0) return [];
  const parsed = typeof rawTotal === 'number' ? rawTotal : Number.parseFloat(String(rawTotal || '0').replace(',', '.'));
  const safeTotal = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  const totalCents = Math.round(safeTotal * 100);
  const base = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const cents = base + (i < remainder ? 1 : 0);
    result.push((cents / 100).toFixed(2));
  }
  return result;
}

/**
 * Suma los precios individuales de un lote con precisión de céntimos.
 */
export function sumItemPrices(rawPrices: Array<string | number>): string {
  let totalCents = 0;
  for (const raw of rawPrices) {
    const parsed = typeof raw === 'number' ? raw : Number.parseFloat(String(raw || '0').replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      totalCents += Math.round(parsed * 100);
    }
  }
  return (totalCents / 100).toFixed(2);
}
