import { FiscalEnvironment } from '../fiscal-config/enums/fiscal.enums';
import {
  NFSE_CANCEL_EVENT_CODE,
  NFSE_LAYOUT_VERSION,
  NFSE_MAX_OWN_SERIE,
  NfseCancelReason,
  NfseConfigError,
  NFSE_VER_APLIC,
  NFSE_XMLNS,
} from './nfse.constants';

export interface DpsOrder {
  total: number;
  itemDescriptions: string[];
  customer?: {
    name: string;
    document?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
}

export interface DpsEstablishment {
  cnpj: string;
  cityIbgeCode: string | null;
}

export interface DpsConfig {
  municipalRegistration: string | null;
  defaultCTribNac: string | null;
  defaultCNbs?: string | null;
  defaultServiceDescription?: string | null;
  opSimpNac: number;
  regApTribSN: number | null;
  issRetido: boolean;
  aliquotaIss: number | null;
  dpsSerie: string;
}

export interface DpsInput {
  order: DpsOrder;
  establishment: DpsEstablishment;
  config: DpsConfig;
  environment: FiscalEnvironment;
  nDPS: number;
  now: Date;
}

const esc = (v: string) =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const el = (tag: string, value: string | number) =>
  `<${tag}>${esc(String(value))}</${tag}>`;
const digits = (v: string | null | undefined) => (v ?? '').replace(/\D/g, '');
const money = (v: number) => v.toFixed(2);

/** Brazil has no DST since 2019, so a fixed -03:00 offset is exact for BRT. */
function brtParts(now: Date): { dhEmi: string; date: string } {
  const iso = new Date(now.getTime() - 3 * 3600_000).toISOString();
  return { dhEmi: `${iso.slice(0, 19)}-03:00`, date: iso.slice(0, 10) };
}

export function buildDpsId(
  cLocEmi: string,
  cnpj: string,
  serie: string,
  nDPS: number,
): string {
  return `DPS${cLocEmi}2${cnpj}${serie.padStart(5, '0')}${String(nDPS).padStart(15, '0')}`;
}

/** Simples Nacional / retention rules (RN DPS 1.02: E0617, E0621, E0625, E0583, E0595). */
function tribMun(config: DpsConfig): string {
  const { opSimpNac, regApTribSN, issRetido, aliquotaIss } = config;
  if (opSimpNac === 2 && issRetido) {
    throw new NfseConfigError('MEI não pode ter ISS retido (E0583)');
  }
  // pAliq is sent only when a Simples ME/EPP inside the DAS has the ISS retained.
  const sendAliq = opSimpNac === 3 && regApTribSN === 1 && issRetido;
  if (
    sendAliq &&
    (aliquotaIss === null || aliquotaIss < 1.8 || aliquotaIss > 5)
  ) {
    throw new NfseConfigError(
      'ISS retido no Simples Nacional exige alíquota entre 1,8% e 5% (E0621/E0595)',
    );
  }
  return (
    `<tribMun>${el('tribISSQN', 1)}${el('tpRetISSQN', issRetido ? 2 : 1)}` +
    `${sendAliq ? el('pAliq', (aliquotaIss as number).toFixed(2)) : ''}</tribMun>`
  );
}

function regTrib(config: DpsConfig): string {
  const { opSimpNac, regApTribSN } = config;
  if (![1, 2, 3].includes(opSimpNac))
    throw new NfseConfigError('opSimpNac inválido');
  if (opSimpNac === 3 && ![1, 2, 3].includes(regApTribSN ?? 0)) {
    throw new NfseConfigError(
      'regApTribSN (1, 2 ou 3) é obrigatório para ME/EPP (E0166)',
    );
  }
  return (
    `<regTrib>${el('opSimpNac', opSimpNac)}` +
    `${opSimpNac === 3 ? el('regApTribSN', regApTribSN as number) : ''}${el('regEspTrib', 0)}</regTrib>`
  );
}

function toma(customer: DpsOrder['customer']): string {
  const doc = digits(customer?.document);
  if (!customer?.name || (doc.length !== 11 && doc.length !== 14)) return '';
  const fone = digits(customer.phone);
  return (
    `<toma>${el(doc.length === 14 ? 'CNPJ' : 'CPF', doc)}${el('xNome', customer.name.slice(0, 150))}` +
    `${fone.length >= 6 && fone.length <= 20 ? el('fone', fone) : ''}` +
    `${customer.email ? el('email', customer.email.slice(0, 80)) : ''}</toma>`
  );
}

export function buildDps(input: DpsInput): { xml: string; id: string } {
  const { order, establishment, config, environment, nDPS, now } = input;
  const cnpj = digits(establishment.cnpj);
  const cLocEmi = establishment.cityIbgeCode ?? '';
  if (cnpj.length !== 14)
    throw new NfseConfigError('CNPJ do estabelecimento inválido');
  if (!/^\d{7}$/.test(cLocEmi)) {
    throw new NfseConfigError(
      'Código IBGE do município do estabelecimento não configurado',
    );
  }
  const im = digits(config.municipalRegistration);
  if (!im) throw new NfseConfigError('Inscrição municipal não configurada');
  if (!/^\d{6}$/.test(config.defaultCTribNac ?? '')) {
    throw new NfseConfigError(
      'Código de tributação nacional (cTribNac, 6 dígitos) não configurado',
    );
  }
  if (config.defaultCNbs && !/^\d{9}$/.test(config.defaultCNbs)) {
    throw new NfseConfigError('cNBS deve ter 9 dígitos');
  }
  const serie = Number(config.dpsSerie);
  if (
    !/^\d{1,5}$/.test(config.dpsSerie) ||
    serie < 1 ||
    serie > NFSE_MAX_OWN_SERIE
  ) {
    throw new NfseConfigError('Série da DPS deve estar entre 1 e 49999');
  }
  if (!Number.isInteger(nDPS) || nDPS < 1)
    throw new NfseConfigError('nDPS inválido');
  if (!(order.total > 0))
    throw new NfseConfigError('Valor do serviço deve ser maior que zero');

  const description =
    order.itemDescriptions.filter(Boolean).join('; ') ||
    config.defaultServiceDescription ||
    '';
  if (!description) throw new NfseConfigError('Descrição do serviço ausente');

  const id = buildDpsId(cLocEmi, cnpj, String(serie), nDPS);
  const { dhEmi, date } = brtParts(now);

  // TODO(2027-01-01): IBSCBS group becomes mandatory; not emitted (optional until then).
  // Element order follows layout 1.02; xDescServ-before-cNBS is UNCONFIRMED against the XSD.
  const xml =
    `<DPS xmlns="${NFSE_XMLNS}" versao="${NFSE_LAYOUT_VERSION}">` +
    `<infDPS Id="${id}">` +
    el('tpAmb', environment === FiscalEnvironment.PRODUCTION ? 1 : 2) +
    el('dhEmi', dhEmi) +
    el('verAplic', NFSE_VER_APLIC) +
    el('serie', serie) +
    el('nDPS', nDPS) +
    el('dCompet', date) +
    el('tpEmit', 1) +
    el('finNFSe', 0) +
    el('cLocEmi', cLocEmi) +
    `<prest>${el('CNPJ', cnpj)}${el('IM', im)}${regTrib(config)}</prest>` +
    toma(order.customer) +
    el('indDest', 0) +
    `<serv><locPrest>${el('cLocPrestacao', cLocEmi)}</locPrest>` +
    `<cServ>${el('cTribNac', config.defaultCTribNac as string)}${el('xDescServ', description.slice(0, 2000))}` +
    `${config.defaultCNbs ? el('cNBS', config.defaultCNbs) : ''}</cServ></serv>` +
    `<valores><vServPrest>${el('vServ', money(order.total))}</vServPrest>` +
    `<trib>${tribMun(config)}<totTrib>${el('indTotTrib', 0)}</totTrib></trib></valores>` +
    `</infDPS></DPS>`;
  return { xml, id };
}

/** pedRegEvento for cancellation (event 101101). Field layout UNCONFIRMED; signed by the caller. */
export function buildCancelEvent(input: {
  chaveAcesso: string;
  cnpj: string;
  environment: FiscalEnvironment;
  reason: NfseCancelReason;
  justification: string;
  now: Date;
  nPedRegEvento?: number;
}): { xml: string; id: string } {
  const nPed = input.nPedRegEvento ?? 1;
  const id = `PRE${input.chaveAcesso}${NFSE_CANCEL_EVENT_CODE}${String(nPed).padStart(3, '0')}`;
  const xml =
    `<pedRegEvento xmlns="${NFSE_XMLNS}" versao="${NFSE_LAYOUT_VERSION}">` +
    `<infPedReg Id="${id}">` +
    el('tpAmb', input.environment === FiscalEnvironment.PRODUCTION ? 1 : 2) +
    el('verAplic', NFSE_VER_APLIC) +
    el('dhEvento', brtParts(input.now).dhEmi) +
    el('CNPJAutor', digits(input.cnpj)) +
    el('chNFSe', input.chaveAcesso) +
    el('nPedRegEvento', nPed) +
    `<e${NFSE_CANCEL_EVENT_CODE}>${el('xDesc', 'Cancelamento de NFS-e')}${el('cMotivo', input.reason)}` +
    `${el('xMotivo', input.justification)}</e${NFSE_CANCEL_EVENT_CODE}>` +
    `</infPedReg></pedRegEvento>`;
  return { xml, id };
}
