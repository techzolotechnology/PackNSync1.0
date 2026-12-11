export function tripDiscoveryDates(schedule, now = new Date()) {
    if (schedule !== 'upcoming' && schedule !== 'past') return undefined;

    // Trips store their calendar dates at midnight UTC. Evaluate “today” in the India market.
    const indiaDate = new Date(now.getTime() + 330 * 60_000);
    indiaDate.setUTCHours(0, 0, 0, 0);
    return schedule === 'upcoming' ? { gte: indiaDate } : { lt: indiaDate };
}
