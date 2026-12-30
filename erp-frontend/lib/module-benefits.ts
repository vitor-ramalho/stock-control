import type { ModuleKey } from '@/lib/labels';

/** Static upsell copy: 2-3 benefits per module (kept out of labels.ts, which other tracks edit). */
export const MODULE_BENEFITS: Record<ModuleKey, string[]> = {
  pdv: ['Frente de caixa rápida para o balcão', 'Venda por código de barras e várias formas de pagamento', 'Cupom e histórico de vendas'],
  caixa: ['Abertura e fechamento de caixa por turno', 'Sangria e suprimento registrados', 'Conferência do dinheiro na gaveta'],
  estoque: ['Cadastro de produtos e categorias', 'Entrada e saída de estoque com histórico', 'Alerta de estoque baixo'],
  nfce: ['NFC-e emitida direto na venda do PDV', 'Reenvio e cancelamento de notas', 'XML e DANFE sempre à mão'],
  servicos: ['Ordens de serviço com peças e mão de obra', 'Acompanhamento de status do atendimento', 'Faturamento da OS em um clique'],
  nfse: ['NFS-e emitida a partir da ordem de serviço', 'Cancelamento e consulta de status', 'Menos digitação, menos erro fiscal'],
  recorrencia: ['Contratos mensais que geram cobranças sozinhos', 'Receita previsível e controlada', 'Sem esquecer de cobrar ninguém'],
  integracao_agendador: ['Ordens de serviço criadas pelo agendamento', 'Sem digitar o mesmo atendimento duas vezes', 'Ideal para salões e clínicas'],
  financeiro: ['Contas a pagar e a receber (caderneta/fiado)', 'Fluxo de caixa e resultado do mês', 'Categorias e vencimentos sob controle'],
  cobranca: ['Cobrança por PIX com QR Code e copia e cola', 'Lembretes de vencimento e de atraso', 'Visão clara de quem está inadimplente'],
  fidelidade: ['Cartão de pontos na carteira do celular, sem app', 'Crédito no balcão com um toque', 'Lembrete quando o cliente passa perto da loja'],
};

/** UI hint only (mirror of the backend MODULE_DEPENDENCIES); the API stays the authority (400 PLAN_DEPENDENCY_MISSING). */
export const MODULE_REQUIRES: Partial<Record<ModuleKey, ModuleKey[]>> = {
  nfse: ['servicos'],
  recorrencia: ['servicos'],
  integracao_agendador: ['servicos'],
  nfce: ['pdv'],
  pdv: ['caixa'],
};

/** Modules `selected` needs but lacks, following the chain nfce -> pdv -> caixa. */
export function missingDependencies(selected: ReadonlySet<ModuleKey>): ModuleKey[] {
  const missing = new Set<ModuleKey>();
  for (const m of selected) {
    for (const dep of MODULE_REQUIRES[m] ?? []) if (!selected.has(dep)) missing.add(dep);
  }
  return [...missing];
}
