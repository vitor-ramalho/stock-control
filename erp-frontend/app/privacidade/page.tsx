import type { Metadata } from 'next';
import { LegalPage } from '@/components/landing/legal-page';

export const metadata: Metadata = {
  title: 'Política de privacidade',
  description: 'Como tratamos os dados de cadastro, vendas, estoque e documentos fiscais.',
};

const sections = [
  { id: 'quem-somos', title: 'Quem somos e como falar com a gente', text: '[RAZÃO SOCIAL], CNPJ [CNPJ]. Encarregado de dados: [NOME], [EMAIL].' },
  { id: 'dados', title: 'Quais dados tratamos', text: 'Dados de cadastro da empresa e dos usuários, dados de vendas e estoque que a loja registra, dados de consumidores informados na NFC-e e o certificado digital A1 da empresa.' },
  { id: 'finalidade', title: 'Para que usamos', text: 'Prestar o serviço, emitir os documentos fiscais pedidos pela loja, dar suporte e cumprir obrigações legais.' },
  { id: 'compartilhamento', title: 'Com quem compartilhamos', text: 'SEFAZ (emissão da NFC-e), provedor de hospedagem no Brasil e armazenamento de backup. Não vendemos dados.' },
  { id: 'seguranca', title: 'Segurança e retenção', text: 'Certificados e segredos guardados criptografados; backup diário. Prazos de guarda conforme a legislação fiscal.' },
  { id: 'direitos', title: 'Seus direitos (LGPD)', text: 'Acesso, correção, exclusão, portabilidade e revogação de consentimento, pelo e-mail [EMAIL].' },
];

export default function PrivacidadePage() {
  return (
    <LegalPage
      title="Política de privacidade"
      intro="Modelo de estrutura. O texto final precisa ser revisado por um advogado antes do lançamento. A página de Termos de uso usa o mesmo layout."
      sections={sections}
    />
  );
}
