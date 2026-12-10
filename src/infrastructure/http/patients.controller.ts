import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import type { Principal } from '../../application/ports.js';
import { PatientsService } from '../../application/patients.service.js';
import type { PatientResource } from '../../domain/fhir.js';
import { searchSet, type Bundle } from './bundle.js';
import { CurrentPrincipal, RequireScope } from './auth.decorators.js';

const FHIR_JSON = 'application/fhir+json; charset=utf-8';

@Controller('fhir/Patient')
export class PatientsController {
  constructor(@Inject(PatientsService) private readonly patients: PatientsService) {}

  @Post()
  @HttpCode(201)
  @Header('content-type', FHIR_JSON)
  @RequireScope('Patient', 'write')
  async create(
    @Body() body: unknown,
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<PatientResource> {
    const patient = await this.patients.create(body, principal);
    reply.header('location', `/fhir/Patient/${patient.id}/_history/${patient.meta.versionId}`);
    return patient;
  }

  @Get(':id')
  @Header('content-type', FHIR_JSON)
  @RequireScope('Patient', 'read')
  read(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentPrincipal() principal: Principal,
  ): Promise<PatientResource> {
    return this.patients.read(id, principal);
  }

  /** GET /fhir/Patient?identifier=<system>|<value>  (exact match only) */
  @Get()
  @Header('content-type', FHIR_JSON)
  @RequireScope('Patient', 'read')
  async search(
    @Query('identifier') identifier: string | undefined,
    @CurrentPrincipal() principal: Principal,
  ): Promise<Bundle<PatientResource>> {
    const [system, value] = identifier?.split('|') ?? [];
    if (!system || !value) {
      // Listing all patients is intentionally not supported: search must be targeted.
      throw new BadRequestException('identifier=<system>|<value> is required');
    }
    return searchSet('Patient', await this.patients.searchByIdentifier(system, value, principal));
  }
}
