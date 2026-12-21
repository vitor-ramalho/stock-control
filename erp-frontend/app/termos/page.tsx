import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';
import { CONTACT_EMAIL, PRODUCT_NAME } from '@/lib/contact';

export const metadata: Metadata = {
  title: 'Termos de uso',
  description: 'Condições de uso do sistema de estoque, PDV e NFC-e.',
};

// Placeholder text only: final wording must come from a lawyer.
const sections = [
  { id: 'objeto', title: 'Objeto', text: `Estes termos regulam o uso do ${PRODUCT_NAME} (sistema de PDV, estoque e financeiro), oferecido pela softV.` },
  { id: 'cadastro', title: 'Cadastro e liberação de acesso', text: 'O cadastro é aberto ao público e o acesso é liberado após conferência dos dados pela equipe softV.' },
  { id: 'responsabilidades', title: 'Responsabilidades do cliente', text: 'O cliente responde pelos dados fiscais informados e pela validade e guarda do certificado digital A1.' },
  { id: 'disponibilidade', title: 'Disponibilidade e suporte', text: `O suporte é feito pelo e-mail ${CONTACT_EMAIL}.` },
  { id: 'pagamento', title: 'Pagamento', text: 'A forma, a periodicidade e as condições de pagamento são combinadas com cada cliente na contratação.' },
  { id: 'cancelamento', title: 'Cancelamento', text: `O cancelamento pode ser pedido a qualquer momento pelo e-mail ${CONTACT_EMAIL}. Documentos fiscais são guardados pelos prazos exigidos pela legislação.` },
  { id: 'foro', title: 'Foro', text: 'Estes termos seguem a legislação brasileira.' },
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
