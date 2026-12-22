import { describe, expect, it, vi } from 'vitest';
import { lockVehicleVerification } from './vehicleVerificationLock.js';

describe('vehicle verification advisory lock', () => {
    it('binds a tampered vehicle id as a query parameter, never SQL text', async () => {
        const queryRaw = vi.fn();
        const vehicleId = "x' OR 1=1 --";

        await lockVehicleVerification({ $queryRaw: queryRaw }, vehicleId);

        const [template, ...values] = queryRaw.mock.calls[0];
        expect(template.join('')).not.toContain(vehicleId);
        expect(values).toContain(`vehicle-verification:${vehicleId}`);
    });
});
