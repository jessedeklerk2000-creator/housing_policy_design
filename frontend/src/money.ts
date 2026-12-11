// Statements in the 100 basis or in euros (Jesse, 11 Dec 2026: 'one button to scale the balance to 100 and one to keep
// the absolute numbers'). The model runs with total assets = 100 at the start for each bank: a large Dutch bank,
// Interim Report 2026 (H1), total assets EUR 668.6 bn = 100, so one unit = EUR 6.686 bn. Only the display changes.
import { useSyncExternalStore } from 'react';

export const EUR_BN_PER_UNIT = 6.686;
let euro = false;
const subs = new Set<() => void>();
export function setEuro(v: boolean) { euro = v; subs.forEach(f => f()); }
export function useEuro() { return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => euro); }
/** Factor and label for a ledger unit: money ('model units…') x 6.686 in euro mode, ratios unchanged. */
export function money(unit: string, on: boolean): { k: number; unit: string } {
  return on && unit.startsWith('model units') ? { k: EUR_BN_PER_UNIT, unit: unit.replace('model units', '€ bn') } : { k: 1, unit };
}
