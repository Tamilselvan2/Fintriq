import { CategoryService } from '../../../src/modules/category/category.service';
import { prismaMock } from '../../__mocks__/prisma';
import { AppError } from '../../../src/utils/errors';

describe('CategoryService', () => {
  let categoryService: CategoryService;

  beforeEach(() => {
    categoryService = new CategoryService();
  });

  afterEach(() => {
    prismaMock.category.findUnique.mockReset();
    prismaMock.category.create.mockReset();
    prismaMock.category.update.mockReset();
  });

  describe('createCategory', () => {
    it('should throw if category already exists and is active', async () => {
      prismaMock.category.findUnique.mockResolvedValue({
        id: 'cat1',
        orgId: 'org1',
        name: 'Food',
        isActive: true,
      } as any);

      let caughtError: unknown;
      try {
        await categoryService.createCategory('org1', '  food  ');
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(AppError);
      expect(caughtError).toMatchObject({
        statusCode: 400,
        message: 'Category already exists',
      });

      expect(prismaMock.category.findUnique).toHaveBeenCalledTimes(1);
      expect(prismaMock.category.findUnique).toHaveBeenCalledWith({
        where: { orgId_name: { orgId: 'org1', name: 'Food' } },
      });
      expect(prismaMock.category.create).not.toHaveBeenCalled();
    });

    it('should reactivate a soft-deleted category', async () => {
      prismaMock.category.findUnique.mockResolvedValue({
        id: 'cat1',
        orgId: 'org1',
        name: 'Food',
        isActive: false,
      } as any);
      prismaMock.category.update.mockResolvedValue({
        id: 'cat1',
        orgId: 'org1',
        name: 'Food',
        isActive: true,
      } as any);

      const result = await categoryService.createCategory('org1', 'food');

      expect(result.isActive).toBe(true);
      expect(prismaMock.category.update).toHaveBeenCalledWith({
        where: { id: 'cat1', orgId: 'org1' },
        data: { isActive: true },
      });
      expect(prismaMock.category.create).not.toHaveBeenCalled();
    });

    it('should create a new category with normalized name', async () => {
      prismaMock.category.findUnique.mockResolvedValue(null);
      prismaMock.category.create.mockResolvedValue({
        id: 'cat2',
        orgId: 'org1',
        name: 'Office Supplies',
        isActive: true,
      } as any);

      const result = await categoryService.createCategory('org1', '  office   SUPPLIES ');

      expect(result.name).toBe('Office Supplies');
      expect(prismaMock.category.findUnique).toHaveBeenCalledWith({
        where: { orgId_name: { orgId: 'org1', name: 'Office Supplies' } },
      });
      expect(prismaMock.category.create).toHaveBeenCalledWith({
        data: { orgId: 'org1', name: 'Office Supplies', isActive: true },
      });
    });

    it('should throw AppError when category name is empty after trimming', async () => {
      await expect(categoryService.createCategory('org1', '   ')).rejects.toMatchObject({
        statusCode: 400,
        message: 'Category name is required',
      });
      expect(prismaMock.category.findUnique).not.toHaveBeenCalled();
    });
  });
});
