import {
  BadGatewayException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { DigitalCertificate } from '../fiscal-config/entities/digital-certificate.entity';
import { Establishment } from '../fiscal-config/entities/establishment.entity';
import {
  FiscalDocumentModel,
  FiscalEnvironment,
  ValidationStatus,
} from '../fiscal-config/enums/fiscal.enums';
import { FiscalDocument } from '../fiscal-documents/entities/fiscal-document.entity';
import { FiscalStateHistory } from '../fiscal-documents/entities/fiscal-state-history.entity';
import { FiscalTransmissionAttempt } from '../fiscal-documents/entities/fiscal-transmission-attempt.entity';
import { FiscalEvent } from '../fiscal-documents/entities/fiscal-event.entity';
import {
  FiscalDocumentState,
  FiscalEventType,
  FiscalOperationType,
  FiscalProcessingStatus,
} from '../fiscal-documents/fiscal-documents.enums';
import { FiscalXmlSignerService } from '../fiscal-documents/services/fiscal-xml-signer.service';
import { SequenceService } from '../service-orders/sequence.service';
import {
  ServiceOrder,
  ServiceOrderStatus,
  formatOsNumber,
} from '../service-orders/entities/service-order.entity';
import { UpsertNfseConfigDto } from './dto/nfse.dto';
import { EstablishmentNfseConfig } from './entities/establishment-nfse-config.entity';
import { NFSE_EMISSOR_NACIONAL_MUNICIPALITIES } from './nfse-municipalities';
import { buildCancelEvent, buildDps, DpsConfig } from './nfse-dps.builder';
import {
  NFSE_CONSULTA_PUBLICA_URL,
  NFSE_LAYOUT_VERSION,
  NfseCancelReason,
  NfseConfigError,
} from './nfse.constants';
import { renderSimplePdf } from './simple-pdf';
import {
  NfseAuthorizationPort,
  NfseCallContext,
  NfseCancelResult,
  NfseEmitResult,
  NfseError,
} from './ports/nfse-authorization.port';
import { resolveNfseMode } from './nfse-mode';
import { encodeDpsRequest, encodeEventRequest } from './nfse-wire';

const LIVE_STATES = [
  FiscalDocumentState.TRANSMITTING,
  FiscalDocumentState.UNKNOWN_RESULT,
  FiscalDocumentState.AUTHORIZED,
  FiscalDocumentState.CANCEL_REQUESTED,
];
/** A TRANSMITTING document older than this lost its process: treat the outcome as unknown. */
const STUCK_AFTER_MS = 120_000;
const MOVE_FIELDS = [
  'transmittedAt',
  'responseAt',
  'accessKey',
  'nfseNumber',
  'authorizedXml',
  'authorizedAt',
  'rejectionCode',
  'rejectionReason',
  'totalsSnapshot',
] as const;
/** dhEmi must not be after the Sefin clock (E0008); stay slightly in the past. */
const CLOCK_SKEW_MS = 60_000;

const errText = (errors: NfseError[]) =>
  errors.map((e) => `${e.codigo}: ${e.descricao}`).join(' | ');

export interface ReadinessCheck {
  key: string;
  label: string;
  ok: boolean;
  blocking: boolean;
  detail?: string;
}

@Injectable()
export class NfseService {
  constructor(
    @InjectRepository(ServiceOrder)
    private readonly orders: Repository<ServiceOrder>,
    @InjectRepository(Establishment)
    private readonly establishments: Repository<Establishment>,
    @InjectRepository(EstablishmentNfseConfig)
    private readonly configs: Repository<EstablishmentNfseConfig>,
    @InjectRepository(DigitalCertificate)
    private readonly certificates: Repository<DigitalCertificate>,
    @InjectRepository(FiscalDocument)
    private readonly docs: Repository<FiscalDocument>,
    @InjectRepository(FiscalStateHistory)
    private readonly history: Repository<FiscalStateHistory>,
    @InjectRepository(FiscalTransmissionAttempt)
    private readonly attempts: Repository<FiscalTransmissionAttempt>,
    @InjectRepository(FiscalEvent)
    private readonly events: Repository<FiscalEvent>,
    private readonly dataSource: DataSource,
    private readonly sequences: SequenceService,
    private readonly signer: FiscalXmlSignerService,
    private readonly port: NfseAuthorizationPort,
  ) {}

  // ---------- establishment / config ----------

  /** Explicit id, else the oldest active establishment (preferring one that has an NFS-e config). */
  private async resolveEstablishment(
    tenantId: string,
    establishmentId?: string,
  ): Promise<Establishment> {
    if (establishmentId) {
      const est = await this.establishments.findOne({
        where: { id: establishmentId, tenantId },
      });
      if (!est) throw new NotFoundException('Estabelecimento não encontrado');
      return est;
    }
    const list = await this.establishments.find({
      where: { tenantId, isActive: true },
      order: { createdAt: 'ASC' },
    });
    if (!list.length)
      throw new UnprocessableEntityException(
        'Nenhum estabelecimento fiscal configurado',
      );
    const withConfig = await this.configs.find({ where: { tenantId } });
    const configured = new Set(withConfig.map((c) => c.establishmentId));
    return list.find((e) => configured.has(e.id)) ?? list[0];
  }

  async getConfig(tenantId: string, establishmentId?: string) {
    const est = await this.resolveEstablishment(tenantId, establishmentId);
    const config = await this.configs.findOne({
      where: { tenantId, establishmentId: est.id },
    });
    return {
      establishmentId: est.id,
      establishmentName: est.legalName,
      cityIbgeCode: est.cityIbgeCode,
      config,
    };
  }

  async upsertConfig(tenantId: string, dto: UpsertNfseConfigDto) {
    const est = await this.resolveEstablishment(tenantId, dto.establishmentId);
    const fields: Partial<UpsertNfseConfigDto> = { ...dto };
    delete fields.establishmentId;
    const current =
      (await this.configs.findOne({
        where: { tenantId, establishmentId: est.id },
      })) ??
      this.configs.create({
        tenantId,
        establishmentId: est.id,
        environment: FiscalEnvironment.HOMOLOGATION,
        opSimpNac: 3,
        regApTribSN: 1,
        issRetido: false,
        aliquotaIss: null,
        dpsSerie: '1',
      });
    // Skip undefined: DTO instances may carry unset keys that must not erase stored values.
    Object.assign(
      current,
      Object.fromEntries(
        Object.entries(fields).filter(([, v]) => v !== undefined),
      ),
    );
    if (current.opSimpNac !== 3) current.regApTribSN = null;
    else if (current.regApTribSN == null) current.regApTribSN = 1;
    this.assertRules(current, est);
    return this.configs.save(current);
  }

  /** Rejects only tax-rule violations; missing IM/cTribNac are readiness concerns, so placeholders stand in. */
  private assertRules(config: EstablishmentNfseConfig, est: Establishment) {
    const probe = {
      ...config,
      municipalRegistration: config.municipalRegistration ?? '1',
      defaultCTribNac: config.defaultCTribNac ?? '000000',
    };
    try {
      buildDps(
        this.dryRunInput(probe, {
          ...est,
          cityIbgeCode: est.cityIbgeCode ?? '0000000',
        }),
      );
    } catch (e) {
      if (e instanceof NfseConfigError)
        throw new UnprocessableEntityException(e.message);
      throw e;
    }
  }

  private dryRunInput(
    config: EstablishmentNfseConfig,
    est: Pick<Establishment, 'cnpj' | 'cityIbgeCode'>,
  ) {
    return {
      order: { total: 1, itemDescriptions: ['teste'] },
      establishment: est,
      config: this.toDpsConfig(config),
      environment: config.environment,
      nDPS: 1,
      now: new Date(),
    };
  }

  private toDpsConfig(c: EstablishmentNfseConfig): DpsConfig {
    return { ...c, aliquotaIss: c.aliquotaIss ?? null };
  }

  // ---------- readiness ----------

  /** Backoffice view: a tenant without an establishment gets a not-ready readiness of the same shape, not a 422. */
  async readinessOrMissingEstablishment(tenantId: string) {
    try {
      return await this.readiness(tenantId);
    } catch (e) {
      if (!(e instanceof UnprocessableEntityException)) throw e;
      return {
        establishmentId: null,
        environment: FiscalEnvironment.HOMOLOGATION,
        transmissionMode: resolveNfseMode(),
        municipality: {
          ibgeCode: null,
          status: 'nao_verificado' as const,
          name: null,
        },
        ready: false,
        checks: [
          {
            key: 'establishment',
            label: 'Estabelecimento fiscal',
            ok: false,
            blocking: true,
            detail: e.message,
          },
        ] satisfies ReadinessCheck[],
      };
    }
  }

  async readiness(tenantId: string, establishmentId?: string) {
    const est = await this.resolveEstablishment(tenantId, establishmentId);
    const config = await this.configs.findOne({
      where: { tenantId, establishmentId: est.id },
    });
    const cert = await this.certificates.findOne({
      where: { tenantId, establishmentId: est.id, isCurrent: true },
      order: { createdAt: 'DESC' },
    });
    const today = new Date().toISOString().slice(0, 10);
    const certOk =
      !!cert &&
      (!cert.validTo || cert.validTo >= today) &&
      ![ValidationStatus.INVALID, ValidationStatus.EXPIRED].includes(
        cert.validationStatus,
      );
    const ibge = est.cityIbgeCode ?? '';
    const known = NFSE_EMISSOR_NACIONAL_MUNICIPALITIES[ibge];

    const checks: ReadinessCheck[] = [
      {
        key: 'certificate',
        label: 'Certificado digital A1 válido',
        ok: certOk,
        blocking: true,
        detail: !cert
          ? 'Nenhum certificado configurado'
          : certOk
            ? undefined
            : 'Certificado vencido ou inválido',
      },
      {
        key: 'config',
        label: 'Configuração de NFS-e',
        ok: !!config,
        blocking: true,
      },
      {
        key: 'municipalRegistration',
        label: 'Inscrição municipal',
        ok: !!config?.municipalRegistration,
        blocking: true,
      },
      {
        key: 'cTribNac',
        label: 'Código de tributação nacional (cTribNac)',
        ok: /^\d{6}$/.test(config?.defaultCTribNac ?? ''),
        blocking: true,
      },
      {
        key: 'establishmentCity',
        label: 'Município do estabelecimento (IBGE)',
        ok: /^\d{7}$/.test(ibge),
        blocking: true,
      },
      {
        key: 'municipality',
        label: 'Município aderente ao Emissor Nacional',
        ok: !!known,
        blocking: false,
        detail: known
          ? known
          : 'Não verificado: confirme a adesão do município antes de emitir em produção',
      },
    ];
    if (config) {
      try {
        buildDps(this.dryRunInput(config, est));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const covered = checks.some(
          (c) => !c.ok && c.blocking && c.key !== 'certificate',
        );
        if (!covered)
          checks.push({
            key: 'rules',
            label: 'Regras tributárias',
            ok: false,
            blocking: true,
            detail: msg,
          });
      }
    }
    return {
      establishmentId: est.id,
      environment: config?.environment ?? FiscalEnvironment.HOMOLOGATION,
      transmissionMode: resolveNfseMode(),
      municipality: {
        ibgeCode: ibge || null,
        status: known ? 'aderente_emissor_nacional' : 'nao_verificado',
        name: known ?? null,
      },
      ready: checks.every((c) => c.ok || !c.blocking),
      checks,
    };
  }

  // ---------- emission ----------

  async requestEmissionForOrder(
    tenantId: string,
    orderId: string,
    userId?: string | null,
    establishmentId?: string,
  ): Promise<FiscalDocument> {
    const order = await this.orders.findOne({
      where: { id: orderId, tenantId },
      relations: ['items', 'customer'],
    });
    if (!order) throw new NotFoundException('Ordem de serviço não encontrada');
    if (order.status !== ServiceOrderStatus.FATURADA) {
      throw new ConflictException(
        'Só é possível emitir NFS-e de uma OS faturada',
      );
    }
    const est = await this.resolveEstablishment(tenantId, establishmentId);
    const config = await this.configs.findOne({
      where: { tenantId, establishmentId: est.id },
    });
    if (!config)
      throw new UnprocessableEntityException(
        'Configuração de NFS-e ausente para o estabelecimento',
      );
    const actor =
      userId ?? order.createdBy ?? (await this.fallbackUser(tenantId));

    const { doc, action } = await this.dataSource.transaction(async (m) => {
      // Row lock serialises concurrent emits of the same order.
      await m.query(`SELECT id FROM service_orders WHERE id = $1 FOR UPDATE`, [
        order.id,
      ]);
      const live = await m.findOne(FiscalDocument, {
        where: { serviceOrderId: order.id, state: In(LIVE_STATES) },
        order: { createdAt: 'DESC' },
      });
      if (live) {
        const stuck =
          live.state === FiscalDocumentState.TRANSMITTING &&
          Date.now() - live.updatedAt.getTime() > STUCK_AFTER_MS;
        const unknown =
          live.state === FiscalDocumentState.UNKNOWN_RESULT || stuck;
        if (!unknown) return { doc: live, action: 'return' as const };
        // Guarded claim: only one concurrent resume wins the right to transmit.
        const claim = await m
          .createQueryBuilder()
          .update(FiscalDocument)
          .set({
            state: FiscalDocumentState.TRANSMITTING,
            updatedAt: () => 'now()',
          })
          .where(
            `id = :id AND (state = :unknown OR (state = :tx AND "updatedAt" < now() - make_interval(secs => :secs)))`,
            {
              id: live.id,
              unknown: FiscalDocumentState.UNKNOWN_RESULT,
              tx: FiscalDocumentState.TRANSMITTING,
              secs: STUCK_AFTER_MS / 1000,
            },
          )
          .execute();
        if (!claim.affected) return { doc: live, action: 'return' as const };
        live.state = FiscalDocumentState.TRANSMITTING;
        return { doc: live, action: 'resume' as const };
      }
      const nDPS = await this.sequences.next(m, tenantId, `nfse-dps:${est.id}`);
      let built: ReturnType<typeof buildDps>;
      try {
        built = buildDps({
          order: {
            total: order.total,
            itemDescriptions: order.items.map((i) => i.description),
            customer: order.customer,
          },
          establishment: est,
          config: this.toDpsConfig(config),
          environment: config.environment,
          nDPS,
          now: new Date(Date.now() - CLOCK_SKEW_MS),
        });
      } catch (e) {
        if (e instanceof NfseConfigError)
          throw new UnprocessableEntityException(e.message);
        throw e;
      }
      const signedXml = await this.signer.sign(
        built.xml,
        tenantId,
        est.id,
        'infDPS',
      );
      const created = await m.save(
        FiscalDocument,
        m.create(FiscalDocument, {
          tenantId,
          establishmentId: est.id,
          serviceOrderId: order.id,
          documentModel: FiscalDocumentModel.NFSE,
          environment: config.environment,
          series: Number(config.dpsSerie),
          number: String(nDPS),
          dpsId: built.id,
          state: FiscalDocumentState.TRANSMITTING,
          schemaVersion: NFSE_LAYOUT_VERSION,
          generatedXml: built.xml,
          signedXml,
          queuedAt: new Date(),
          createdByUserId: actor,
          totalsSnapshot: {
            osNumber: formatOsNumber(order.number),
            total: order.total,
            description: order.items
              .map((i) => i.description)
              .join('; ')
              .slice(0, 2000),
            takerName: order.customer?.name ?? null,
            takerDocument: order.customer?.document ?? null,
            cTribNac: config.defaultCTribNac,
            issRetido: config.issRetido,
          },
        }),
      );
      await m.save(
        FiscalStateHistory,
        m.create(FiscalStateHistory, {
          tenantId,
          fiscalDocumentId: created.id,
          fromState: null,
          toState: FiscalDocumentState.TRANSMITTING,
          reason: 'NFS-e solicitada',
          createdByUserId: actor,
        }),
      );
      return { doc: created, action: 'transmit' as const };
    });

    if (action === 'return') return doc;
    return this.transmit(doc, config.environment, action === 'resume', actor);
  }

  private async fallbackUser(tenantId: string): Promise<string> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM users WHERE "tenantId" = $1 ORDER BY "createdAt" ASC LIMIT 1`,
      [tenantId],
    );
    if (!rows.length)
      throw new UnprocessableEntityException(
        'Tenant sem usuários para registrar a emissão',
      );
    return rows[0].id;
  }

  private async callContext(
    doc: FiscalDocument,
    environment: FiscalEnvironment,
  ): Promise<NfseCallContext> {
    const { pfx, passphrase } = await this.signer.getSigningMaterial(
      doc.tenantId,
      doc.establishmentId,
    );
    return { environment, pfx, passphrase };
  }

  /** Sends the stored signed DPS. With `resume`, asks HEAD /dps/{id} first (idempotent retry). */
  private async transmit(
    doc: FiscalDocument,
    environment: FiscalEnvironment,
    resume: boolean,
    actor: string,
  ): Promise<FiscalDocument> {
    const ctx = await this.callContext(doc, environment);
    let result: NfseEmitResult | null;
    try {
      result = resume
        ? await this.port.findByDpsId(ctx, doc.dpsId as string)
        : null;
      if (!result) {
        doc.transmittedAt = new Date();
        result = await this.port.emit(
          ctx,
          doc.dpsId as string,
          encodeDpsRequest(doc.signedXml as string),
        );
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.recordAttempt(
        doc,
        FiscalOperationType.EMIT,
        'ERROR',
        null,
        message,
        null,
      );
      await this.moveTo(
        doc,
        FiscalDocumentState.UNKNOWN_RESULT,
        `Resultado desconhecido: ${message}`,
        actor,
      );
      return doc;
    }
    doc.responseAt = new Date();
    if (result.ok) {
      doc.accessKey = result.chaveAcesso;
      doc.nfseNumber = result.nNFSe;
      doc.authorizedXml = result.nfseXml;
      doc.authorizedAt = new Date();
      doc.rejectionCode = null;
      doc.rejectionReason = null;
      await this.recordAttempt(
        doc,
        FiscalOperationType.EMIT,
        'OK',
        '100',
        'NFS-e autorizada',
        result.raw,
      );
      await this.moveTo(
        doc,
        FiscalDocumentState.AUTHORIZED,
        'NFS-e autorizada',
        actor,
      );
    } else {
      doc.rejectionCode = result.errors[0]?.codigo.slice(0, 10) ?? null;
      doc.rejectionReason = errText(result.errors);
      await this.recordAttempt(
        doc,
        FiscalOperationType.EMIT,
        'REJECTED',
        doc.rejectionCode,
        doc.rejectionReason,
        result.raw,
      );
      await this.moveTo(
        doc,
        FiscalDocumentState.REJECTED,
        doc.rejectionReason,
        actor,
      );
    }
    return doc;
  }

  private async moveTo(
    doc: FiscalDocument,
    to: FiscalDocumentState,
    reason: string,
    actor: string | null,
  ) {
    const from = doc.state;
    // Conditional on the state we last saw; only non-null fields are written so a stale
    // writer can never blank authorized data.
    const set: Record<string, unknown> = { state: to };
    for (const k of MOVE_FIELDS) if (doc[k] != null) set[k] = doc[k];
    const res = await this.docs
      .createQueryBuilder()
      .update(FiscalDocument)
      .set(set)
      .where('id = :id AND state = :from', { id: doc.id, from })
      .execute();
    if (!res.affected) {
      const fresh = await this.docs.findOne({ where: { id: doc.id } });
      if (fresh) Object.assign(doc, fresh);
      return;
    }
    doc.state = to;
    await this.history.save(
      this.history.create({
        tenantId: doc.tenantId,
        fiscalDocumentId: doc.id,
        fromState: from,
        toState: to,
        reason: reason.slice(0, 1000),
        createdByUserId: actor,
      }),
    );
  }

  private recordAttempt(
    doc: FiscalDocument,
    operation: FiscalOperationType,
    transportStatus: string,
    fiscalStatusCode: string | null,
    reason: string,
    rawResponse: string | null,
  ) {
    const failed = transportStatus === 'ERROR';
    return this.attempts.save(
      this.attempts.create({
        tenantId: doc.tenantId,
        fiscalDocumentId: doc.id,
        operation,
        endpoint: resolveNfseMode(),
        transportStatus,
        fiscalStatusCode,
        fiscalReason: failed ? null : reason,
        rawResponse,
        errorClass: failed ? 'TransportError' : null,
        errorMessage: failed ? reason : null,
      }),
    );
  }

  // ---------- read ----------

  async getForOrder(
    tenantId: string,
    orderId: string,
  ): Promise<FiscalDocument> {
    const doc = await this.docs.findOne({
      where: {
        tenantId,
        serviceOrderId: orderId,
        documentModel: FiscalDocumentModel.NFSE,
      },
      order: { createdAt: 'DESC' },
    });
    if (!doc)
      throw new NotFoundException({
        code: 'NFSE_NOT_FOUND',
        message: 'Nenhuma NFS-e para esta OS',
      });
    return doc;
  }

  /** Latest NFS-e per order, for list screens and the recurrence module. */
  private async getDoc(tenantId: string, id: string): Promise<FiscalDocument> {
    const doc = await this.docs.findOne({
      where: { id, tenantId, documentModel: FiscalDocumentModel.NFSE },
    });
    if (!doc) throw new NotFoundException('NFS-e não encontrada');
    return doc;
  }

  async getXml(
    tenantId: string,
    id: string,
  ): Promise<{ xml: string; fileName: string }> {
    const doc = await this.getDoc(tenantId, id);
    if (!doc.authorizedXml)
      throw new ConflictException('NFS-e ainda não autorizada');
    return { xml: doc.authorizedXml, fileName: `nfse-${doc.accessKey}.xml` };
  }

  async getPdf(
    tenantId: string,
    id: string,
  ): Promise<{ pdf: Buffer; fileName: string }> {
    const doc = await this.getDoc(tenantId, id);
    if (!doc.authorizedXml || !doc.accessKey)
      throw new ConflictException('NFS-e ainda não autorizada');
    const est = await this.establishments.findOneOrFail({
      where: { id: doc.establishmentId },
    });
    const config = await this.configs.findOne({
      where: { establishmentId: est.id },
    });
    const s = (doc.totalsSnapshot ?? {}) as Record<
      string,
      string | number | boolean | null
    >;
    const canceled = doc.state === FiscalDocumentState.CANCELED;
    const brl = (v: unknown) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
    const lines = [
      { text: 'DANFSe - Documento Auxiliar da NFS-e', size: 16, bold: true },
      ...(canceled
        ? [{ text: '*** NFS-e CANCELADA ***', size: 12, bold: true }]
        : []),
      ...(doc.environment === FiscalEnvironment.HOMOLOGATION
        ? [
            {
              text: 'AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL',
              size: 10,
              bold: true,
            },
          ]
        : []),
      {
        text: `Numero: ${doc.nfseNumber}   Serie DPS: ${doc.series}   nDPS: ${doc.number}`,
      },
      { text: `Chave de acesso: ${doc.accessKey}` },
      { text: `Emitida em: ${doc.authorizedAt?.toISOString() ?? '-'}` },
      { text: '' },
      { text: 'PRESTADOR', bold: true },
      {
        text: `${est.legalName}  CNPJ ${est.cnpj}  IM ${config?.municipalRegistration ?? '-'}`,
      },
      {
        text: `${est.street ?? ''}, ${est.number ?? ''} - ${est.neighborhood ?? ''} - ${est.cityName ?? ''}/${est.stateCode ?? ''}`,
      },
      { text: '' },
      { text: 'TOMADOR', bold: true },
      {
        text: `${s.takerName ?? 'Nao identificado'}  ${s.takerDocument ?? ''}`,
      },
      { text: '' },
      { text: 'SERVICO', bold: true },
      { text: `Codigo de tributacao nacional: ${s.cTribNac ?? '-'}` },
      { text: String(s.description ?? '').slice(0, 110) },
      { text: '' },
      { text: 'VALORES', bold: true },
      { text: `Valor do servico: ${brl(s.total)}` },
      { text: `ISS retido: ${s.issRetido ? 'Sim' : 'Nao'}` },
      { text: '' },
      // shortcut: QR code omitted (no QR lib in the repo); the public consultation link carries the chave.
      { text: `Consulta publica: ${NFSE_CONSULTA_PUBLICA_URL}` },
    ];
    return {
      pdf: renderSimplePdf(lines),
      fileName: `danfse-${doc.accessKey}.pdf`,
    };
  }

  // ---------- cancel ----------

  async cancel(
    tenantId: string,
    id: string,
    input: { motivo: NfseCancelReason; justificativa: string },
    userId: string,
  ): Promise<FiscalDocument> {
    const doc = await this.getDoc(tenantId, id);
    if (
      doc.state !== FiscalDocumentState.AUTHORIZED &&
      doc.state !== FiscalDocumentState.CANCEL_REQUESTED
    ) {
      throw new ConflictException(
        'Só é possível cancelar uma NFS-e autorizada',
      );
    }
    const est = await this.establishments.findOneOrFail({
      where: { id: doc.establishmentId },
    });
    const ctx = await this.callContext(doc, doc.environment);
    const event = buildCancelEvent({
      chaveAcesso: doc.accessKey as string,
      cnpj: est.cnpj,
      environment: doc.environment,
      reason: input.motivo,
      justification: input.justificativa,
      now: new Date(Date.now() - CLOCK_SKEW_MS),
    });
    const signed = await this.signer.sign(
      event.xml,
      tenantId,
      est.id,
      'infPedReg',
    );
    if (doc.state === FiscalDocumentState.AUTHORIZED) {
      await this.moveTo(
        doc,
        FiscalDocumentState.CANCEL_REQUESTED,
        `Cancelamento solicitado (motivo ${input.motivo})`,
        userId,
      );
    }
    const eventRow = await this.events.save(
      this.events.create({
        tenantId,
        fiscalDocumentId: doc.id,
        eventType: FiscalEventType.CANCEL_REQUESTED,
        payload: {
          motivo: input.motivo,
          justificativa: input.justificativa,
          eventId: event.id,
        },
        status: FiscalProcessingStatus.PROCESSING,
      }),
    );
    let result: NfseCancelResult;
    try {
      result = await this.port.cancel(
        ctx,
        doc.accessKey as string,
        encodeEventRequest(signed),
      );
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.recordAttempt(
        doc,
        FiscalOperationType.CANCEL,
        'ERROR',
        null,
        message,
        null,
      );
      throw new BadGatewayException(
        `Falha ao comunicar com a Sefin; tente cancelar novamente (${message})`,
      );
    }
    if (!result.ok) {
      await this.recordAttempt(
        doc,
        FiscalOperationType.CANCEL,
        'REJECTED',
        result.errors[0]?.codigo ?? null,
        errText(result.errors),
        result.raw,
      );
      eventRow.status = FiscalProcessingStatus.FAILED;
      await this.events.save(eventRow);
      await this.moveTo(
        doc,
        FiscalDocumentState.AUTHORIZED,
        `Cancelamento rejeitado: ${errText(result.errors)}`,
        userId,
      );
      throw new UnprocessableEntityException({
        code: 'NFSE_CANCEL_REJECTED',
        errors: result.errors,
        message: errText(result.errors),
      });
    }
    await this.recordAttempt(
      doc,
      FiscalOperationType.CANCEL,
      'OK',
      '135',
      'Cancelamento homologado',
      result.raw,
    );
    eventRow.status = FiscalProcessingStatus.PROCESSED;
    await this.events.save(eventRow);
    doc.totalsSnapshot = {
      ...(doc.totalsSnapshot ?? {}),
      cancel: {
        motivo: input.motivo,
        justificativa: input.justificativa,
        at: new Date().toISOString(),
      },
    };
    await this.moveTo(
      doc,
      FiscalDocumentState.CANCELED,
      'NFS-e cancelada',
      userId,
    );
    return doc;
  }

  // ---------- view ----------

  toView(doc: FiscalDocument) {
    const snap = (doc.totalsSnapshot ?? {}) as {
      cancel?: unknown;
      total?: number;
    };
    return {
      id: doc.id,
      serviceOrderId: doc.serviceOrderId,
      state: doc.state,
      environment: doc.environment,
      dpsId: doc.dpsId,
      series: doc.series,
      nDPS: doc.number,
      nfseNumber: doc.nfseNumber,
      chaveAcesso: doc.accessKey,
      total: snap.total ?? null,
      rejectionCode: doc.rejectionCode,
      rejectionReason: doc.rejectionReason,
      authorizedAt: doc.authorizedAt,
      cancel: snap.cancel ?? null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
