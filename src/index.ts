import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { startAuthPortal } from './auth.js';
import { createServer } from './server.js';

async function main() {
  startAuthPortal();
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('🚀 Google Workspace & YouTube MCP (TypeScript) running on stdio');
}

main().catch((error) => {
  console.error('Fatal error in main():', error);
  process.exit(1);
});
