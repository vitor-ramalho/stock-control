import { FiscalEnvironment } from '../fiscal-config/enums/fiscal.enums';
import {
  buildCancelEvent,
  buildDps,
  DpsConfig,
  DpsInput,
} from './nfse-dps.builder';
import { NfseConfigError } from './nfse.constants';

const baseConfig: DpsConfig = {
  municipalRegistration: '123456',
  defaultCTribNac: '010701',
  defaultCNbs: null,
  defaultServiceDescription: null,
  opSimpNac: 3,
  regApTribSN: 1,
  issRetido: false,
  aliquotaIss: null,
  dpsSerie: '1',
};

const input = (
  config: Partial<DpsConfig> = {},
  extra: Partial<DpsInput> = {},
): DpsInput => ({
  order: {
    total: 150.5,
    itemDescriptions: ['Manutenção & reparo', 'Troca de peça'],
    customer: {
      name: 'Cliente Ltda',
      document: '12.345.678/0001-95',
      email: 'a@b.com',
      phone: '(31) 99999-0000',
    },
  },
  establishment: { cnpj: '57411441000101', cityIbgeCode: '3149309' },
  config: { ...baseConfig, ...config },
  environment: FiscalEnvironment.HOMOLOGATION,
  nDPS: 42,
  now: new Date('2026-12-22T01:30:00Z'), // 2026-12-21 22:30 in BRT
  ...extra,
});

