import { BadRequestException } from '@nestjs/common';
import { indiaToday, liveHealthBannersWhere, parseDay, resolveHealthBannerLink } from './health-banners.js';

describe('health banners', () => {
  it('uses the India date, not UTC', () => {
    // 20:00 UTC on 15 Dec is already 16 Dec in India.
    expect(indiaToday(new Date('2026-12-15T20:00:00Z')).toISOString()).toBe('2026-12-16T00:00:00.000Z');
    expect(indiaToday(new Date('2026-12-15T10:00:00Z')).toISOString()).toBe('2026-12-15T00:00:00.000Z');
  });

  it('live filter: active, within the dates, every-city banners plus this city', () => {
    const w = liveHealthBannersWhere('city1', new Date('2026-12-16T06:00:00Z'));
    expect(w.isActive).toBe(true);
    expect(w.startDate).toEqual({ lte: new Date('2026-12-16T00:00:00.000Z') });
    expect(w.endDate).toEqual({ gte: new Date('2026-12-16T00:00:00.000Z') });
    expect(w.OR).toEqual([{ cityIds: { isEmpty: true } }, { cityIds: { has: 'city1' } }]);
    expect(liveHealthBannersWhere(undefined).OR).toEqual([{ cityIds: { isEmpty: true } }]);
  });

  it('parses only real YYYY-MM-DD dates', () => {
    expect(parseDay('2026-12-31', 'x').toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(() => parseDay('2026-02-30', 'x')).toThrow(BadRequestException);
    expect(() => parseDay('31/12/2026', 'x')).toThrow(BadRequestException);
  });

  describe('link check', () => {
    const none = { findUnique: jest.fn().mockResolvedValue(null) };
    const found = { findUnique: jest.fn().mockResolvedValue({ id: 'x' }) };
    const prisma = (over: Record<string, unknown> = {}) =>
      ({ package: none, profile: none, parameter: none, radiologyTest: none, category: none, ...over }) as any;

    it('PACKAGES / NONE store no value', async () => {
      await expect(resolveHealthBannerLink(prisma(), 'PACKAGES', 'anything')).resolves.toBeNull();
      await expect(resolveHealthBannerLink(prisma(), 'NONE', undefined)).resolves.toBeNull();
    });
    it('PACKAGE / TEST / CATEGORY must exist', async () => {
      await expect(resolveHealthBannerLink(prisma(), 'PACKAGE', 'nope')).rejects.toThrow('No package');
      await expect(resolveHealthBannerLink(prisma({ package: found }), 'PACKAGE', ' fever-panel ')).resolves.toBe('fever-panel');
      await expect(resolveHealthBannerLink(prisma({ radiologyTest: found }), 'TEST', 'x-ray')).resolves.toBe('x-ray');
      await expect(resolveHealthBannerLink(prisma(), 'TEST', 'nope')).rejects.toThrow('No test');
      await expect(resolveHealthBannerLink(prisma(), 'CATEGORY', 'nope')).rejects.toThrow('category');
      await expect(resolveHealthBannerLink(prisma(), 'PACKAGE', '')).rejects.toThrow('required');
    });
    it('URL must be https', async () => {
      await expect(resolveHealthBannerLink(prisma(), 'URL', 'https://example.com/a')).resolves.toBe('https://example.com/a');
      await expect(resolveHealthBannerLink(prisma(), 'URL', 'http://example.com')).rejects.toThrow('https');
      await expect(resolveHealthBannerLink(prisma(), 'URL', 'not a url')).rejects.toThrow('valid URL');
    });
  });
});
