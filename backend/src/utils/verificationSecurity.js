/** Development-only simulators cannot supply production identity verification. */
export const legacyDigiLockerMockAllowed = (env = process.env) =>
    env.NODE_ENV !== 'production' && env.DIGILOCKER_MOCK !== 'false';

/** OCR is text matching, not trusted evidence of a genuine registration certificate. */
export const rcOcrAutoApprovalAllowed = (env = process.env) =>
    env.NODE_ENV !== 'production' && env.RC_OCR_AUTO_APPROVE === 'true';
