import { z } from 'zod';

/**
 * A deliberately small subset of FHIR R4 (https://hl7.org/fhir/R4/) for Patient and
 * Encounter. Unknown fields are rejected (strict) so that nothing unvalidated is stored.
 */

export const CPF_SYSTEM = 'http://rnds.saude.gov.br/fhir/r4/NamingSystem/cpf';

const identifierSchema = z.strictObject({
  system: z.url(),
  value: z.string().min(1).max(64),
});

const humanNameSchema = z.strictObject({
  use: z.enum(['official', 'usual', 'nickname']).optional(),
  family: z.string().min(1).max(200),
  given: z.array(z.string().min(1).max(100)).min(1).max(5),
});

const contactPointSchema = z.strictObject({
  system: z.enum(['phone', 'email']),
  value: z.string().min(3).max(200),
  use: z.enum(['home', 'work', 'mobile']).optional(),
});

const fhirDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

export const patientInputSchema = z.strictObject({
  resourceType: z.literal('Patient'),
  identifier: z.array(identifierSchema).min(1).max(5),
  name: z.array(humanNameSchema).min(1).max(3),
  gender: z.enum(['male', 'female', 'other', 'unknown']),
  birthDate: fhirDate,
  telecom: z.array(contactPointSchema).max(5).optional(),
});

export type PatientInput = z.infer<typeof patientInputSchema>;

export interface Meta {
  versionId: string;
  lastUpdated: string;
}

export type PatientResource = PatientInput & { id: string; meta: Meta };

export const encounterInputSchema = z.strictObject({
  resourceType: z.literal('Encounter'),
  status: z.enum(['planned', 'arrived', 'in-progress', 'finished', 'cancelled']),
  class: z.strictObject({
    system: z.literal('http://terminology.hl7.org/CodeSystem/v3-ActCode'),
    code: z.enum(['AMB', 'EMER', 'IMP', 'VR']),
  }),
  subject: z.strictObject({
    reference: z.string().regex(/^Patient\/[A-Za-z0-9-]{1,64}$/, 'expected Patient/{id}'),
  }),
  period: z
    .strictObject({
      start: z.iso.datetime({ offset: true }),
      end: z.iso.datetime({ offset: true }).optional(),
    })
    .refine((p) => !p.end || p.end >= p.start, 'period.end must be after period.start'),
  serviceType: z.strictObject({ text: z.string().min(1).max(200) }).optional(),
});

export type EncounterInput = z.infer<typeof encounterInputSchema>;
export type EncounterResource = EncounterInput & { id: string; meta: Meta };

export function patientIdFromReference(reference: string): string {
  return reference.slice('Patient/'.length);
}
