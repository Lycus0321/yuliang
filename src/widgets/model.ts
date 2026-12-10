import type { Session, Spool } from '../types';

export const WIDGET_NAME = 'FilamentWidget';
export const WIDGET_NAMES = [WIDGET_NAME, 'FilamentWidgetCompact', 'FilamentWidgetStrip'] as const;
export function isFilamentWidget(name: string) {
  return WIDGET_NAMES.some((widgetName) => widgetName === name);
}
export type WidgetState = 'ready' | 'offline' | 'expired';
export type WidgetSnapshot = {
  owner: string;
  spools: Spool[];
  updatedAt: number | null;
  state: WidgetState;
};
export type AmsGroup = { key: string; label: string; slots: (Spool | null)[] };

export function sessionOwner(session: Session) {
  return JSON.stringify([session.region, session.email || '', Boolean(session.demo)]);
}

export function sameSession(a: Session | null, b: Session | null) {
  return a && b ? a.token === b.token && sessionOwner(a) === sessionOwner(b) : a === b;
}

export function spoolName(spool: Spool) {
  return spool.displayName || spool.filamentName || spool.filamentType || '未命名耗材';
}

export function spoolColor(spool: Spool): `#${string}` {
  const hex = (spool.color || '').replace(/^#/, '').slice(0, 6);
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex}` : '#68726C';
}

export function amsLabel(spool: Spool) {
  return (spool.amsId ?? 0) >= 128 ? 'AMS HT' : `AMS ${(spool.amsId ?? 0) + 1}`;
}

export function spoolLocation(spool: Spool) {
  return [spool.deviceName || '打印机', amsLabel(spool), `${(spool.slotId ?? 0) + 1} 号位`].join(' · ');
}

// Keep physical slot numbers: filtering loaded spools must never shift empty bays.
export function groupAmsSpools(spools: Spool[]): AmsGroup[] {
  const groups = new Map<string, AmsGroup>();
  for (const spool of spools) {
    if (!spool.inPrinter || spool.amsType === 0 ||
        !Number.isInteger(spool.slotId) || spool.slotId! < 0 || spool.slotId! > 3) continue;
    const key = JSON.stringify([spool.devId || spool.deviceName || '', spool.amsSn || spool.amsId || 0]);
    let group = groups.get(key);
    if (!group) {
      group = { key, label: `${spool.deviceName || '打印机'} · ${amsLabel(spool)}`, slots: Array(4).fill(null) };
      groups.set(key, group);
    }
    group.slots[spool.slotId!] = spool;
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function validateWeight(gross: string, tare: number, extra: number): { net: number; error: string } {
  if (!gross.trim()) return { net: 0, error: '请输入整盘总重' };
  if (!/^[0-9]+$/.test(gross)) return { net: 0, error: '请输入整数克重' };
  const total = Number(gross);
  if (total > 20000) return { net: 0, error: '整盘总重不能超过 20000 g' };
  if (total < tare + extra) return { net: 0, error: '整盘总重不能小于皮重与附加重量之和' };
  const net = total - tare - extra;
  if (net > 10000) return { net: 0, error: '剩余净重不能超过 10000 g' };
  return { net, error: '' };
}
