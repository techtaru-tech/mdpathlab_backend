import { withReports } from '../orders/order-reports.js';
import { cleanReportTitle } from './report-title.js';

const report = (o: Partial<{ id: string; title: string | null }>) => ({
  id: o.id ?? 'r1',
  fileUrl: '/uploads/reports/x.pdf',
  status: 'APPROVED',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  approvedAt: new Date('2026-12-01T10:00:00Z'),
  title: o.title ?? null,
});

describe('report names', () => {
  it('tidies what the lab typed', () => {
    expect(cleanReportTitle('  Vitamin   D  report ')).toBe('Vitamin D report');
    expect(cleanReportTitle('CBC / ESR: final')).toBe('CBC ESR final');
    expect(cleanReportTitle('   ')).toBeNull();
    expect(cleanReportTitle(undefined)).toBeNull();
    expect(cleanReportTitle('x'.repeat(200))).toHaveLength(80);
  });

  it('a named report reaches the patient under that name; an unnamed one keeps the test names', () => {
    const order = withReports({
      orderNumber: 'MDP-1',
      items: [{ itemName: 'CBC' }, { itemName: 'Vitamin D' }],
      reports: [report({ id: 'a' }), report({ id: 'b', title: 'Vitamin D report' })],
    });
    expect(order.reports.map((r) => r.name)).toEqual(['MDP-1 – CBC, Vitamin D (1).pdf', 'MDP-1 – Vitamin D report.pdf']);
  });

  it("a booking's only report is named after its tests, as before", () => {
    const order = withReports({ orderNumber: 'MDP-2', items: [{ itemName: 'CBC' }], reports: [report({})] });
    expect(order.reports[0]!.name).toBe('MDP-2 – CBC.pdf');
  });
});
