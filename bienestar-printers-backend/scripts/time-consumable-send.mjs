/**
 * Cronometra el flujo real de solicitud de consumibles contra una impresora.
 * Replica la lógica de waitForPanelRender / captura / PDF / SMTP del servicio.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer';
import nodemailer from 'nodemailer';
import snmp from 'net-snmp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    env[line.slice(0, i)] = line.slice(i + 1).replace(/^["']|["']$/g, '');
  }
  return env;
}

const mark = (label, t0) => {
  const ms = Date.now() - t0;
  console.log(`[${ms.toString().padStart(6)} ms] ${label}`);
  return ms;
};

async function readFramesSnapshot(page) {
  let text = '';
  let pendingImages = 0;
  for (const frame of page.frames()) {
    try {
      const frameData = await frame.evaluate(() => {
        if (document.readyState === 'loading' || !document.body) {
          return { text: '', pendingImages: 1 };
        }
        return {
          text: document.body.innerText.replace(/\s+/g, ' ').trim(),
          pendingImages: Array.from(document.images).filter((image) => !image.complete)
            .length,
        };
      });
      text += frameData.text;
      pendingImages += frameData.pendingImages;
    } catch {
      pendingImages += 1;
    }
  }
  return { text, pendingImages };
}

async function waitForPanelRender(page, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  const minTextLength = 120;
  const requiredStableChecks = 3;
  let lastLength = -1;
  let stableChecks = 0;
  let polls = 0;

  while (Date.now() < deadline) {
    polls += 1;
    const snapshot = await readFramesSnapshot(page);
    const hasData =
      snapshot.text.length >= minTextLength && /\d/.test(snapshot.text);

    if (hasData && snapshot.pendingImages === 0) {
      stableChecks =
        snapshot.text.length === lastLength ? stableChecks + 1 : 0;
      if (stableChecks >= requiredStableChecks) {
        try {
          await page.evaluate(async () => {
            await document.fonts?.ready;
          });
        } catch {
          /* ignore */
        }
        await new Promise((r) => setTimeout(r, 2000));
        return { ok: true, polls, textLen: snapshot.text.length };
      }
    } else {
      stableChecks = 0;
    }
    lastLength = snapshot.text.length;
    await new Promise((r) => setTimeout(r, 750));
  }
  return { ok: false, polls, textLen: lastLength };
}

function readNetworkStatus(ip, community) {
  return new Promise((resolve) => {
    const fallback = { subnetMask: 'N/D', gateway: 'N/D', hostname: 'N/D' };
    const session = snmp.createSession(ip, community || 'public', {
      version: snmp.Version2c,
      timeout: 3000,
      retries: 1,
    });
    const oids = [
      `1.3.6.1.2.1.4.20.1.3.${ip}`,
      '1.3.6.1.2.1.4.21.1.7.0.0.0.0',
      '1.3.6.1.2.1.1.5.0',
    ];
    session.get(oids, (error, varbinds) => {
      session.close();
      if (error || !varbinds) return resolve(fallback);
      const valueAt = (index) => {
        const vb = varbinds[index];
        if (!vb || snmp.isVarbindError(vb)) return 'N/D';
        return String(vb.value);
      };
      resolve({
        subnetMask: valueAt(0),
        gateway: valueAt(1),
        hostname: valueAt(2),
      });
    });
  });
}

const ip = process.argv[2] || '10.101.21.4';
const skipMail = process.argv.includes('--skip-mail');
const env = loadEnv();
const totalStart = Date.now();
const timings = {};

console.log(`=== Timing solicitud consumibles IP=${ip} skipMail=${skipMail} ===`);

// 1) SNMP network
let t = Date.now();
const networkStatus = await readNetworkStatus(ip, env.SNMP_COMMUNITY);
timings.snmpNetwork = mark(`SNMP red → ${JSON.stringify(networkStatus)}`, t);

// 2) Launch Chrome
t = Date.now();
const executablePath = env.PUPPETEER_EXECUTABLE_PATH || '/usr/bin/google-chrome';
const browser = await puppeteer.launch({
  headless: true,
  executablePath,
  acceptInsecureCerts: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--ignore-certificate-errors'],
});
timings.chromeLaunch = mark(`Chrome launch (${executablePath})`, t);

