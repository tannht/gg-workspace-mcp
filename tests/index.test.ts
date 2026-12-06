import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SCOPES } from '../src/auth.ts';
import { createServer } from '../src/server.ts';
import { allTools, toolRegistry, type GoogleServices } from '../src/tools/index.ts';
import {
  decodeBase64Url,
  encodeBase64Url,
  encodeMimeHeader,
  formatBytes,
  normalizeCalendarDateTime,
  parse2DValues,
} from '../src/tools/utils.ts';

function getText(result: unknown): string {
  const res = result as { content?: Array<{ text?: string }> } | undefined;
  return res?.content?.[0]?.text ?? '';
}

function createMockServices(overrides: Partial<Record<keyof GoogleServices, any>> = {}): GoogleServices {
  return {
    gmail: async () => overrides.gmail ?? {},
    calendar: async () => overrides.calendar ?? {},
    drive: async () => overrides.drive ?? {},
    docs: async () => overrides.docs ?? {},
    sheets: async () => overrides.sheets ?? {},
    slides: async () => overrides.slides ?? {},
    youtube: async () => overrides.youtube ?? {},
  };
}

describe('Tool Registry & Auth Configuration', () => {
  test('all tools have unique names, descriptions, and object schemas', () => {
    const names = allTools.map((t) => t.definition.name);
    expect(new Set(names).size).toBe(allTools.length);
    expect(toolRegistry.size).toBe(allTools.length);

    for (const tool of allTools) {
      expect(tool.definition.name.length).toBeGreaterThan(0);
      expect(tool.definition.description?.length).toBeGreaterThan(0);
      expect(tool.definition.inputSchema.type).toBe('object');
    }
  });

  test('includes expected Workspace and YouTube tools', () => {
    const expected = [
      'get_account_info',
      'send_email',
      'search_emails',
      'get_email',
      'create_draft',
      'list_gmail_labels',
      'list_calendars',
      'list_calendar_events',
      'create_calendar_event',
      'update_calendar_event',
      'delete_calendar_event',
      'list_drive_folders',
      'search_drive',
      'get_drive_file',
      'read_drive_file',
      'create_drive_folder',
      'create_drive_file',
      'upload_drive_file',
      'update_drive_file',
      'copy_drive_file',
      'delete_drive_file',
      'share_drive_file',
      'create_document',
      'get_document',
      'append_to_document',
      'insert_text_in_document',
      'replace_text_in_document',
      'delete_document_content',
      'format_document_text',
      'insert_document_table',
      'create_spreadsheet',
      'get_spreadsheet_info',
      'read_spreadsheet',
      'update_spreadsheet',
      'append_to_spreadsheet',
      'batch_update_spreadsheet',
      'clear_spreadsheet_range',
      'add_sheet',
      'rename_sheet',
      'delete_sheet',
      'find_replace_in_spreadsheet',
      'create_presentation',
      'get_presentation',
      'add_slide',
      'add_text_to_slide',
      'delete_slide',
      'youtube_search',
      'youtube_get_video',
      'youtube_get_channel',
      'youtube_list_my_videos',
      'youtube_update_video',
      'youtube_upload_video',
      'youtube_list_playlists',
      'youtube_get_playlist_items',
      'youtube_create_playlist',
      'youtube_add_to_playlist',
      'youtube_list_comments',
      'youtube_post_comment',
    ];
    for (const name of expected) {
      expect(toolRegistry.has(name)).toBe(true);
    }
  });

  test('SCOPES includes Workspace and YouTube scopes', () => {
    expect(SCOPES).toContain('https://www.googleapis.com/auth/drive');
    expect(SCOPES).toContain('https://www.googleapis.com/auth/documents');
    expect(SCOPES).toContain('https://www.googleapis.com/auth/spreadsheets');
    expect(SCOPES).toContain('https://www.googleapis.com/auth/youtube');
    expect(SCOPES).toContain('https://www.googleapis.com/auth/youtube.force-ssl');
  });
});

