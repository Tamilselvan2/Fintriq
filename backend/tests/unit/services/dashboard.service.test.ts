import { DashboardService } from '../../../src/modules/dashboard/dashboard.service';
import { prismaMock } from '../../__mocks__/prisma';

describe('DashboardService', () => {
  let dashboardService: DashboardService;

  beforeEach(() => {
    dashboardService = new DashboardService();
  });

  afterEach(() => {
    jest.useRealTimers();
    (prismaMock.transaction.groupBy as jest.Mock).mockReset();
    (prismaMock.$queryRaw as jest.Mock).mockReset();
    (prismaMock.transaction.findMany as jest.Mock).mockReset();
  });

  describe('getDashboardData', () => {
    it('should aggregate income, expenses, KPIs, categories, and monthly analytics correctly', async () => {
      const fixedNow = new Date('2026-06-15T12:00:00.000Z');
      jest.useFakeTimers();
      jest.setSystemTime(fixedNow);

      const expectedCurrentMonthStart = new Date(
        fixedNow.getFullYear(),
        fixedNow.getMonth(),
        1
      ).getTime();
      const expectedPreviousMonthStart = new Date(
        fixedNow.getFullYear(),
        fixedNow.getMonth() - 1,
        1
      ).getTime();

      (prismaMock.transaction.groupBy as jest.Mock).mockImplementation(async (args: any) => {
        if (args.by[0] === 'category') {
          if (args.where.type === 'INCOME') {
            return [{ category: 'Salary', _sum: { amount: 5000 } }];
          }
          if (args.where.type === 'EXPENSE') {
            return [{ category: 'Rent', _sum: { amount: 2000 } }];
          }
          return [];
        }

        const gte = args.where.OR?.[0]?.transactionDate?.gte?.getTime();

        if (gte === expectedCurrentMonthStart) {
          return [
            { type: 'INCOME', _count: { id: 1 }, _sum: { amount: 3000 } },
            { type: 'EXPENSE', _count: { id: 1 }, _sum: { amount: 1000 } },
          ];
        }

        if (gte === expectedPreviousMonthStart) {
          return [
            { type: 'INCOME', _count: { id: 1 }, _sum: { amount: 2000 } },
            { type: 'EXPENSE', _count: { id: 1 }, _sum: { amount: 1000 } },
          ];
        }

        // Overall aggregates (no date filter)
        return [
          { type: 'INCOME', _count: { id: 2 }, _sum: { amount: 5000 } },
          { type: 'EXPENSE', _count: { id: 1 }, _sum: { amount: 2000 } },
        ];
      });

      (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([
        { month: new Date('2026-06-01T00:00:00.000Z'), type: 'INCOME', total: '3000' },
        { month: new Date('2026-05-01T00:00:00.000Z'), type: 'INCOME', total: '2000' },
        { month: new Date('2026-05-01T00:00:00.000Z'), type: 'EXPENSE', total: '1000' },
      ]);

      const mockRecent = [{ id: 'tx1', orgId: 'org1', amount: 1000, type: 'EXPENSE' }];
      (prismaMock.transaction.findMany as jest.Mock).mockResolvedValue(mockRecent);

      const data = await dashboardService.getDashboardData('org1');

      expect(data.overview).toEqual({
        totalIncome: 5000,
        totalExpense: 2000,
        balance: 3000,
        transactionCount: 3,
        kpi: {
          currentMonthIncome: 3000,
          previousMonthIncome: 2000,
          incomeGrowth: 50,
          currentMonthExpense: 1000,
          previousMonthExpense: 1000,
          expenseGrowth: 0,
          balanceGrowth: 100,
        },
      });

      expect(data.categorySummaries).toEqual({
        income: [{ category: 'Salary', total: 5000 }],
        expense: [{ category: 'Rent', total: 2000 }],
      });

      expect(data.monthlyAnalytics).toEqual([
        { month: '2026-05', income: 2000, expense: 1000 },
        { month: '2026-06', income: 3000, expense: 0 },
      ]);

      expect(data.recentTransactions).toEqual(mockRecent);

      // Ensure tenant isolation (orgId) is enforced on every query
      expect(prismaMock.transaction.groupBy).toHaveBeenCalledTimes(5);
      for (const [args] of (prismaMock.transaction.groupBy as jest.Mock).mock.calls) {
        expect(args.where.orgId).toBe('org1');
      }
      expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
      const rawSqlArg = (prismaMock.$queryRaw as jest.Mock).mock.calls[0][0];
      expect(rawSqlArg.values).toContain('org1');
      expect(prismaMock.transaction.findMany).toHaveBeenCalledWith({
        where: { orgId: 'org1' },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });
    });

    it('should handle empty data and zero previous month safely', async () => {
      (prismaMock.transaction.groupBy as jest.Mock).mockResolvedValue([]);
      (prismaMock.$queryRaw as jest.Mock).mockResolvedValue([]);
      (prismaMock.transaction.findMany as jest.Mock).mockResolvedValue([]);

      const data = await dashboardService.getDashboardData('org1');

      expect(data.overview).toEqual({
        totalIncome: 0,
        totalExpense: 0,
        balance: 0,
        transactionCount: 0,
        kpi: {
          currentMonthIncome: 0,
          previousMonthIncome: 0,
          incomeGrowth: 0,
          currentMonthExpense: 0,
          previousMonthExpense: 0,
          expenseGrowth: 0,
          balanceGrowth: 0,
        },
      });
      expect(data.categorySummaries).toEqual({ income: [], expense: [] });
      expect(data.monthlyAnalytics).toEqual([]);
      expect(data.recentTransactions).toEqual([]);
    });
  });
});
