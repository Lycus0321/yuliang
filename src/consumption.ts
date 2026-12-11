export type ConsumptionResult = {
  current: number;
  consumed: number;
  reserved: number;
  remaining: number;
  error: string;
};

function parseGrams(value: string, allowEmpty = false) {
  if (!value.trim()) return allowEmpty ? 0 : Number.NaN;
  if (!/^[0-9]+$/.test(value)) return Number.NaN;
  return Number(value);
}

export function validateConsumption(
  currentWeight: number,
  consumedText: string,
  reservedText: string,
): ConsumptionResult {
  const current = Math.max(0, Math.round(Number.isFinite(currentWeight) ? currentWeight : 0));
  const consumed = parseGrams(consumedText);
  const reserved = parseGrams(reservedText, true);
  if (!Number.isFinite(consumed) || consumed <= 0) {
    return { current, consumed: 0, reserved: 0, remaining: current, error: '请输入本次打印消耗克重。' };
  }
  if (consumed > 10000) {
    return { current, consumed, reserved: 0, remaining: current, error: '本次消耗不能超过 10000 g。' };
  }
  if (!Number.isFinite(reserved) || reserved < 0) {
    return { current, consumed, reserved: 0, remaining: current, error: '本盘预留必须是 0 或正整数克重。' };
  }
  if (reserved > 10000) {
    return { current, consumed, reserved, remaining: current, error: '本盘预留不能超过 10000 g。' };
  }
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
