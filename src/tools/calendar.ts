import type { RegisteredTool } from './types.js';
import { normalizeCalendarDateTime, textResult } from './utils.js';

export const calendarTools: RegisteredTool[] = [
  {
    definition: {
      name: 'list_calendars',
      description: 'List all Google Calendars accessible by the authenticated user.',
      inputSchema: { type: 'object', properties: {} },
    },
    handler: async (_args, services) => {
      const calendar = await services.calendar();
      const res = await calendar.calendarList.list();
      const items = res.data.items || [];
      if (items.length === 0) return textResult('No calendars found.');
      const text = items
        .map((c) => `- ${c.summary}${c.primary ? ' [PRIMARY]' : ''}\n  ID: ${c.id} | TimeZone: ${c.timeZone || 'N/A'}`)
        .join('\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'list_calendar_events',
      description: 'List events from Google Calendar. Default timezone: Asia/Ho_Chi_Minh.',
      inputSchema: {
        type: 'object',
        properties: {
          max_results: { type: 'number', default: 10, description: 'Max events to return' },
          days_back: { type: 'number', default: 0, description: 'Number of days in the past to start listing from' },
          calendar_id: { type: 'string', default: 'primary', description: 'Calendar ID (default: primary)' },
          query: { type: 'string', description: 'Optional free-text search query' },
        },
      },
    },
    handler: async (args, services) => {
      const { max_results = 10, days_back = 0, calendar_id = 'primary', query } = args as {
        max_results?: number;
        days_back?: number;
        calendar_id?: string;
        query?: string;
      };
      const calendar = await services.calendar();
      const timeMin = new Date(Date.now() - days_back * 24 * 60 * 60 * 1000).toISOString();
      const res = await calendar.events.list({
        calendarId: calendar_id,
        timeMin,
        maxResults: max_results,
        singleEvents: true,
        orderBy: 'startTime',
        ...(query ? { q: query } : {}),
      });
      const events = res.data.items || [];
      if (events.length === 0) return textResult('No events found.');
      const text = events
        .map((e) => {
          const when = e.start?.dateTime || e.start?.date;
          const loc = e.location ? ` | Location: ${e.location}` : '';
          return `- ${when}: ${e.summary}${loc} (ID: ${e.id})`;
        })
        .join('\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'create_calendar_event',
      description: 'Create a Google Calendar event. Format: YYYY-MM-DDTHH:MM (default timezone: Asia/Ho_Chi_Minh) or full ISO-8601.',
      inputSchema: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Event title' },
          start_time: { type: 'string', description: 'Start time (YYYY-MM-DDTHH:MM or ISO-8601)' },
          end_time: { type: 'string', description: 'End time (YYYY-MM-DDTHH:MM or ISO-8601)' },
          description: { type: 'string', description: 'Optional event description' },
          location: { type: 'string', description: 'Optional event location' },
          attendees: { type: 'array', items: { type: 'string' }, description: 'Optional attendee email addresses' },
          calendar_id: { type: 'string', default: 'primary', description: 'Calendar ID (default: primary)' },
          time_zone: { type: 'string', default: 'Asia/Ho_Chi_Minh', description: 'IANA time zone (default: Asia/Ho_Chi_Minh)' },
        },
        required: ['summary', 'start_time', 'end_time'],
      },
    },
    handler: async (args, services) => {
      const {
        summary,
        start_time,
        end_time,
        description = '',
        location,
        attendees,
        calendar_id = 'primary',
        time_zone = 'Asia/Ho_Chi_Minh',
      } = args as {
        summary: string;
        start_time: string;
        end_time: string;
        description?: string;
        location?: string;
        attendees?: string[];
        calendar_id?: string;
        time_zone?: string;
      };
      const calendar = await services.calendar();
      const res = await calendar.events.insert({
        calendarId: calendar_id,
        requestBody: {
          summary,
          description,
          ...(location ? { location } : {}),
          ...(attendees?.length ? { attendees: attendees.map((email) => ({ email })) } : {}),
          start: { dateTime: normalizeCalendarDateTime(start_time), timeZone: time_zone },
          end: { dateTime: normalizeCalendarDateTime(end_time), timeZone: time_zone },
        },
      });
      return textResult(`✅ Event created: ${res.data.htmlLink}\nEvent ID: ${res.data.id}`);
    },
  },
  {
    definition: {
      name: 'update_calendar_event',
      description: 'Update an existing Google Calendar event by ID.',
      inputSchema: {
        type: 'object',
        properties: {
          event_id: { type: 'string', description: 'Event ID to update' },
          calendar_id: { type: 'string', default: 'primary', description: 'Calendar ID (default: primary)' },
          summary: { type: 'string', description: 'New event title' },
          start_time: { type: 'string', description: 'New start time (YYYY-MM-DDTHH:MM or ISO-8601)' },
          end_time: { type: 'string', description: 'New end time (YYYY-MM-DDTHH:MM or ISO-8601)' },
          description: { type: 'string', description: 'New description' },
          location: { type: 'string', description: 'New location' },
          time_zone: { type: 'string', default: 'Asia/Ho_Chi_Minh' },
        },
        required: ['event_id'],
      },
    },
    handler: async (args, services) => {
      const {
        event_id,
        calendar_id = 'primary',
        summary,
        start_time,
        end_time,
        description,
        location,
        time_zone = 'Asia/Ho_Chi_Minh',
      } = args as {
        event_id: string;
        calendar_id?: string;
        summary?: string;
        start_time?: string;
        end_time?: string;
        description?: string;
        location?: string;
        time_zone?: string;
      };
      const calendar = await services.calendar();
      const res = await calendar.events.patch({
        calendarId: calendar_id,
        eventId: event_id,
        requestBody: {
          ...(summary !== undefined ? { summary } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(location !== undefined ? { location } : {}),
          ...(start_time !== undefined
            ? { start: { dateTime: normalizeCalendarDateTime(start_time), timeZone: time_zone } }
            : {}),
          ...(end_time !== undefined
            ? { end: { dateTime: normalizeCalendarDateTime(end_time), timeZone: time_zone } }
            : {}),
        },
      });
      return textResult(`✅ Event updated: ${res.data.summary} (${res.data.id})\nLink: ${res.data.htmlLink}`);
    },
  },
  {
    definition: {
      name: 'delete_calendar_event',
      description: 'Delete a Google Calendar event by ID.',
      inputSchema: {
        type: 'object',
        properties: {
          event_id: { type: 'string', description: 'Event ID to delete' },
          calendar_id: { type: 'string', default: 'primary', description: 'Calendar ID (default: primary)' },
        },
        required: ['event_id'],
      },
    },
    handler: async (args, services) => {
      const { event_id, calendar_id = 'primary' } = args as { event_id: string; calendar_id?: string };
      const calendar = await services.calendar();
      await calendar.events.delete({ calendarId: calendar_id, eventId: event_id });
      return textResult(`✅ Deleted event ${event_id} from calendar ${calendar_id}`);
    },
  },
];
