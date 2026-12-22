import * as forge from 'node-forge';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { FiscalXmlSignerService } from './fiscal-xml-signer.service';

function selfSignedPfx(pass: string): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date(Date.now() + 86400000);
  const attrs = [{ name: 'commonName', value: 'test' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey);
  const der = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], pass)).getBytes();
  return Buffer.from(der, 'binary');
}

describe('FiscalXmlSignerService', () => {
  it('places Signature after infNFeSupl and references only infNFe', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sig-'));
    writeFileSync(join(dir, 'c.p12'), selfSignedPfx('pw'));
    process.env.SECURE_FILES_ROOT = dir;
    const service = new FiscalXmlSignerService(
      { findOne: async () => ({ secureFileRef: 'c.p12', encryptedPassphrase: 'x' }) } as never,
      { decrypt: () => 'pw' } as never,
    );
    const xml =
      '<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe1"><ide/></infNFe>' +
      '<infNFeSupl><qrCode><![CDATA[u]]></qrCode><urlChave>k</urlChave></infNFeSupl></NFe></enviNFe>';
    const signed = await service.sign(xml, 't', 'e');
    expect(signed.indexOf('<Signature')).toBeGreaterThan(signed.indexOf('</infNFeSupl>'));
    expect(signed.indexOf('</NFe>')).toBeGreaterThan(signed.indexOf('</Signature>'));
    expect(signed).toContain(`<Reference URI="#NFe1">`);
  });

  it('signs infDPS (NFS-e) with an enveloped reference to its Id and no ds: prefix', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sig-'));
    writeFileSync(join(dir, 'c.p12'), selfSignedPfx('pw'));
    process.env.SECURE_FILES_ROOT = dir;
    const service = new FiscalXmlSignerService(
      { findOne: async () => ({ secureFileRef: 'c.p12', encryptedPassphrase: 'x' }) } as never,
      { decrypt: () => 'pw' } as never,
    );
    const xml = '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infDPS Id="DPS123"><tpAmb>2</tpAmb></infDPS></DPS>';
    const signed = await service.sign(xml, 't', 'e', 'infDPS');
    expect(signed).toContain('<Reference URI="#DPS123">');
    expect(signed).not.toContain('<ds:');
    expect(signed.indexOf('<Signature')).toBeGreaterThan(signed.indexOf('</infDPS>'));
    expect(signed.indexOf('</DPS>')).toBeGreaterThan(signed.indexOf('</Signature>'));
    expect(signed).toContain('rsa-sha256');
  });
});
