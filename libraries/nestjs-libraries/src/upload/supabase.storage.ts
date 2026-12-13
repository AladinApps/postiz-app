import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { Readable } from 'stream';
import { isSafePublicHttpsUrl } from '@gitroom/nestjs-libraries/dtos/webhooks/webhook.url.validator';
import { ssrfSafeDispatcher } from '@gitroom/nestjs-libraries/dtos/webhooks/ssrf.safe.dispatcher';
import { parseDataUrl } from './data.url';
import { IUploadProvider } from './upload.interface';
import { supabasePasswordSession, supabaseRequest } from '../services/supabase';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { fileTypeFromBuffer } = require('file-type');

const mimeTypes = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif',
  'image/bmp', 'image/tiff', 'video/mp4', 'audio/mpeg', 'audio/mp4',
  'audio/wav', 'audio/ogg',
]);

let storageSession: Promise<{ token: string; validUntil: number }> | undefined;

async function storageToken() {
  const observed = storageSession;
  const cached = await observed;
  if (cached && cached.validUntil > Date.now()) {
    return cached.token;
  }
  if (storageSession === observed) {
    const email = process.env.POSTIZ_SUPABASE_STORAGE_EMAIL;
    const password = process.env.POSTIZ_SUPABASE_STORAGE_PASSWORD;
    if (!email || !password) throw new Error('Supabase storage account is required');
    storageSession = supabasePasswordSession(email, password)
      .then(({ access_token, expires_in }) => ({
        token: access_token,
        validUntil: Date.now() + Math.max(0, expires_in - 60) * 1000,
      }))
      .catch((error) => {
        storageSession = undefined;
        throw error;
      });
  }
  return (await storageSession!).token;
}

export class SupabaseStorage implements IUploadProvider {
  private bucket = process.env.POSTIZ_SUPABASE_STORAGE_BUCKET || 'postiz-private';
  private baseUrl = `${process.env.FRONTEND_URL}/api/supabase-media/`;

  private keyPath(key: string) {
    if (!/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(key) ||
        key.split('/').some((part) => part === '.' || part === '..')) {
      throw new Error('Invalid storage key');
    }
    return `${encodeURIComponent(this.bucket)}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  private signature(encoded: string) {
    const key = process.env.POSTIZ_SUPABASE_MEDIA_SIGNING_KEY || process.env.JWT_SECRET;
    if (!key) throw new Error('A media signing key is required');
    return createHmac('sha256', key)
      .update(`postiz:supabase-storage:v1:${encoded}`).digest();
  }

  publicUrl(key: string) {
    this.keyPath(key);
    const encoded = Buffer.from(key).toString('base64url');
    const filename = key.split('/').at(-1);
    return `${this.baseUrl}${encoded}/${this.signature(encoded).toString('base64url')}/${filename}`;
  }

  private keyFromUrl(url: string) {
    let candidate: URL;
    try {
      candidate = new URL(url);
    } catch {
      return null;
    }
    const route = new URL(this.baseUrl);
    const legacyOrigins = (process.env.POSTIZ_SUPABASE_MEDIA_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim());
    if (
      (candidate.origin !== route.origin && !legacyOrigins.includes(candidate.origin)) ||
      !candidate.pathname.startsWith(route.pathname) ||
      candidate.username || candidate.password || candidate.search || candidate.hash
    ) {
      return null;
    }
    const match = candidate.pathname.slice(route.pathname.length).match(/^([a-zA-Z0-9_-]{1,2048})\/([a-zA-Z0-9_-]{43})\/([a-zA-Z0-9._-]+)$/);
    if (!match) return null;
    const received = Buffer.from(match[2], 'base64url');
    if (!timingSafeEqual(received, this.signature(match[1]))) return null;
    const key = Buffer.from(match[1], 'base64url').toString();
    this.keyPath(key);
    return key.split('/').at(-1) === match[3] ? key : null;
  }

  isStoredUrl(url: string) {
    return typeof url === 'string' && !!this.keyFromUrl(url);
  }

  async signDownloadUrl(url: string) {
    const key = this.keyFromUrl(url);
    if (!key) throw new Error('Unknown Postiz media URL');
    const response = await supabaseRequest(
      `/storage/v1/object/sign/${this.keyPath(key)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expiresIn: 300 }),
      },
      await storageToken()
    );
    if (!response.ok) throw new Error('Supabase could not sign this file');
    const { signedURL } = await response.json();
    if (typeof signedURL !== 'string') throw new Error('Invalid signed URL');
    const base = new URL(process.env.POSTIZ_SUPABASE_URL!);
    const signed = new URL(signedURL.startsWith('/object/') ? `/storage/v1${signedURL}` : signedURL, base);
    if (signed.origin !== base.origin || !signed.pathname.startsWith('/storage/v1/object/sign/')) {
      throw new Error('Invalid signed URL');
    }
    return signed.toString();
  }

  async removeFile(path: string) {
    const key = this.keyFromUrl(path);
    if (!key) throw new Error('Unknown Postiz media URL');
    const response = await supabaseRequest(
      `/storage/v1/object/${this.keyPath(key)}`,
      { method: 'DELETE' },
      await storageToken()
    );
    if (!response.ok && response.status !== 404) throw new Error('Supabase could not delete this file');
  }

  async uploadSimple(path: string) {
    const dataUrl = path.startsWith('data:') ? parseDataUrl(path) : null;
    if (dataUrl) return (await this.saveBuffer(dataUrl.buffer)).path;
    if (!(await isSafePublicHttpsUrl(path))) throw new Error('Unsafe URL');
    const response = await fetch(path, {
      // @ts-ignore Node supports an Undici dispatcher
      dispatcher: ssrfSafeDispatcher,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error('Could not download source media');
    return (await this.saveBuffer(Buffer.from(await response.arrayBuffer()))).path;
  }

  async uploadFile(file: Express.Multer.File) {
    return this.saveBuffer(file.buffer, file.originalname);
  }

  async uploadStream(stream: Readable, mimetype: string, ext: string) {
    return this.saveBody(Readable.toWeb(stream) as unknown as BodyInit, mimetype, ext);
  }

  private async saveBuffer(buffer: Buffer, originalName?: string) {
    const type = await fileTypeFromBuffer(buffer);
    if (!type) throw new Error('Unsupported file type');
    const saved = await this.saveBody(new Uint8Array(buffer), type.mime, type.ext);
    return { ...saved, originalname: originalName || saved.originalname };
  }

  private async saveBody(body: BodyInit, mimetype: string, ext: string) {
    if (!mimeTypes.has(mimetype) || !/^[a-z0-9]{1,8}$/.test(ext)) {
      throw new Error('Unsupported file type');
    }
    const filename = `${randomUUID()}.${ext}`;
    const init: RequestInit & { duplex: 'half' } = {
      method: 'POST',
      headers: { 'content-type': mimetype, 'x-upsert': 'false' },
      body,
      duplex: 'half',
    };
    const response = await supabaseRequest(
      `/storage/v1/object/${this.keyPath(filename)}`, init, await storageToken()
    );
    if (!response.ok) throw new Error('Supabase could not store this file');
    return { filename, originalname: filename, mimetype, path: this.publicUrl(filename) };
  }
}
