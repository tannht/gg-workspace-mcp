import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type {
  calendar_v3,
  docs_v1,
  drive_v3,
  gmail_v1,
  sheets_v4,
  slides_v1,
  youtube_v3,
} from 'googleapis';

export interface GoogleServices {
  gmail(): Promise<gmail_v1.Gmail>;
  calendar(): Promise<calendar_v3.Calendar>;
  drive(): Promise<drive_v3.Drive>;
  docs(): Promise<docs_v1.Docs>;
  sheets(): Promise<sheets_v4.Sheets>;
  slides(): Promise<slides_v1.Slides>;
  youtube(): Promise<youtube_v3.Youtube>;
}

export type ToolHandler = (
  args: Record<string, any>,
  services: GoogleServices
) => Promise<CallToolResult>;

export interface RegisteredTool {
  definition: Tool;
  handler: ToolHandler;
}