describe('Utility Helpers', () => {
  test('parse2DValues supports JSON strings and raw 2D arrays', () => {
    expect(parse2DValues('[["a", 1], ["b", 2]]')).toEqual([['a', 1], ['b', 2]]);
    expect(parse2DValues([['x', 10]])).toEqual([['x', 10]]);
    expect(() => parse2DValues('{"not":"array"}')).toThrow();
  });

  test('normalizeCalendarDateTime appends seconds only when omitted', () => {
    expect(normalizeCalendarDateTime('2026-12-07T09:30')).toBe('2026-12-07T09:30:00');
    expect(normalizeCalendarDateTime('2026-12-07T09:30:00+07:00')).toBe('2026-12-07T09:30:00+07:00');
  });

  test('encodeMimeHeader and base64url round-trip UTF-8 strings', () => {
    expect(encodeMimeHeader('Hello World')).toBe('Hello World');
    expect(encodeMimeHeader('Báo cáo tuần')).toStartWith('=?UTF-8?B?');
    const encoded = encodeBase64Url('Xin chào thế giới');
    expect(decodeBase64Url(encoded)).toBe('Xin chào thế giới');
  });

  test('formatBytes formats byte sizes cleanly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes('2048')).toBe('2.0 KB');
    expect(formatBytes(null)).toBe('N/A');
  });
});

