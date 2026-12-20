import { certificateSection, certificateTitle, contributionTotal, signerTitles, type CertificateRequest } from '@/lib/certificate-policy';
import { signatureHeight, signatureImageSource, signaturePaths, signatureWidth, type HandwrittenSignature } from '@/lib/handwritten-signature';
import { publicCertificate, readCertificate } from '@/lib/certificate-store';

export const dynamic = 'force-dynamic';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; font-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
};

function escape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function signature(value?: HandwrittenSignature) {
  if (!value) return '';
  if (!Array.isArray(value)) return `<img class="handwritten" src="${signatureImageSource(value)}" alt="">`;
  return `<svg class="handwritten" viewBox="0 0 ${signatureWidth} ${signatureHeight}" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
    ${signaturePaths(value).map(path => `<path d="${path}"/>`).join('')}</svg>`;
}

const issuer = 'Open Medical Library of Thailand';
const contributionFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });
const wordmarkTints = {
  bronze: [235, 207, 191],
  silver: [220, 232, 242],
  gold: [243, 224, 170],
};

function wordmark(tier?: keyof typeof wordmarkTints) {
  const tint = tier ? wordmarkTints[tier] : [219, 228, 242];
  // The source mark uses #767676 for THAI and black for OML. Map black to white and gray to the tier tint.
  const channels = ['R', 'G', 'B'].map((channel, index) =>
    `<feFunc${channel} type="linear" slope="${(tint[index] - 255) / 118}" intercept="1"/>`).join('');
  return `<span class="logo" aria-hidden="true">
    <svg class="wordmark" viewBox="0 0 48 48">
      <filter id="wordmark-tint" color-interpolation-filters="sRGB"><feComponentTransfer>${channels}</feComponentTransfer></filter>
      <image href="/logo.svg" width="48" height="48" filter="url(#wordmark-tint)"/>
    </svg>
  </span>`;
}

function sectionScope(scope: string) {
  const { section, division } = certificateSection(scope);
  return division
    ? `in the <strong>${escape(section)}</strong> section of the ${escape(division)} Division`
    : `in <strong>${escape(section)}</strong>`;
}

function citation(award: CertificateRequest, total: number) {
  if ('tier' in award) {
    const scope = award.type === 'author_section' ? `<br>${sectionScope(award.scope)}` : ' across the library';
    return `<p class="citation">is awarded by the ${issuer}<br>
      for <strong>${contributionFormat.format(total)} significant article contributions</strong>${scope}.</p>`;
  }

  let scope = 'across the library';
  if (award.type === 'division_editor') scope = `to the ${escape(award.scope)} Division`;
  if (award.type === 'section_editor') {
    const { section } = certificateSection(award.scope);
    scope = `to the ${escape(section)} section`;
  }
  return `<p class="citation">The ${issuer} gratefully acknowledges<br>
    your significant editorial contributions ${scope}.</p>`;
}

