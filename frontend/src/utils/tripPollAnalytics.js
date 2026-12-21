export function isTripPollDecisionReached(poll) {
    return Boolean(
        poll &&
        Number.isInteger(poll.count) &&
        Number.isInteger(poll.target) &&
        poll.target > 0 &&
        poll.count >= poll.target,
    );
}
