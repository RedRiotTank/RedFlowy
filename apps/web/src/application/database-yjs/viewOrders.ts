export const VIEW_ORDERS_KEY = 'view_orders';

export function parseViewOrders(raw: unknown): string[] {
  if (raw === undefined || raw === null || raw === '') return [];

  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;

    if (!Array.isArray(parsed)) return [];

    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}
