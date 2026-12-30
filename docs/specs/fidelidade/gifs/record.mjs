// Records the Fidelidade demo GIFs from screenshots (no ffmpeg on this machine).
// usage: node rec.mjs <outDir> [flow...]
import { chromium } from 'playwright-core';
import gifenc from 'gifenc';
import { PNG } from 'pngjs';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const { GIFEncoder, quantize, applyPalette } = gifenc;
const OUT = process.argv[2];
const ONLY = process.argv.slice(3);
const WEB = process.env.WEB || 'http://localhost:3111';
const API = process.env.API || 'http://localhost:3110/api';
const IA = API.replace(/\/api$/, '') + '/internal/admin/v1';
const PSQL = 'psql postgresql://postgres:postgres@localhost:55432/erp_fidelidade_dev -tAc';
const sql = (q) => execSync(`${PSQL} "${q.replace(/"/g, '\\"')}"`).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Rec {
  constructor(page, name) { this.page = page; this.name = name; this.frames = []; }
  async snap(holdMs = 900) {
    await sleep(250);
    const buf = await this.page.screenshot();
    this.frames.push({ png: PNG.sync.read(buf), delay: holdMs });
    if (process.env.DUMP) { fs.mkdirSync(path.join(OUT, "frames"), { recursive: true }); fs.writeFileSync(path.join(OUT, "frames", `${this.name}-${this.frames.length}.png`), buf); }
  }
  save() {
    const gif = GIFEncoder();
    for (const { png, delay } of this.frames) {
      const palette = quantize(png.data, 256);
      gif.writeFrame(applyPalette(png.data, palette), png.width, png.height, { palette, delay });
    }
    gif.finish();
    fs.writeFileSync(path.join(OUT, `${this.name}.gif`), gif.bytes());
    console.log(`${this.name}.gif  ${this.frames.length} frames`);
  }
}

