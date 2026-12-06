import type { docs_v1 } from 'googleapis';
import type { RegisteredTool } from './types.js';
import { textResult } from './utils.js';

function extractParagraphText(paragraph?: docs_v1.Schema$Paragraph): string {
  if (!paragraph?.elements) return '';
  let text = '';
  for (const el of paragraph.elements) {
    if (el.textRun?.content) {
      text += el.textRun.content;
    } else if (el.richLink?.richLinkProperties) {
      text += `[${el.richLink.richLinkProperties.title || el.richLink.richLinkProperties.uri || 'Link'}](${el.richLink.richLinkProperties.uri || ''})`;
    } else if (el.inlineObjectElement?.inlineObjectId) {
      text += `[Image:${el.inlineObjectElement.inlineObjectId}]`;
    }
  }
  if (paragraph.bullet) {
    const level = paragraph.bullet.nestingLevel || 0;
    const indent = '  '.repeat(level);
    return `${indent}• ${text}`;
  }
  return text;
}

function extractStructuralElements(elements?: docs_v1.Schema$StructuralElement[]): string {
  if (!elements) return '';
  let output = '';
  for (const element of elements) {
    if (element.paragraph) {
      output += extractParagraphText(element.paragraph);
    } else if (element.table) {
      const rows = element.table.tableRows || [];
      for (const row of rows) {
        const cellTexts = (row.tableCells || []).map((cell) =>
          extractStructuralElements(cell.content).trim().replace(/\n+/g, ' ')
        );
        output += `| ${cellTexts.join(' | ')} |\n`;
      }
      output += '\n';
    } else if (element.tableOfContents) {
      output += extractStructuralElements(element.tableOfContents.content);
    }
  }
  return output;
}

function getDocumentEndIndex(doc: docs_v1.Schema$Document): number {
  const content = doc.body?.content || [];
  const lastElement = content[content.length - 1];
  return Math.max(1, (lastElement?.endIndex ?? 2) - 1);
}

