import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';

export const metadata: Metadata = {
  title: 'Termos de uso',
  description: 'Condições de uso do sistema de estoque, PDV e NFC-e.',
};

// Placeholder text only: final wording must come from a lawyer.
const sections = [
  { id: 'objeto', title: 'Objeto', text: 'Estes termos regulam o uso do sistema [NOME DO PRODUTO] por [CAMPOS: descrição do serviço].' },
  { id: 'cadastro', title: 'Cadastro e liberação de acesso', text: 'O cadastro é aberto ao público e o acesso é liberado após conferência: [CAMPOS: prazo e critérios].' },
  { id: 'responsabilidades', title: 'Responsabilidades do cliente', text: 'O cliente responde pelos dados fiscais informados e pelo certificado digital A1: [CAMPOS: detalhes].' },
  { id: 'disponibilidade', title: 'Disponibilidade e suporte', text: '[CAMPOS: disponibilidade do serviço, canais e horário de suporte].' },
  { id: 'pagamento', title: 'Pagamento', text: '[CAMPOS: forma, periodicidade e condições de pagamento].' },
  { id: 'cancelamento', title: 'Cancelamento', text: '[CAMPOS: como cancelar e o que acontece com os dados].' },
  { id: 'foro', title: 'Foro', text: '[CAMPOS: foro e legislação aplicável].' },
];

export default function TermosPage() {
  return (
    <LegalPage
      title="Termos de uso"
      intro="Modelo de estrutura. O texto final precisa ser revisado por um advogado antes do lançamento. A página de Política de privacidade usa o mesmo layout."
      sections={sections}
    />
  );
}
