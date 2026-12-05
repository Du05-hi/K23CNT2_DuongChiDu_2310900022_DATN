import { describe, it, expect } from 'vitest';
import { maskSensitive } from '../src/utils/maskSensitive';
import { buildAuditLogWhere } from '../src/services/activityLogService';

describe('maskSensitive', () => {
  it('che giấu các key nhạy cảm không phân biệt hoa thường ở nhiều cấp lồng nhau', () => {
    const input = {
      username: 'admin@taskflow.vn',
      Password: 'plain-password',
      nested: {
        accessToken: 'jwt-123',
        REFRESH_TOKEN: 'refresh-456',
        clientSecret: 'sec-789',
        apiKey: 'AIza-secret',
        api_key: 'sk-test',
        Authorization: 'Bearer abc',
        safeField: 'ok',
      },
    };

    const masked = maskSensitive(input);

    expect(masked.username).toBe('admin@taskflow.vn');
    expect(masked.Password).toBe('***');
    expect(masked.nested.accessToken).toBe('***');
    expect(masked.nested.REFRESH_TOKEN).toBe('***');
    expect(masked.nested.clientSecret).toBe('***');
    expect(masked.nested.apiKey).toBe('***');
    expect(masked.nested.api_key).toBe('***');
    expect(masked.nested.Authorization).toBe('***');
    expect(masked.nested.safeField).toBe('ok');
    // Không làm biến đổi object gốc
    expect(input.Password).toBe('plain-password');
    expect(input.nested.apiKey).toBe('AIza-secret');
  });

  it('xử lý đúng mảng, null, undefined, Date và giá trị nguyên thủy', () => {
    const now = new Date('2026-12-05T00:00:00.000Z');
    const input = {
      items: [
        { token: 't1', note: 'keep' },
        null,
        { deep: [{ secretValue: 's1', count: 5 }] },
      ],
      empty: null,
      createdAt: now,
    };

    const masked = maskSensitive(input);
    expect(masked.items[0]).toEqual({ token: '***', note: 'keep' });
    expect(masked.items[1]).toBeNull();
    expect(masked.items[2]).toEqual({ deep: [{ secretValue: '***', count: 5 }] });
    expect(masked.empty).toBeNull();
    expect(masked.createdAt).toBe(now);
    expect(maskSensitive(null)).toBeNull();
    expect(maskSensitive(undefined)).toBeUndefined();
    expect(maskSensitive('hello')).toBe('hello');
    expect(maskSensitive(42)).toBe(42);
  });

  it('an toàn với tham chiếu vòng (circular reference)', () => {
    const obj: any = { name: 'node', password: '123' };
    obj.self = obj;
    const masked = maskSensitive(obj);
    expect(masked.password).toBe('***');
    expect(masked.name).toBe('node');
    expect(masked.self).toBe(masked);
    expect(masked.self.password).toBe('***');
  });

  it('che đúng object được dùng lại ở nhiều nhánh', () => {
    const shared = { apiKey: 'secret-value', label: 'shared' };
    const masked = maskSensitive({ first: shared, second: shared });

    expect(masked.first).toEqual({ apiKey: '***', label: 'shared' });
    expect(masked.second).toBe(masked.first);
  });
});

describe('buildAuditLogWhere', () => {
  it('dựng điều kiện lọc từ q, userId, action, entityType và bỏ qua ALL', () => {
    const where = buildAuditLogWhere({
      q: '  vai trò  ',
      userId: 'u-1',
      action: 'ALL',
      entityType: 'USER',
    });

    expect(where).toEqual({
      OR: [
        { description: { contains: 'vai trò' } },
        { action: { contains: 'vai trò' } },
        { entityType: { contains: 'vai trò' } },
        { entityId: { contains: 'vai trò' } },
        {
          user: {
            is: {
              OR: [{ name: { contains: 'vai trò' } }, { email: { contains: 'vai trò' } }],
            },
          },
        },
      ],
      userId: 'u-1',
      entityType: 'USER',
    });
  });

  it('dựng khoảng ngày from/to chuẩn đầu ngày và cuối ngày cho định dạng YYYY-MM-DD', () => {
    const where = buildAuditLogWhere({
      from: '2026-12-01',
      to: '2026-12-05',
    });

    expect(where.createdAt.gte.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(where.createdAt.lte.toISOString()).toBe('2026-12-05T23:59:59.999Z');
  });
});
