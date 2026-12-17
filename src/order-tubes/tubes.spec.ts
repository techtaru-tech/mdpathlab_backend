import { BadRequestException } from '@nestjs/common';
import { mergeTubes, parseTubesInput, readTubes } from './tubes.js';

describe('tubes', () => {
  it('merges the same tube type, keeping the larger count, in a fixed order', () => {
    expect(
      mergeTubes([
        { tubeType: 'SST', quantity: 1 },
        { tubeType: 'EDTA', quantity: 1 },
        { tubeType: 'SST', quantity: 2 },
      ]),
    ).toEqual([
      { tubeType: 'EDTA', quantity: 1 },
      { tubeType: 'SST', quantity: 2 },
    ]);
  });

  it('reads stored JSON forgivingly (case, bad counts, unknown types)', () => {
    expect(readTubes([{ tubeType: 'edta' }, { tubeType: 'urine CONTAINER', quantity: 0 }, { tubeType: 'Gold' }, 'x'])).toEqual([
      { tubeType: 'EDTA', quantity: 1 },
      { tubeType: 'Urine container', quantity: 1 },
    ]);
    expect(readTubes(null)).toEqual([]);
  });

  it('refuses unknown types and bad counts from admin', () => {
    expect(() => parseTubesInput([{ tubeType: 'Gold' }])).toThrow(BadRequestException);
    expect(() => parseTubesInput([{ tubeType: 'EDTA', quantity: 11 }])).toThrow(BadRequestException);
    expect(() => parseTubesInput('EDTA')).toThrow(BadRequestException);
    expect(parseTubesInput([{ tubeType: 'Fluoride', quantity: '2' }])).toEqual([{ tubeType: 'Fluoride', quantity: 2 }]);
  });
});