describe('buildDps', () => {
  it('builds the 45-char DPS Id: DPS + cLocEmi + tpInsc(2) + CNPJ + serie(5) + nDPS(15)', () => {
    const { id, xml } = buildDps(input());
    expect(id).toBe(
      'DPS' + '3149309' + '2' + '57411441000101' + '00001' + '000000000000042',
    );
    expect(id).toHaveLength(45);
    expect(xml).toContain(`<infDPS Id="${id}">`);
  });

  it('emits layout 1.02 elements in order, in BRT, tpAmb 2 for homologation', () => {
    const { xml } = buildDps(input());
    const order = [
      '<tpAmb>2',
      '<dhEmi>2026-12-21T22:30:00-03:00',
      '<verAplic>softV-1.0',
      '<serie>1<',
      '<nDPS>42<',
      '<dCompet>2026-12-21',
      '<tpEmit>1',
      '<cLocEmi>3149309',
      '<prest>',
      '<toma>',
      '<serv>',
      '<valores>',
    ].map((t) => xml.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(xml).toContain('<tpAmb>2</tpAmb>');
    expect(xml).not.toContain(' xmlns:');
  });

  it('uses tpAmb 1 in production and escapes XML text', () => {
    const { xml } = buildDps(
      input({}, { environment: FiscalEnvironment.PRODUCTION }),
    );
    expect(xml).toContain('<tpAmb>1</tpAmb>');
    expect(xml).toContain('Manutenção &amp; reparo; Troca de peça');
  });

  it('fills prest, taker (CNPJ), service and value', () => {
    const { xml } = buildDps(input());
    expect(xml).toContain('<prest><CNPJ>57411441000101</CNPJ><IM>123456</IM>');
    expect(xml).toContain(
      '<toma><CNPJ>12345678000195</CNPJ><xNome>Cliente Ltda</xNome><fone>31999990000</fone><email>a@b.com</email></toma>',
    );
    expect(xml).toContain(
      '<locPrest><cLocPrestacao>3149309</cLocPrestacao></locPrest>',
    );
    expect(xml).toContain('<cTribNac>010701</cTribNac>');
    expect(xml).toContain('<vServ>150.50</vServ>');
    expect(xml).toContain('<totTrib><indTotTrib>0</indTotTrib></totTrib>');
  });

  it('Simples (regApTribSN 1) with ISS not retained: no pAliq', () => {
    const { xml } = buildDps(input());
    expect(xml).toContain(
      '<opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN>',
    );
    expect(xml).toContain('<tpRetISSQN>1</tpRetISSQN>');
    expect(xml).not.toContain('pAliq');
  });

  it('Simples with ISS retained: pAliq required within 1.8-5', () => {
    const { xml } = buildDps(input({ issRetido: true, aliquotaIss: 2.5 }));
    expect(xml).toContain('<tpRetISSQN>2</tpRetISSQN><pAliq>2.50</pAliq>');
    expect(() =>
      buildDps(input({ issRetido: true, aliquotaIss: 1.5 })),
    ).toThrow(/1,8% e 5%/);
    expect(() =>
      buildDps(input({ issRetido: true, aliquotaIss: 5.5 })),
    ).toThrow(NfseConfigError);
    expect(() =>
      buildDps(input({ issRetido: true, aliquotaIss: null })),
    ).toThrow(NfseConfigError);
  });

  it('Simples with regApTribSN 2/3 (ISS outside the DAS): never pAliq, even if retained', () => {
    const { xml } = buildDps(
      input({ regApTribSN: 2, issRetido: true, aliquotaIss: 3 }),
    );
    expect(xml).not.toContain('pAliq');
  });

  it('non-Simples: no pAliq and no regApTribSN', () => {
    const { xml } = buildDps(
      input({
        opSimpNac: 1,
        regApTribSN: null,
        issRetido: true,
        aliquotaIss: 3,
      }),
    );
    expect(xml).toContain(
      '<regTrib><opSimpNac>1</opSimpNac><regEspTrib>0</regEspTrib></regTrib>',
    );
    expect(xml).not.toContain('pAliq');
    expect(xml).not.toContain('regApTribSN');
  });

  it('MEI cannot retain ISS; ME/EPP needs regApTribSN', () => {
    expect(() =>
      buildDps(input({ opSimpNac: 2, regApTribSN: null, issRetido: true })),
    ).toThrow(/MEI/);
    expect(() => buildDps(input({ regApTribSN: null }))).toThrow(/regApTribSN/);
  });

  it('errors without IM, cTribNac, city or valid serie', () => {
    expect(() => buildDps(input({ municipalRegistration: null }))).toThrow(
      /Inscrição municipal/,
    );
    expect(() => buildDps(input({ defaultCTribNac: '0107' }))).toThrow(
      /cTribNac/,
    );
    expect(() =>
      buildDps(
        input(
          {},
          { establishment: { cnpj: '57411441000101', cityIbgeCode: null } },
        ),
      ),
    ).toThrow(/IBGE/);
    expect(() => buildDps(input({ dpsSerie: '50000' }))).toThrow(/Série/);
  });

  it('omits toma when the customer has no valid CPF/CNPJ; uses CPF for 11 digits', () => {
    const none = buildDps(
      input(
        {},
        {
          order: {
            total: 10,
            itemDescriptions: ['x'],
            customer: { name: 'Fulano', document: null },
          },
        },
      ),
    );
    expect(none.xml).not.toContain('<toma>');
    const cpf = buildDps(
      input(
        {},
        {
          order: {
            total: 10,
            itemDescriptions: ['x'],
            customer: { name: 'Fulano', document: '123.456.789-09' },
          },
        },
      ),
    );
    expect(cpf.xml).toContain(
      '<toma><CPF>12345678909</CPF><xNome>Fulano</xNome></toma>',
    );
  });

  it('falls back to the default service description', () => {
    const { xml } = buildDps(
      input(
        { defaultServiceDescription: 'Serviço padrão' },
        { order: { total: 10, itemDescriptions: [] } },
      ),
    );
    expect(xml).toContain('<xDescServ>Serviço padrão</xDescServ>');
  });
});

describe('buildCancelEvent', () => {
  it('builds the 101101 pedRegEvento with the PRE Id', () => {
    const chave = '3'.repeat(50);
    const { xml, id } = buildCancelEvent({
      chaveAcesso: chave,
      cnpj: '57411441000101',
      environment: FiscalEnvironment.HOMOLOGATION,
      reason: 9,
      justification: 'Cancelamento de teste',
      now: new Date('2026-12-22T01:30:00Z'),
    });
    expect(id).toBe(`PRE${chave}101101001`);
    expect(xml).toContain(
      '<e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>9</cMotivo><xMotivo>Cancelamento de teste</xMotivo></e101101>',
    );
    expect(xml).toContain(`<chNFSe>${chave}</chNFSe>`);
  });
});