function html(body: string, status: number) {
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ThaiOML certificate verification</title>
<style>
  @font-face {font-family: "Certificate Serif"; src: url("/certificates/fonts/NotoSerifDisplay-Regular.woff2") format("woff2"); font-display: swap}
  @font-face {font-family: "Certificate Sans"; src: url("/certificates/fonts/NotoSans-Regular.woff2") format("woff2"); font-display: swap}
  @font-face {font-family: "Certificate Sans"; src: url("/certificates/fonts/NotoSans-Bold.woff2") format("woff2"); font-weight: 700; font-display: swap}
  :root {color-scheme: light; font: 1rem/1.5 "Certificate Sans",system-ui,sans-serif; color: #20232a; background: #f1f5f9}
  * {box-sizing: border-box}
  body {margin: 0; padding: clamp(.75rem,4vw,3rem)}
  main {max-width: 70rem; margin: 0 auto}
  .certificate {
    --rail: #0f172a; --trim: #64748b; --accent: #334155; --paper: #fff; --pale: #f1f5f9;
    --shadow: #101b2f; --highlight: #34435d;
    display: grid; grid-template-columns: 24.6% minmax(0,1fr);
    min-height: 36rem; background: var(--paper); box-shadow: 0 8px 32px #0f172a14
  }
  .bronze {--rail: #78412c; --trim: #b97553; --accent: #79412d; --paper: #fcf8f4; --pale: #f7ede7; --shadow: #44261f; --highlight: #8a4f36}
  .silver {--rail: #3b526a; --trim: #9bb3c9; --accent: #3b526a; --paper: #f6f9fc; --pale: #eef3f7; --shadow: #233447; --highlight: #4b6580}
  .gold {--rail: #725313; --trim: #c7a54f; --accent: #725313; --paper: #fcf9f1; --pale: #f8f1dd; --shadow: #493513; --highlight: #85641f}
  .column {
    display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    gap: 2rem; padding: 2.6rem .85rem 3.8rem; text-align: center;
    background: var(--rail); color: white; border-inline-end: .25rem solid var(--trim)
  }
  .logo {
    display: grid; place-items: center; margin: 0 auto; width: min(100%, 12rem); aspect-ratio: 1;
    border-radius: .7rem; background: linear-gradient(45deg,var(--shadow),var(--highlight))
  }
  .wordmark {display: block; width: 87%; height: auto; transform: translate(1.35%,-.55%)}
  .issuer {
    width: fit-content; max-width: 100%; margin: .75rem auto 0; padding-top: .75rem;
    border-top: 1px solid var(--trim); font-weight: 700; line-height: 1.4
  }
  .kind {display: block; margin-top: 1.6rem}
  .label {font-size: .68rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase}
  .column time {display: block; margin-top: .35rem; font-size: .875rem}
  .content {display: flex; flex-direction: column; min-width: 0; padding: 3.6rem clamp(1.5rem,7.5vw,5.5rem)}
  .award-details {margin-top: auto}
  h1 {
    font: 400 clamp(2.5rem,7.5vw,5.85rem)/1.08 "Certificate Serif",Georgia,serif;
    margin: 0 0 .85rem; overflow-wrap: anywhere
  }
  .award {color: var(--accent); font-size: clamp(1.25rem,3vw,2.08rem); font-weight: 700; line-height: 1.2; margin: 0; overflow-wrap: anywhere}
  .citation {margin: .65rem 0 0; color: #4c5260; font-size: 1rem; overflow-wrap: anywhere}
  .citation strong {color: var(--accent)}
  .approvals {border-top: 1px solid #b8b6bc; margin-top: 2.6rem; padding-top: 1.6rem}
  .signers {display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: .75rem 1.5rem; list-style: none; margin: 0; padding: 0}
  .signers li {min-width: 0; overflow-wrap: anywhere}
  .signers strong,.rank {display: block; font-size: .9rem}
  .rank {color: #4c5260; font-size: .8rem}
  .handwritten {display: block; width: min(100%, 8.5rem); aspect-ratio: 16 / 5; object-fit: contain; color: var(--accent)}
  .verification {margin-top: 1.9rem}
  .status {display: inline-block; padding: .2rem .55rem; margin: 0 0 .4rem; border-radius: .2rem; background: var(--pale); color: var(--accent); font-size: .75rem; font-weight: 700}
  .revoked {background: #fef2f2; color: #991b1b}
  .verification a {display: block; color: #4c5260; font: .75rem/1.5 ui-monospace,monospace; overflow-wrap: anywhere}
  .screen {font-size: .875rem; color: #475569; margin: 1rem 0 0}
  .screen a {color: #1e293b}
  .message {background: white; padding: 2rem}
  .message h1 {font-size: 2rem}
  @media screen and (max-width: 38rem) {
    .certificate {grid-template-columns: 1fr; min-height: 0}
    .column {flex-direction: row; flex-wrap: wrap; align-items: flex-end; gap: 1rem; padding: 1.25rem; border-inline-end: 0; border-bottom: .25rem solid var(--trim)}
    .logo {width: 6rem}
    .kind {margin-top: .85rem}
    .content {padding: 2rem 1.2rem}
  }
  @media screen and (max-width: 25rem) {
    .signers {grid-template-columns: 1fr}
  }
  @page {size: A4 landscape; margin: 0}
  @media print {
    :root,body {background: white}
    body {padding: 0}
    main {max-width: none}
    .certificate {
      print-color-adjust: exact; -webkit-print-color-adjust: exact;
      grid-template-columns: 73mm minmax(0,1fr); min-height: 209.8mm; box-shadow: none; break-inside: avoid
    }
    .column {padding: 12.8mm 5mm 29mm; border-inline-end-width: 1.4mm}
    .logo {width: 51mm; border-radius: 3.2mm}
    .issuer {font-size: 12.5pt; margin-top: 4mm; padding-top: 4mm}
    .kind {font-size: 9pt; margin-top: 10mm}
    .column time {font-size: 11.5pt}
    .content {padding: 19mm 20.5mm 20mm 22mm}
    .award-details {flex: 1; display: flex; flex-direction: column; justify-content: flex-end}
    h1 {font-size: var(--print-name-size); margin-bottom: 4mm}
    .award {font-size: 25pt}
    .citation {font-size: 14.5pt; margin-top: 5mm}
    .approvals {margin-top: 11mm; padding-top: 8mm; min-height: 46mm}
    .signers strong {font-size: 11pt}
    .rank {font-size: 9.5pt}
    .handwritten {width: 36mm}
    .verification {margin-top: 6mm}
    .verification a {font-size: 8pt; text-decoration: none}
    .dense .content {padding-block: 12mm}
    .dense .award {font-size: 18pt}
    .dense .citation {font-size: 10.5pt; line-height: 1.35}
    .dense .approvals {margin-top: 6mm; padding-top: 5mm; min-height: 0}
    .dense .signers strong {font-size: 8.5pt; line-height: 1.25}
    .screen,.status:not(.revoked) {display: none}
  }
</style></head><body><main>${body}</main></body></html>`,
  { status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(request.url);
  const download = url.searchParams.get('download') === '1';
  try {
    const stored = await readCertificate(id, undefined, true);
    const certificate = stored && publicCertificate(stored);
    if (!stored || !certificate) {
      return download
        ? Response.json({ status: 'Certificate not found' }, { status: 404, headers })
        : html('<div class="message"><h1>Certificate not found</h1></div>', 404);
    }
    if (download) return Response.json(certificate, { headers: { ...headers,
      'Content-Disposition': `attachment; filename="thaioml-${id}.json"` } });
    const { award, status, issuedAt, signers } = certificate;
    const { request: selection } = award;
    const tier = 'tier' in selection ? selection.tier : undefined;
    const title = certificateTitle(selection);
    const nameSize = Math.max(17, Math.min(70, Math.floor(1450 / Array.from(award.recipient).length)));
    const dense = award.recipient.length > 96 || ('scope' in selection && selection.scope.length > 110)
      || signers.some(signer => signer.name.length > 120);
    const verificationUrl = new URL(`/certificates/${id}`, url.origin).href;
    const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'Asia/Bangkok' }).format(new Date(issuedAt));
    return html(`<article class="certificate${tier ? ` ${tier}` : ''}${dense ? ' dense' : ''}">
<header class="column">
  <div>
    ${wordmark(tier)}
    <p class="issuer">Open Medical<br>Library of Thailand</p>
    <span class="label kind">Certificate of<br>${tier ? 'recognition' : 'appreciation'}</span>
  </div>
  <div><span class="label">Issued</span><time datetime="${escape(issuedAt)}">${escape(date)}</time></div>
</header>
<div class="content">
  <div class="award-details">
    <h1 style="--print-name-size: ${nameSize}pt">${escape(award.recipient)}</h1>
    <p class="award">${escape(title)}</p>
    ${citation(selection, contributionTotal(stored.record.evidence))}
  </div>
  <section class="approvals" aria-label="Approved by">
    <ul class="signers">${signers.map((signer, index) =>
      `<li>${signature(stored.record.approvals[index].handwritten)}<strong>${escape(signer.name)}</strong><span class="rank">${signerTitles[signer.rank]}</span></li>`).join('')}</ul>
  </section>
  <div class="verification">
    <p class="status${status === 'Revoked' ? ' revoked' : ''}">${status}</p>
    <a href="${escape(verificationUrl)}">${escape(verificationUrl)}</a>
  </div>
</div>
</article>
<p class="screen">Use your browser’s Print command to save a PDF.
<a href="?download=1">Download signed JSON</a> · <a href="/certificates/keys">Trusted public keys</a></p>`, 200);
  } catch {
    return download
      ? Response.json({ status: 'Verification unavailable' }, { status: 503, headers })
      : html('<div class="message"><h1>Verification unavailable</h1><p>Please try again later.</p></div>', 503);
  }
}
