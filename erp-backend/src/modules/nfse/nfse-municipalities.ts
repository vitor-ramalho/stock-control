/**
 * Municipalities confirmed on the Emissor Nacional (official adherence sheet 2026-11-24, see
 * docs/specs/servicos-nfse/research-nfse-nacional.md). Anything else is "nao_verificado",
 * not "unsupported": ~3,550 municipalities use it. Confirm with
 * GET /parametros_municipais/{cMun}/convenio before go-live.
 */
export const NFSE_EMISSOR_NACIONAL_MUNICIPALITIES: Record<string, string> = {
  '3149309': 'Pedro Leopoldo/MG',
  '3106200': 'Belo Horizonte/MG',
};
