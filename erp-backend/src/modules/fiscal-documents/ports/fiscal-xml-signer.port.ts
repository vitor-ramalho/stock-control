/** Element carrying the Id that the enveloped signature references. */
export type FiscalSignedElement = 'infNFe' | 'infDPS' | 'infPedReg';

export abstract class FiscalXmlSigner {
  abstract sign(
    xml: string,
    tenantId: string,
    establishmentId: string,
    reference?: FiscalSignedElement,
  ): Promise<string>;
}
