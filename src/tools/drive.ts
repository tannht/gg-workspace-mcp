import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import type { RegisteredTool } from './types.js';
import { formatBytes, textResult } from './utils.js';

function buildDriveSearchQuery(query: string, includeTrashed: boolean): string {
  const trimmed = query.trim();
  const hasOperator = /(=|!=|<|>|\bcontains\b|\bin\b|\bhas\b|\btrashed\b)/i.test(trimmed);
  let q = hasOperator
    ? trimmed
    : `(name contains '${trimmed.replace(/'/g, "\\'")}' or fullText contains '${trimmed.replace(/'/g, "\\'")}')`;

  if (!includeTrashed && !/\btrashed\b/i.test(q)) {
    q = `(${q}) and trashed = false`;
  }
  return q;
}

const EXPORT_MIME_MAP: Record<string, { exportMime: string; label: string }> = {
  'application/vnd.google-apps.document': { exportMime: 'text/plain', label: 'Google Doc (text/plain)' },
  'application/vnd.google-apps.spreadsheet': { exportMime: 'text/csv', label: 'Google Sheet (text/csv)' },
  'application/vnd.google-apps.presentation': { exportMime: 'text/plain', label: 'Google Slides (text/plain)' },
  'application/vnd.google-apps.drawing': { exportMime: 'image/svg+xml', label: 'Google Drawing (SVG)' },
};