let screenshot;
let statusPagePdf;
let renderValidated = false;

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1024, height: 768 });
  await page.setCacheEnabled(false);

  const panelUrls = [`https://${ip}/`, `http://${ip}/`];
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts && !renderValidated; attempt++) {
    const panelUrl = panelUrls[(attempt - 1) % panelUrls.length];
    t = Date.now();
    try {
      console.log(`--- intento ${attempt}: goto ${panelUrl} ---`);
      await page.goto(panelUrl, { timeout: 30000, waitUntil: 'networkidle2' });
      timings[`goto_attempt_${attempt}`] = mark(`goto networkidle2`, t);

      t = Date.now();
      const waitResult = await waitForPanelRender(page, 90000);
      timings[`waitPanel_attempt_${attempt}`] = mark(
        `waitForPanelRender ok=${waitResult.ok} polls=${waitResult.polls} textLen=${waitResult.textLen}`,
        t,
      );
      renderValidated = waitResult.ok;
      if (!renderValidated) {
        console.log(`panel sin datos estables en intento ${attempt}`);
      }
    } catch (error) {
      timings[`goto_attempt_${attempt}_error`] = mark(
        `ERROR intento ${attempt}: ${error.message}`,
        t,
      );
    }
  }

  t = Date.now();
  if (renderValidated) {
    screenshot = await page.screenshot();
    timings.screenshot = mark(`screenshot ${screenshot.length} bytes`, t);
  } else {
    timings.screenshot = mark(`screenshot OMITIDO (sin panel)`, t);
  }

  t = Date.now();
  const statusPage = await browser.newPage();
  try {
    await statusPage.setContent(
      `<html><body><h1>Página de estado SMIAB</h1><p>IP ${ip}</p><p>${JSON.stringify(networkStatus)}</p></body></html>`,
      { waitUntil: 'domcontentloaded' },
    );
    statusPagePdf = Buffer.from(
      await statusPage.pdf({ format: 'A4', printBackground: true }),
    );
    timings.pdf = mark(`PDF estado ${statusPagePdf.length} bytes`, t);
  } finally {
    await statusPage.close();
  }
} finally {
  t = Date.now();
  await browser.close();
  timings.chromeClose = mark(`Chrome close`, t);
}

const visualTotal =
  (timings.chromeLaunch || 0) +
  Object.entries(timings)
    .filter(([k]) => k.startsWith('goto_') || k.startsWith('waitPanel_'))
    .reduce((s, [, v]) => s + v, 0) +
  (timings.screenshot || 0) +
  (timings.pdf || 0) +
  (timings.chromeClose || 0);

console.log(`--- subtotal visual (aprox suma fases) ${visualTotal} ms ---`);
console.log(`--- elapsed hasta aquí ${Date.now() - totalStart} ms ---`);

if (!skipMail) {
  t = Date.now();
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: false,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });

  const verifyStart = Date.now();
  await transporter.verify();
  timings.smtpVerify = mark(`SMTP verify (${env.SMTP_HOST}:${env.SMTP_PORT})`, verifyStart);

  const sendStart = Date.now();
  const info = await transporter.sendMail({
    from: env.SMTP_FROM || env.SMTP_USER,
    to: env.SMTP_USER, // auto-prueba al mismo buzón, no al técnico
    subject: `[SMIAB TIMING] Prueba envío ${ip} ${new Date().toISOString()}`,
    text: `Prueba de timing. Panel ok=${renderValidated}. No es una solicitud real.`,
    html: `<p>Prueba de timing. Panel ok=${renderValidated}.</p>${
      screenshot
        ? '<p>Adjunto captura.</p><img src="cid:screenshot" style="max-width:100%"/>'
        : '<p>Sin captura.</p>'
    }`,
    attachments: [
      ...(screenshot
        ? [
            {
              filename: 'panel.png',
              content: screenshot,
              cid: 'screenshot',
            },
          ]
        : []),
      ...(statusPagePdf
        ? [
            {
              filename: 'estado.pdf',
              content: statusPagePdf,
              contentType: 'application/pdf',
            },
          ]
        : []),
    ],
  });
  timings.smtpSend = mark(`SMTP sendMail messageId=${info.messageId}`, sendStart);
  timings.smtpTotal = mark(`SMTP verify+send total`, t);
}

timings.total = mark(`TOTAL proceso`, totalStart);

console.log('\n=== RESUMEN ms ===');
console.log(JSON.stringify(timings, null, 2));
console.log(`\nrenderValidated=${renderValidated}`);
console.log(`Axios front timeout actual = 120000 ms`);
console.log(
  `Margen frente al timeout front = ${120000 - timings.total} ms (${timings.total > 120000 ? 'EXCEDE' : 'OK'})`,
);
