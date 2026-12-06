import type { sheets_v4 } from 'googleapis';
import type { RegisteredTool } from './types.js';
import { parse2DValues, textResult } from './utils.js';

async function resolveSheetId(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  sheetId?: number,
  sheetName?: string
): Promise<number> {
  if (sheetId !== undefined) return sheetId;
  if (!sheetName) {
    throw new Error('Either sheet_id or sheet_name must be provided.');
  }
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,title))',
  });
  const match = meta.data.sheets?.find((s) => s.properties?.title === sheetName);
  if (match?.properties?.sheetId === undefined || match.properties.sheetId === null) {
    throw new Error(`Sheet "${sheetName}" not found in spreadsheet ${spreadsheetId}.`);
  }
  return match.properties.sheetId;
}

export const sheetsTools: RegisteredTool[] = [
  {
    definition: {
      name: 'create_spreadsheet',
      description: 'Create a new Google Sheets spreadsheet.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Spreadsheet title' },
          sheet_name: { type: 'string', default: 'Sheet1', description: 'Initial sheet tab name' },
        },
        required: ['title'],
      },
    },
    handler: async (args, services) => {
      const { title, sheet_name = 'Sheet1' } = args as { title: string; sheet_name?: string };
      const sheets = await services.sheets();
      const res = await sheets.spreadsheets.create({
        requestBody: {
          properties: { title },
          sheets: [{ properties: { title: sheet_name } }],
        },
      });
      return textResult(
        `✅ Spreadsheet created: https://docs.google.com/spreadsheets/d/${res.data.spreadsheetId}/edit\nSpreadsheet ID: ${res.data.spreadsheetId}`
      );
    },
  },
  {
    definition: {
      name: 'get_spreadsheet_info',
      description: 'Get spreadsheet metadata, including title, locale, timeZone, and all sheet tabs with their IDs and dimensions.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
        },
        required: ['spreadsheet_id'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id } = args as { spreadsheet_id: string };
      const sheets = await services.sheets();
      const res = await sheets.spreadsheets.get({
        spreadsheetId: spreadsheet_id,
        fields: 'spreadsheetId,spreadsheetUrl,properties(title,locale,timeZone),sheets(properties(sheetId,title,index,hidden,gridProperties(rowCount,columnCount))),namedRanges(namedRangeId,name)',
      });
      const data = res.data;
      const tabLines = (data.sheets || []).map((s) => {
        const p = s.properties;
        const rows = p?.gridProperties?.rowCount ?? '?';
        const cols = p?.gridProperties?.columnCount ?? '?';
        const hidden = p?.hidden ? ' [hidden]' : '';
        return `  - ${p?.title} (sheetId: ${p?.sheetId}, index: ${p?.index}, ${rows}x${cols})${hidden}`;
      });
      const named = (data.namedRanges || []).map((n) => `${n.name} (${n.namedRangeId})`).join(', ');
      const lines = [
        `Title: ${data.properties?.title}`,
        `ID: ${data.spreadsheetId}`,
        `URL: ${data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheet_id}/edit`}`,
        `Locale: ${data.properties?.locale || 'N/A'} | TimeZone: ${data.properties?.timeZone || 'N/A'}`,
        `Sheets (${tabLines.length}):\n${tabLines.join('\n')}`,
        ...(named ? [`Named Ranges: ${named}`] : []),
      ];
      return textResult(lines.join('\n'));
    },
  },
  {
    definition: {
      name: 'read_spreadsheet',
      description: 'Read cell values from a Google Sheets range.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          range: { type: 'string', default: 'Sheet1', description: 'A1 notation range (e.g. "Sheet1!A1:D20")' },
          value_render_option: {
            type: 'string',
            enum: ['FORMATTED_VALUE', 'UNFORMATTED_VALUE', 'FORMULA'],
            default: 'FORMATTED_VALUE',
            description: 'How values should be rendered',
          },
          format: {
            type: 'string',
            enum: ['tsv', 'json'],
            default: 'tsv',
            description: 'Output format: tsv (default) or json',
          },
        },
        required: ['spreadsheet_id'],
      },
    },
    handler: async (args, services) => {
      const {
        spreadsheet_id,
        range = 'Sheet1',
        value_render_option = 'FORMATTED_VALUE',
        format = 'tsv',
      } = args as {
        spreadsheet_id: string;
        range?: string;
        value_render_option?: string;
        format?: string;
      };
      const sheets = await services.sheets();
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId: spreadsheet_id,
        range,
        valueRenderOption: value_render_option,
      });
      const values = res.data.values || [];
      if (values.length === 0) return textResult('No data found.');
      if (format === 'json') {
        return textResult(JSON.stringify(values, null, 2));
      }
      return textResult(values.map((row) => row.join('\t')).join('\n'));
    },
  },
  {
    definition: {
      name: 'update_spreadsheet',
      description: 'Update cells in a Google Sheets range. Accepts values as a JSON 2D array string or a 2D array.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          range: { type: 'string', description: 'A1 notation range e.g. "Sheet1!A1:C3"' },
          values: {
            oneOf: [
              { type: 'string' },
              { type: 'array', items: { type: 'array' } },
            ],
            description: '2D array of values or JSON string representing a 2D array',
          },
        },
        required: ['spreadsheet_id', 'range', 'values'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, range, values } = args as {
        spreadsheet_id: string;
        range: string;
        values: unknown;
      };
      const sheets = await services.sheets();
      const parsed = parse2DValues(values);
      const res = await sheets.spreadsheets.values.update({
        spreadsheetId: spreadsheet_id,
        range,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: parsed },
      });
      return textResult(
        `✅ Updated ${res.data.updatedCells ?? 0} cells in ${res.data.updatedRange || range} (spreadsheet ${spreadsheet_id})`
      );
    },
  },
  {
    definition: {
      name: 'append_to_spreadsheet',
      description: 'Append rows to a Google Sheets range. Accepts values as a JSON 2D array string or a 2D array.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          range: { type: 'string', description: 'A1 notation range e.g. "Sheet1!A:C"' },
          values: {
            oneOf: [
              { type: 'string' },
              { type: 'array', items: { type: 'array' } },
            ],
            description: '2D array of rows or JSON string representing a 2D array',
          },
        },
        required: ['spreadsheet_id', 'range', 'values'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, range, values } = args as {
        spreadsheet_id: string;
        range: string;
        values: unknown;
      };
      const sheets = await services.sheets();
      const parsed = parse2DValues(values);
      const res = await sheets.spreadsheets.values.append({
        spreadsheetId: spreadsheet_id,
        range,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: parsed },
      });
      return textResult(`✅ Appended ${res.data.updates?.updatedRows || 0} rows to ${range}`);
    },
  },
  {
    definition: {
      name: 'batch_update_spreadsheet',
      description: 'Update multiple ranges in a Google Sheets spreadsheet in a single call.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          data: {
            type: 'array',
            description: 'List of { range, values } objects to update',
            items: {
              type: 'object',
              properties: {
                range: { type: 'string' },
                values: {
                  oneOf: [
                    { type: 'string' },
                    { type: 'array', items: { type: 'array' } },
                  ],
                },
              },
              required: ['range', 'values'],
            },
          },
        },
        required: ['spreadsheet_id', 'data'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, data } = args as {
        spreadsheet_id: string;
        data: Array<{ range: string; values: unknown }>;
      };
      const sheets = await services.sheets();
      const valueRanges = data.map((item) => ({
        range: item.range,
        values: parse2DValues(item.values),
      }));
      const res = await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: spreadsheet_id,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: valueRanges,
        },
      });
      return textResult(
        `✅ Batch updated ${res.data.totalUpdatedCells ?? 0} cells across ${res.data.totalUpdatedSheets ?? 0} sheet(s)`
      );
    },
  },
  {
    definition: {
      name: 'clear_spreadsheet_range',
      description: 'Clear cell values (preserving formatting) in a Google Sheets range.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          range: { type: 'string', description: 'A1 notation range to clear e.g. "Sheet1!A2:Z100"' },
        },
        required: ['spreadsheet_id', 'range'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, range } = args as { spreadsheet_id: string; range: string };
      const sheets = await services.sheets();
      const res = await sheets.spreadsheets.values.clear({
        spreadsheetId: spreadsheet_id,
        range,
      });
      return textResult(`✅ Cleared range ${res.data.clearedRange || range} in spreadsheet ${spreadsheet_id}`);
    },
  },
  {
    definition: {
      name: 'add_sheet',
      description: 'Add a new worksheet tab to an existing Google Sheets spreadsheet.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          title: { type: 'string', description: 'New sheet tab name' },
          row_count: { type: 'number', description: 'Optional initial row count' },
          column_count: { type: 'number', description: 'Optional initial column count' },
        },
        required: ['spreadsheet_id', 'title'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, title, row_count, column_count } = args as {
        spreadsheet_id: string;
        title: string;
        row_count?: number;
        column_count?: number;
      };
      const sheets = await services.sheets();
      const gridProperties =
        row_count !== undefined || column_count !== undefined
          ? {
              ...(row_count !== undefined ? { rowCount: row_count } : {}),
              ...(column_count !== undefined ? { columnCount: column_count } : {}),
            }
          : undefined;

      const res = await sheets.spreadsheets.batchUpdate({
        spreadsheetId: spreadsheet_id,
        requestBody: {
          requests: [
            {
              addSheet: {
                properties: {
                  title,
                  ...(gridProperties ? { gridProperties } : {}),
                },
              },
            },
          ],
        },
      });
      const added = res.data.replies?.[0]?.addSheet?.properties;
      return textResult(`✅ Added sheet "${added?.title || title}" (sheetId: ${added?.sheetId})`);
    },
  },
  {
    definition: {
      name: 'rename_sheet',
      description: 'Rename a worksheet tab in a Google Sheets spreadsheet by sheet_id or current sheet_name.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          new_title: { type: 'string', description: 'New title for the sheet tab' },
          sheet_id: { type: 'number', description: 'Numeric sheetId (optional if sheet_name is provided)' },
          sheet_name: { type: 'string', description: 'Current sheet name (optional if sheet_id is provided)' },
        },
        required: ['spreadsheet_id', 'new_title'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, new_title, sheet_id, sheet_name } = args as {
        spreadsheet_id: string;
        new_title: string;
        sheet_id?: number;
        sheet_name?: string;
      };
      const sheets = await services.sheets();
      const targetId = await resolveSheetId(sheets, spreadsheet_id, sheet_id, sheet_name);
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: spreadsheet_id,
        requestBody: {
          requests: [
            {
              updateSheetProperties: {
                properties: { sheetId: targetId, title: new_title },
                fields: 'title',
              },
            },
          ],
        },
      });
      return textResult(`✅ Renamed sheet ${targetId} to "${new_title}"`);
    },
  },
  {
    definition: {
      name: 'delete_sheet',
      description: 'Delete a worksheet tab from a Google Sheets spreadsheet by sheet_id or sheet_name.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          sheet_id: { type: 'number', description: 'Numeric sheetId (optional if sheet_name is provided)' },
          sheet_name: { type: 'string', description: 'Sheet tab name (optional if sheet_id is provided)' },
        },
        required: ['spreadsheet_id'],
      },
    },
    handler: async (args, services) => {
      const { spreadsheet_id, sheet_id, sheet_name } = args as {
        spreadsheet_id: string;
        sheet_id?: number;
        sheet_name?: string;
      };
      const sheets = await services.sheets();
      const targetId = await resolveSheetId(sheets, spreadsheet_id, sheet_id, sheet_name);
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: spreadsheet_id,
        requestBody: {
          requests: [{ deleteSheet: { sheetId: targetId } }],
        },
      });
      return textResult(`✅ Deleted sheet ${targetId} from spreadsheet ${spreadsheet_id}`);
    },
  },
  {
    definition: {
      name: 'find_replace_in_spreadsheet',
      description: 'Find and replace text across a specific sheet tab or all sheets in a spreadsheet.',
      inputSchema: {
        type: 'object',
        properties: {
          spreadsheet_id: { type: 'string', description: 'Google Sheets spreadsheet ID' },
          find: { type: 'string', description: 'Text to find' },
          replacement: { type: 'string', description: 'Replacement text' },
          sheet_id: { type: 'number', description: 'Optional sheetId (if omitted, searches all sheets)' },
          match_case: { type: 'boolean', default: false },
          match_entire_cell: { type: 'boolean', default: false },
        },
        required: ['spreadsheet_id', 'find', 'replacement'],
      },
    },
    handler: async (args, services) => {
      const {
        spreadsheet_id,
        find,
        replacement,
        sheet_id,
        match_case = false,
        match_entire_cell = false,
      } = args as {
        spreadsheet_id: string;
        find: string;
        replacement: string;
        sheet_id?: number;
        match_case?: boolean;
        match_entire_cell?: boolean;
      };
      const sheets = await services.sheets();
      const res = await sheets.spreadsheets.batchUpdate({
        spreadsheetId: spreadsheet_id,
        requestBody: {
          requests: [
            {
              findReplace: {
                find,
                replacement,
                matchCase: match_case,
                matchEntireCell: match_entire_cell,
                ...(sheet_id !== undefined ? { sheetId: sheet_id } : { allSheets: true }),
              },
            },
          ],
        },
      });
      const occurrences = res.data.replies?.[0]?.findReplace?.occurrencesChanged ?? 0;
      return textResult(`✅ Replaced ${occurrences} occurrence(s) in spreadsheet ${spreadsheet_id}`);
    },
  },
];
