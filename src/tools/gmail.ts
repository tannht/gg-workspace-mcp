import type { gmail_v1 } from 'googleapis';
import type { RegisteredTool } from './types.js';
import { decodeBase64Url, encodeBase64Url, encodeMimeHeader, textResult } from './utils.js';

function getHeader(headers: gmail_v1.Schema$MessagePartHeader[] | undefined, name: string): string {
  const lower = name.toLowerCase();
  return headers?.find((h) => h.name?.toLowerCase() === lower)?.value || '';
}

function extractMessageBody(payload?: gmail_v1.Schema$MessagePart): string {
  if (!payload) return '';
  if (payload.body?.data && payload.mimeType === 'text/plain') {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts?.length) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      const nested = extractMessageBody(part);
      if (nested) return nested;
    }
  }
  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  return '';
}

function buildRawEmail(params: {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
  isHtml?: boolean;
}): string {
  const headers = [
    `To: ${params.to}`,
    ...(params.cc ? [`Cc: ${params.cc}`] : []),
    ...(params.bcc ? [`Bcc: ${params.bcc}`] : []),
    `Subject: ${encodeMimeHeader(params.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: ${params.isHtml ? 'text/html' : 'text/plain'}; charset="utf-8"`,
    '',
    params.body,
  ];
  return encodeBase64Url(headers.join('\r\n'));
}

export const gmailTools: RegisteredTool[] = [
  {
    definition: {
      name: 'get_account_info',
      description: 'Get the email address and profile info of the currently authenticated Google account.',
      inputSchema: { type: 'object', properties: {} },
    },
    handler: async (_args, services) => {
      const gmail = await services.gmail();
      const res = await gmail.users.getProfile({ userId: 'me' });
      return textResult(`🐶 Authenticated as: ${res.data.emailAddress} (TS Gâu!)`);
    },
  },
  {
    definition: {
      name: 'send_email',
      description: 'Send an email via Gmail (supports plain text or HTML, CC/BCC, and UTF-8 subjects).',
      inputSchema: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'Recipient email address(es)' },
          subject: { type: 'string', description: 'Email subject' },
          body: { type: 'string', description: 'Email body content' },
          cc: { type: 'string', description: 'Optional CC email address(es)' },
          bcc: { type: 'string', description: 'Optional BCC email address(es)' },
          is_html: { type: 'boolean', default: false, description: 'Send body as HTML (default: false)' },
        },
        required: ['to', 'subject', 'body'],
      },
    },
    handler: async (args, services) => {
      const { to, subject, body, cc, bcc, is_html = false } = args as {
        to: string;
        subject: string;
        body: string;
        cc?: string;
        bcc?: string;
        is_html?: boolean;
      };
      const gmail = await services.gmail();
      const raw = buildRawEmail({ to, subject, body, cc, bcc, isHtml: is_html });
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw },
      });
      return textResult(`✅ Email sent! ID: ${res.data.id}`);
    },
  },
  {
    definition: {
      name: 'search_emails',
      description: 'Search or list emails in Gmail using standard Gmail search query syntax (e.g. "from:boss@example.com is:unread").',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', default: '', description: 'Gmail search query (empty lists recent messages)' },
          max_results: { type: 'number', default: 10, description: 'Max emails to return (1-50, default: 10)' },
        },
      },
    },
    handler: async (args, services) => {
      const { query = '', max_results = 10 } = args as { query?: string; max_results?: number };
      const gmail = await services.gmail();
      const listRes = await gmail.users.messages.list({
        userId: 'me',
        q: query || undefined,
        maxResults: Math.min(50, Math.max(1, max_results)),
      });
      const messages = listRes.data.messages || [];
      if (messages.length === 0) return textResult('No emails found.');

      const details = await Promise.all(
        messages.map((m) =>
          gmail.users.messages.get({
            userId: 'me',
            id: m.id!,
            format: 'metadata',
            metadataHeaders: ['Subject', 'From', 'Date'],
          })
        )
      );

      const text = details
        .map((d) => {
          const headers = d.data.payload?.headers;
          const subject = getHeader(headers, 'Subject') || '(No Subject)';
          const from = getHeader(headers, 'From');
          const date = getHeader(headers, 'Date');
          return `- ${subject}\n  ID: ${d.data.id} | Thread: ${d.data.threadId}\n  From: ${from} | Date: ${date}\n  Snippet: ${d.data.snippet || ''}`;
        })
        .join('\n\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'get_email',
      description: 'Read the full headers and body content of a Gmail message by ID.',
      inputSchema: {
        type: 'object',
        properties: {
          message_id: { type: 'string', description: 'Gmail message ID' },
        },
        required: ['message_id'],
      },
    },
    handler: async (args, services) => {
      const { message_id } = args as { message_id: string };
      const gmail = await services.gmail();
      const res = await gmail.users.messages.get({
        userId: 'me',
        id: message_id,
        format: 'full',
      });
      const headers = res.data.payload?.headers;
      const body = extractMessageBody(res.data.payload) || res.data.snippet || '(empty body)';
      const lines = [
        `Subject: ${getHeader(headers, 'Subject') || '(No Subject)'}`,
        `From: ${getHeader(headers, 'From')}`,
        `To: ${getHeader(headers, 'To')}`,
        `Date: ${getHeader(headers, 'Date')}`,
        `Message ID: ${res.data.id} | Thread ID: ${res.data.threadId}`,
        `Labels: ${res.data.labelIds?.join(', ') || 'None'}`,
        '',
        body,
      ];
      return textResult(lines.join('\n'));
    },
  },
  {
    definition: {
      name: 'create_draft',
      description: 'Create an email draft in Gmail without sending it.',
      inputSchema: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'Recipient email address(es)' },
          subject: { type: 'string', description: 'Email subject' },
          body: { type: 'string', description: 'Email body content' },
          cc: { type: 'string', description: 'Optional CC email address(es)' },
          bcc: { type: 'string', description: 'Optional BCC email address(es)' },
          is_html: { type: 'boolean', default: false },
        },
        required: ['to', 'subject', 'body'],
      },
    },
    handler: async (args, services) => {
      const { to, subject, body, cc, bcc, is_html = false } = args as {
        to: string;
        subject: string;
        body: string;
        cc?: string;
        bcc?: string;
        is_html?: boolean;
      };
      const gmail = await services.gmail();
      const raw = buildRawEmail({ to, subject, body, cc, bcc, isHtml: is_html });
      const res = await gmail.users.drafts.create({
        userId: 'me',
        requestBody: { message: { raw } },
      });
      return textResult(`✅ Draft created! Draft ID: ${res.data.id}`);
    },
  },
  {
    definition: {
      name: 'list_gmail_labels',
      description: 'List all labels in the authenticated user\'s Gmail account.',
      inputSchema: { type: 'object', properties: {} },
    },
    handler: async (_args, services) => {
      const gmail = await services.gmail();
      const res = await gmail.users.labels.list({ userId: 'me' });
      const labels = res.data.labels || [];
      if (labels.length === 0) return textResult('No labels found.');
      const text = labels.map((l) => `- ${l.name} (${l.id}) [${l.type}]`).join('\n');
      return textResult(text);
    },
  },
];
