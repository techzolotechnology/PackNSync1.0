import { describe, expect, it } from 'vitest';
import { createReadinessSummary } from './tripReadiness.controller.js';

describe('trip budget readiness privacy', () => {
  it('withholds the group fit count until three responses exist', () => {
    const summary = createReadinessSummary({ estimate: 12000, participantCount: 5, responseCount: 2, readyCount: 1, ownBudget: null });

    expect(summary.readyCount).toBeNull();
    expect(summary.remainingResponses).toBe(1);
    expect(summary).not.toHaveProperty('memberBudgets');
  });

  it('returns only the aggregate and the requesting user’s own ceiling after the threshold', () => {
    const summary = createReadinessSummary({ estimate: 12000, participantCount: 5, responseCount: 3, readyCount: 2, ownBudget: { budgetCeiling: 15000 } });

    expect(summary.readyCount).toBe(2);
    expect(summary.yourBudgetCeiling).toBe(15000);
    expect(summary.yourBudgetFits).toBe(true);
    expect(summary).not.toHaveProperty('memberBudgets');
  });
});
