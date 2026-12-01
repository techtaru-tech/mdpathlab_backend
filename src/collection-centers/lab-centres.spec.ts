import { pincodeIn, rankCentres } from './lab-centres.js';

const row = (id: string, o: Partial<{ servesPincode: boolean; distanceKm: number | null; centrePincode: string | null }>) => ({
  id,
  servesPincode: false,
  distanceKm: null,
  centrePincode: null,
  ...o,
});

describe('lab collection centres', () => {
  it('reads the pincode out of an address', () => {
    expect(pincodeIn('104A/264, Rambag, Kanpur, Uttar Pradesh 208012')).toBe('208012');
    expect(pincodeIn('Delhi')).toBeNull();
    expect(pincodeIn(null)).toBeNull();
  });

  it('puts a lab serving the pincode first, then the same area, then nearer on the map, then closer pincodes', () => {
    const ranked = rankCentres(
      [
        row('far-pin', { centrePincode: '302020' }),
        row('same-district', { centrePincode: '208026' }),
        row('serves', { servesPincode: true, centrePincode: '208099' }),
        row('mapped-5km', { distanceKm: 5, centrePincode: '110019' }),
        row('mapped-2km', { distanceKm: 2, centrePincode: '110044' }),
      ],
      '208012',
    );
    // A lab in the same district without a map pin still beats far-away labs that have one.
    expect(ranked.map((r) => r.id)).toEqual(['serves', 'same-district', 'mapped-2km', 'mapped-5km', 'far-pin']);
  });

  it('without a pincode keeps map distance order', () => {
    const ranked = rankCentres([row('b', { distanceKm: 9 }), row('a', { distanceKm: 1 }), row('c', {})], null);
    expect(ranked.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});
