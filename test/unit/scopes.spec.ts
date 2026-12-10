import { describe, expect, it } from 'vitest';
import { hasScope } from '../../src/infrastructure/security/scopes.js';

describe('hasScope', () => {
  it.each([
    [['user/Patient.read'], 'Patient', 'read', true],
    [['user/Patient.read'], 'Patient', 'write', false],
    [['user/Patient.*'], 'Patient', 'write', true],
    [['system/*.read'], 'Encounter', 'read', true],
    [['user/Encounter.read'], 'Patient', 'read', false],
    [['Patient.read'], 'Patient', 'read', false],
    [['patient/Patient.read'], 'Patient', 'read', false],
    [[], 'Patient', 'read', false],
  ] as const)('%j on %s.%s → %s', (granted, resource, permission, expected) => {
    expect(hasScope([...granted], resource, permission)).toBe(expected);
  });
});
