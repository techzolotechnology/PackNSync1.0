/** Serialize verification state changes with vehicle listing and booking writes. */
export async function lockVehicleVerification(tx, vehicleId) {
    if (!vehicleId) throw new Error('A vehicle id is required for the verification lock.');
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`vehicle-verification:${vehicleId}`}))`;
}
