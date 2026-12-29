import { BambuApiError, getSpools, updateSpool } from './api';
import { checkedRemaining, MissingSpoolError, StockChangedError, type ConsumptionResult } from './consumption';
import type { Session, Spool } from './types';
import { sessionOwner } from './widgets/model';

const queues = new Map<string, Promise<void>>();

export class UnverifiedWeightError extends Error {
  constructor() {
    super('写入结果未能确认。请先刷新并核对云端余量，避免重复扣减。');
  }
}

// Keep the read, compare, write and verification together across both editors.
export async function saveSpoolWeight(
  session: Session,
  original: Spool,
  draft: number | ConsumptionResult,
  readDemo: () => Promise<Spool[]>,
) {
  const key = JSON.stringify([sessionOwner(session), original.id]);
  const previous = queues.get(key);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  queues.set(key, pending);
  try {
    await previous;
    const list = session.demo ? await readDemo() : await getSpools(session);
    const current = list.find((item) => item.id === original.id);
    if (!current) throw new MissingSpoolError();
    if (typeof draft === 'number' && current.netWeight !== original.netWeight) {
      throw new StockChangedError(current, original.netWeight ?? 0, current.netWeight ?? 0);
    }
    const net = typeof draft === 'number' ? draft : checkedRemaining(current, draft);
    const saved = { ...current, netWeight: net };
    if (session.demo) {
      return { spool: saved, spools: list.map((item) => item.id === saved.id ? saved : item) };
    }
    try {
      await updateSpool(session, current, { netWeight: net });
    } catch (err) {
      if (!(err instanceof BambuApiError) || !err.status) throw new UnverifiedWeightError();
      if (err.status !== 409) throw err;
      const fresh = (await getSpools(session)).find((item) => item.id === original.id);
      if (!fresh || fresh.netWeight === current.netWeight) throw err;
      throw new StockChangedError(fresh, current.netWeight ?? 0, fresh.netWeight ?? 0);
    }
    const spools = await getSpools(session).catch(() => { throw new UnverifiedWeightError(); });
    const verified = spools.find((item) => item.id === original.id);
    if (!verified || verified.netWeight !== net) throw new UnverifiedWeightError();
    return { spool: verified, spools };
  } finally {
    release();
    if (queues.get(key) === pending) queues.delete(key);
  }
}
