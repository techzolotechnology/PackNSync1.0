import {describe,it,expect} from 'vitest';
import {legacyDigiLockerMockAllowed,rcOcrAutoApprovalAllowed} from './verificationSecurity.js';
describe('verification fails closed in production',()=>{
 it('does not allow a simulated identity workflow to masquerade as production verification',()=>{
  expect(legacyDigiLockerMockAllowed({NODE_ENV:'production'})).toBe(false);
  expect(legacyDigiLockerMockAllowed({NODE_ENV:'production',DIGILOCKER_MOCK:'true'})).toBe(false);
  expect(legacyDigiLockerMockAllowed({NODE_ENV:'test',DIGILOCKER_MOCK:'true'})).toBe(true);
 });
 it('always requires human/authoritative RC review in production regardless of OCR match',()=>{
  expect(rcOcrAutoApprovalAllowed({NODE_ENV:'production',RC_OCR_AUTO_APPROVE:'true'})).toBe(false);
  expect(rcOcrAutoApprovalAllowed({NODE_ENV:'test',RC_OCR_AUTO_APPROVE:'true'})).toBe(true);
 });
});
