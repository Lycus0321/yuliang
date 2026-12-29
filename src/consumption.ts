import type { Spool } from './types';

export type ConsumptionResult = {
  current: number;
  consumed: number;
  reserved: number;
  remaining: number;
  error: string;
};

export function parseGrams(value: string, allowEmpty = false) {
  if (!value) return allowEmpty ? 0 : Number.NaN;
  if (!/^[0-9]+$/.test(value)) return Number.NaN;
  return Number(value);
}

export function validateWeight(gross: string, tare: number, extra: number) {
  const total = parseGrams(gross);
  const deducted = tare + extra;
  if (!gross) return { net: 0, error: '请输入整盘总重。' };
  if (!Number.isFinite(total)) return { net: 0, error: '请输入有效整数克重，例如 972。' };
  if (total > 20000) return { net: 0, error: '整盘总重不能超过 20000 g。' };
  if (total < deducted) return { net: 0, error: `整盘总重不能小于空盘皮重与其他重量之和（${deducted} g）。` };
  if (total - deducted > 10000) return { net: 0, error: '净重不能超过 10000 g。' };
  return { net: total - deducted, error: '' };
}

export function validateReserve(text: string) {
  const grams = parseGrams(text, true);
  const error = !Number.isFinite(grams) || grams < 0 || grams > 10000
    ? '本盘预留必须是 0 到 10000 g 的整数。' : '';
  return { grams, error };
}

export function validateConsumption(
  currentWeight: number,
  consumedText: string,
  reservedText: string,
): ConsumptionResult {
  const current = Math.max(0, Math.round(Number.isFinite(currentWeight) ? currentWeight : 0));
  const consumed = parseGrams(consumedText);
  const { grams: reserved, error: reserveError } = validateReserve(reservedText);
  if (!Number.isFinite(consumed) || consumed <= 0) {
    return { current, consumed: 0, reserved: 0, remaining: current, error: '本次打印消耗必须是正整数克重。' };
  }
  if (consumed > 10000) {
    return { current, consumed, reserved: 0, remaining: current, error: '本次消耗不能超过 10000 g。' };
  }
  if (reserveError) return { current, consumed, reserved: 0, remaining: current, error: reserveError };
  if (consumed + reserved > current) {
    return {
      current,
      consumed,
      reserved,
      remaining: current,
      error: `本次消耗和预留合计 ${consumed + reserved} g，超过当前余量 ${current} g。`,
    };
  }
  return {
    current,
    consumed,
    reserved,
    remaining: Math.max(0, current - consumed - reserved),
    error: '',
  };
}

export class MissingSpoolError extends Error {
  constructor() {
    super('该料盘已移除，未写入库存。请刷新耗材库。');
  }
}

export class StockChangedError extends Error {
  constructor(readonly spool: Spool, previous: number, current: number) {
    super(`余量已从 ${previous} g 变为 ${current} g，本次未写入。请核对是否已记录，再决定是否保存。`);
  }
}

// A retry after a lost response must not silently apply the same print twice.
export function checkedRemaining(spool: Spool, draft: ConsumptionResult) {
  if (draft.error) throw new Error(draft.error);
  if (typeof spool.netWeight !== 'number' || !Number.isFinite(spool.netWeight)) {
    throw new Error('无法确认当前余量，请先称重。');
  }
  const latest = validateConsumption(spool.netWeight, String(draft.consumed), String(draft.reserved));
  if (latest.current !== draft.current) throw new StockChangedError(spool, draft.current, latest.current);
  if (latest.error) throw new Error(latest.error);
  return latest.remaining;
}
