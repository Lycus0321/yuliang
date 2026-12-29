import type { Spool } from './types';
import { isAmsSpool } from './widgets/model';

export const materialOrder = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PC', 'PA', '其他'];

export function materialGroup(spool: Spool) {
  const value = `${spool.filamentType || ''} ${spool.filamentName || ''}`.toUpperCase();
  if (value.includes('PLA')) return 'PLA';
  if (value.includes('PETG')) return 'PETG';
  if (value.includes('ABS')) return 'ABS';
  if (value.includes('ASA')) return 'ASA';
  if (value.includes('TPU')) return 'TPU';
  if (value.includes('PC')) return 'PC';
  if (value.includes('PA')) return 'PA';
  return '其他';
}

export function groupByMaterial(spools: Spool[]): [string, Spool[]][] {
  const groups = new Map<string, Spool[]>();
  for (const spool of spools) {
    const key = materialGroup(spool);
    const group = groups.get(key);
    if (group) group.push(spool);
    else groups.set(key, [spool]);
  }
  return [...groups].sort(([a], [b]) => materialOrder.indexOf(a) - materialOrder.indexOf(b));
}

export function printSpoolGroups(spools: Spool[], printer: string) {
  const loaded: Spool[] = [];
  const other: Spool[] = [];
  for (const spool of spools) {
    const weight = spool.netWeight ?? 0;
    if (!Number.isInteger(weight) || weight <= 0 || weight > 10000) continue;
    (isAmsSpool(spool) ? loaded : other).push(spool);
  }
  const device = (spool: Spool) => spool.deviceName || spool.devId || '';
  loaded.sort((a, b) =>
    Number(device(b) === printer) - Number(device(a) === printer) ||
    device(a).localeCompare(device(b)) ||
    (a.amsId ?? 0) - (b.amsId ?? 0) ||
    (a.slotId ?? 0) - (b.slotId ?? 0) ||
    a.id - b.id);
  const groups = groupByMaterial(other);
  if (loaded.length) groups.unshift(['已装入 AMS', loaded]);
  return groups;
}
