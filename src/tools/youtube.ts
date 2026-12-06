import fs from 'fs';
import type { RegisteredTool } from './types.js';
import { textResult } from './utils.js';

export const youtubeTools: RegisteredTool[] = [
  {
    definition: {
      name: 'youtube_search',
      description: 'Search YouTube for videos, channels, or playlists.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query string' },
          type: {
            type: 'string',
            enum: ['video', 'channel', 'playlist'],
            default: 'video',
            description: 'Resource type to search (default: video)',
          },
          max_results: { type: 'number', default: 10, description: 'Max results (1-50, default: 10)' },
          order: {
            type: 'string',
            enum: ['relevance', 'date', 'rating', 'title', 'viewCount'],
            default: 'relevance',
            description: 'Sort order',
          },
          channel_id: { type: 'string', description: 'Optional channel ID to filter results' },
        },
        required: ['query'],
      },
    },
    handler: async (args, services) => {
      const {
        query,
        type = 'video',
        max_results = 10,
        order = 'relevance',
        channel_id,
      } = args as {
        query: string;
        type?: string;
        max_results?: number;
        order?: string;
        channel_id?: string;
      };
      const youtube = await services.youtube();
      const res = await youtube.search.list({
        part: ['snippet'],
        q: query,
        type: [type],
        maxResults: Math.min(50, Math.max(1, max_results)),
        order,
        ...(channel_id ? { channelId: channel_id } : {}),
      });
      const items = res.data.items || [];
      if (items.length === 0) return textResult('No YouTube results found.');
      const text = items
        .map((item) => {
          const id = item.id?.videoId || item.id?.channelId || item.id?.playlistId || 'N/A';
          const kind = item.id?.videoId ? 'video' : item.id?.channelId ? 'channel' : 'playlist';
          const url =
            kind === 'video'
              ? `https://www.youtube.com/watch?v=${id}`
              : kind === 'channel'
                ? `https://www.youtube.com/channel/${id}`
                : `https://www.youtube.com/playlist?list=${id}`;
          return `- ${item.snippet?.title}\n  ID: ${id} (${kind}) | Channel: ${item.snippet?.channelTitle}\n  Published: ${item.snippet?.publishedAt}\n  URL: ${url}`;
        })
        .join('\n\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_get_video',
      description: 'Get detailed metadata, duration, tags, status, and statistics for a YouTube video.',
      inputSchema: {
        type: 'object',
        properties: {
          video_id: { type: 'string', description: 'YouTube video ID (or comma-separated IDs)' },
        },
        required: ['video_id'],
      },
    },
    handler: async (args, services) => {
      const { video_id } = args as { video_id: string };
      const ids = video_id.split(',').map((s) => s.trim()).filter(Boolean);
      const youtube = await services.youtube();
      const res = await youtube.videos.list({
        part: ['snippet', 'contentDetails', 'statistics', 'status'],
        id: ids,
      });
      const videos = res.data.items || [];
      if (videos.length === 0) return textResult(`Video not found: ${video_id}`);
      const text = videos
        .map((v) => {
          const s = v.snippet;
          const st = v.statistics;
          return [
            `Title: ${s?.title}`,
            `Video ID: ${v.id}`,
            `URL: https://www.youtube.com/watch?v=${v.id}`,
            `Channel: ${s?.channelTitle} (${s?.channelId})`,
            `Published: ${s?.publishedAt}`,
            `Duration: ${v.contentDetails?.duration || 'N/A'} | Privacy: ${v.status?.privacyStatus || 'N/A'}`,
            `Views: ${st?.viewCount ?? 'N/A'} | Likes: ${st?.likeCount ?? 'N/A'} | Comments: ${st?.commentCount ?? 'N/A'}`,
            `Tags: ${s?.tags?.join(', ') || 'None'}`,
            `Description:\n${s?.description || '(empty)'}`,
          ].join('\n');
        })
        .join('\n\n---\n\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_get_channel',
      description: 'Get YouTube channel information and statistics. Defaults to the authenticated user\'s channel if no ID/handle is provided.',
      inputSchema: {
        type: 'object',
        properties: {
          channel_id: { type: 'string', description: 'YouTube channel ID' },
          handle: { type: 'string', description: 'YouTube handle e.g. @GoogleDevelopers' },
          mine: { type: 'boolean', description: 'Set true to fetch the authenticated user\'s channel' },
        },
      },
    },
    handler: async (args, services) => {
      const { channel_id, handle, mine } = args as {
        channel_id?: string;
        handle?: string;
        mine?: boolean;
      };
      const youtube = await services.youtube();
      const useMine = mine ?? (!channel_id && !handle);
      const res = await youtube.channels.list({
        part: ['snippet', 'statistics', 'contentDetails'],
        ...(channel_id ? { id: [channel_id] } : {}),
        ...(handle ? { forHandle: handle } : {}),
        ...(useMine ? { mine: true } : {}),
      });
      const channels = res.data.items || [];
      if (channels.length === 0) return textResult('No YouTube channel found.');
      const text = channels
        .map((c) => {
          const st = c.statistics;
          const uploadsId = c.contentDetails?.relatedPlaylists?.uploads || 'N/A';
          return [
            `Channel: ${c.snippet?.title} (${c.snippet?.customUrl || 'N/A'})`,
            `ID: ${c.id}`,
            `URL: https://www.youtube.com/channel/${c.id}`,
            `Subscribers: ${st?.subscriberCount ?? 'N/A'} | Views: ${st?.viewCount ?? 'N/A'} | Videos: ${st?.videoCount ?? 'N/A'}`,
            `Uploads Playlist ID: ${uploadsId}`,
            `Description: ${c.snippet?.description || '(empty)'}`,
          ].join('\n');
        })
        .join('\n\n---\n\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_list_my_videos',
      description: 'List videos uploaded to the authenticated user\'s YouTube channel.',
      inputSchema: {
        type: 'object',
        properties: {
          max_results: { type: 'number', default: 20, description: 'Max videos to return (1-50, default: 20)' },
        },
      },
    },
    handler: async (args, services) => {
      const { max_results = 20 } = args as { max_results?: number };
      const youtube = await services.youtube();
      const channelRes = await youtube.channels.list({
        part: ['contentDetails'],
        mine: true,
      });
      const uploadsId = channelRes.data.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!uploadsId) return textResult('No uploads playlist found for this channel.');

      const listRes = await youtube.playlistItems.list({
        part: ['snippet', 'contentDetails'],
        playlistId: uploadsId,
        maxResults: Math.min(50, Math.max(1, max_results)),
      });
      const items = listRes.data.items || [];
      if (items.length === 0) return textResult('No uploaded videos found.');
      const text = items
        .map((item) => {
          const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
          return `- ${item.snippet?.title} (${vid})\n  Published: ${item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt}\n  URL: https://www.youtube.com/watch?v=${vid}`;
        })
        .join('\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_update_video',
      description: 'Update metadata (title, description, tags, category, privacy status) of an uploaded YouTube video.',
      inputSchema: {
        type: 'object',
        properties: {
          video_id: { type: 'string', description: 'YouTube video ID' },
          title: { type: 'string', description: 'New video title' },
          description: { type: 'string', description: 'New video description' },
          tags: { type: 'array', items: { type: 'string' }, description: 'New list of tags' },
          category_id: { type: 'string', description: 'YouTube video category ID (e.g. "22" for People & Blogs, "28" for Science & Tech)' },
          privacy_status: { type: 'string', enum: ['public', 'unlisted', 'private'], description: 'Privacy status' },
        },
        required: ['video_id'],
      },
    },
    handler: async (args, services) => {
      const { video_id, title, description, tags, category_id, privacy_status } = args as {
        video_id: string;
        title?: string;
        description?: string;
        tags?: string[];
        category_id?: string;
        privacy_status?: string;
      };
      const youtube = await services.youtube();
      const existing = await youtube.videos.list({
        part: ['snippet', 'status'],
        id: [video_id],
      });
      const current = existing.data.items?.[0];
      if (!current) throw new Error(`Video not found: ${video_id}`);

      const updatedSnippet = {
        title: title ?? current.snippet?.title ?? '',
        description: description ?? current.snippet?.description ?? '',
        tags: tags ?? current.snippet?.tags,
        categoryId: category_id ?? current.snippet?.categoryId ?? '22',
      };
      const parts = ['snippet'];
      const requestBody: Record<string, unknown> = {
        id: video_id,
        snippet: updatedSnippet,
      };
      if (privacy_status !== undefined) {
        parts.push('status');
        requestBody.status = {
          ...current.status,
          privacyStatus: privacy_status,
        };
      }

      const res = await youtube.videos.update({
        part: parts,
        requestBody,
      });
      return textResult(
        `✅ Video updated: ${res.data.snippet?.title} (${res.data.id})\nPrivacy: ${res.data.status?.privacyStatus || current.status?.privacyStatus}\nURL: https://www.youtube.com/watch?v=${res.data.id}`
      );
    },
  },
  {
    definition: {
      name: 'youtube_upload_video',
      description: 'Upload a local video file to the authenticated user\'s YouTube channel.',
      inputSchema: {
        type: 'object',
        properties: {
          file_path: { type: 'string', description: 'Path to local video file' },
          title: { type: 'string', description: 'Video title' },
          description: { type: 'string', default: '', description: 'Video description' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Video tags' },
          category_id: { type: 'string', default: '22', description: 'YouTube category ID (default: "22")' },
          privacy_status: {
            type: 'string',
            enum: ['private', 'unlisted', 'public'],
            default: 'private',
            description: 'Privacy status (default: private)',
          },
        },
        required: ['file_path', 'title'],
      },
    },
    handler: async (args, services) => {
      const {
        file_path,
        title,
        description = '',
        tags,
        category_id = '22',
        privacy_status = 'private',
      } = args as {
        file_path: string;
        title: string;
        description?: string;
        tags?: string[];
        category_id?: string;
        privacy_status?: string;
      };
      if (!fs.existsSync(file_path)) {
        throw new Error(`Video file not found: ${file_path}`);
      }
      const youtube = await services.youtube();
      const res = await youtube.videos.insert({
        part: ['snippet', 'status'],
        requestBody: {
          snippet: {
            title,
            description,
            ...(tags ? { tags } : {}),
            categoryId: category_id,
          },
          status: {
            privacyStatus: privacy_status,
          },
        },
        media: {
          body: fs.createReadStream(file_path),
        },
      });
      return textResult(
        `✅ Video uploaded: ${res.data.snippet?.title}\nID: ${res.data.id}\nPrivacy: ${res.data.status?.privacyStatus}\nURL: https://www.youtube.com/watch?v=${res.data.id}`
      );
    },
  },
  {
    definition: {
      name: 'youtube_list_playlists',
      description: 'List YouTube playlists for the authenticated user or a specified channel.',
      inputSchema: {
        type: 'object',
        properties: {
          channel_id: { type: 'string', description: 'Optional channel ID (if omitted, lists authenticated user\'s playlists)' },
          max_results: { type: 'number', default: 25, description: 'Max playlists to return (1-50)' },
        },
      },
    },
    handler: async (args, services) => {
      const { channel_id, max_results = 25 } = args as { channel_id?: string; max_results?: number };
      const youtube = await services.youtube();
      const res = await youtube.playlists.list({
        part: ['snippet', 'contentDetails', 'status'],
        ...(channel_id ? { channelId: channel_id } : { mine: true }),
        maxResults: Math.min(50, Math.max(1, max_results)),
      });
      const items = res.data.items || [];
      if (items.length === 0) return textResult('No playlists found.');
      const text = items
        .map(
          (p) =>
            `- ${p.snippet?.title} (${p.id})\n  Videos: ${p.contentDetails?.itemCount ?? 0} | Privacy: ${p.status?.privacyStatus || 'N/A'}\n  URL: https://www.youtube.com/playlist?list=${p.id}`
        )
        .join('\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_get_playlist_items',
      description: 'List videos inside a YouTube playlist.',
      inputSchema: {
        type: 'object',
        properties: {
          playlist_id: { type: 'string', description: 'YouTube playlist ID' },
          max_results: { type: 'number', default: 25, description: 'Max items to return (1-50)' },
        },
        required: ['playlist_id'],
      },
    },
    handler: async (args, services) => {
      const { playlist_id, max_results = 25 } = args as { playlist_id: string; max_results?: number };
      const youtube = await services.youtube();
      const res = await youtube.playlistItems.list({
        part: ['snippet', 'contentDetails'],
        playlistId: playlist_id,
        maxResults: Math.min(50, Math.max(1, max_results)),
      });
      const items = res.data.items || [];
      if (items.length === 0) return textResult('No items found in playlist.');
      const text = items
        .map((item, idx) => {
          const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
          return `${idx + 1}. ${item.snippet?.title} (${vid}) - https://www.youtube.com/watch?v=${vid}`;
        })
        .join('\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_create_playlist',
      description: 'Create a new YouTube playlist.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Playlist title' },
          description: { type: 'string', default: '', description: 'Playlist description' },
          privacy_status: {
            type: 'string',
            enum: ['private', 'unlisted', 'public'],
            default: 'private',
            description: 'Privacy status (default: private)',
          },
        },
        required: ['title'],
      },
    },
    handler: async (args, services) => {
      const { title, description = '', privacy_status = 'private' } = args as {
        title: string;
        description?: string;
        privacy_status?: string;
      };
      const youtube = await services.youtube();
      const res = await youtube.playlists.insert({
        part: ['snippet', 'status'],
        requestBody: {
          snippet: { title, description },
          status: { privacyStatus: privacy_status },
        },
      });
      return textResult(
        `✅ Playlist created: ${res.data.snippet?.title}\nID: ${res.data.id}\nURL: https://www.youtube.com/playlist?list=${res.data.id}`
      );
    },
  },
  {
    definition: {
      name: 'youtube_add_to_playlist',
      description: 'Add a YouTube video to a playlist.',
      inputSchema: {
        type: 'object',
        properties: {
          playlist_id: { type: 'string', description: 'Target YouTube playlist ID' },
          video_id: { type: 'string', description: 'YouTube video ID to add' },
          position: { type: 'number', description: 'Optional 0-based position in the playlist' },
        },
        required: ['playlist_id', 'video_id'],
      },
    },
    handler: async (args, services) => {
      const { playlist_id, video_id, position } = args as {
        playlist_id: string;
        video_id: string;
        position?: number;
      };
      const youtube = await services.youtube();
      const res = await youtube.playlistItems.insert({
        part: ['snippet'],
        requestBody: {
          snippet: {
            playlistId: playlist_id,
            resourceId: {
              kind: 'youtube#video',
              videoId: video_id,
            },
            ...(position !== undefined ? { position } : {}),
          },
        },
      });
      return textResult(`✅ Added video ${video_id} to playlist ${playlist_id} (item ID: ${res.data.id})`);
    },
  },
  {
    definition: {
      name: 'youtube_list_comments',
      description: 'List top-level comments on a YouTube video.',
      inputSchema: {
        type: 'object',
        properties: {
          video_id: { type: 'string', description: 'YouTube video ID' },
          max_results: { type: 'number', default: 20, description: 'Max comment threads to return (1-100)' },
          order: { type: 'string', enum: ['time', 'relevance'], default: 'relevance' },
        },
        required: ['video_id'],
      },
    },
    handler: async (args, services) => {
      const { video_id, max_results = 20, order = 'relevance' } = args as {
        video_id: string;
        max_results?: number;
        order?: string;
      };
      const youtube = await services.youtube();
      const res = await youtube.commentThreads.list({
        part: ['snippet', 'replies'],
        videoId: video_id,
        maxResults: Math.min(100, Math.max(1, max_results)),
        order,
        textFormat: 'plainText',
      });
      const threads = res.data.items || [];
      if (threads.length === 0) return textResult('No comments found.');
      const text = threads
        .map((t) => {
          const c = t.snippet?.topLevelComment?.snippet;
          const id = t.snippet?.topLevelComment?.id;
          const replyCount = t.snippet?.totalReplyCount ?? 0;
          return `- [${id}] ${c?.authorDisplayName} (${c?.publishedAt}, 👍 ${c?.likeCount ?? 0}, 💬 ${replyCount}):\n  ${c?.textDisplay}`;
        })
        .join('\n\n');
      return textResult(text);
    },
  },
  {
    definition: {
      name: 'youtube_post_comment',
      description: 'Post a top-level comment on a YouTube video, or reply to an existing comment.',
      inputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'Comment text' },
          video_id: { type: 'string', description: 'YouTube video ID (required for top-level comment)' },
          parent_comment_id: { type: 'string', description: 'Parent comment ID (provide this to reply to an existing comment)' },
        },
        required: ['text'],
      },
    },
    handler: async (args, services) => {
      const { text, video_id, parent_comment_id } = args as {
        text: string;
        video_id?: string;
        parent_comment_id?: string;
      };
      const youtube = await services.youtube();
      if (parent_comment_id) {
        const res = await youtube.comments.insert({
          part: ['snippet'],
          requestBody: {
            snippet: {
              parentId: parent_comment_id,
              textOriginal: text,
            },
          },
        });
        return textResult(`✅ Reply posted! Comment ID: ${res.data.id}`);
      }
      if (!video_id) {
        throw new Error('Either video_id (for top-level comment) or parent_comment_id (for reply) is required.');
      }
      const res = await youtube.commentThreads.insert({
        part: ['snippet'],
        requestBody: {
          snippet: {
            videoId: video_id,
            topLevelComment: {
              snippet: {
                textOriginal: text,
              },
            },
          },
        },
      });
      return textResult(`✅ Comment posted on video ${video_id}! Comment ID: ${res.data.id}`);
    },
  },
];
