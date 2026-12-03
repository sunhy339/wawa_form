import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const https = require('node:https');

let server;
let port;
let tempDir;
let outbound;
let prevDataDir;
let prevAdminUser;
let prevAdminPass;
let prevApiKey;

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  return list.map((item) => item.split(';')[0]).join('; ');
}

function requestJson(method, urlPath, body, cookie = '') {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const headers = {};
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (cookie) headers.Cookie = cookie;
    const req = http.request(
      { hostname: '127.0.0.1', port, path: urlPath, method, headers },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {
            json = raw;
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            cookie: extractCookie(res.headers['set-cookie']),
            body: json,
            raw,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

beforeEach(async () => {
  prevDataDir = process.env.DATA_DIR;
  prevAdminUser = process.env.ADMIN_USERNAME;
  prevAdminPass = process.env.ADMIN_PASSWORD;
  prevApiKey = process.env.IMAGE_API_KEY;

  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-form-auth-'));
  process.env.DATA_DIR = tempDir;
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'admin-secret-123';
  process.env.IMAGE_API_KEY = 'sk-initial-env-key-1234567890';

  outbound = vi.spyOn(https, 'request').mockImplementation((options, callback) => {
    const response = new (require('node:events').EventEmitter)();
    response.statusCode = 200;
    response.setEncoding = () => {};
    process.nextTick(() => {
      callback(response);
      response.emit('data', JSON.stringify({ output_text: 'ok', data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }));
      response.emit('end');
    });
    return {
      on: () => {},
      setTimeout: () => {},
      destroy: () => {},
      write: (body) => {
        outbound.lastBody = body;
        outbound.lastOptions = options;
      },
      end: () => {},
    };
  });

  server = require('../../server.cjs').createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = server.address().port;
});

afterEach(async () => {
  outbound.mockRestore();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });

  if (prevDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = prevDataDir;
  if (prevAdminUser === undefined) delete process.env.ADMIN_USERNAME;
  else process.env.ADMIN_USERNAME = prevAdminUser;
  if (prevAdminPass === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = prevAdminPass;
  if (prevApiKey === undefined) delete process.env.IMAGE_API_KEY;
  else process.env.IMAGE_API_KEY = prevApiKey;
});

describe('auth gate, approval workflow, owner isolation, and admin hot-config', () => {
  it('blocks unauthenticated business API calls with 401 and exposes safe /api/auth/me', async () => {
    const meRes = await requestJson('GET', '/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.authenticated).toBe(false);
    expect(meRes.body.user).toBeNull();
    expect(meRes.body.authEnabled).toBe(true);
    expect(meRes.body.config).toMatchObject({
      textModel: 'gpt-6-luna',
      defaultImageModel: 'gpt-image-2',
    });
    expect(JSON.stringify(meRes.body)).not.toContain('sk-initial-env-key');

    for (const [method, urlPath, body] of [
      ['GET', '/api/assets'],
      ['GET', '/api/projects'],
      ['GET', '/api/config/public'],
      ['GET', '/api/image-search?q=dress'],
      ['POST', '/api/generate', { prompt: 'test' }],
      ['POST', '/api/analyze', { referenceImage: 'data:image/png;base64,aW1hZ2U=' }],
      ['POST', '/api/optimize-prompt', { prompt: 'test' }],
    ]) {
      const res = await requestJson(method, urlPath, body);
      expect(res.status).toBe(401);
      expect(res.body.error.message).toBe('请先登录');
    }
  });

  it('registers user as pending, blocks business APIs with 403 until admin approves, and blocks again when disabled', async () => {
    const regRes = await requestJson('POST', '/api/auth/register', {
      username: 'Alice_01',
      password: 'password123',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user).toMatchObject({
      username: 'Alice_01',
      role: 'user',
      status: 'pending',
    });
    expect(regRes.body.user.passwordHash).toBeUndefined();
    expect(regRes.body.user.salt).toBeUndefined();
    const aliceCookie = regRes.cookie;
    expect(aliceCookie).toContain('mf_session=');

    // Duplicate case-insensitive username rejected
    const dupRes = await requestJson('POST', '/api/auth/register', {
      username: 'alice_01',
      password: 'password123',
    });
    expect(dupRes.status).toBe(409);

    // Pending user blocked with 403
    const pendingAssetsRes = await requestJson('GET', '/api/assets', undefined, aliceCookie);
    expect(pendingAssetsRes.status).toBe(403);
    expect(pendingAssetsRes.body.error.message).toContain('待管理员审核');

    // Pending user cannot access admin endpoints
    const forbiddenAdminRes = await requestJson('GET', '/api/admin/users', undefined, aliceCookie);
    expect(forbiddenAdminRes.status).toBe(403);

    // Admin logs in
    const adminLogin = await requestJson('POST', '/api/auth/login', {
      username: 'admin',
      password: 'admin-secret-123',
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');
    const adminCookie = adminLogin.cookie;

    // Admin lists users
    const usersRes = await requestJson('GET', '/api/admin/users', undefined, adminCookie);
    expect(usersRes.status).toBe(200);
    expect(usersRes.body).toHaveLength(2);
    const aliceEntry = usersRes.body.find((u) => u.username === 'Alice_01');
    expect(aliceEntry).toMatchObject({ status: 'pending', assetCount: 0, projectCount: 0 });
    expect(aliceEntry.passwordHash).toBeUndefined();

    // Admin approves Alice
    const approveRes = await requestJson(
      'PATCH',
      `/api/admin/users/${aliceEntry.id}`,
      { status: 'approved' },
      adminCookie
    );
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.status).toBe('approved');

    // Alice can now access public config, create assets and projects
    const publicCfgRes = await requestJson('GET', '/api/config/public', undefined, aliceCookie);
    expect(publicCfgRes.status).toBe(200);

    const createProj = await requestJson(
      'POST',
      '/api/projects',
      { name: 'Alice Project' },
      aliceCookie
    );
    expect(createProj.status).toBe(201);
    expect(createProj.body.ownerId).toBe(aliceEntry.id);

    const createAsset = await requestJson(
      'POST',
      '/api/assets',
      { dataUrl: 'data:image/png;base64,aW1hZ2U=', name: 'alice.png', type: 'generated' },
      aliceCookie
    );
    expect(createAsset.status).toBe(201);
    expect(createAsset.body.ownerId).toBe(aliceEntry.id);

    // Admin sees updated assetCount and projectCount
    const usersAfter = await requestJson('GET', '/api/admin/users', undefined, adminCookie);
    const aliceAfter = usersAfter.body.find((u) => u.id === aliceEntry.id);
    expect(aliceAfter.assetCount).toBe(1);
    expect(aliceAfter.projectCount).toBe(1);

    // Admin disables Alice -> immediately blocked with 403
    const disableRes = await requestJson(
      'PATCH',
      `/api/admin/users/${aliceEntry.id}`,
      { status: 'disabled' },
      adminCookie
    );
    expect(disableRes.status).toBe(200);

    const blockedRes = await requestJson('GET', '/api/projects', undefined, aliceCookie);
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error.message).toContain('已被禁用');

    // Admin cannot demote, disable, or delete self
    const adminId = adminLogin.body.user.id;
    const selfDemote = await requestJson(
      'PATCH',
      `/api/admin/users/${adminId}`,
      { role: 'user' },
      adminCookie
    );
    expect(selfDemote.status).toBe(400);

    const selfDisable = await requestJson(
      'PATCH',
      `/api/admin/users/${adminId}`,
      { status: 'disabled' },
      adminCookie
    );
    expect(selfDisable.status).toBe(400);

    const selfDelete = await requestJson('DELETE', `/api/admin/users/${adminId}`, undefined, adminCookie);
    expect(selfDelete.status).toBe(400);

    // Admin can delete normal user
    const delUser = await requestJson('DELETE', `/api/admin/users/${aliceEntry.id}`, undefined, adminCookie);
    expect(delUser.status).toBe(200);
    expect(delUser.body).toEqual({ ok: true });
  });

  it('strictly isolates assets, /assets/:fileName, and projects by ownerId and assigns legacy items to admin', async () => {
    // Seed a legacy asset & project without ownerId directly on disk
    fs.mkdirSync(path.join(tempDir, 'images'), { recursive: true });
    fs.writeFileSync(path.join(tempDir, 'images', 'legacy.png'), Buffer.from('legacy'));
    fs.writeFileSync(
      path.join(tempDir, 'index.json'),
      JSON.stringify([{ id: 'legacy-asset', name: 'legacy.png', type: 'reference', fileName: 'legacy.png' }])
    );
    fs.writeFileSync(
      path.join(tempDir, 'projects.json'),
      JSON.stringify([{ id: 'legacy-proj', name: 'Legacy Project' }])
    );

    const adminLogin = await requestJson('POST', '/api/auth/login', {
      username: 'admin',
      password: 'admin-secret-123',
    });
    const adminCookie = adminLogin.cookie;

    // Register & approve userA and userB
    const regA = await requestJson('POST', '/api/auth/register', { username: 'userA', password: 'passwordA' });
    const regB = await requestJson('POST', '/api/auth/register', { username: 'userB', password: 'passwordB' });
    await requestJson('PATCH', `/api/admin/users/${regA.body.user.id}`, { status: 'approved' }, adminCookie);
    await requestJson('PATCH', `/api/admin/users/${regB.body.user.id}`, { status: 'approved' }, adminCookie);

    const cookieA = regA.cookie;
    const cookieB = regB.cookie;

    // User A creates asset & project
    const assetA = await requestJson(
      'POST',
      '/api/assets',
      { dataUrl: 'data:image/png;base64,aW1hZ2U=', name: 'a.png', type: 'generated' },
      cookieA
    );
    const projA = await requestJson('POST', '/api/projects', { name: 'Proj A' }, cookieA);

    // User B creates asset & project
    const assetB = await requestJson(
      'POST',
      '/api/assets',
      { dataUrl: 'data:image/png;base64,aW1hZ2U=', name: 'b.png', type: 'generated' },
      cookieB
    );
    const projB = await requestJson('POST', '/api/projects', { name: 'Proj B' }, cookieB);

    // User A sees only A's items
    const listAssetsA = await requestJson('GET', '/api/assets', undefined, cookieA);
    expect(listAssetsA.body.map((x) => x.id)).toEqual([assetA.body.id]);
    const listProjectsA = await requestJson('GET', '/api/projects', undefined, cookieA);
    expect(listProjectsA.body.map((x) => x.id)).toEqual([projA.body.id]);

    // Admin sees only legacy items (not A's or B's)
    const listAssetsAdmin = await requestJson('GET', '/api/assets', undefined, adminCookie);
    expect(listAssetsAdmin.body.map((x) => x.id)).toEqual(['legacy-asset']);
    const listProjectsAdmin = await requestJson('GET', '/api/projects', undefined, adminCookie);
    expect(listProjectsAdmin.body.map((x) => x.id)).toEqual(['legacy-proj']);

    // User A cannot PATCH, DELETE, batch-delete, or fetch raw file of User B's asset
    const patchBbyA = await requestJson('PATCH', `/api/assets/${assetB.body.id}`, { name: 'hacked' }, cookieA);
    expect(patchBbyA.status).toBe(404);

    const delBbyA = await requestJson('DELETE', `/api/assets/${assetB.body.id}`, undefined, cookieA);
    expect(delBbyA.status).toBe(404);

    const batchDelBbyA = await requestJson(
      'POST',
      '/api/assets/batch-delete',
      { ids: [assetB.body.id, 'legacy-asset'] },
      cookieA
    );
    expect(batchDelBbyA.status).toBe(200);
    expect(batchDelBbyA.body).toEqual({ ok: true, deleted: 0 });

    const fileBbyA = await requestJson('GET', `/assets/${assetB.body.fileName}`, undefined, cookieA);
    expect(fileBbyA.status).toBe(404);

    const fileAbyA = await requestJson('GET', `/assets/${assetA.body.fileName}`, undefined, cookieA);
    expect(fileAbyA.status).toBe(200);

    // User A cannot DELETE or overwrite User B's project
    const delProjBbyA = await requestJson('DELETE', `/api/projects/${projB.body.id}`, undefined, cookieA);
    expect(delProjBbyA.status).toBe(404);

    const overwriteProjBbyA = await requestJson(
      'POST',
      '/api/projects',
      { id: projB.body.id, name: 'Stolen' },
      cookieA
    );
    expect(overwriteProjBbyA.status).toBe(403);
  });

  it('allows admin to hot-update LLM/image config, persists and masks apiKey, and applies immediately', async () => {
    const adminLogin = await requestJson('POST', '/api/auth/login', {
      username: 'admin',
      password: 'admin-secret-123',
    });
    const adminCookie = adminLogin.cookie;

    // Initial config masked
    const getCfg1 = await requestJson('GET', '/api/admin/config', undefined, adminCookie);
    expect(getCfg1.status).toBe(200);
    expect(getCfg1.body.hasApiKey).toBe(true);
    expect(getCfg1.body.apiKeyMasked).toBe('sk-ini...7890');
    expect(JSON.stringify(getCfg1.body)).not.toContain('sk-initial-env-key-1234567890');

    // Hot-update config
    const patchCfg = await requestJson(
      'PATCH',
      '/api/admin/config',
      {
        apiBase: 'https://custom-llm.example.com/v2/',
        apiKey: 'sk-new-secret-key-abcdef9999',
        textModel: 'gpt-7-custom',
        defaultImageModel: 'img-pro-3',
        imageModels: ['img-pro-3', 'img-fast-3'],
      },
      adminCookie
    );
    expect(patchCfg.status).toBe(200);
    expect(patchCfg.body).toEqual({
      apiBase: 'https://custom-llm.example.com/v2',
      hasApiKey: true,
      apiKeyMasked: 'sk-new...9999',
      textModel: 'gpt-7-custom',
      defaultImageModel: 'img-pro-3',
      imageModels: ['img-pro-3', 'img-fast-3'],
    });

    // Leaving apiKey empty preserves existing apiKey
    const patchKeepKey = await requestJson(
      'PATCH',
      '/api/admin/config',
      { apiKey: '', textModel: 'gpt-7-turbo' },
      adminCookie
    );
    expect(patchKeepKey.status).toBe(200);
    expect(patchKeepKey.body.apiKeyMasked).toBe('sk-new...9999');
    expect(patchKeepKey.body.textModel).toBe('gpt-7-turbo');

    // Verify persisted in config.json
    const persisted = JSON.parse(fs.readFileSync(path.join(tempDir, 'config.json'), 'utf8'));
    expect(persisted.apiBase).toBe('https://custom-llm.example.com/v2');
    expect(persisted.textModel).toBe('gpt-7-turbo');
    expect(persisted.imageModels).toEqual(['img-pro-3', 'img-fast-3']);

    // Verify /api/optimize-prompt uses updated apiBase, apiKey, textModel
    const optRes = await requestJson(
      'POST',
      '/api/optimize-prompt',
      { prompt: 'doll coat' },
      adminCookie
    );
    expect(optRes.status).toBe(200);
    expect(outbound.lastOptions.hostname).toBe('custom-llm.example.com');
    expect(outbound.lastOptions.path).toBe('/v2/responses');
    expect(outbound.lastOptions.headers.Authorization).toBe('Bearer sk-new-secret-key-abcdef9999');
    expect(JSON.parse(outbound.lastBody).model).toBe('gpt-7-turbo');

    // Verify /api/generate uses updated imageModels & defaultImageModel
    const genRes = await requestJson(
      'POST',
      '/api/generate',
      { prompt: 'doll dress', model: 'unknown-model', referenceImages: [] },
      adminCookie
    );
    expect(genRes.status).toBe(200);
    expect(outbound.lastOptions.hostname).toBe('custom-llm.example.com');
    expect(outbound.lastOptions.path).toBe('/v2/images/generations');
    expect(JSON.parse(outbound.lastBody).model).toBe('img-pro-3');

    // Logout clears cookie
    const logoutRes = await requestJson('POST', '/api/auth/logout', undefined, adminCookie);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers['set-cookie'][0]).toContain('Max-Age=0');
  });
});
