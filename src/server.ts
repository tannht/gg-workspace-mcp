import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import pkg from '../package.json' with { type: 'json' };
import {
  allTools,
  createGoogleServices,
  toolRegistry,
  type GoogleServices,
} from './tools/index.js';

export function createServer(services: GoogleServices = createGoogleServices()): Server {
  const server = new Server(
    {
      name: 'gg-workspace-mcp',
      version: pkg.version,
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: allTools.map((t) => t.definition),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      const registered = toolRegistry.get(name);
      if (!registered) {
        throw new Error(`Tool not found: ${name}`);
      }
      return await registered.handler((args as Record<string, any>) || {}, services);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: 'text', text: `❌ Error: ${message}` }],
        isError: true,
      };
    }
  });

  return server;
}
