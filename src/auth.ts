import { google } from 'googleapis';
import express from 'express';
import fs from 'fs';
import dotenv from 'dotenv';
import { OAuth2Client } from 'google-auth-library';

dotenv.config();

export const SCOPES = [
    'https://www.googleapis.com/auth/gmail.modify',
    'https://www.googleapis.com/auth/gmail.labels',
    'https://www.googleapis.com/auth/gmail.settings.basic',
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/calendar',
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/presentations',
    'https://www.googleapis.com/auth/youtube',
    'https://www.googleapis.com/auth/youtube.force-ssl',
];

const TOKEN_PATH = process.env.GOOGLE_TOKEN_PATH || '.token.json';
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const CRED_FILE_PATH = process.env.GOOGLE_CREDENTIALS_PATH || 'credentials.json';
const AUTH_PORT = parseInt(process.env.AUTH_PORT || '3838', 10);

let oauth2Client: OAuth2Client | null = null;
let tokenListenerAttached = false;

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function loadCredentials() {
    if (CLIENT_ID && CLIENT_SECRET) {
        return { client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: `http://localhost:${AUTH_PORT}/callback` };
    }
    if (fs.existsSync(CRED_FILE_PATH)) {
        const content = fs.readFileSync(CRED_FILE_PATH, 'utf8');
        const keys = JSON.parse(content);
        const key = keys.installed || keys.web;
        return { client_id: key.client_id, client_secret: key.client_secret, redirect_uri: key.redirect_uris[0] };
    }
    throw new Error('Google Credentials not found. Set GOOGLE_CLIENT_ID/SECRET or GOOGLE_CREDENTIALS_PATH.');
}

function persistTokens(tokens: Record<string, unknown>) {
    if (process.env.GOOGLE_TOKEN_JSON) return;
    try {
        let existing: Record<string, unknown> = {};
        if (fs.existsSync(TOKEN_PATH)) {
            existing = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
        }
        const merged = { ...existing, ...tokens };
        fs.writeFileSync(TOKEN_PATH, JSON.stringify(merged, null, 2));
    } catch (error) {
        console.error('⚠️ Failed to persist refreshed Google tokens:', error);
    }
}

export async function getAuthClient(): Promise<OAuth2Client> {
    const { client_id, client_secret, redirect_uri } = loadCredentials();
    if (!oauth2Client) {
        oauth2Client = new google.auth.OAuth2(client_id, client_secret, redirect_uri);
    }

    if (!tokenListenerAttached) {
        oauth2Client.on('tokens', (tokens) => {
            if (tokens && (tokens.access_token || tokens.refresh_token)) {
                persistTokens(tokens as Record<string, unknown>);
            }
        });
        tokenListenerAttached = true;
    }

    const tokenJson = process.env.GOOGLE_TOKEN_JSON;
    if (tokenJson) {
        oauth2Client.setCredentials(JSON.parse(tokenJson));
    } else if (fs.existsSync(TOKEN_PATH)) {
        const token = fs.readFileSync(TOKEN_PATH, 'utf8');
        oauth2Client.setCredentials(JSON.parse(token));
    }

    const creds = oauth2Client.credentials;
    if (!creds || (!creds.access_token && !creds.refresh_token)) {
        console.error(`\n🔐 NOT AUTHENTICATED. Please open http://localhost:${AUTH_PORT} to login.\n`);
    }

    return oauth2Client;
}

export function startAuthPortal() {
    const app = express();

    app.get('/', async (_req, res) => {
        let authenticated = false;
        try {
            const client = await getAuthClient();
            const creds = client.credentials;
            authenticated = !!(creds && (creds.access_token || creds.refresh_token));
        } catch (_e) {}

        res.send(`
            <html><head><title>Google Workspace Portal</title></head>
            <body style='font-family:sans-serif;padding:50px;background:#f0f2f5;display:flex;justify-content:center'>
            <div style='max-width:500px;background:#fff;padding:40px;border-radius:15px;box-shadow:0 4px 20px rgba(0,0,0,.1);text-align:center'>
            <h1 style='color:#1a73e8'>Google Workspace Portal</h1>
            <p style='font-size:18px;color:${authenticated ? "#4CAF50" : "#f44336"};font-weight:bold'>
                ${authenticated ? "Authenticated ✅" : "Not Authenticated ❌"}
            </p>
            <hr style='border:0;border-top:1px solid #eee;margin:20px 0'>
            <a href='/login' style='display:inline-block;padding:15px 30px;background:#1a73e8;color:#fff;text-decoration:none;border-radius:5px;font-weight:bold'>Authorize with Google</a>
            </div></body></html>
        `);
    });

    app.get('/login', async (_req, res) => {
        try {
            const client = await getAuthClient();
            const authUrl = client.generateAuthUrl({ access_type: 'offline', scope: SCOPES, prompt: 'consent' });
            res.redirect(authUrl);
        } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            res.status(500).send(`<h1>Error ❌</h1><p>${escapeHtml(message)}</p>`);
        }
    });

    app.get('/callback', async (req, res) => {
        const oauthError = req.query.error as string | undefined;
        if (oauthError) {
            res.status(400).send(`<h1>Authorization Denied ❌</h1><p>${escapeHtml(oauthError)}</p><a href='/login'>Try Again</a>`);
            return;
        }

        const code = req.query.code as string | undefined;
        if (!code) {
            res.status(400).send("<h1>Error ❌</h1><p>Missing authorization code.</p><a href='/login'>Try Again</a>");
            return;
        }

        try {
            const client = await getAuthClient();
            const { tokens } = await client.getToken(code);
            client.setCredentials(tokens);
            fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
            res.send("<h1>Authenticated! ✅</h1><p>Token saved. You can close this tab.</p><a href='/'>Back to Portal</a>");
        } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            res.status(500).send(`<h1>Error ❌</h1><p>${escapeHtml(message)}</p><a href='/login'>Try Again</a>`);
        }
    });

    const httpServer = app.listen(AUTH_PORT, '0.0.0.0', () => {
        console.error(`\n🌐 Auth Portal running at http://localhost:${AUTH_PORT}\n`);
    });

    httpServer.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`⚠️ Auth Portal port ${AUTH_PORT} is already in use; continuing without starting another portal.`);
        } else {
            console.error('⚠️ Auth Portal error:', err.message);
        }
    });
}