async function login(page, email) {
  await page.goto(`${WEB}/login`);
  await page.getByPlaceholder('admin@example.com').fill(email);
  await page.getByPlaceholder('••••••').fill('Demo@123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

async function typeSlow(rec, locator, text) {
  await locator.click();
  for (const ch of text) { await locator.pressSequentially(ch, { delay: 40 }); }
  await rec.snap(700);
}

// Dev-only internal token, read from the backend .env (never printed).
const envFile = process.env.BACKEND_ENV;
const iaToken = envFile ? /^ADMIN_INTERNAL_TOKEN=(.+)$/m.exec(fs.readFileSync(envFile, 'utf8'))?.[1] : null;
const ia = (p) => fetch(`${IA}${p}`, { headers: { Authorization: `Bearer ${iaToken}`, 'X-Admin-Actor': 'gif@softv.test' } });
const SHOP = { latitude: -19.9245, longitude: -43.9352 };
const card = (html) => `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;font-family:-apple-system,Helvetica,Arial;background:#f8fafc">${html}</body></html>`;

const flows = {
  // CONTRACT v1.3: printed QR + customer card; the shop runs no UI.
  async '06-v13-qr-impresso'(ctx, browser) {
    const slug = 'cafe-fidelidade';
    const tid = sql(`SELECT id FROM tenants WHERE slug='${slug}'`);
    const plan = sql(`SELECT p.slug FROM tenant_subscriptions s JOIN plans p ON p.id=s."planId" WHERE s."tenantId"='${tid}'`);
    const prog = await (await ia(`/tenants/${tid}/loyalty/program`)).json();
    const pdf = Buffer.from(await (await ia(`/tenants/${tid}/loyalty/program/qr.pdf`)).arrayBuffer());
    fs.writeFileSync(path.join(OUT, 'qr-cafe.pdf'), pdf);
    execSync(`sips -s format png ${path.join(OUT, 'qr-cafe.pdf')} --out ${path.join(OUT, 'qr-cafe.png')}`, { stdio: 'ignore' });
    const qrKey = sql(`SELECT "qrKey" FROM loyalty_programs WHERE "tenantId"='${tid}'`);
    const scanUrl = `${WEB}/f?e=${slug}&q=${qrKey}`;

    // 1) the company: Fidelidade-only plan, program configured by softV in the backoffice API.
    const page0 = await ctx.newPage();
    const r = new Rec(page0, '06-v13-qr-impresso');
    const p = prog.program;
    await page0.setContent(card(`<div style="padding:22px"><p style="color:#64748b;margin:0">softV backoffice → Caixa</p>
      <h2 style="margin:6px 0 14px">Café da Praça</h2>
      <p>Plano: <b>${plan}</b> (só Fidelidade, sem caixa nem PDV)</p>
      <p style="color:#64748b">GET …/tenants/:id/loyalty/program</p>
      <pre style="background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;font-size:12px;white-space:pre-wrap">${JSON.stringify({ name: p.name, goal: p.goal, rewardDescription: p.rewardDescription, lat: p.lat, lng: p.lng, radiusM: p.radiusM, cooldownHours: p.cooldownHours, locationCheck: p.locationCheck }, null, 1)}</pre>
      <p style="color:#64748b;font-size:13px">O estabelecimento não opera tela nenhuma: recebe só o QR impresso.</p></div>`));
    await r.snap(3500);
    // 2) the printed QR (qr.pdf from the backoffice API).
    const img = fs.readFileSync(path.join(OUT, 'qr-cafe.png')).toString('base64');
    await page0.setContent(card(`<div style="padding:16px;text-align:center"><p style="color:#64748b;margin:4px">QR impresso no balcão (qr.pdf)</p>
      <img src="data:image/png;base64,${img}" style="width:350px;box-shadow:0 4px 18px #0003"/></div>`));
    await r.snap(3500);

    // 3) the customer scans, enrolls and scores (geolocation mocked at the shop).
    const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, locale: 'pt-BR', geolocation: SHOP, permissions: ['geolocation'] });
    await hideDevOverlay(phone);
    const pg = await phone.newPage();
    r.page = pg;
    await pg.goto(scanUrl);
    await pg.getByLabel('Seu celular').waitFor(); await r.snap(1500);
    await typeSlow(r, pg.getByLabel('Seu celular'), '31966660007');
    await pg.getByRole('button', { name: 'Pontuar' }).click();
    await pg.getByLabel('Nome', { exact: true }).waitFor(); await r.snap(1500);
    await typeSlow(r, pg.getByLabel('Nome', { exact: true }), 'Clara Dias');
    await pg.locator('input[type=checkbox]').check(); await r.snap(700);
    await pg.getByRole('button', { name: 'Criar cartão e pontuar' }).click();
    await pg.getByText('+1 ponto!').waitFor(); await sleep(600); await r.snap(3000);
    // 4) a second scan right away: cooldown.
    await pg.goto(scanUrl);
    await pg.getByText('Você já pontuou agora há pouco').waitFor(); await r.snap(3000);
    await phone.close();

    // 5) a photo of the QR sent to someone far away: location check blocks.
    const far = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, locale: 'pt-BR', geolocation: { latitude: -19.97, longitude: -43.95 }, permissions: ['geolocation'] });
    await hideDevOverlay(far);
    const fp = await far.newPage(); r.page = fp;
    await fp.goto(scanUrl);
    await fp.getByText('Você parece longe da loja').waitFor(); await r.snap(3000);
    await far.close();

    // 5b) location permission denied: pt-BR help + "Tentar de novo".
    const denied = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
    await hideDevOverlay(denied);
    const dp = await denied.newPage(); r.page = dp;
    await dp.goto(scanUrl);
    await dp.getByText('Como permitir a localização').waitFor({ timeout: 20000 }); await r.snap(3500);
    await denied.close();

    // 6) self-redeem with the receipt, from Bruno's phone (his card cookie; 10/10 points).
    const ana = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, locale: 'pt-BR' });
    await hideDevOverlay(ana);
    const token = sql(`SELECT "authToken" FROM loyalty_cards WHERE "tenantId"='${tid}' AND "customerName"='Bruno Alves' AND status='active'`);
    await ana.addCookies([{ name: `lfc_${slug}`, value: token, url: API.replace(/\/api$/, ''), httpOnly: true, sameSite: 'Lax' }]);
    const ap = await ana.newPage(); r.page = ap;
    await ap.goto(`${WEB}/f/cartao?e=${slug}`);
    await ap.getByRole('button', { name: 'Resgatar agora' }).waitFor(); await r.snap(2200);
    await ap.getByRole('button', { name: 'Resgatar agora' }).click(); await sleep(500); await r.snap(1800);
    await ap.getByRole('alertdialog').getByRole('button', { name: 'Resgatar' }).click();
    await ap.getByText('RESGATADO').waitFor();
    for (let i = 0; i < 4; i++) await r.snap(700);
    await r.snap(1500);
    await ana.close();
    r.save(); await page0.close();
  },

  // Fidelidade-only company: login lands on /fidelidade, no PDV; tour of the tabs.
  async '01-empresa-so-fidelidade'(ctx) {
    const page = await ctx.newPage();
    const r = new Rec(page, '01-empresa-so-fidelidade');
    await page.goto(`${WEB}/login`); await r.snap(800);
    await login(page, 'admin@cafe-fidelidade.test');
    await page.waitForURL('**/fidelidade**'); await page.getByPlaceholder('Celular ou nome').waitFor();
    await r.snap(1800);
    const menu = page.getByRole('button', { name: /menu/i }).first();
    if (await menu.count()) { await menu.click(); await sleep(600); await r.snap(2200); await page.keyboard.press('Escape'); await sleep(400); }
    for (const tab of ['Clientes', 'Histórico', 'Métricas', 'Configurar']) {
      const t = page.getByRole('tab', { name: tab }).or(page.getByRole('link', { name: tab, exact: true })).or(page.getByRole('button', { name: tab, exact: true })).first();
      if (await t.count()) { await t.click(); await sleep(600); await r.snap(1500); }
    }
    r.save(); await page.close();
  },
  // Customer joins from the counter QR: /f?e=<slug> → web card.
  async '02-adesao'(ctx) {
    const page = await ctx.newPage();
    const r = new Rec(page, '02-adesao');
    await page.goto(`${WEB}/f?e=cafe-fidelidade`); await page.getByLabel('Nome', { exact: true }).waitFor(); await r.snap(1500);
    await typeSlow(r, page.getByLabel('Nome', { exact: true }), 'Beatriz Rocha');
    await typeSlow(r, page.getByLabel('Celular', { exact: true }), '31977770004');
    await page.locator('input[type=checkbox]').check(); await r.snap(800);
    await page.getByRole('button', { name: 'Quero meu cartão' }).click();
    await page.waitForURL('**/f/cartao**', { timeout: 15000 }); await sleep(1200);
    await r.snap(2500);
    await page.mouse.wheel(0, 500); await r.snap(2000);
    r.save(); await page.close();
  },
  // Counter operator: search by phone → credit; undo; redeem on a full card.
  async '03-credito-desfazer-resgate'(ctx) {
    const page = await ctx.newPage();
    const r = new Rec(page, '03-credito-desfazer-resgate');
    await login(page, 'caixa@cafe-fidelidade.test');
    const search = page.getByPlaceholder('Celular ou nome'); await search.waitFor(); await r.snap(1200);
    await typeSlow(r, search, '0001');
    await page.getByText('Maria Souza').first().click(); await sleep(500); await r.snap(1500);
    await page.getByRole('button', { name: /Creditar/ }).click(); await sleep(700); await r.snap(1800);
    await page.getByRole('button', { name: 'Desfazer último crédito' }).click(); await sleep(700); await r.snap(1800);
    await page.goto(`${WEB}/fidelidade`); await search.waitFor();
    await typeSlow(r, search, 'Ana');
    await page.getByText('Ana Costa').first().click(); await sleep(500); await r.snap(1500);
    await page.getByRole('button', { name: 'Resgatar prêmio' }).click(); await sleep(400); await r.snap(1500);
    await page.getByRole('alertdialog').getByRole('button').last().click(); await sleep(800); await r.snap(2200);
    r.save(); await page.close();
  },
  // Caixa + Fidelidade: a PDV sale linked to Carla credits; cancelling the sale reverses it.
  async '04-pdv-venda-e-cancelamento'(ctx) {
    const page = await ctx.newPage();
    const r = new Rec(page, '04-pdv-venda-e-cancelamento');
    await login(page, 'admin@padaria-fidelidade.test');
    const showCard = async () => {
      await page.goto(`${WEB}/fidelidade`);
      const s = page.getByPlaceholder('Celular ou nome'); await s.waitFor(); await s.fill('Carla');
      await page.getByText('Carla Mendes').first().click(); await sleep(800); await r.snap(1800);
    };
    await showCard();
    await page.goto(`${WEB}/pos`); await page.getByText('Bolo de fubá').first().waitFor(); await r.snap(1200);
    await page.getByText('Bolo de fubá').first().click(); await sleep(300);
    await page.getByText('Bolo de fubá').first().click(); await sleep(300);
    await page.getByText('Pão francês (10 un)').first().click(); await sleep(400); await r.snap(1500);
    await page.getByRole('button', { name: /Finalizar venda/ }).click(); await sleep(500);
    await page.locator('label[for=credit_card]').click();
    const cust = page.getByPlaceholder('Buscar por nome, e-mail, telefone ou documento');
    await cust.fill('Carla'); await sleep(800);
    await page.getByRole('dialog').getByRole('button', { name: /Carla Mendes/ }).click(); await sleep(300); await r.snap(1800);
    await page.getByRole('button', { name: 'Concluir venda' }).click(); await sleep(1500); await r.snap(1800);
    await showCard();
    await page.goto(`${WEB}/sales`); await sleep(1500); await r.snap(1200);
    await page.getByRole('button', { name: 'Detalhes' }).first().click(); await sleep(800); await r.snap(1500);
    await page.getByRole('button', { name: 'Cancelar venda' }).click(); await sleep(400); await r.snap(1500);
    await page.getByRole('alertdialog').getByRole('button').last().click(); await sleep(1200); await r.snap(1800);
    await showCard();
    r.save(); await page.close();
  },
  // Module turned off: the panel and the public enrollment page block.
  async '05-modulo-desligado'(ctx) {
    const page = await ctx.newPage();
    const r = new Rec(page, '05-modulo-desligado');
    const tid = sql(`SELECT id FROM tenants WHERE slug='padaria-fidelidade'`);
    await login(page, 'admin@padaria-fidelidade.test');
    await page.goto(`${WEB}/fidelidade`); await page.getByPlaceholder('Celular ou nome').waitFor(); await r.snap(1500);
    sql(`UPDATE tenant_modules SET enabled=false WHERE "tenantId"='${tid}' AND module='fidelidade'`);
    await sleep(31000); // EntitlementsService cache TTL (a direct DB write does not invalidate it)
    await page.reload(); await sleep(2000); await r.snap(2500);
    await page.goto(`${WEB}/f?e=padaria-fidelidade`); await sleep(2000); await r.snap(2500);
    sql(`UPDATE tenant_modules SET enabled=true WHERE "tenantId"='${tid}' AND module='fidelidade'`);
    r.save(); await page.close();
  },
};

async function hideDevOverlay(ctx) {
  await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style'); st.textContent = 'nextjs-portal{display:none!important}'; document.head.appendChild(st);
  }));
}

const browser = await chromium.launch();
try {
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, fn] of Object.entries(flows)) {
    if (ONLY.length && !ONLY.some((o) => name.startsWith(o))) continue;
    const mobile = !name.startsWith('04');
    const ctx = await browser.newContext(
      mobile ? { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, locale: 'pt-BR' }
             : { viewport: { width: 1280, height: 800 }, locale: 'pt-BR' },
    );
    await hideDevOverlay(ctx);
    try { await fn(ctx, browser); }
    catch (e) {
      const p = ctx.pages()[0];
      if (p) await p.screenshot({ path: path.join(OUT, `FAIL-${name}.png`) });
      console.error(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    }
    await ctx.close();
  }
} finally { await browser.close(); }
