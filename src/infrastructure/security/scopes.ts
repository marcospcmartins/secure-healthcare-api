/**
 * SMART on FHIR style scopes: `<context>/<Resource>.<permission>`,
 * e.g. `user/Patient.read`, `system/Encounter.write`, `user/Patient.*`.
 */
export type Permission = 'read' | 'write';

export function hasScope(granted: string[], resource: string, permission: Permission): boolean {
  return granted.some((scope) => {
    const match = /^(user|system)\/([A-Za-z*]+)\.(read|write|\*)$/.exec(scope);
    if (!match) return false;
    const [, , scopeResource, scopePermission] = match;
    return (
      (scopeResource === resource || scopeResource === '*') &&
      (scopePermission === permission || scopePermission === '*')
    );
  });
}
