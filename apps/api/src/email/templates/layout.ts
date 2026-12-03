/**
 * Email-safe building blocks for the Stitch designs "Email — Verification Code / Password Reset /
 * Password Changed / Welcome": a 560 px card on a graphite page, the mark and wordmark, one column,
 * an off-white button, a footer under the card. Tables and inline styles only (email clients ignore
 * stylesheets and flexbox). Colours are the Night dash dark tokens (docs/architecture/design-system.md),
 * not Stitch's. Deviations: the mark's "A" is text, not SVG (Gmail drops SVG); weights are 400/500.
 */

const COLOR = {
  page: "#141415", // --background
  card: "#19191b", // --card
  inset: "#141415", // code and details boxes sit lower than the card
  border: "#2b2b2e", // --border (8% foreground) flattened onto the card
  text: "#ededed", // --foreground
  muted: "#a1a1a6", // --muted-foreground
  tile: "#232325", // --elevated, behind the mark
  brand: "#0ea5e9", // --brand: the mark only
  urgent: "#f06b6e", // --destructive: an urgent reminder's detail line
  button: "#ededed", // --primary
  buttonText: "#141415", // --primary-foreground
};
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

export type Block =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string; small?: boolean }
  | { kind: "code"; code: string }
  | { kind: "details"; rows: [label: string, value: string][] }
  | { kind: "list"; items: string[] }
  | { kind: "button"; label: string; url: string }
  | { kind: "url"; url: string }
  | { kind: "divider" }
  /** Linked rows under an optional label (the reminder email's items, grouped by vehicle). */
  | {
      kind: "items";
      title?: string;
      items: { label: string; detail: string; url: string; urgent?: boolean }[];
    };

/** Replaces the standard footer line: why this email came, and links to manage or stop it. */
export interface Footer {
  text: string;
  links: { label: string; url: string }[];
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
/** Every value that reaches the HTML goes through this (names and addresses are user input). */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ENTITIES[char]!);

const FOOTER = "You're getting this email because of activity on your AutoMate account.";

const textStyle = (small = false) =>
  `margin:0;font-family:${FONT};font-size:${small ? 12 : 14}px;line-height:${small ? 18 : 21}px;color:${COLOR.muted};`;

/** One table row per block; `gap` is the space below it. */
const row = (content: string, gap = 20) =>
  `<tr><td style="padding:0 0 ${gap}px 0;">${content}</td></tr>`;

const inset = (content: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.inset};border:1px solid ${COLOR.border};border-radius:8px;border-collapse:separate;">${content}</table>`;

