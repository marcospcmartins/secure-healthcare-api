import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { EncountersService } from '../../application/encounters.service.js';
import type { Principal } from '../../application/ports.js';
import type { EncounterResource } from '../../domain/fhir.js';
import { CurrentPrincipal, RequireScope } from './auth.decorators.js';
import { searchSet, type Bundle } from './bundle.js';

const FHIR_JSON = 'application/fhir+json; charset=utf-8';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('fhir/Encounter')
export class EncountersController {
  constructor(@Inject(EncountersService) private readonly encounters: EncountersService) {}

  @Post()
  @HttpCode(201)
  @Header('content-type', FHIR_JSON)
  @RequireScope('Encounter', 'write')
  async create(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<EncounterResource> {
    const encounter = await this.encounters.create(body, principal);
    reply.header(
      'location',
      `/fhir/Encounter/${encounter.id}/_history/${encounter.meta.versionId}`,
    );
    return encounter;
  }

  /** GET /fhir/Encounter?subject=Patient/<id>&_count=20 */
  @Get()
  @Header('content-type', FHIR_JSON)
  @RequireScope('Encounter', 'read')
  async search(
    @Query('subject') subject: string | undefined,
    @Query('_count') count: string | undefined,
    @CurrentPrincipal() principal: Principal,
  ): Promise<Bundle<EncounterResource>> {
    const patientId = subject?.startsWith('Patient/')
      ? subject.slice('Patient/'.length)
      : undefined;
    if (!patientId || !UUID.test(patientId)) {
      throw new BadRequestException('subject=Patient/<id> is required');
    }
    const limit = Math.min(Math.max(Number(count ?? 20) || 20, 1), 100);
    return searchSet('Encounter', await this.encounters.listByPatient(patientId, limit, principal));
  }
}