function parseHexRgb(hex: string): { red: number; green: number; blue: number } {
  const clean = hex.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color: ${hex}. Expected format like #1a73e8`);
  }
  return {
    red: parseInt(clean.slice(0, 2), 16) / 255,
    green: parseInt(clean.slice(2, 4), 16) / 255,
    blue: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

export const docsTools: RegisteredTool[] = [
  {
    definition: {
      name: 'create_document',
      description: 'Create a new Google Docs document with optional initial body text.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Document title' },
          body_text: { type: 'string', description: 'Optional initial body content' },
        },
        required: ['title'],
      },
    },
    handler: async (args, services) => {
      const { title, body_text = '' } = args as { title: string; body_text?: string };
      const docs = await services.docs();
      const doc = await docs.documents.create({ requestBody: { title } });
      const docId = doc.data.documentId!;
      if (body_text) {
        await docs.documents.batchUpdate({
          documentId: docId,
          requestBody: {
            requests: [{ insertText: { location: { index: 1 }, text: body_text } }],
          },
        });
      }
      return textResult(`✅ Document created: https://docs.google.com/document/d/${docId}/edit\nDocument ID: ${docId}`);
    },
  },
  {
    definition: {
      name: 'get_document',
      description: 'Get the full text content (including paragraphs, lists, and tables) and body endIndex of a Google Docs document.',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
        },
        required: ['document_id'],
      },
    },
    handler: async (args, services) => {
      const { document_id } = args as { document_id: string };
      const docs = await services.docs();
      const doc = await docs.documents.get({ documentId: document_id });
      const endIndex = getDocumentEndIndex(doc.data);
      const bodyText = extractStructuralElements(doc.data.body?.content);
      return textResult(`Title: ${doc.data.title}\nDocument ID: ${document_id}\nEnd Index: ${endIndex}\n\n${bodyText}`);
    },
  },
  {
    definition: {
      name: 'append_to_document',
      description: 'Append text to the end of a Google Docs document.',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
          text: { type: 'string', description: 'Text to append' },
        },
        required: ['document_id', 'text'],
      },
    },
    handler: async (args, services) => {
      const { document_id, text } = args as { document_id: string; text: string };
      const docs = await services.docs();
      const doc = await docs.documents.get({ documentId: document_id });
      const endIndex = getDocumentEndIndex(doc.data);
      await docs.documents.batchUpdate({
        documentId: document_id,
        requestBody: {
          requests: [{ insertText: { location: { index: endIndex }, text } }],
        },
      });
      return textResult(`✅ Text appended to document ${document_id} at index ${endIndex}`);
    },
  },
  {
    definition: {
      name: 'insert_text_in_document',
      description: 'Insert text into a Google Docs document at a specific character index (1 = start of document).',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
          text: { type: 'string', description: 'Text to insert' },
          index: { type: 'number', default: 1, description: '1-based insertion index (default: 1, start of body)' },
        },
        required: ['document_id', 'text'],
      },
    },
    handler: async (args, services) => {
      const { document_id, text, index = 1 } = args as {
        document_id: string;
        text: string;
        index?: number;
      };
      const docs = await services.docs();
      await docs.documents.batchUpdate({
        documentId: document_id,
        requestBody: {
          requests: [{ insertText: { location: { index: Math.max(1, index) }, text } }],
        },
      });
      return textResult(`✅ Inserted text into document ${document_id} at index ${Math.max(1, index)}`);
    },
  },
  {
    definition: {
      name: 'replace_text_in_document',
      description: 'Find and replace all occurrences of text in a Google Docs document.',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
          search_text: { type: 'string', description: 'Text to search for' },
          replace_text: { type: 'string', description: 'Replacement text' },
          match_case: { type: 'boolean', default: true, description: 'Case-sensitive matching (default: true)' },
        },
        required: ['document_id', 'search_text', 'replace_text'],
      },
    },
    handler: async (args, services) => {
      const { document_id, search_text, replace_text, match_case = true } = args as {
        document_id: string;
        search_text: string;
        replace_text: string;
        match_case?: boolean;
      };
      const docs = await services.docs();
      const res = await docs.documents.batchUpdate({
        documentId: document_id,
        requestBody: {
          requests: [
            {
              replaceAllText: {
                containsText: { text: search_text, matchCase: match_case },
                replaceText: replace_text,
              },
            },
          ],
        },
      });
      const count = res.data.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0;
      return textResult(`✅ Replaced ${count} occurrence(s) in document ${document_id}`);
    },
  },
  {
    definition: {
      name: 'delete_document_content',
      description: 'Delete a range of content from a Google Docs document between start_index and end_index.',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
          start_index: { type: 'number', description: 'Start character index (>= 1)' },
          end_index: { type: 'number', description: 'End character index (> start_index)' },
        },
        required: ['document_id', 'start_index', 'end_index'],
      },
    },
    handler: async (args, services) => {
      const { document_id, start_index, end_index } = args as {
        document_id: string;
        start_index: number;
        end_index: number;
      };
      if (start_index < 1 || end_index <= start_index) {
        throw new Error('Invalid range: start_index must be >= 1 and end_index must be > start_index.');
      }
      const docs = await services.docs();
      await docs.documents.batchUpdate({
        documentId: document_id,
        requestBody: {
          requests: [{ deleteContentRange: { range: { startIndex: start_index, endIndex: end_index } } }],
        },
      });
      return textResult(`✅ Deleted range [${start_index}, ${end_index}) in document ${document_id}`);
    },
  },
  {
    definition: {
      name: 'format_document_text',
      description: 'Apply text formatting (bold, italic, underline, font size, color) and/or paragraph heading style to a range in Google Docs.',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
          start_index: { type: 'number', description: 'Start character index (>= 1)' },
          end_index: { type: 'number', description: 'End character index (> start_index)' },
          bold: { type: 'boolean' },
          italic: { type: 'boolean' },
          underline: { type: 'boolean' },
          strikethrough: { type: 'boolean' },
          font_size: { type: 'number', description: 'Font size in points (PT)' },
          foreground_color: { type: 'string', description: 'Hex color string e.g. #1a73e8' },
          heading_style: {
            type: 'string',
            enum: ['NORMAL_TEXT', 'TITLE', 'SUBTITLE', 'HEADING_1', 'HEADING_2', 'HEADING_3', 'HEADING_4', 'HEADING_5', 'HEADING_6'],
            description: 'Optional paragraph named style',
          },
        },
        required: ['document_id', 'start_index', 'end_index'],
      },
    },
    handler: async (args, services) => {
      const {
        document_id,
        start_index,
        end_index,
        bold,
        italic,
        underline,
        strikethrough,
        font_size,
        foreground_color,
        heading_style,
      } = args as {
        document_id: string;
        start_index: number;
        end_index: number;
        bold?: boolean;
        italic?: boolean;
        underline?: boolean;
        strikethrough?: boolean;
        font_size?: number;
        foreground_color?: string;
        heading_style?: string;
      };

      const requests: docs_v1.Schema$Request[] = [];
      const textStyle: docs_v1.Schema$TextStyle = {};
      const textFields: string[] = [];

      if (bold !== undefined) {
        textStyle.bold = bold;
        textFields.push('bold');
      }
      if (italic !== undefined) {
        textStyle.italic = italic;
        textFields.push('italic');
      }
      if (underline !== undefined) {
        textStyle.underline = underline;
        textFields.push('underline');
      }
      if (strikethrough !== undefined) {
        textStyle.strikethrough = strikethrough;
        textFields.push('strikethrough');
      }
      if (font_size !== undefined) {
        textStyle.fontSize = { magnitude: font_size, unit: 'PT' };
        textFields.push('fontSize');
      }
      if (foreground_color !== undefined) {
        textStyle.foregroundColor = { color: { rgbColor: parseHexRgb(foreground_color) } };
        textFields.push('foregroundColor');
      }

      if (textFields.length > 0) {
        requests.push({
          updateTextStyle: {
            range: { startIndex: start_index, endIndex: end_index },
            textStyle,
            fields: textFields.join(','),
          },
        });
      }

      if (heading_style) {
        requests.push({
          updateParagraphStyle: {
            range: { startIndex: start_index, endIndex: end_index },
            paragraphStyle: { namedStyleType: heading_style },
            fields: 'namedStyleType',
          },
        });
      }

      if (requests.length === 0) {
        throw new Error('Provide at least one formatting option or heading_style.');
      }

      const docs = await services.docs();
      await docs.documents.batchUpdate({
        documentId: document_id,
        requestBody: { requests },
      });
      return textResult(`✅ Formatted range [${start_index}, ${end_index}) in document ${document_id}`);
    },
  },
  {
    definition: {
      name: 'insert_document_table',
      description: 'Insert a table into a Google Docs document at a specified index or at the end.',
      inputSchema: {
        type: 'object',
        properties: {
          document_id: { type: 'string', description: 'Google Docs document ID' },
          rows: { type: 'number', description: 'Number of rows (>= 1)' },
          columns: { type: 'number', description: 'Number of columns (>= 1)' },
          index: { type: 'number', description: 'Optional insertion index (defaults to end of document)' },
        },
        required: ['document_id', 'rows', 'columns'],
      },
    },
    handler: async (args, services) => {
      const { document_id, rows, columns, index } = args as {
        document_id: string;
        rows: number;
        columns: number;
        index?: number;
      };
      const docs = await services.docs();
      let targetIndex = index;
      if (targetIndex === undefined) {
        const doc = await docs.documents.get({ documentId: document_id });
        targetIndex = getDocumentEndIndex(doc.data);
      }
      await docs.documents.batchUpdate({
        documentId: document_id,
        requestBody: {
          requests: [{ insertTable: { rows, columns, location: { index: Math.max(1, targetIndex) } } }],
        },
      });
      return textResult(`✅ Inserted ${rows}x${columns} table into document ${document_id} at index ${targetIndex}`);
    },
  },
];
