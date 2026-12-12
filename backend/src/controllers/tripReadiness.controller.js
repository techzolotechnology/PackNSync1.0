import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { assertTripParticipant } from '../utils/tripAccess.js';

const MINIMUM_RESPONSES = 3;

export function createReadinessSummary({ estimate, participantCount, responseCount, readyCount, ownBudget }) {
  const enoughResponses = responseCount >= MINIMUM_RESPONSES;
  return {
    budgetEstimate: estimate,
    participantCount,
    responseCount,
    minimumResponses: MINIMUM_RESPONSES,
    remainingResponses: Math.max(0, MINIMUM_RESPONSES - responseCount),
    readyCount: enoughResponses ? readyCount : null,
    yourBudgetCeiling: ownBudget?.budgetCeiling ?? null,
    yourBudgetFits: ownBudget && estimate != null ? ownBudget.budgetCeiling >= estimate : null,
  };
}

async function readinessFor(trip, userId) {
  if (trip.budgetEstimate == null) {
    return createReadinessSummary({ estimate: null, participantCount: trip.members.length, responseCount: 0, readyCount: 0, ownBudget: null });
  }
  const approvedResponder = { tripId: trip.id, user: { is: { memberships: { some: { tripId: trip.id, status: 'APPROVED' } } } } };
  const [responseCount, readyCount, ownBudget] = await Promise.all([
    prisma.tripBudgetReadiness.count({ where: approvedResponder }),
    prisma.tripBudgetReadiness.count({ where: { ...approvedResponder, budgetCeiling: { gte: Math.ceil(trip.budgetEstimate) } } }),
    prisma.tripBudgetReadiness.findUnique({ where: { tripId_userId: { tripId: trip.id, userId } }, select: { budgetCeiling: true } }),
  ]);
  return createReadinessSummary({ estimate: trip.budgetEstimate, participantCount: trip.members.length, responseCount, readyCount, ownBudget });
}

export async function getTripBudgetReadiness(req, res) {
  const trip = await assertTripParticipant(req.params.id, req.user);
  res.set('Cache-Control', 'private, no-store');
  res.json({ success: true, data: await readinessFor(trip, req.user.id) });
}

export async function saveTripBudgetReadiness(req, res) {
  const trip = await assertTripParticipant(req.params.id, req.user);
  if (trip.budgetEstimate == null) throw new AppError('The organizer has not added a per-person budget estimate yet.', 409);
  const budgetCeiling = req.body?.budgetCeiling;
  if (!Number.isSafeInteger(budgetCeiling) || budgetCeiling < 1 || budgetCeiling > 100000000) {
    throw new AppError('Enter a whole-number budget from ₹1 to ₹10 crore.', 400);
  }
  await prisma.tripBudgetReadiness.upsert({
    where: { tripId_userId: { tripId: trip.id, userId: req.user.id } },
    create: { tripId: trip.id, userId: req.user.id, budgetCeiling },
    update: { budgetCeiling },
  });
  res.set('Cache-Control', 'private, no-store');
  res.json({ success: true, data: await readinessFor(trip, req.user.id) });
}
