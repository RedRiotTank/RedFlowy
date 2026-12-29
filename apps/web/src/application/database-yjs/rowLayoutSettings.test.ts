import { expect } from '@jest/globals';

import { parseRowLayoutSettings } from '@/application/database-yjs/rowLayoutSettings';
import { parseViewOrders } from '@/application/database-yjs/viewOrders';

describe('rowLayoutSettings', () => {
  it('parses valid property and section modes and ignores invalid values', () => {
    const settings = parseRowLayoutSettings(
      JSON.stringify({
        properties: {
          status: 'collapsed',
          notes: 'hide_when_empty',
          bad: 'unknown',
        },
        relations: 'minimized',
        discussions: 'hidden',
      })
    );

    expect(settings).toEqual({
      properties: {
        status: 'collapsed',
        notes: 'hide_when_empty',
      },
      relations: 'minimized',
      discussions: 'hidden',
    });
  });

  it('returns an empty object for malformed settings', () => {
    expect(parseRowLayoutSettings('{')).toEqual({});
    expect(parseRowLayoutSettings('[]')).toEqual({});
    expect(parseRowLayoutSettings(null)).toEqual({});
  });
});

describe('viewOrders', () => {
  it('parses stored view orders and filters invalid ids', () => {
    expect(parseViewOrders('["a","b",1,null,""]')).toEqual(['a', 'b']);
    expect(parseViewOrders('not-json')).toEqual([]);
    expect(parseViewOrders(undefined)).toEqual([]);
  });
});
