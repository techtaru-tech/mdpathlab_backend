import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { absoluteImageUrl } from '../common/image-url.js';
import { categoryImageUrl } from '../common/category-image.js';
import { CatalogueService } from './catalogue.service.js';

@Controller('catalogue')
export class CatalogueController {
  constructor(private readonly catalogue: CatalogueService) {}

  // Unified list of tests + packages + radiology with full card details. All params optional:
  // type=test|package|radiology|all, category=<slug or id>, search, sort=price_asc|price_desc|name|
  // discount, page, pageSize (max 100), cityId.
  @Get('items')
  async listItems(
    @Req() req: Request,
    @Query('type') type?: string,
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('sort') sort?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('cityId') cityId?: string,
  ) {
    const requestBase = `${req.protocol}://${req.get('host')}`;
    const result = await this.catalogue.listItems({
      type,
      category,
      search,
      sort,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
      cityId,
    });
    return { ...result, items: result.items.map((i) => ({ ...i, imageUrl: absoluteImageUrl(i.imageUrl, requestBase) })) };
  }

  // Full detail for ONE test, package or radiology item by slug (take it from /catalogue/items).
  // Optional: type=test|package|radiology to disambiguate, cityId for city pricing.
  @Get('items/:slug')
  async getItem(
    @Req() req: Request,
    @Param('slug') slug: string,
    @Query('type') type?: string,
    @Query('cityId') cityId?: string,
  ) {
    const requestBase = `${req.protocol}://${req.get('host')}`;
    const item = await this.catalogue.getItemDetail(slug, { type, cityId });
    return { ...item, imageUrl: absoluteImageUrl(item.imageUrl, requestBase) };
  }

  // All tests + packages + radiology under one category (slug or id), e.g.
  // /catalogue/categories/allergy-intolerance/items. Optional: cityId.
  @Get('categories/:category/items')
  async listCategoryItems(@Req() req: Request, @Param('category') category: string, @Query('cityId') cityId?: string) {
    const requestBase = `${req.protocol}://${req.get('host')}`;
    const result = await this.catalogue.listCategoryItems(category, cityId);
    return {
      ...result,
      category: { ...result.category, imageUrl: categoryImageUrl(result.category, requestBase) },
      items: result.items.map((i) => ({ ...i, imageUrl: absoluteImageUrl(i.imageUrl, requestBase) })),
    };
  }

  @Get('categories')
  async listCategories(@Req() req: Request, @Query('cityId') cityId?: string) {
    const requestBase = `${req.protocol}://${req.get('host')}`;
    // Absolute icon URL (a PNG that exists on this server) for the apps; the website draws its own icons by slug.
    return (await this.catalogue.listCategories(cityId)).map((c) => ({ ...c, imageUrl: categoryImageUrl(c, requestBase) }));
  }

  @Get('tests')
  listTests(@Query('cityId') cityId?: string) {
    return this.catalogue.listTests(cityId);
  }

  @Get('tests/:slug')
  getTest(@Param('slug') slug: string, @Query('cityId') cityId?: string) {
    return this.catalogue.getTest(slug, cityId);
  }

  @Get('packages')
  listPackages(@Query('cityId') cityId?: string) {
    return this.catalogue.listPackages(cityId);
  }

  @Get('packages/:slug')
  getPackage(@Param('slug') slug: string, @Query('cityId') cityId?: string) {
    return this.catalogue.getPackage(slug, cityId);
  }

  @Get('radiology')
  listRadiology(@Query('cityId') cityId?: string) {
    return this.catalogue.listRadiology(cityId);
  }

  @Get('radiology/:slug')
  getRadiology(@Param('slug') slug: string, @Query('cityId') cityId?: string) {
    return this.catalogue.getRadiology(slug, cityId);
  }

  @Get('search')
  search(@Query('q') q: string = '', @Query('cityId') cityId?: string) {
    return this.catalogue.search(q, cityId);
  }
}
