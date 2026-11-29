const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

export interface MailContent {
  subject: string;
  html: string;
  text: string;
}

/**
 * Plain, table-free email layout that renders the same in Gmail, Outlook and
 * Apple Mail. Every template also ships a text part for spam scoring.
 */
export function layout(opts: {
  subject: string;
  heading: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footnote?: string;
}): MailContent {
  const body = opts.paragraphs
    .map((p) => `<p style="margin:0 0 14px">${esc(p)}</p>`)
    .join('');
  const button = opts.action
    ? `<p style="margin:22px 0"><a href="${esc(opts.action.url)}" style="background:#14532d;color:#fff;text-decoration:none;padding:11px 18px;border-radius:4px;display:inline-block;font-weight:600">${esc(opts.action.label)}</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f2ec;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1b18">
<div style="max-width:560px;margin:0 auto;padding:32px 20px">
<div style="font-weight:700;letter-spacing:.04em;font-size:13px;text-transform:uppercase;color:#14532d;margin-bottom:24px">ChargeHub</div>
<div style="background:#fff;border:1px solid #e3dfd3;padding:28px 26px;font-size:15px;line-height:1.55">
<h1 style="font-size:20px;margin:0 0 16px">${esc(opts.heading)}</h1>${body}${button}
${opts.footnote ? `<p style="margin:18px 0 0;font-size:13px;color:#6b675c">${esc(opts.footnote)}</p>` : ''}
</div>
<p style="font-size:12px;color:#8a857a;margin-top:18px">You are receiving this because you have a ChargeHub account.</p>
</div></body></html>`;
  const text = [
    opts.heading,
    '',
    ...opts.paragraphs,
    opts.action ? `\n${opts.action.label}: ${opts.action.url}` : '',
    opts.footnote ? `\n${opts.footnote}` : '',
  ].join('\n');
  return { subject: opts.subject, html, text };
}
