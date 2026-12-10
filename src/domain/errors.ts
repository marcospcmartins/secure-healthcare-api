/** Errors mapped to FHIR OperationOutcome responses by the HTTP layer. */
export class InvalidResourceError extends Error {
  constructor(readonly issues: string[]) {
    super('Resource failed validation');
    this.name = 'InvalidResourceError';
  }
}

export class ResourceNotFoundError extends Error {
  constructor(resourceType: string, id: string) {
    super(`${resourceType}/${id} not found`);
    this.name = 'ResourceNotFoundError';
  }
}

export class DuplicateIdentifierError extends Error {
  constructor() {
    super('A patient with this identifier already exists');
    this.name = 'DuplicateIdentifierError';
  }
}
