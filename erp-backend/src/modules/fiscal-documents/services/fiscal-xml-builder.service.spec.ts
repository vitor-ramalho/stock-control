import { FiscalXmlBuilderService } from './fiscal-xml-builder.service';
import { FiscalDocument } from '../entities/fiscal-document.entity';
import { FiscalDocumentItem } from '../entities/fiscal-document-item.entity';
import { Establishment } from '../../fiscal-config/entities/establishment.entity';
import { EstablishmentFiscalProfile } from '../../fiscal-config/entities/establishment-fiscal-profile.entity';

describe('FiscalXmlBuilderService', () => {
  const service = new FiscalXmlBuilderService();

  it('builds XML with tax and product tags for each item', () => {
    const doc = {
      id: '550e8400-e29b-41d4-a716-446655440010',
      tenantId: '550e8400-e29b-41d4-a716-446655440011',
      documentModel: 'NFCE_65',
      environment: 'HOMOLOGATION',
      series: 1,
      number: '123',
      accessKey: null,
      totalsSnapshot: {
        subtotal: 100,
        total: 100,
      },
    } as unknown as FiscalDocument;

    const items = [
      {
        lineNumber: 1,
        productId: '550e8400-e29b-41d4-a716-446655440012',
        description: 'Produto Teste',
        ncm: '22030000',
        cfop: '5102',
        cest: null,
        quantity: 2,
        unitPrice: 50,
        grossTotal: 100,
        taxSnapshot: {
          icmsOrigin: '0',
          icmsCst: '102',
          pisCst: '99',
          cofinsCst: '99',
        },
      },
    ] as unknown as FiscalDocumentItem[];

    const establishment = {
      cnpj: '12345678000190',
      legalName: 'Empresa Teste',
      cityIbgeCode: '3106200',
      cityName: 'Belo Horizonte',
      stateCode: 'MG',
      zipCode: '30110-012',
      street: 'Rua Teste',
      number: '100',
      neighborhood: 'Centro',
      contactPhone: '(31)99999-9999',
    } as Establishment;

    const profile = {
      stateRegistration: '1234567890001',
      taxRegime: 'SIMPLES_NACIONAL',
      stateCode: 'MG',
      cityIbgeCode: '3106200',
    } as unknown as EstablishmentFiscalProfile;

    const csc = { cscId: '000001', csc: 'ABC123SECRETCSC0001' };
    const xml = service.buildEmissionXml(
      doc,
      items,
      establishment,
      profile,
      csc,
    );

    expect(xml).toContain('<NCM>22030000</NCM>');
    expect(xml).toContain('<CFOP>5102</CFOP>');
    expect(xml).toContain('<ICMSSN102>');
    expect(xml).toContain('<PISOutr>');
    expect(xml).toContain('<COFINSOutr>');
    expect(xml).toContain('<cUF>31</cUF>');
    expect(xml).toContain('<cMunFG>3106200</cMunFG>');

    // model 65: infNFeSupl sits after </infNFe>
    const iInf = xml.indexOf('</infNFe>');
    const iSupl = xml.indexOf('<infNFeSupl>');
    expect(iSupl).toBeGreaterThan(iInf);
    expect(xml.indexOf('</NFe>')).toBeGreaterThan(xml.indexOf('</infNFeSupl>'));
    expect(xml).toContain(
      '<qrCode><![CDATA[https://hnfce.fazenda.mg.gov.br/portalnfce/sistema/qrcode.xhtml?p=',
    );
    expect(xml).toContain(
      '<urlChave>https://hnfce.fazenda.mg.gov.br/portalnfce</urlChave>',
    );

    // model 55: no infNFeSupl, no CSC needed
    const xml55 = service.buildEmissionXml(
      { ...doc, documentModel: 'NFE_55' } as unknown as FiscalDocument,
      items,
      establishment,
      profile,
    );
    expect(xml55).not.toContain('infNFeSupl');

    // model 65 without CSC fails clearly
    expect(() =>
      service.buildEmissionXml(doc, items, establishment, profile),
    ).toThrow(/NFCE-CONFIG.*CSC/);
  });

  it('builds query XML with access key', () => {
    const doc = {
      environment: 'PRODUCTION',
      accessKey: '31123456789012345678901234567890123456789012',
    } as FiscalDocument;

    const query = service.buildQueryXml(doc);

    expect(query).toContain('<tpAmb>1</tpAmb>');
    expect(query).toContain('<xServ>CONSULTAR</xServ>');
    expect(query).toContain(
      '<chNFe>31123456789012345678901234567890123456789012</chNFe>',
    );
  });

  describe('unit and quantity (AC25-27)', () => {
    const doc = {
      id: '550e8400-e29b-41d4-a716-446655440010',
      tenantId: '550e8400-e29b-41d4-a716-446655440011',
      documentModel: 'NFE_55',
      environment: 'HOMOLOGATION',
      series: 1,
      number: '123',
      accessKey: null,
      totalsSnapshot: { subtotal: 13.97, total: 13.97 },
    } as unknown as FiscalDocument;
    const establishment = {
      cnpj: '12345678000190',
      legalName: 'Empresa Teste',
      cityIbgeCode: '3106200',
      cityName: 'Belo Horizonte',
      stateCode: 'MG',
      zipCode: '30110-012',
      street: 'Rua Teste',
      number: '100',
      neighborhood: 'Centro',
    } as Establishment;
    const profile = {
      stateRegistration: '1234567890001',
      taxRegime: 'SIMPLES_NACIONAL',
      stateCode: 'MG',
      cityIbgeCode: '3106200',
    } as unknown as EstablishmentFiscalProfile;
    const build = (item: object) =>
      service
        .buildEmissionXml(
          doc,
          [
            {
              lineNumber: 1,
              productId: 'p1',
              description: 'Queijo',
              ncm: '04069090',
              cfop: '5102',
              taxSnapshot: {},
              ...item,
            },
          ] as unknown as FiscalDocumentItem[],
          establishment,
          profile,
        )
        .replace(/>\s+</g, '><');
    const field = (xml: string, tag: string) =>
      Number(xml.match(new RegExp(`<${tag}>([^<]*)</${tag}>`))![1]);

    it('KG line: uCom/uTrib KG, fractional qCom/qTrib, unit price kept', () => {
      const xml = build({
        unit: 'KG',
        quantity: 0.35,
        unitPrice: 39.9,
        grossTotal: 13.97,
      });
      expect(xml).toContain('<uCom>KG</uCom><qCom>0.3500</qCom>');
      expect(xml).toContain('<uTrib>KG</uTrib><qTrib>0.3500</qTrib>');
      expect(xml).toContain('<vUnCom>39.9000</vUnCom>');
      expect(xml).toContain('<vProd>13.97</vProd>');
    });

    it('price-label line: vUnCom = vProd / qCom so rule 629 holds', () => {
      const xml = build({
        unit: 'KG',
        quantity: 0.35,
        unitPrice: 39.9,
        grossTotal: 13.96,
      });
      expect(xml).toContain('<vUnCom>39.8857142857</vUnCom>');
      expect(xml).toContain('<vUnTrib>39.8857142857</vUnTrib>');
      const diff = Math.abs(
        Math.round(field(xml, 'qCom') * field(xml, 'vUnCom') * 100) / 100 -
          field(xml, 'vProd'),
      );
      expect(diff).toBeLessThanOrEqual(0.01);
    });

    it('trims trailing zeros of a derived unit value', () => {
      const xml = build({
        unit: 'KG',
        quantity: 0.5,
        unitPrice: 41,
        grossTotal: 20,
      });
      expect(xml).toContain('<vUnCom>40</vUnCom>');
    });

    it('items without a unit snapshot (pre-migration) keep UN', () => {
      const xml = build({ quantity: 2, unitPrice: 50, grossTotal: 100 });
      expect(xml).toContain('<uCom>UN</uCom><qCom>2.0000</qCom>');
      expect(xml).toContain('<vUnCom>50.0000</vUnCom>');
    });
  });
});