describe('MCP Server End-to-End (Mocked Google APIs)', () => {
  test('lists all tools and handles unknown tool errors gracefully', async () => {
    const server = createServer(createMockServices());
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test-client', version: '1.0.0' }, { capabilities: {} });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listResult = await client.listTools();
    expect(listResult.tools.length).toBe(allTools.length);

    const errResult = await client.callTool({ name: 'non_existent_tool', arguments: {} });
    expect(errResult.isError).toBe(true);
    expect(getText(errResult)).toContain('Tool not found');

    await client.close();
  });

  test('executes Docs, Sheets, Drive, and YouTube tools accurately', async () => {
    const mockDocs = {
      documents: {
        get: async () => ({
          data: {
            title: 'Test Doc',
            body: {
              content: [
                {
                  endIndex: 15,
                  paragraph: {
                    elements: [{ textRun: { content: 'Hello World\n' } }],
                  },
                },
                {
                  endIndex: 30,
                  table: {
                    tableRows: [
                      {
                        tableCells: [
                          { content: [{ paragraph: { elements: [{ textRun: { content: 'Col1' } }] } }] },
                          { content: [{ paragraph: { elements: [{ textRun: { content: 'Col2' } }] } }] },
                        ],
                      },
                    ],
                  },
                },
              ],
            },
          },
        }),
        batchUpdate: async (params: any) => ({
          data: {
            replies: [{ replaceAllText: { occurrencesChanged: 2 } }],
            _sent: params,
          },
        }),
      },
    };

    const mockSheets = {
      spreadsheets: {
        get: async () => ({
          data: {
            spreadsheetId: 'sheet-1',
            properties: { title: 'Budget', locale: 'en_US', timeZone: 'Asia/Ho_Chi_Minh' },
            sheets: [{ properties: { sheetId: 123, title: 'Expenses', index: 0, gridProperties: { rowCount: 100, columnCount: 10 } } }],
          },
        }),
        batchUpdate: async () => ({ data: { replies: [{ addSheet: { properties: { sheetId: 456, title: 'Summary' } } }] } }),
      },
    };

    const mockDrive = {
      files: {
        list: async (params: any) => ({
          data: {
            files: [{ id: 'f1', name: 'Report.docx', mimeType: 'application/vnd.google-apps.document', webViewLink: 'https://drive.google.com/f1' }],
            _q: params.q,
          },
        }),
      },
    };

    const mockYoutube = {
      search: {
        list: async () => ({
          data: {
            items: [
              {
                id: { videoId: 'vid123' },
                snippet: { title: 'Bun Tutorial', channelTitle: 'DevChannel', publishedAt: '2026-01-01T00:00:00Z' },
              },
            ],
          },
        }),
      },
      videos: {
        list: async () => ({
          data: {
            items: [
              {
                id: 'vid123',
                snippet: { title: 'Old Title', description: 'Old Desc', categoryId: '28', tags: ['bun'] },
                status: { privacyStatus: 'private' },
              },
            ],
          },
        }),
        update: async (params: any) => ({
          data: {
            id: 'vid123',
            snippet: params.requestBody.snippet,
            status: params.requestBody.status,
          },
        }),
      },
    };

    const mockSlides = {
      presentations: {
        get: async () => ({
          data: {
            title: 'Deck',
            layouts: [{ objectId: 'layout_blank', layoutProperties: { name: 'BLANK' } }],
            slides: [
              {
                objectId: 'slide_1',
                pageElements: [
                  {
                    objectId: 'el_1',
                    shape: { text: { textElements: [{ textRun: { content: 'Intro Slide' } }] } },
                  },
                ],
              },
            ],
          },
        }),
        batchUpdate: async () => ({
          data: { replies: [{ createSlide: { objectId: 'slide_2' } }] },
        }),
      },
    };

    const mockGmail = {
      users: {
        messages: {
          send: async (params: any) => ({ data: { id: 'msg_1', raw: params.requestBody.raw } }),
        },
      },
    };

    const mockCalendar = {
      events: {
        insert: async (params: any) => ({
          data: { id: 'evt_1', htmlLink: 'https://calendar.google.com/event?eid=1', start: params.requestBody.start },
        }),
      },
    };

    const server = createServer(
      createMockServices({
        docs: mockDocs,
        sheets: mockSheets,
        drive: mockDrive,
        youtube: mockYoutube,
        slides: mockSlides,
        gmail: mockGmail,
        calendar: mockCalendar,
      })
    );
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test-client', version: '1.0.0' }, { capabilities: {} });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const docRes = await client.callTool({ name: 'get_document', arguments: { document_id: 'doc-1' } });
    const docText = getText(docRes);
    expect(docText).toContain('Hello World');
    expect(docText).toContain('| Col1 | Col2 |');
    expect(docText).toContain('End Index: 29');

    const replaceRes = await client.callTool({
      name: 'replace_text_in_document',
      arguments: { document_id: 'doc-1', search_text: 'foo', replace_text: 'bar' },
    });
    expect(getText(replaceRes)).toContain('Replaced 2 occurrence(s)');

    const sheetInfo = await client.callTool({ name: 'get_spreadsheet_info', arguments: { spreadsheet_id: 'sheet-1' } });
    expect(getText(sheetInfo)).toContain('Expenses (sheetId: 123');

    const driveSearch = await client.callTool({ name: 'search_drive', arguments: { query: 'Report' } });
    expect(getText(driveSearch)).toContain('Report.docx (f1)');

    const ytSearch = await client.callTool({ name: 'youtube_search', arguments: { query: 'Bun' } });
    expect(getText(ytSearch)).toContain('https://www.youtube.com/watch?v=vid123');

    const ytUpdate = await client.callTool({
      name: 'youtube_update_video',
      arguments: { video_id: 'vid123', title: 'New Title', privacy_status: 'unlisted' },
    });
    const ytUpdateText = getText(ytUpdate);
    expect(ytUpdateText).toContain('New Title');
    expect(ytUpdateText).toContain('unlisted');

    const slideAdd = await client.callTool({
      name: 'add_slide',
      arguments: { presentation_id: 'pres-1', layout: 'BLANK' },
    });
    expect(getText(slideAdd)).toContain('slide_2');

    const mailSend = await client.callTool({
      name: 'send_email',
      arguments: { to: 'user@example.com', subject: 'Báo cáo tuần', body: 'Nội dung' },
    });
    expect(getText(mailSend)).toContain('msg_1');

    const calCreate = await client.callTool({
      name: 'create_calendar_event',
      arguments: { summary: 'Sync', start_time: '2026-12-07T10:00', end_time: '2026-12-07T11:00' },
    });
    expect(getText(calCreate)).toContain('evt_1');

    await client.close();
  });
});
