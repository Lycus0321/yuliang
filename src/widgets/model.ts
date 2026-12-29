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

export function isAmsSpool(spool: Spool) {
  const slot = spool.slotId;
  return !!spool.inPrinter && spool.amsType !== 0 && typeof slot === 'number' &&
    Number.isInteger(slot) && slot >= 0 && slot < 4;
}

// Keep physical slot numbers: filtering loaded spools must never shift empty bays.
export function groupAmsSpools(spools: Spool[]): AmsGroup[] {
  const groups = new Map<string, AmsGroup>();
  for (const spool of spools) {
    if (!isAmsSpool(spool)) continue;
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

export { validateWeight } from '../consumption';
