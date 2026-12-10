import { categoryImageUrl } from './category-image';

describe('categoryImageUrl', () => {
  const base = 'http://localhost:3001';
  const env = process.env.PUBLIC_API_URL;
  beforeEach(() => {
    process.env.PUBLIC_API_URL = 'https://mdpathlabs.com/api';
  });
  afterAll(() => {
    if (env === undefined) delete process.env.PUBLIC_API_URL;
    else process.env.PUBLIC_API_URL = env;
  });

  it('gives the bundled PNG on the website for a known category, whatever was seeded', () => {
    expect(categoryImageUrl({ slug: 'heart', imageUrl: '/uploads/categories/heart.svg' }, base)).toBe('https://mdpathlabs.com/icons/categories/heart.png?v=2');
    expect(categoryImageUrl({ slug: 'full-body-checkup', imageUrl: null }, base)).toBe('https://mdpathlabs.com/icons/categories/full-body-checkup.png?v=2');
  });

  it('keeps a full URL as it is', () => {
    expect(categoryImageUrl({ slug: 'heart', imageUrl: 'https://cdn.example.com/h.png' }, base)).toBe('https://cdn.example.com/h.png');
  });

  it("falls back to the placeholder for a new category with no image on this server", () => {
    expect(categoryImageUrl({ slug: 'new-thing', imageUrl: '/uploads/categories/missing.svg' }, base)).toBe('https://mdpathlabs.com/api/uploads/placeholder.png');
  });

  it('uses the request host when PUBLIC_API_URL is not set', () => {
    delete process.env.PUBLIC_API_URL;
    expect(categoryImageUrl({ slug: 'liver', imageUrl: null }, base)).toBe('http://localhost:3001/icons/categories/liver.png?v=2');
  });
});
