const SENSITIVE_KEY_PATTERN = /password|token|secret|api[-_]?key|authorization/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Che giấu đệ quy các trường nhạy cảm (password, token, secret, apiKey, authorization) thành "***".
 * Hàm thuần, không làm biến đổi object đầu vào.
 */
function maskValue(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date || value instanceof RegExp) {
    return value;
  }

  const cached = seen.get(value);
  if (cached !== undefined) {
    return cached;
  }

  if (Array.isArray(value)) {
    const masked: unknown[] = [];
    seen.set(value, masked);
    value.forEach((item) => masked.push(maskValue(item, seen)));
    return masked;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const masked: Record<string, unknown> = {};
  seen.set(value, masked);
  for (const [key, nestedValue] of Object.entries(value)) {
    masked[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? '***'
      : maskValue(nestedValue, seen);
  }

  return masked;
}

export function maskSensitive<T>(obj: T): T {
  return maskValue(obj, new WeakMap<object, unknown>()) as T;
}