export const driveTools: RegisteredTool[] = [
  {
    definition: {
      name: 'list_drive_folders',
      description: 'List folders in Google Drive inside a parent folder.',
      inputSchema: {
        type: 'object',
        properties: {
          parent_id: { type: 'string', default: 'root', description: 'Parent folder ID (default: root)' },
          page_size: { type: 'number', default: 100, description: 'Max folders to return (1-1000)' },
        },
      },
    },
    handler: async (args, services) => {
      const { parent_id = 'root', page_size = 100 } = args as { parent_id?: string; page_size?: number };
      const drive = await services.drive();
      const query = `'${parent_id}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
      const res = await drive.files.list({
        q: query,
        fields: 'files(id, name, webViewLink, modifiedTime)',
        pageSize: page_size,
        orderBy: 'name',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      const items = res.data.files || [];
      if (items.length === 0) return textResult('No folders found.');
      const text = items
        .map((item) => `📁 ${item.name}\n   ID: ${item.id}\n   Link: ${item.webViewLink || 'N/A'}\n   Modified: ${item.modifiedTime || 'N/A'}`)
        .join('\n\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'search_drive',
      description: 'Search for files and folders in Google Drive. Accepts either plain text keywords or Drive query syntax (e.g. "name contains \'budget\'").',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search keyword or Drive API query string' },
          page_size: { type: 'number', default: 25, description: 'Max results to return (default: 25)' },
          include_trashed: { type: 'boolean', default: false, description: 'Include trashed files (default: false)' },
        },
        required: ['query'],
      },
    },
    handler: async (args, services) => {
      const { query, page_size = 25, include_trashed = false } = args as {
        query: string;
        page_size?: number;
        include_trashed?: boolean;
      };
      const drive = await services.drive();
      const q = buildDriveSearchQuery(query, include_trashed);
      const res = await drive.files.list({
        q,
        pageSize: page_size,
        fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink, parents)',
        orderBy: 'modifiedTime desc',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      const items = res.data.files || [];
      if (items.length === 0) return textResult('No files found.');
      const text = items
        .map((item) => {
          const sizeStr = item.size ? ` | Size: ${formatBytes(item.size)}` : '';
          return `- ${item.name} (${item.id})\n  Type: ${item.mimeType}${sizeStr} | Modified: ${item.modifiedTime || 'N/A'}\n  Link: ${item.webViewLink || 'N/A'}`;
        })
        .join('\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'get_drive_file',
      description: 'Get detailed metadata for a file or folder in Google Drive.',
      inputSchema: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'Google Drive file or folder ID' },
        },
        required: ['file_id'],
      },
    },
    handler: async (args, services) => {
      const { file_id } = args as { file_id: string };
      const drive = await services.drive();
      const res = await drive.files.get({
        fileId: file_id,
        fields: 'id, name, mimeType, size, description, createdTime, modifiedTime, parents, webViewLink, webContentLink, owners(displayName, emailAddress), shared, trashed',
        supportsAllDrives: true,
      });
      const f = res.data;
      const owners = f.owners?.map((o) => `${o.displayName || ''} <${o.emailAddress || ''}>`).join(', ') || 'N/A';
      const lines = [
        `Name: ${f.name}`,
        `ID: ${f.id}`,
        `MIME Type: ${f.mimeType}`,
        `Size: ${formatBytes(f.size)}`,
        `Parents: ${f.parents?.join(', ') || 'None'}`,
        `Created: ${f.createdTime || 'N/A'}`,
        `Modified: ${f.modifiedTime || 'N/A'}`,
        `Owners: ${owners}`,
        `Shared: ${f.shared ? 'Yes' : 'No'} | Trashed: ${f.trashed ? 'Yes' : 'No'}`,
        `Description: ${f.description || 'None'}`,
        `Web Link: ${f.webViewLink || 'N/A'}`,
        ...(f.webContentLink ? [`Download Link: ${f.webContentLink}`] : []),
      ];
      return textResult(lines.join('\n'));
    },
  },
  {
    definition: {
      name: 'read_drive_file',
      description: 'Read text content from a Google Drive file. Automatically exports Google Docs/Sheets/Slides or downloads text-based files.',
      inputSchema: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'Google Drive file ID' },
          export_mime_type: {
            type: 'string',
            description: 'Optional export MIME type for Google Workspace files (e.g. text/plain, text/markdown, text/csv, text/html)',
          },
          max_chars: { type: 'number', default: 50000, description: 'Max characters to return (default: 50000)' },
        },
        required: ['file_id'],
      },
    },
    handler: async (args, services) => {
      const { file_id, export_mime_type, max_chars = 50000 } = args as {
        file_id: string;
        export_mime_type?: string;
        max_chars?: number;
      };
      const drive = await services.drive();
      const meta = await drive.files.get({
        fileId: file_id,
        fields: 'id, name, mimeType, size',
        supportsAllDrives: true,
      });

      const mimeType = meta.data.mimeType || '';
      const exportConfig = EXPORT_MIME_MAP[mimeType];
      let content = '';

      if (exportConfig || export_mime_type) {
        const targetMime = export_mime_type || exportConfig?.exportMime || 'text/plain';
        const res = await drive.files.export(
          { fileId: file_id, mimeType: targetMime },
          { responseType: 'text' }
        );
        content = typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2);
      } else {
        const res = await drive.files.get(
          { fileId: file_id, alt: 'media', supportsAllDrives: true },
          { responseType: 'arraybuffer' }
        );
        const buffer = Buffer.from(res.data as ArrayBuffer);
        content = buffer.toString('utf8');
      }

      const truncated = content.length > max_chars;
      const output = truncated ? `${content.slice(0, max_chars)}\n\n... [Truncated at ${max_chars} of ${content.length} chars]` : content;
      return textResult(`File: ${meta.data.name} (${mimeType})\n\n${output}`);
    },
  },
  {
    definition: {
      name: 'create_drive_folder',
      description: 'Create a new folder in Google Drive.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Folder name' },
          parent_id: { type: 'string', description: 'Optional parent folder ID (defaults to My Drive root)' },
        },
        required: ['name'],
      },
    },
    handler: async (args, services) => {
      const { name, parent_id } = args as { name: string; parent_id?: string };
      const drive = await services.drive();
      const res = await drive.files.create({
        requestBody: {
          name,
          mimeType: 'application/vnd.google-apps.folder',
          ...(parent_id ? { parents: [parent_id] } : {}),
        },
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      });
      return textResult(`✅ Folder created: ${res.data.name}\nID: ${res.data.id}\nLink: ${res.data.webViewLink || 'N/A'}`);
    },
  },
  {
    definition: {
      name: 'create_drive_file',
      description: 'Create a new file with text content in Google Drive (e.g. .txt, .md, .json, .csv, or convert to Google Doc/Sheet).',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'File name' },
          content: { type: 'string', description: 'Text content of the file' },
          mime_type: { type: 'string', default: 'text/plain', description: 'Source content MIME type (default: text/plain)' },
          target_mime_type: {
            type: 'string',
            description: 'Optional Google Workspace MIME type to convert into (e.g. application/vnd.google-apps.document)',
          },
          parent_id: { type: 'string', description: 'Optional parent folder ID' },
        },
        required: ['name', 'content'],
      },
    },
    handler: async (args, services) => {
      const { name, content, mime_type = 'text/plain', target_mime_type, parent_id } = args as {
        name: string;
        content: string;
        mime_type?: string;
        target_mime_type?: string;
        parent_id?: string;
      };
      const drive = await services.drive();
      const res = await drive.files.create({
        requestBody: {
          name,
          ...(target_mime_type ? { mimeType: target_mime_type } : {}),
          ...(parent_id ? { parents: [parent_id] } : {}),
        },
        media: {
          mimeType: mime_type,
          body: Readable.from([content]),
        },
        fields: 'id, name, mimeType, webViewLink',
        supportsAllDrives: true,
      });
      return textResult(`✅ File created: ${res.data.name}\nID: ${res.data.id}\nType: ${res.data.mimeType}\nLink: ${res.data.webViewLink || 'N/A'}`);
    },
  },
  {
    definition: {
      name: 'upload_drive_file',
      description: 'Upload a local file from disk to Google Drive.',
      inputSchema: {
        type: 'object',
        properties: {
          file_path: { type: 'string', description: 'Absolute or relative path to the local file' },
          name: { type: 'string', description: 'Optional file name in Drive (defaults to local filename)' },
          mime_type: { type: 'string', description: 'Optional MIME type (auto-detected or application/octet-stream)' },
          parent_id: { type: 'string', description: 'Optional parent folder ID' },
        },
        required: ['file_path'],
      },
    },
    handler: async (args, services) => {
      const { file_path, name, mime_type, parent_id } = args as {
        file_path: string;
        name?: string;
        mime_type?: string;
        parent_id?: string;
      };
      if (!fs.existsSync(file_path)) {
        throw new Error(`Local file not found: ${file_path}`);
      }
      const drive = await services.drive();
      const fileName = name || path.basename(file_path);
      const res = await drive.files.create({
        requestBody: {
          name: fileName,
          ...(parent_id ? { parents: [parent_id] } : {}),
        },
        media: {
          mimeType: mime_type || 'application/octet-stream',
          body: fs.createReadStream(file_path),
        },
        fields: 'id, name, mimeType, size, webViewLink',
        supportsAllDrives: true,
      });
      return textResult(`✅ Uploaded: ${res.data.name}\nID: ${res.data.id}\nSize: ${formatBytes(res.data.size)}\nLink: ${res.data.webViewLink || 'N/A'}`);
    },
  },
  {
    definition: {
      name: 'update_drive_file',
      description: 'Rename a Google Drive file/folder, update its description, or move it to a different parent folder.',
      inputSchema: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'File or folder ID to update' },
          name: { type: 'string', description: 'New name' },
          description: { type: 'string', description: 'New description' },
          add_parent_id: { type: 'string', description: 'Destination folder ID to add' },
          remove_parent_id: { type: 'string', description: 'Old parent folder ID to remove (use with add_parent_id to move)' },
        },
        required: ['file_id'],
      },
    },
    handler: async (args, services) => {
      const { file_id, name, description, add_parent_id, remove_parent_id } = args as {
        file_id: string;
        name?: string;
        description?: string;
        add_parent_id?: string;
        remove_parent_id?: string;
      };
      const drive = await services.drive();
      const requestBody: Record<string, string> = {};
      if (name !== undefined) requestBody.name = name;
      if (description !== undefined) requestBody.description = description;

      let removeParents = remove_parent_id;
      if (add_parent_id && !removeParents) {
        const meta = await drive.files.get({ fileId: file_id, fields: 'parents', supportsAllDrives: true });
        if (meta.data.parents?.length) {
          removeParents = meta.data.parents.join(',');
        }
      }

      const res = await drive.files.update({
        fileId: file_id,
        requestBody,
        ...(add_parent_id ? { addParents: add_parent_id } : {}),
        ...(removeParents ? { removeParents } : {}),
        fields: 'id, name, parents, webViewLink',
        supportsAllDrives: true,
      });
      return textResult(`✅ Updated: ${res.data.name} (${res.data.id})\nLink: ${res.data.webViewLink || 'N/A'}`);
    },
  },
  {
    definition: {
      name: 'copy_drive_file',
      description: 'Copy an existing file in Google Drive.',
      inputSchema: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'Source file ID to copy' },
          name: { type: 'string', description: 'Name for the copied file' },
          parent_id: { type: 'string', description: 'Optional destination folder ID' },
        },
        required: ['file_id'],
      },
    },
    handler: async (args, services) => {
      const { file_id, name, parent_id } = args as { file_id: string; name?: string; parent_id?: string };
      const drive = await services.drive();
      const res = await drive.files.copy({
        fileId: file_id,
        requestBody: {
          ...(name ? { name } : {}),
          ...(parent_id ? { parents: [parent_id] } : {}),
        },
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      });
      return textResult(`✅ Copied: ${res.data.name}\nID: ${res.data.id}\nLink: ${res.data.webViewLink || 'N/A'}`);
    },
  },
  {
    definition: {
      name: 'delete_drive_file',
      description: 'Trash or permanently delete a file/folder in Google Drive. Moves to trash by default.',
      inputSchema: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'File or folder ID' },
          permanently: { type: 'boolean', default: false, description: 'If true, permanently deletes instead of moving to trash' },
        },
        required: ['file_id'],
      },
    },
    handler: async (args, services) => {
      const { file_id, permanently = false } = args as { file_id: string; permanently?: boolean };
      const drive = await services.drive();
      if (permanently) {
        await drive.files.delete({ fileId: file_id, supportsAllDrives: true });
        return textResult(`✅ Permanently deleted file ${file_id}`);
      }
      await drive.files.update({
        fileId: file_id,
        requestBody: { trashed: true },
        supportsAllDrives: true,
      });
      return textResult(`✅ Moved file ${file_id} to trash`);
    },
  },
  {
    definition: {
      name: 'share_drive_file',
      description: 'Share a Google Drive file or folder with a user, group, domain, or anyone with the link.',
      inputSchema: {
        type: 'object',
        properties: {
          file_id: { type: 'string', description: 'File or folder ID to share' },
          role: {
            type: 'string',
            enum: ['reader', 'commenter', 'writer'],
            default: 'reader',
            description: 'Permission role (reader, commenter, writer)',
          },
          type: {
            type: 'string',
            enum: ['user', 'group', 'domain', 'anyone'],
            default: 'user',
            description: 'Permission target type',
          },
          email_address: { type: 'string', description: 'Required when type is user or group' },
          domain: { type: 'string', description: 'Required when type is domain' },
          send_notification: { type: 'boolean', default: true, description: 'Send email notification (for user/group)' },
        },
        required: ['file_id'],
      },
    },
    handler: async (args, services) => {
      const {
        file_id,
        role = 'reader',
        type = 'user',
        email_address,
        domain,
        send_notification = true,
      } = args as {
        file_id: string;
        role?: string;
        type?: string;
        email_address?: string;
        domain?: string;
        send_notification?: boolean;
      };
      if ((type === 'user' || type === 'group') && !email_address) {
        throw new Error(`email_address is required when type is '${type}'.`);
      }
      if (type === 'domain' && !domain) {
        throw new Error("domain is required when type is 'domain'.");
      }

      const drive = await services.drive();
      const res = await drive.permissions.create({
        fileId: file_id,
        sendNotificationEmail: type === 'user' || type === 'group' ? send_notification : undefined,
        requestBody: {
          role,
          type,
          ...(email_address ? { emailAddress: email_address } : {}),
          ...(domain ? { domain } : {}),
        },
        fields: 'id, role, type, emailAddress',
        supportsAllDrives: true,
      });
      const fileMeta = await drive.files.get({ fileId: file_id, fields: 'webViewLink', supportsAllDrives: true });
      return textResult(
        `✅ Shared file ${file_id} (${res.data.type}: ${res.data.emailAddress || domain || 'anyone'} as ${res.data.role})\nPermission ID: ${res.data.id}\nLink: ${fileMeta.data.webViewLink || 'N/A'}`
      );
    },
  },
];
