# gg-workspace-mcp 

The **fastest**, most lightweight **Google Workspace MCP Server** powered by [Bun](https://bun.sh/). ⚡️

Manage your entire Google Workspace & YouTube (Gmail, Calendar, Drive, Docs, Sheets, Slides, YouTube) directly through natural language with AI assistants like Claude, Cursor, and more.

> **📚 Documentation**
> - **[Installation & User Guide](GUIDE.md)** - Full setup instructions, authentication, and troubleshooting.
> - **[Client Configuration](MCP_CLIENTS.md)** - Ready-to-use configs for Claude, Cursor, VS Code, JetBrains, and 20+ other clients.

---

## 🌟 Features

- **⚡ Blazing Fast:** Built with Bun for near-instant execution and low overhead.
- **🔐 1-Click Auth:** Built-in Auth Portal for effortless Google Account connection.
- **🛠️ Comprehensive:** 58 tools covering Gmail, Calendar, Drive, Docs, Sheets, Slides, and YouTube.
- **🛡️ Secure:** Pure TypeScript implementation with official Google SDKs.

---

## 🚀 Quick Start

**Prerequisite:** [Bun](https://bun.sh) installed.

1. **Clone & Install**
   ```bash
   git clone https://github.com/tannht/gg-workspace-mcp.git
   cd gg-workspace-mcp
   bun install
   ```

2. **Set Credentials**
   ```bash
   cp .env.example .env
   # Edit .env and update GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET
   ```
   *(See [GUIDE.md](GUIDE.md) for how to get these credentials)*

3. **Run Server**
   ```bash
   bun run src/index.ts
   ```

---

## 🤖 MCP Client Integration

We support **25+ clients** including Claude Desktop, Cursor, VS Code, JetBrains, and more.

👉 **[Click here to view the full Client Configuration Guide (MCP_CLIENTS.md)](MCP_CLIENTS.md)**

**Quick Example (Claude Desktop):**

Using **Bun** (recommended, faster):
```json
{
  "mcpServers": {
    "gg-workspace-mcp": {
      "command": "bunx",
      "args": ["gg-workspace-mcp"],
      "env": {
        "GOOGLE_CLIENT_ID": "...",
        "GOOGLE_CLIENT_SECRET": "..."
      }
    }
  }
}
```

Using **npm/npx**:
```json
{
  "mcpServers": {
    "gg-workspace-mcp": {
      "command": "npx",
      "args": ["gg-workspace-mcp"],
      "env": {
        "GOOGLE_CLIENT_ID": "...",
        "GOOGLE_CLIENT_SECRET": "..."
      }
    }
  }
}
```

---

## 🧰 Available Tools

| Category | Available Tools |
| :--- | :--- |
| **📧 Gmail** | `get_account_info`, `send_email`, `search_emails`, `get_email`, `create_draft`, `list_gmail_labels` |
| **📅 Calendar** | `list_calendars`, `list_calendar_events`, `create_calendar_event`, `update_calendar_event`, `delete_calendar_event` |
| **📁 Drive** | `list_drive_folders`, `search_drive`, `get_drive_file`, `read_drive_file`, `create_drive_folder`, `create_drive_file`, `upload_drive_file`, `update_drive_file`, `copy_drive_file`, `delete_drive_file`, `share_drive_file` |
| **📝 Docs** | `create_document`, `get_document`, `append_to_document`, `insert_text_in_document`, `replace_text_in_document`, `delete_document_content`, `format_document_text`, `insert_document_table` |
| **📊 Sheets** | `create_spreadsheet`, `get_spreadsheet_info`, `read_spreadsheet`, `update_spreadsheet`, `append_to_spreadsheet`, `batch_update_spreadsheet`, `clear_spreadsheet_range`, `add_sheet`, `rename_sheet`, `delete_sheet`, `find_replace_in_spreadsheet` |
| **🖼️ Slides** | `create_presentation`, `get_presentation`, `add_slide`, `add_text_to_slide`, `delete_slide` |
| **▶️ YouTube** | `youtube_search`, `youtube_get_video`, `youtube_get_channel`, `youtube_list_my_videos`, `youtube_update_video`, `youtube_upload_video`, `youtube_list_playlists`, `youtube_get_playlist_items`, `youtube_create_playlist`, `youtube_add_to_playlist`, `youtube_list_comments`, `youtube_post_comment` |

---

## 🛠️ Local Development

```bash
# Run locally
bun run src/index.ts

# Run tests (if added)
bun test
```

For detailed troubleshooting and development setup, see [GUIDE.md](GUIDE.md).

---

## 📄 License
MIT © [Hoang Tan](https://github.com/tannht)
