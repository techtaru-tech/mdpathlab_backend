import { hasBold, splitRichFields, stripBold } from './rich-text.js';

describe('bold marks', () => {
  it('strips marks, keeps the words', () => {
    expect(stripBold('Complete **Blood** Count')).toBe('Complete Blood Count');
    expect(stripBold('a ** stray')).toBe('a  stray');
    expect(hasBold('x **y** z')).toBe(true);
    expect(hasBold('no marks')).toBe(false);
  });

  it('splits plain and rich fields', () => {
    const dto: Record<string, unknown> = { name: 'Thyroid **Profile**', shortDescription: 'plain text', subtitle: undefined };
    splitRichFields(dto, [['name', 'nameRich'], ['shortDescription', 'shortDescriptionRich'], ['subtitle', 'subtitleRich']]);
    expect(dto).toEqual({ name: 'Thyroid Profile', nameRich: 'Thyroid **Profile**', shortDescription: 'plain text', shortDescriptionRich: null, subtitle: undefined });
  });

  it('a cleared field clears its rich copy', () => {
    const dto: Record<string, unknown> = { subtitle: null };
    splitRichFields(dto, [['subtitle', 'subtitleRich']]);
    expect(dto).toEqual({ subtitle: null, subtitleRich: null });
  });
});