function blockHtml(block: Block, last: boolean): string {
  switch (block.kind) {
    case "heading":
      return row(
        `<h1 style="margin:0;font-family:${FONT};font-size:22px;line-height:28px;font-weight:500;color:${COLOR.text};">${escapeHtml(block.text)}</h1>`,
        12,
      );
    case "text":
      return row(
        `<p style="${textStyle(block.small)}">${escapeHtml(block.text)}</p>`,
        last ? 0 : 20,
      );
    case "code":
      return row(
        inset(
          `<tr><td style="padding:16px 20px;font-family:${MONO};font-size:28px;line-height:36px;letter-spacing:8px;color:${COLOR.text};">${escapeHtml(block.code)}</td></tr>`,
        ),
      );
    case "details":
      return row(
        inset(
          block.rows
            .map(
              ([label, value], index) =>
                `<tr><td style="padding:12px 16px;${index < block.rows.length - 1 ? `border-bottom:1px solid ${COLOR.border};` : ""}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="96" style="vertical-align:top;${textStyle(true)}">${escapeHtml(label)}</td><td style="vertical-align:top;margin:0;font-family:${FONT};font-size:14px;line-height:20px;color:${COLOR.text};">${escapeHtml(value)}</td></tr></table></td></tr>`,
            )
            .join(""),
        ),
      );
    case "list":
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${block.items
          .map(
            (item) =>
              `<tr><td width="18" style="vertical-align:top;${textStyle()}">&#8226;</td><td style="padding:0 0 6px 0;${textStyle()}color:${COLOR.text};">${escapeHtml(item)}</td></tr>`,
          )
          .join("")}</table>`,
      );
    case "button":
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${COLOR.button};border-radius:8px;"><a href="${escapeHtml(block.url)}" style="display:inline-block;padding:10px 20px;font-family:${FONT};font-size:14px;line-height:20px;font-weight:500;color:${COLOR.buttonText};text-decoration:none;">${escapeHtml(block.label)}</a></td></tr></table>`,
        last ? 0 : 20,
      );
    case "url":
      return row(
        `<p style="margin:0;font-family:${MONO};font-size:12px;line-height:18px;color:${COLOR.text};word-break:break-all;">${escapeHtml(block.url)}</p>`,
      );
    case "divider":
      return row(
        `<div style="height:1px;line-height:1px;font-size:0;background:${COLOR.border};">&nbsp;</div>`,
      );
    case "items":
      return row(
        `${block.title ? `<p style="${textStyle(true)}padding:0 0 8px 0;">${escapeHtml(block.title)}</p>` : ""}${inset(
          block.items
            .map(
              (item, index) =>
                `<tr><td style="padding:12px 16px;${index < block.items.length - 1 ? `border-bottom:1px solid ${COLOR.border};` : ""}"><a href="${escapeHtml(item.url)}" style="font-family:${FONT};font-size:14px;line-height:20px;color:${COLOR.text};text-decoration:underline;">${escapeHtml(item.label)}</a><p style="${textStyle(true)}padding-top:2px;${item.urgent ? `color:${COLOR.urgent};` : ""}">${escapeHtml(item.detail)}</p></td></tr>`,
            )
            .join(""),
        )}`,
      );
  }
}

function blockText(block: Block): string {
  switch (block.kind) {
    case "heading":
      return block.text;
    case "text":
      return block.text;
    case "code":
      return block.code;
    case "details":
      return block.rows.map(([label, value]) => `${label}: ${value}`).join("\n");
    case "list":
      return block.items.map((item) => `- ${item}`).join("\n");
    case "button":
      return `${block.label}: ${block.url}`;
    case "url":
      return block.url;
    case "divider":
      return "---";
    case "items":
      return [
        ...(block.title ? [block.title] : []),
        ...block.items.map((item) => `- ${item.label} (${item.detail}): ${item.url}`),
      ].join("\n");
  }
}

/** The whole email, HTML and plain text, from its blocks. `preview` is the inbox snippet. */
export function render(
  subject: string,
  preview: string,
  blocks: Block[],
  footer: Footer = { text: FOOTER, links: [] },
): RenderedEmail {
  const footerLinks = footer.links
    .map(
      (link) =>
        `<a href="${escapeHtml(link.url)}" style="color:${COLOR.muted};text-decoration:underline;">${escapeHtml(link.label)}</a>`,
    )
    .join(" &middot; ");
  const body = blocks.map((block, index) => blockHtml(block, index === blocks.length - 1)).join("");
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLOR.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.page};">
<tr><td align="center" style="padding:32px 20px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="background:${COLOR.card};border:1px solid ${COLOR.border};border-radius:8px;padding:32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${row(`<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="32" height="32" align="center" style="width:32px;height:32px;background:${COLOR.tile};border-radius:6px;font-family:${FONT};font-size:18px;line-height:32px;font-weight:500;color:${COLOR.brand};">A</td><td style="padding-left:10px;font-family:${FONT};font-size:16px;line-height:22px;font-weight:500;color:${COLOR.text};">AutoMate</td></tr></table>`, 24)}
${body}
</table>
</td></tr>
<tr><td style="padding:16px 4px 0 4px;"><p style="${textStyle(true)}">${escapeHtml(footer.text)}</p>${footerLinks ? `<p style="${textStyle(true)}padding-top:6px;">${footerLinks}</p>` : ""}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
  const links = footer.links.map((link) => `\n${link.label}: ${link.url}`).join("");
  const text = `${blocks.map(blockText).join("\n\n")}\n\n---\n${footer.text}${links}\n`;
  return { subject, html, text };
}
