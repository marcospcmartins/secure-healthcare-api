import { Controller, Get, Header } from '@nestjs/common';
import { Public } from './auth.decorators.js';

@Controller()
export class PublicController {
  @Public()
  @Get('health')
  health(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** Minimal FHIR CapabilityStatement: what this server supports and how to authenticate. */
  @Public()
  @Get('fhir/metadata')
  @Header('content-type', 'application/fhir+json; charset=utf-8')
  metadata() {
    return {
      resourceType: 'CapabilityStatement',
      status: 'active',
      kind: 'instance',
      fhirVersion: '4.0.1',
      format: ['application/fhir+json'],
      rest: [
        {
          mode: 'server',
          security: {
            service: [
              {
                text: 'SMART-on-FHIR style OAuth2 bearer tokens; HMAC-signed requests for systems',
              },
            ],
          },
          resource: [
            {
              type: 'Patient',
              interaction: [{ code: 'create' }, { code: 'read' }, { code: 'search-type' }],
              searchParam: [{ name: 'identifier', type: 'token' }],
            },
            {
              type: 'Encounter',
              interaction: [{ code: 'create' }, { code: 'search-type' }],
              searchParam: [{ name: 'subject', type: 'reference' }],
            },
          ],
        },
      ],
    };
  }
}
