export interface Bundle<T> {
  resourceType: 'Bundle';
  type: 'searchset';
  total: number;
  entry: { fullUrl: string; resource: T; search: { mode: 'match' } }[];
}

export function searchSet<T extends { id: string }>(
  resourceType: string,
  resources: T[],
): Bundle<T> {
  return {
    resourceType: 'Bundle',
    type: 'searchset',
    total: resources.length,
    entry: resources.map((resource) => ({
      fullUrl: `${resourceType}/${resource.id}`,
      resource,
      search: { mode: 'match' },
    })),
  };
}
