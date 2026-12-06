import { google } from 'googleapis';
import { getAuthClient } from '../auth.js';
import { calendarTools } from './calendar.js';
import { docsTools } from './docs.js';
import { driveTools } from './drive.js';
import { gmailTools } from './gmail.js';
import { sheetsTools } from './sheets.js';
import { slidesTools } from './slides.js';
import type { GoogleServices, RegisteredTool } from './types.js';
import { youtubeTools } from './youtube.js';

export const allTools: RegisteredTool[] = [
  ...gmailTools,
  ...calendarTools,
  ...driveTools,
  ...docsTools,
  ...sheetsTools,
  ...slidesTools,
  ...youtubeTools,
];

export const toolRegistry = new Map<string, RegisteredTool>(
  allTools.map((tool) => [tool.definition.name, tool])
);

export function createGoogleServices(): GoogleServices {
  return {
    async gmail() {
      const auth = await getAuthClient();
      return google.gmail({ version: 'v1', auth });
    },
    async calendar() {
      const auth = await getAuthClient();
      return google.calendar({ version: 'v3', auth });
    },
    async drive() {
      const auth = await getAuthClient();
      return google.drive({ version: 'v3', auth });
    },
    async docs() {
      const auth = await getAuthClient();
      return google.docs({ version: 'v1', auth });
    },
    async sheets() {
      const auth = await getAuthClient();
      return google.sheets({ version: 'v4', auth });
    },
    async slides() {
      const auth = await getAuthClient();
      return google.slides({ version: 'v1', auth });
    },
    async youtube() {
      const auth = await getAuthClient();
      return google.youtube({ version: 'v3', auth });
    },
  };
}

export type { GoogleServices, RegisteredTool, ToolHandler } from './types.js';
