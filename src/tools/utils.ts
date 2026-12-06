import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Create a standard text MCP tool response.
 */
export function textResult(text: string): CallToolResult {
  return {
    content: [{ type: 'text', text }],
  };
}

/**
 * Parse a 2D array from either a JSON string or an already-parsed array.
 */
export function parse2DValues(input: unknown): any[][] {
  if (Array.isArray(input)) {
    return input as any[][];
  }
  if (typeof input === 'string') {
    const parsed = JSON.parse(input);
    if (!Array.isArray(parsed)) {
      throw new Error('values must be a JSON 2D array (e.g. [["A", "B"], [1, 2]]).');
    }
    return parsed;
  }
  throw new Error('values must be a JSON string or 2D array.');
}

/**
 * Normalize a calendar date-time string.
 * Appends ':00' when given 'YYYY-MM-DDTHH:MM' without seconds or offset.
 */
export function normalizeCalendarDateTime(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00`;
  }
  return trimmed;
}

/**
 * Encode a header value as UTF-8 Base64 MIME encoded-word if it contains non-ASCII characters.
 */
export function encodeMimeHeader(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) {
    return value;
  }
  const encoded = Buffer.from(value, 'utf8').toString('base64');
  return `=?UTF-8?B?${encoded}?=`;
}

/**
 * Encode an RFC 2822 message string to base64url for Gmail API.
 */
export function encodeBase64Url(raw: string): string {
  return Buffer.from(raw, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Decode a base64url string into UTF-8 text.
 */
export function decodeBase64Url(data: string): string {
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64').toString('utf8');
}

/**
 * Format a byte count into a human-readable string.
 */
export function formatBytes(bytes?: string | number | null): string {
  if (bytes === undefined || bytes === null || bytes === '') return 'N/A';
  const num = typeof bytes === 'string' ? Number(bytes) : bytes;
  if (!Number.isFinite(num) || num < 0) return String(bytes);
  if (num < 1024) return `${num} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = num / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(1)} ${units[idx]}`;
}
