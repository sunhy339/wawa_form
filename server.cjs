const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');

const port = process.env.PORT || 3000;
const root = __dirname;
const maxBodySize = 16 * 1024 * 1024;
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
const DEFAULT_API_BASE = 'https://api.ai-pixel.online/v1';
const DEFAULT_TEXT_MODEL = 'gpt-6-luna';
const DEFAULT_IMAGE_MODEL = 'gpt-image-2';
const DEFAULT_IMAGE_MODELS = [
  'gpt-image-2',
  'gpt-image-2.5-flare',
  'gpt-image-2.5-sunburst',
  'gpt-image-2.6-flare',
  'gpt-image-2.6-sunburst',
];
const SESSION_COOKIE_NAME = 'mf_session';
const SESSION_MAX_AGE = 604800;
const USERNAME_PATTERN = /^[a-zA-Z0-9_\u4e00-\u9fa5]{2,24}$/;
const VALID_ROLES = new Set(['admin', 'user']);
const VALID_STATUSES = new Set(['approved', 'pending', 'disabled']);
const resolutionScales = {
  '1K': 1,
  '2K': 2,
  '4K': 4,
};
const aspectRatioBaseSizes = {
  '1:1': [1024, 1024],
  '3:4': [768, 1024],
  '4:3': [1024, 768],
  '2:3': [1024, 1536],
  '3:2': [1536, 1024],
  '9:16': [768, 1344],
  '16:9': [1344, 768],
};

const fileQueues = new Map();

function resolveStorage(dataDir) {
  const assetRoot = path.resolve(dataDir || process.env.DATA_DIR || path.join(root, 'assets-data'));
  return {
    assetRoot,
    assetImageRoot: path.join(assetRoot, 'images'),
    assetIndex: path.join(assetRoot, 'index.json'),
    projectIndex: path.join(assetRoot, 'projects.json'),
    userIndex: path.join(assetRoot, 'users.json'),
    configIndex: path.join(assetRoot, 'config.json'),
  };
}

function ensureAssetDirs(storage = resolveStorage()) {
  fs.mkdirSync(storage.assetRoot, { recursive: true });
  fs.mkdirSync(storage.assetImageRoot, { recursive: true });
}

function enqueueFileWrite(filePath, task) {
  const prev = fileQueues.get(filePath) || Promise.resolve();
  const next = prev.then(task, task);
  fileQueues.set(filePath, next.catch(() => {}));
  return next;
}

function atomicWriteJson(filePath, data, storage) {
  ensureAssetDirs(storage || { assetRoot: path.dirname(filePath), assetImageRoot: path.join(path.dirname(filePath), 'images') });
  const tempFile = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempFile, filePath);
}

function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const passwordHash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, passwordHash };
}

function verifyPassword(password, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

function signSessionToken(userId, secret) {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, iat: Date.now(), exp: Date.now() + SESSION_MAX_AGE * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.uid || typeof data.exp !== 'number' || data.exp <= Date.now()) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

function buildSessionCookie(token) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`;
}

function buildClearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

function maskApiKey(key) {
  if (!key) return '';
  const str = String(key);
  if (str.length <= 10) {
    if (str.length <= 4) return '****';
    return `${str.slice(0, 2)}...${str.slice(-2)}`;
  }
  return `${str.slice(0, 6)}...${str.slice(-4)}`;
}

function readUsers(storage) {
  const data = readJsonFile(storage.userIndex, []);
  return Array.isArray(data) ? data : [];
}

function readRawConfig(storage) {
  const data = readJsonFile(storage.configIndex, {});
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

function ensureInitialState(storage) {
  ensureAssetDirs(storage);
  const users = readUsers(storage);
  if (!users.some((item) => item.role === 'admin')) {
    const adminUsername = (process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
    const adminPassword = process.env.ADMIN_PASSWORD || 'miniform123';
    const { salt, passwordHash } = hashPassword(adminPassword);
    const now = new Date().toISOString();
    users.unshift({
      id: `admin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      username: adminUsername,
      passwordHash,
      salt,
      role: 'admin',
      status: 'approved',
      createdAt: now,
      updatedAt: now,
    });
    atomicWriteJson(storage.userIndex, users, storage);
  }
  const cfg = readRawConfig(storage);
  if (!process.env.SESSION_SECRET && !cfg.sessionSecret) {
    cfg.sessionSecret = crypto.randomBytes(32).toString('hex');
    atomicWriteJson(storage.configIndex, cfg, storage);
  }
}

function getRuntimeConfig(storage) {
  const cfg = readRawConfig(storage);
  const apiBase = (cfg.apiBase || process.env.IMAGE_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
  const apiKey = cfg.apiKey || process.env.IMAGE_API_KEY || '';
  const textModel = cfg.textModel || process.env.TEXT_MODEL || DEFAULT_TEXT_MODEL;
  const imageModels =
    Array.isArray(cfg.imageModels) && cfg.imageModels.length > 0
      ? cfg.imageModels
      : [...DEFAULT_IMAGE_MODELS];
  const defaultImageModel = cfg.defaultImageModel || process.env.IMAGE_MODEL || imageModels[0] || DEFAULT_IMAGE_MODEL;
  const sessionSecret = process.env.SESSION_SECRET || cfg.sessionSecret || '';
  return {
    apiBase,
    apiKey,
    textModel,
    defaultImageModel,
    imageModels,
    sessionSecret,
  };
}

function getPublicConfig(storage) {
  const cfg = getRuntimeConfig(storage);
  return {
    textModel: cfg.textModel,
    defaultImageModel: cfg.defaultImageModel,
    imageModels: cfg.imageModels,
  };
}

function getAdminConfigView(storage) {
  const cfg = getRuntimeConfig(storage);
  return {
    apiBase: cfg.apiBase,
    hasApiKey: Boolean(cfg.apiKey),
    apiKeyMasked: maskApiKey(cfg.apiKey),
    textModel: cfg.textModel,
    defaultImageModel: cfg.defaultImageModel,
    imageModels: cfg.imageModels,
  };
}

function updateConfig(storage, input) {
  return enqueueFileWrite(storage.configIndex, () => {
    const cfg = readRawConfig(storage);
    if (input.apiBase !== undefined) {
      const nextBase = String(input.apiBase || '').trim().replace(/\/$/, '');
      if (!nextBase) {
        delete cfg.apiBase;
      } else {
        let parsed;
        try {
          parsed = new URL(nextBase);
        } catch {
          throw new Error('API Base URL 格式无效');
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error('API Base URL 仅支持 http 或 https 协议');
        }
        cfg.apiBase = nextBase;
      }
    }
    if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
      cfg.apiKey = input.apiKey.trim();
    }
    if (input.textModel !== undefined) {
      const nextTextModel = String(input.textModel || '').trim();
      if (!nextTextModel) throw new Error('文本模型名称不能为空');
      cfg.textModel = nextTextModel;
    }
    if (input.imageModels !== undefined) {
      if (!Array.isArray(input.imageModels)) {
        throw new Error('生图模型列表必须为非空数组');
      }
      const cleaned = Array.from(
        new Set(
          input.imageModels
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean)
        )
      );
      if (cleaned.length === 0) {
        throw new Error('生图模型列表必须为非空数组');
      }
      cfg.imageModels = cleaned;
    }
    if (input.defaultImageModel !== undefined) {
      const nextDefault = String(input.defaultImageModel || '').trim();
      if (!nextDefault) throw new Error('默认生图模型不能为空');
      cfg.defaultImageModel = nextDefault;
    }
    atomicWriteJson(storage.configIndex, cfg, storage);
    return getAdminConfigView(storage);
  });
}

function getAdminId(storage) {
  const admin = readUsers(storage).find((item) => item.role === 'admin');
  return admin ? admin.id : 'admin';
}

function getAuthenticatedUser(req, storage) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  const { sessionSecret } = getRuntimeConfig(storage);
  const payload = verifySessionToken(token, sessionSecret);
  if (!payload) return null;
  const users = readUsers(storage);
  return users.find((item) => item.id === payload.uid) || null;
}

function registerUser(storage, input) {
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!USERNAME_PATTERN.test(username)) {
    const err = new Error('用户名需为 2~24 位字母、数字、下划线或中文');
    err.status = 400;
    return Promise.reject(err);
  }
  if (password.length < 6) {
    const err = new Error('密码至少需要 6 位');
    err.status = 400;
    return Promise.reject(err);
  }
  return enqueueFileWrite(storage.userIndex, () => {
    const users = readUsers(storage);
    if (users.some((item) => item.username.toLowerCase() === username.toLowerCase())) {
      const err = new Error('用户名已存在');
      err.status = 409;
      throw err;
    }
    const { salt, passwordHash } = hashPassword(password);
    const now = new Date().toISOString();
    const user = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      username,
      passwordHash,
      salt,
      role: 'user',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    users.push(user);
    atomicWriteJson(storage.userIndex, users, storage);
    return user;
  });
}

function updateUserByAdmin(storage, id, input, currentUser) {
  return enqueueFileWrite(storage.userIndex, () => {
    const users = readUsers(storage);
    const user = users.find((item) => item.id === id);
    if (!user) {
      const err = new Error('用户不存在');
      err.status = 404;
      throw err;
    }
    if (input.status !== undefined) {
      if (!VALID_STATUSES.has(input.status)) {
        const err = new Error('无效的用户状态');
        err.status = 400;
        throw err;
      }
      if (user.id === currentUser.id && input.status !== 'approved') {
        const err = new Error('不能禁用或挂起当前管理员账号');
        err.status = 400;
        throw err;
      }
      user.status = input.status;
    }
    if (input.role !== undefined) {
      if (!VALID_ROLES.has(input.role)) {
        const err = new Error('无效的用户角色');
        err.status = 400;
        throw err;
      }
      if (user.id === currentUser.id && input.role !== 'admin') {
        const err = new Error('不能降级当前管理员账号');
        err.status = 400;
        throw err;
      }
      user.role = input.role;
    }
    if (input.password !== undefined && input.password !== '') {
      if (typeof input.password !== 'string' || input.password.length < 6) {
        const err = new Error('新密码至少需要 6 位');
        err.status = 400;
        throw err;
      }
      const { salt, passwordHash } = hashPassword(input.password);
      user.salt = salt;
      user.passwordHash = passwordHash;
    }
    user.updatedAt = new Date().toISOString();
    atomicWriteJson(storage.userIndex, users, storage);
    return sanitizeUser(user);
  });
}

function deleteUserByAdmin(storage, id, currentUser) {
  return enqueueFileWrite(storage.userIndex, () => {
    if (id === currentUser.id) {
      const err = new Error('不能删除当前登录的管理员账号');
      err.status = 400;
      throw err;
    }
    const users = readUsers(storage);
    const index = users.findIndex((item) => item.id === id);
    if (index < 0) {
      const err = new Error('用户不存在');
      err.status = 404;
      throw err;
    }
    if (users[index].role === 'admin') {
      const err = new Error('不能直接删除管理员账号');
      err.status = 400;
      throw err;
    }
    users.splice(index, 1);
    atomicWriteJson(storage.userIndex, users, storage);
    return true;
  });
}

function readAssets(storage) {
  const data = readJsonFile(storage.assetIndex, []);
  return Array.isArray(data) ? data : [];
}

function readProjects(storage) {
  const data = readJsonFile(storage.projectIndex, []);
  return Array.isArray(data) ? data : [];
}

function writeProject(storage, input, ownerId, adminId) {
  return enqueueFileWrite(storage.projectIndex, () => {
    const projects = readProjects(storage);
    const existingIndex = input.id ? projects.findIndex((item) => item.id === input.id) : -1;
    if (existingIndex >= 0 && ownerId) {
      const existingOwner = projects[existingIndex].ownerId || adminId;
      if (existingOwner !== ownerId) {
        const err = new Error('无权修改他人项目');
        err.status = 403;
        throw err;
      }
    }
    const project = {
      ...input,
      id: input.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ownerId: ownerId || input.ownerId || adminId,
      updatedAt: new Date().toISOString(),
      createdAt:
        existingIndex >= 0
          ? projects[existingIndex].createdAt
          : input.createdAt || new Date().toISOString(),
    };
    if (existingIndex >= 0) projects[existingIndex] = project;
    else projects.unshift(project);
    atomicWriteJson(storage.projectIndex, projects.slice(0, 500), storage);
    return project;
  });
}

function deleteProject(storage, id, ownerId, adminId) {
  return enqueueFileWrite(storage.projectIndex, () => {
    const projects = readProjects(storage);
    const index = projects.findIndex(
      (item) => item.id === id && (!ownerId || (item.ownerId || adminId) === ownerId)
    );
    if (index < 0) return false;
    projects.splice(index, 1);
    atomicWriteJson(storage.projectIndex, projects, storage);
    return true;
  });
}

function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const octets = address.split('.').map(Number);
    return !(
      octets[0] === 0 ||
      octets[0] === 10 ||
      octets[0] === 127 ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      octets[0] >= 224
    );
  }
  if (family === 6) {
    const normalized = address.toLowerCase();
    return !(
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.')
    );
  }
  return false;
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function decodeHtmlEntities(value) {
  return String(value || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

const WATERMARK_DOMAINS = [
  '699pic.com',
  '588ku.com',
  'vcg.com',
  'veer.com',
  'nipic.com',
  'shutterstock.com',
  'istockphoto.com',
  'dreamstime.com',
  'alamy.com',
];

function isWatermarkedUrl(value) {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return WATERMARK_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

function parseHuabanResponse(payload, page = 1) {
  const pins = Array.isArray(payload?.pins) ? payload.pins : [];
  const items = [];
  const seen = new Set();
  for (const pin of pins) {
    const file = pin?.file;
    const key = typeof file?.key === 'string' ? file.key.trim() : '';
    if (!key) continue;
    const fileType = String(file?.type || '').toLowerCase();
    if (fileType.includes('gif') || /\.gif$/i.test(key)) continue;
    const width = Number(file?.width || 0);
    const height = Number(file?.height || 0);
    if (width < 450 || height < 450) continue;
    const url = `https://gd-hbimg.huaban.com/${key}`;
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({
      id: String(pin.pin_id || pin.id || `huaban-${page}-${items.length + 1}`),
      title: String(pin.raw_text || pin.board?.title || '').trim(),
      url,
      thumbUrl: `${url}_fw658`,
      width,
      height,
      source: 'huaban',
    });
  }
  return items;
}

function searchHuabanImages(query, page = 1, count = 24) {
  const searchUrl = `https://api.huaban.com/search/file?text=${encodeURIComponent(query)}&page=${page}&per_page=${count}&sort=all`;
  return new Promise((resolve, reject) => {
    const request = https.get(
      searchUrl,
      {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Referer: 'https://huaban.com/',
          Accept: 'application/json, text/plain, */*',
        },
        timeout: 10000,
      },
      (response) => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          response.resume?.();
          return reject(new Error(`花瓣搜图上游异常：${response.statusCode}`));
        }
        let body = '';
        response.setEncoding?.('utf8');
        response.on('data', (chunk) => {
          body += chunk.toString('utf8');
        });
        response.on('end', () => {
          try {
            const data = JSON.parse(body);
            resolve(parseHuabanResponse(data, page));
          } catch {
            reject(new Error('花瓣搜图响应解析失败'));
          }
        });
        response.on('error', reject);
      }
    );
    request.on('timeout', () => request.destroy(new Error('图片搜索请求超时')));
    request.on('error', reject);
  });
}

function parseBingImageHtml(html, page = 1) {
  const items = [];
  const seen = new Set();
  const attrPattern = /\bm="([^"]+)"/g;
  let match;
  while ((match = attrPattern.exec(String(html || ''))) !== null) {
    const raw = decodeHtmlEntities(match[1]);
    if (!raw.startsWith('{')) continue;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    const rawUrl = typeof parsed.murl === 'string' ? parsed.murl.trim() : '';
    const rawThumb = typeof parsed.turl === 'string' ? parsed.turl.trim() : '';
    const validUrl = /^https:\/\//i.test(rawUrl) ? rawUrl : '';
    const validThumb = /^https:\/\//i.test(rawThumb) ? rawThumb : '';
    const primaryUrl = validUrl || validThumb;
    if (!primaryUrl || seen.has(primaryUrl)) continue;
    if (isWatermarkedUrl(primaryUrl) || isWatermarkedUrl(parsed.purl)) continue;
    seen.add(primaryUrl);
    const width = Number(parsed.w || parsed.width || parsed.mw || 0) || undefined;
    const height = Number(parsed.h || parsed.height || parsed.mh || 0) || undefined;
    items.push({
      id: String(parsed.cid || parsed.mid || parsed.id || `bing-${page}-${items.length + 1}`),
      title: String(parsed.t || parsed.desc || '').trim(),
      url: primaryUrl,
      thumbUrl: validThumb || primaryUrl,
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      source: typeof parsed.purl === 'string' ? parsed.purl.trim() : '',
    });
  }
  return items;
}

function searchBingImages(q, page = 1, count = 24) {
  const first = (page - 1) * count + 1;
  const searchUrl = `https://cn.bing.com/images/async?q=${encodeURIComponent(q)}&first=${first}&count=${count}&mmasync=1&qft=+filterui:imagesize-large+filterui:photo-photo`;
  return new Promise((resolve, reject) => {
    const request = https.get(
      searchUrl,
      {
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
        timeout: 10000,
      },
      (response) => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          response.resume?.();
          return reject(new Error(`图片搜索上游异常：${response.statusCode}`));
        }
        let html = '';
        response.setEncoding?.('utf8');
        response.on('data', (chunk) => {
          html += chunk.toString('utf8');
        });
        response.on('end', () => {
          resolve(parseBingImageHtml(html, page));
        });
        response.on('error', reject);
      }
    );
    request.on('timeout', () => request.destroy(new Error('图片搜索请求超时')));
    request.on('error', reject);
  });
}

async function downloadRemoteImage(value, redirectCount = 0) {
  if (redirectCount > 3) {
    throw new Error('远程图片重定向次数过多');
  }
  let target;
  try {
    target = new URL(value);
  } catch {
    throw new Error('远程图片地址无效');
  }
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('仅支持公网 HTTPS 图片地址');
  }
  const addresses = await dns.lookup(target.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new Error('远程图片地址必须指向公网服务器');
  }
  return new Promise((resolve, reject) => {
    const selectedAddress = addresses[0];
    const request = https.get(
      target,
      {
        lookup: (_hostname, _options, callback) =>
          callback(null, selectedAddress.address, selectedAddress.family),
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
        },
        timeout: 90000,
        maxHeaderSize: 16 * 1024,
      },
      (response) => {
        if (
          [301, 302, 303, 307, 308].includes(response.statusCode) &&
          response.headers.location
        ) {
          response.resume();
          let nextUrl;
          try {
            nextUrl = new URL(response.headers.location, target).toString();
          } catch {
            return reject(new Error('远程图片重定向地址无效'));
          }
          downloadRemoteImage(nextUrl, redirectCount + 1).then(resolve, reject);
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          response.resume();
          return reject(new Error(`远程图片下载失败：${response.statusCode}`));
        }
        const contentType = String(response.headers['content-type'] || '');
        if (!contentType.startsWith('image/')) {
          response.resume();
          return reject(new Error('远程地址未返回图片'));
        }
        const declaredLength = Number(response.headers['content-length'] || 0);
        if (declaredLength > maxBodySize) {
          response.destroy();
          return reject(new Error('远程图片过大'));
        }
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > maxBodySize) {
            response.destroy();
            reject(new Error('远程图片过大'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => resolve({ type: contentType, data: Buffer.concat(chunks) }));
      }
    );
    request.on('timeout', () => request.destroy(new Error('远程图片下载超时')));
    request.on('error', reject);
  });
}

async function writeAsset(storage, input, ownerId, adminId) {
  let mimeType;
  let imageBuffer;
  if (input.dataUrl) {
    const match = String(input.dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('只支持图片资产');
    mimeType = match[1];
    imageBuffer = Buffer.from(match[2], 'base64');
    if (imageBuffer.length > maxBodySize) throw new Error('请求图片过大，请选择 10MB 以内的图片');
  } else if (input.url) {
    let remote;
    try {
      remote = await downloadRemoteImage(input.url);
    } catch (primaryError) {
      if (input.fallbackUrl && input.fallbackUrl !== input.url) {
        remote = await downloadRemoteImage(input.fallbackUrl);
      } else {
        throw primaryError;
      }
    }
    mimeType = remote.type;
    imageBuffer = remote.data;
  } else {
    throw new Error('缺少图片内容');
  }

  ensureAssetDirs(storage);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const extension = (mimeType.split('/')[1] || 'png').replace('jpeg', 'jpg').split(';')[0];
  const fileName = `${id}.${extension}`;
  fs.writeFileSync(path.join(storage.assetImageRoot, fileName), imageBuffer);

  const asset = {
    id,
    ownerId: ownerId || input.ownerId || adminId,
    name: input.name || fileName,
    type: input.type || 'reference',
    category: input.category || input.type || 'reference',
    tags: Array.isArray(input.tags) ? input.tags.slice(0, 12) : [],
    metadata: input.metadata || {},
    fileName,
    createdAt: new Date().toISOString(),
  };

  return enqueueFileWrite(storage.assetIndex, () => {
    const assets = readAssets(storage);
    assets.unshift(asset);
    atomicWriteJson(storage.assetIndex, assets.slice(0, 2000), storage);
    return asset;
  });
}

function updateAsset(storage, id, input, ownerId, adminId) {
  return enqueueFileWrite(storage.assetIndex, () => {
    const assets = readAssets(storage);
    const asset = assets.find(
      (item) => item.id === id && (!ownerId || (item.ownerId || adminId) === ownerId)
    );
    if (!asset) return null;
    if (typeof input.name === 'string' && input.name.trim()) asset.name = input.name.trim();
    if (Array.isArray(input.tags)) asset.tags = input.tags.slice(0, 12);
    if (typeof input.favorite === 'boolean') asset.favorite = input.favorite;
    atomicWriteJson(storage.assetIndex, assets, storage);
    return asset;
  });
}

function deleteAsset(storage, id, ownerId, adminId) {
  return enqueueFileWrite(storage.assetIndex, () => {
    const assets = readAssets(storage);
    const asset = assets.find(
      (item) => item.id === id && (!ownerId || (item.ownerId || adminId) === ownerId)
    );
    if (!asset) return false;
    fs.rmSync(path.join(storage.assetImageRoot, asset.fileName), { force: true });
    atomicWriteJson(
      storage.assetIndex,
      assets.filter((item) => item.id !== id),
      storage
    );
    return true;
  });
}

function batchDeleteAssets(storage, ids, ownerId, adminId) {
  const idSet = new Set(ids.map((item) => String(item)));
  return enqueueFileWrite(storage.assetIndex, () => {
    const assets = readAssets(storage);
    const remaining = [];
    let deleted = 0;
    for (const asset of assets) {
      const canDelete = idSet.has(asset.id) && (!ownerId || (asset.ownerId || adminId) === ownerId);
      if (canDelete) {
        fs.rmSync(path.join(storage.assetImageRoot, asset.fileName), { force: true });
        deleted += 1;
      } else {
        remaining.push(asset);
      }
    }
    if (deleted > 0) {
      atomicWriteJson(storage.assetIndex, remaining, storage);
    }
    return deleted;
  });
}

function sendJson(res, status, body, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(body));
}

function requestApi({ apiBase, endpoint, headers, body }) {
  return new Promise((resolve, reject) => {
    const target = new URL(`${apiBase}${endpoint}`);
    const client = target.protocol === 'http:' ? http : https;
    const request = client.request(
      {
        hostname: target.hostname,
        ...(target.port ? { port: target.port } : {}),
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers,
      },
      (response) => {
        let data = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (data += chunk));
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode, body: JSON.parse(data) });
          } catch {
            resolve({ status: response.statusCode, body: { error: { message: data } } });
          }
        });
      }
    );
    request.on('error', reject);
    request.write(body);
    request.end();
  });
}

function extractResponseText(body) {
  if (body.output_text) return body.output_text;
  return (body.output || [])
    .flatMap((item) => item.content || [])
    .map((item) => item.text || '')
    .join('');
}

function makeMultipart(fields, images) {
  const boundary = `----mini-form-${Date.now()}`;
  const chunks = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
    );
  }
  images.filter(Boolean).forEach((image, index) => {
    const match = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('参考图格式不受支持，请重新上传 PNG 或 JPG');
    const extension = match[1].split('/')[1].replace('jpeg', 'jpg');
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="reference-${index + 1}.${extension}"\r\nContent-Type: ${match[1]}\r\n\r\n`
      )
    );
    chunks.push(Buffer.from(match[2], 'base64'));
    chunks.push(Buffer.from('\r\n'));
  });
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), boundary };
}

function streamResponsesApi(runtimeConfig, payload, res, fallbackError = '上游请求失败') {
  const key = runtimeConfig.apiKey;
  const body = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const target = new URL(`${runtimeConfig.apiBase}/responses`);
    const client = target.protocol === 'http:' ? http : https;
    const request = client.request(
      {
        hostname: target.hostname,
        ...(target.port ? { port: target.port } : {}),
        path: `${target.pathname}${target.search}`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (response) => {
        let pending = '';
        let buffered = '';
        let streamed = false;
        let completed = false;
        let fullText = '';
        response.setEncoding('utf8');

        function startStream() {
          if (streamed) return;
          streamed = true;
          res.writeHead(response.statusCode || 200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.flushHeaders?.();
        }

        function send(event, data) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }

        function consume(frame) {
          const event = frame.match(/^event:\s*(.+)$/m)?.[1];
          const data = frame
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim())
            .join('\n');
          if (!data || data === '[DONE]') return;
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch {
            return;
          }
          if (event === 'response.output_text.delta' && parsed.delta) {
            fullText += parsed.delta;
            startStream();
            send('delta', { text: parsed.delta });
          } else if (event === 'response.completed') {
            const text = extractResponseText(parsed.response || {});
            if (text) fullText = text;
            startStream();
            send('complete', { text: fullText });
            completed = true;
          } else if (event === 'error' || event === 'response.failed') {
            const message = parsed.error?.message || fallbackError;
            if (streamed) send('error', { error: message });
            else reject(new Error(message));
          }
        }

        response.on('data', (chunk) => {
          if (streamed || String(response.headers['content-type'] || '').includes('text/event-stream')) {
            startStream();
            pending += chunk;
            const frames = pending.split(/\r?\n\r?\n/);
            pending = frames.pop() || '';
            frames.forEach(consume);
          } else {
            buffered += chunk;
          }
        });

        response.on('end', () => {
          if (streamed) {
            if (pending.trim()) consume(pending);
            if (!completed) {
              send('error', { error: '上游流未正常完成' });
              if (!res.writableEnded) res.end();
              resolve();
              return;
            }
            if (!res.writableEnded) res.end();
            resolve();
          } else {
            if (response.statusCode < 200 || response.statusCode >= 300) {
              let parsed;
              try {
                parsed = JSON.parse(buffered);
              } catch {
                parsed = { error: { message: buffered } };
              }
              return reject(new Error(parsed.error?.message || fallbackError));
            }
            const parsed = JSON.parse(buffered);
            const text = extractResponseText(parsed);
            res.writeHead(response.statusCode || 200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
              Connection: 'keep-alive',
            });
            res.flushHeaders?.();
            send('delta', { text });
            send('complete', { text });
            res.end();
            resolve();
          }
        });

        response.on('error', reject);
      }
    );
    request.setTimeout(60000, () => request.destroy(new Error('上游请求超时')));
    request.on('error', (error) => {
      if (!res.headersSent) reject(error);
      else {
        if (!res.writableEnded) res.end();
        resolve();
      }
    });
    res.on('close', () => {
      if (!res.writableEnded) request.destroy();
    });
    request.write(body);
    request.end();
  });
}

const ANALYZE_REFERENCE_PROMPT =
  '请分析以下参考图中的设计要素，只分析服装、配饰、背景与材质细节，不识别人物身份。请返回严格 JSON，不要 Markdown。仅包含 garments（数组，每项含 category（取值为 "服装" | "配饰" | "背景" | "细节"）、name、color、material、silhouette，每项描述简洁准确尽量不超过20字）和 overall_style。全部用简体中文填写。';

const ANALYZE_ROLE_LABELS = {
  fashion: '服装参考图（真人穿搭、娃衣款式图或平铺服装图，仅提取服装设计）',
  accessory: '配饰参考图',
  background: '背景场景参考图',
  detail: '材质细节参考图',
  edit: '局部修改参考图',
};

function buildAnalyzeContent(input) {
  let rawItems = [];
  if (typeof input === 'string') {
    rawItems = [{ url: input, role: 'fashion', note: '' }];
  } else if (Array.isArray(input?.referenceImages) && input.referenceImages.length > 0) {
    rawItems = input.referenceImages
      .map((item) =>
        typeof item === 'string'
          ? { url: item, role: 'fashion', note: '' }
          : {
              url: item?.url || '',
              role: typeof item?.role === 'string' && item.role ? item.role : 'fashion',
              note: typeof item?.note === 'string' ? item.note.trim() : '',
            }
      )
      .filter((item) => Boolean(item.url));
  } else if (input?.referenceImage) {
    rawItems = [{ url: input.referenceImage, role: 'fashion', note: '' }];
  }

  if (!rawItems.length) {
    throw new Error('缺少可解析的参考图');
  }

  const content = [
    {
      type: 'input_text',
      text: ANALYZE_REFERENCE_PROMPT,
    },
  ];

  rawItems.forEach((item, index) => {
    const roleLabel = ANALYZE_ROLE_LABELS[item.role] || ANALYZE_ROLE_LABELS.fashion;
    const noteSuffix = item.note ? `；用户备注：${item.note}` : '';
    content.push({
      type: 'input_text',
      text: `参考图 ${index + 1}（${roleLabel}${noteSuffix}）：`,
    });
    content.push({
      type: 'input_image',
      image_url: item.url,
    });
  });

  return content;
}

async function analyzeReference(runtimeConfig, input) {
  const key = runtimeConfig.apiKey;
  const body = JSON.stringify({
    model: runtimeConfig.textModel,
    reasoning: { effort: 'low' },
    input: [
      {
        role: 'user',
        content: buildAnalyzeContent(input),
      },
    ],
  });
  const result = await requestApi({
    apiBase: runtimeConfig.apiBase,
    endpoint: '/responses',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
    body,
  });
  return { status: result.status, body: { text: extractResponseText(result.body), raw: result.body } };
}

function analyzeReferenceStream(runtimeConfig, input, res) {
  return streamResponsesApi(
    runtimeConfig,
    {
      model: runtimeConfig.textModel,
      stream: true,
      reasoning: { effort: 'low' },
      input: [
        {
          role: 'user',
          content: buildAnalyzeContent(input),
        },
      ],
    },
    res,
    '服装解析失败'
  );
}

function buildOptimizePromptPayload(runtimeConfig, input, stream) {
  const refImages = Array.isArray(input.referenceImages)
    ? input.referenceImages.filter((item) => item && typeof item.url === 'string' && item.url).slice(0, 6)
    : [];
  const contextLines = [
    input.dollTypeLabel ? `娃娃类型：${input.dollTypeLabel}` : '',
    input.designMode ? `创作模式：${input.designMode}` : '',
    `是否上传穿搭参考图：${input.hasFashion ? '是' : '否'}`,
    `是否上传娃衣实物参考图：${input.hasDollwear ? '是' : '否'}`,
    input.description ? `用户设计描述（核心意图）：${input.description}` : '',
    input.prompt ? `基础结构约束：${input.prompt}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const wantsRedesign =
    Boolean(input.redesignFromScratch) ||
    input.designMode === 'creative' ||
    /类似|仿照|不能完全一样|不要一样|改款|新一套|换一套|衍生|重新设计/.test(String(input.description || ''));

  const content = [
    {
      type: 'input_text',
      text: `你是专业的娃衣设计师与 AI 生图提示词专家。请结合下方附带的参考图（如有）以及用户的「设计描述」，生成一段具体、可直接用于生图的简体中文提示词。\n要求：\n1. 必须先看懂参考图里的实际服装风格、色系、面料与娃体特征，再严格围绕「用户设计描述」展开具体设计。${wantsRedesign ? '\n2. 【重要：衍生新款重绘模式】生图阶段将不传入原图以避免照搬原图，而是直接根据你写的这段提示词全新重绘！因此你必须：(a) 明确写出娃体本身的可爱外观特征（例如“20cm 软萌棉花娃娃，短绒毛绒布料肌肤、大圆头刺绣眼、蓬松短发与圆润短胖四肢，非 BJD 非真人比例”）；(b) 保留参考图的主题氛围与相近色系，但设计出**版型明显不同**的全新单品（换帽型、换外套剪裁、换刺绣图案与下装）；(c) 明确描写**全新的拍摄场景与背景道具**（严禁照搬原图背景）。' : '\n2. 严格保留娃衣参考图的娃体头身比、躯干长度与微缩比例约束（绝不拉长成真人比例），保持单主体真实摄影与画幅要求，禁止拼图或分屏。'}\n3. 保持单主体真实微缩摄影质感与目标画幅，绝不拉长成真人比例，禁止拼图或分屏。\n4. 语言具体精炼，控制在 150～260 字之间，全部使用简体中文，方便用户直接阅读和微调；只输出最终生图提示词纯文本，不要输出 Markdown、标题或解释。\n\n${contextLines}`,
    },
  ];

  refImages.forEach((item, index) => {
    const roleLabel = item.role || '参考图';
    const noteText = item.note ? `（用户备注：${item.note}）` : '';
    content.push({ type: 'input_text', text: `参考图 ${index + 1} [${roleLabel}]${noteText}：` });
    content.push({ type: 'input_image', image_url: item.url });
  });

  return {
    model: runtimeConfig.textModel,
    ...(stream ? { stream: true } : {}),
    reasoning: { effort: 'low' },
    input: [
      {
        role: 'user',
        content,
      },
    ],
  };
}

async function optimizePrompt(runtimeConfig, input) {
  const key = runtimeConfig.apiKey;
  const body = JSON.stringify(buildOptimizePromptPayload(runtimeConfig, input, false));
  const result = await requestApi({
    apiBase: runtimeConfig.apiBase,
    endpoint: '/responses',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
    body,
  });
  return { status: result.status, body: { text: extractResponseText(result.body) } };
}

function optimizePromptStream(runtimeConfig, input, res) {
  return streamResponsesApi(
    runtimeConfig,
    buildOptimizePromptPayload(runtimeConfig, input, true),
    res,
    '提示词优化失败'
  );
}

function resolveImageSize(input) {
  const hasResolution =
    input.resolution && Object.prototype.hasOwnProperty.call(resolutionScales, input.resolution);
  const hasAspectRatio =
    input.aspectRatio &&
    Object.prototype.hasOwnProperty.call(aspectRatioBaseSizes, input.aspectRatio);
  if (hasResolution || hasAspectRatio) {
    const scale = hasResolution ? resolutionScales[input.resolution] : 1;
    const [baseWidth, baseHeight] = hasAspectRatio
      ? aspectRatioBaseSizes[input.aspectRatio]
      : aspectRatioBaseSizes['1:1'];
    return `${baseWidth * scale}x${baseHeight * scale}`;
  }
  return input.size || '1024x1024';
}

function normalizeGeneratedResult(result) {
  if (!result?.body || !Array.isArray(result.body.data)) return result;
  const data = result.body.data.map((item) => {
    if (!item || typeof item.url !== 'string') return item;
    if (/^http:\/\//i.test(item.url)) {
      return { ...item, url: item.url.replace(/^http:\/\//i, 'https://') };
    }
    return item;
  });
  return { ...result, body: { ...result.body, data } };
}

async function generateImage(runtimeConfig, input) {
  const key = runtimeConfig.apiKey;
  if (!key) throw new Error('未配置 IMAGE_API_KEY');
  const selectedModel = runtimeConfig.imageModels.includes(input.model)
    ? input.model
    : runtimeConfig.defaultImageModel;
  const size = resolveImageSize(input);
  if (input.referenceImages?.length || input.referenceImage) {
    const images = input.referenceImages?.length ? input.referenceImages : [input.referenceImage];
    const multipart = makeMultipart(
      { model: selectedModel, prompt: input.prompt, size, response_format: 'url' },
      images
    );
    const result = await requestApi({
      apiBase: runtimeConfig.apiBase,
      endpoint: '/images/edits',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': `multipart/form-data; boundary=${multipart.boundary}`,
        'Content-Length': multipart.body.length,
      },
      body: multipart.body,
    });
    return normalizeGeneratedResult(result);
  }
  const body = JSON.stringify({
    model: selectedModel,
    prompt: input.prompt,
    size,
    response_format: 'url',
  });
  const result = await requestApi({
    apiBase: runtimeConfig.apiBase,
    endpoint: '/images/generations',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
    body,
  });
  return normalizeGeneratedResult(result);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    let exceeded = false;
    req.on('data', (chunk) => {
      if (exceeded) return;
      size += chunk.length;
      if (size > maxBodySize) {
        exceeded = true;
        const error = new Error('请求图片过大，请选择 10MB 以内的图片');
        error.code = 'BODY_TOO_LARGE';
        reject(error);
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!exceeded) resolve(raw);
    });
    req.on('error', (error) => {
      if (!exceeded) reject(error);
    });
  });
}

function createServer(options = {}) {
  const storage = resolveStorage(options.dataDir);
  const disableAuth =
    typeof options.disableAuth === 'boolean'
      ? options.disableAuth
      : process.env.DISABLE_AUTH === 'true';
  ensureInitialState(storage);

  return http.createServer(async (req, res) => {
    const urlPath = req.url.split('?')[0];
    const currentUser = getAuthenticatedUser(req, storage);
    const adminId = getAdminId(storage);

    function requireApproved() {
      if (disableAuth) {
        return { allowed: true, user: currentUser, ownerId: null };
      }
      if (!currentUser) {
        sendJson(res, 401, { error: { message: '请先登录' } });
        return { allowed: false };
      }
      if (currentUser.status !== 'approved') {
        const message =
          currentUser.status === 'disabled'
            ? '账号已被禁用，请联系管理员'
            : '账号待管理员审核开通后方可使用';
        sendJson(res, 403, { error: { message } });
        return { allowed: false };
      }
      return { allowed: true, user: currentUser, ownerId: currentUser.id };
    }

    function requireAdmin() {
      if (!currentUser) {
        sendJson(res, 401, { error: { message: '请先登录' } });
        return null;
      }
      if (currentUser.status !== 'approved' || currentUser.role !== 'admin') {
        sendJson(res, 403, { error: { message: '需要管理员权限' } });
        return null;
      }
      return currentUser;
    }

    // --- Auth routes ---
    if (req.method === 'GET' && urlPath === '/api/auth/me') {
      return sendJson(res, 200, {
        authenticated: Boolean(currentUser),
        user: currentUser
          ? {
              id: currentUser.id,
              username: currentUser.username,
              role: currentUser.role,
              status: currentUser.status,
            }
          : null,
        authEnabled: !disableAuth,
        config: getPublicConfig(storage),
      });
    }

    if (req.method === 'POST' && urlPath === '/api/auth/register') {
      try {
        const input = JSON.parse((await readBody(req)) || '{}');
        const user = await registerUser(storage, input);
        const { sessionSecret } = getRuntimeConfig(storage);
        const token = signSessionToken(user.id, sessionSecret);
        return sendJson(
          res,
          201,
          { user: sanitizeUser(user) },
          { 'Set-Cookie': buildSessionCookie(token) }
        );
      } catch (error) {
        return sendJson(res, error.status || 400, { error: { message: error.message } });
      }
    }

    if (req.method === 'POST' && urlPath === '/api/auth/login') {
      try {
        const input = JSON.parse((await readBody(req)) || '{}');
        const username = typeof input.username === 'string' ? input.username.trim() : '';
        const password = typeof input.password === 'string' ? input.password : '';
        const users = readUsers(storage);
        const user = users.find((item) => item.username.toLowerCase() === username.toLowerCase());
        if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
          return sendJson(res, 401, { error: { message: '用户名或密码错误' } });
        }
        const { sessionSecret } = getRuntimeConfig(storage);
        const token = signSessionToken(user.id, sessionSecret);
        return sendJson(
          res,
          200,
          { user: sanitizeUser(user) },
          { 'Set-Cookie': buildSessionCookie(token) }
        );
      } catch (error) {
        return sendJson(res, 400, { error: { message: error.message } });
      }
    }

    if (req.method === 'POST' && urlPath === '/api/auth/logout') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildClearSessionCookie() });
    }

    if (req.method === 'GET' && urlPath === '/api/config/public') {
      if (!disableAuth) {
        if (!currentUser) {
          return sendJson(res, 401, { error: { message: '请先登录' } });
        }
        if (currentUser.status !== 'approved' && currentUser.role !== 'admin') {
          const message =
            currentUser.status === 'disabled'
              ? '账号已被禁用，请联系管理员'
              : '账号待管理员审核开通后方可使用';
          return sendJson(res, 403, { error: { message } });
        }
      }
      return sendJson(res, 200, getPublicConfig(storage));
    }

    // --- Admin routes ---
    if (urlPath.startsWith('/api/admin/')) {
      const adminUser = requireAdmin();
      if (!adminUser) return;

      if (req.method === 'GET' && urlPath === '/api/admin/users') {
        const users = readUsers(storage);
        const assets = readAssets(storage);
        const projects = readProjects(storage);
        const assetCounts = new Map();
        const projectCounts = new Map();
        for (const asset of assets) {
          const owner = asset.ownerId || adminId;
          assetCounts.set(owner, (assetCounts.get(owner) || 0) + 1);
        }
        for (const project of projects) {
          const owner = project.ownerId || adminId;
          projectCounts.set(owner, (projectCounts.get(owner) || 0) + 1);
        }
        const list = users.map((user) => ({
          ...sanitizeUser(user),
          assetCount: assetCounts.get(user.id) || 0,
          projectCount: projectCounts.get(user.id) || 0,
        }));
        return sendJson(res, 200, list);
      }

      if (req.method === 'PATCH' && urlPath.startsWith('/api/admin/users/')) {
        try {
          const id = path.basename(urlPath);
          const input = JSON.parse((await readBody(req)) || '{}');
          const updated = await updateUserByAdmin(storage, id, input, adminUser);
          return sendJson(res, 200, updated);
        } catch (error) {
          return sendJson(res, error.status || 400, { error: { message: error.message } });
        }
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/admin/users/')) {
        try {
          const id = path.basename(urlPath);
          await deleteUserByAdmin(storage, id, adminUser);
          return sendJson(res, 200, { ok: true });
        } catch (error) {
          return sendJson(res, error.status || 400, { error: { message: error.message } });
        }
      }

      if (req.method === 'GET' && urlPath === '/api/admin/config') {
        return sendJson(res, 200, getAdminConfigView(storage));
      }

      if (req.method === 'PATCH' && urlPath === '/api/admin/config') {
        try {
          const input = JSON.parse((await readBody(req)) || '{}');
          const updated = await updateConfig(storage, input);
          return sendJson(res, 200, updated);
        } catch (error) {
          return sendJson(res, 400, { error: { message: error.message } });
        }
      }

      return sendJson(res, 404, { error: { message: '接口不存在' } });
    }

    // --- Business routes ---
    if (req.method === 'POST' && urlPath === '/api/projects') {
      const gate = requireApproved();
      if (!gate.allowed) return;
      try {
        const project = await writeProject(
          storage,
          JSON.parse((await readBody(req)) || '{}'),
          gate.ownerId,
          adminId
        );
        return sendJson(res, 201, project);
      } catch (error) {
        return sendJson(res, error.status || 400, { error: { message: error.message } });
      }
    }
    if (req.method === 'GET' && urlPath === '/api/projects') {
      const gate = requireApproved();
      if (!gate.allowed) return;
      const projects = readProjects(storage).filter(
        (item) => !gate.ownerId || (item.ownerId || adminId) === gate.ownerId
      );
      return sendJson(res, 200, projects);
    }
    if (req.method === 'DELETE' && urlPath.startsWith('/api/projects/')) {
      const gate = requireApproved();
      if (!gate.allowed) return;
      const id = path.basename(urlPath);
      if (!id || id === 'projects') {
        return sendJson(res, 404, { error: { message: '项目不存在' } });
      }
      try {
        const removed = await deleteProject(storage, id, gate.ownerId, adminId);
        if (!removed) return sendJson(res, 404, { error: { message: '项目不存在' } });
        return sendJson(res, 200, { ok: true });
      } catch (error) {
        return sendJson(res, 500, { error: { message: error.message } });
      }
    }

    if (req.method === 'GET' && urlPath === '/api/image-search') {
      const gate = requireApproved();
      if (!gate.allowed) return;
      const query = new URL(req.url, 'http://localhost').searchParams;
      const q = (query.get('q') || '').trim();
      if (!q) {
        return sendJson(res, 400, { error: { message: '请输入搜索关键词' } });
      }
      const page = Math.max(1, Number.parseInt(query.get('page') || '1', 10) || 1);
      const count = Math.min(36, Math.max(1, Number.parseInt(query.get('count') || '24', 10) || 24));
      const rawSource = query.get('source');
      const requestedSource = rawSource === 'bing' ? 'bing' : rawSource === 'xhs' ? 'xhs' : 'huaban';
      try {
        if (requestedSource === 'bing') {
          const items = await searchBingImages(q, page, count);
          return sendJson(res, 200, { query: q, page, source: 'bing', items });
        }
        if (requestedSource === 'xhs') {
          const xhsQuery = q.startsWith('小红书') ? q : `小红书 ${q}`;
          const items = await searchBingImages(xhsQuery, page, count);
          return sendJson(res, 200, { query: q, page, source: 'xhs', items });
        }
        let items = [];
        try {
          items = await searchHuabanImages(q, page, count);
        } catch {
          items = [];
        }
        if (items.length > 0) {
          return sendJson(res, 200, { query: q, page, source: 'huaban', items });
        }
        const fallbackItems = await searchBingImages(q, page, count);
        return sendJson(res, 200, { query: q, page, source: 'bing', items: fallbackItems });
      } catch (error) {
        return sendJson(res, 502, { error: { message: error.message || '网络图片搜索失败' } });
      }
    }

    if (req.method === 'POST' && urlPath === '/api/assets/batch-delete') {
      const gate = requireApproved();
      if (!gate.allowed) return;
      try {
        const input = JSON.parse((await readBody(req)) || '{}');
        if (!Array.isArray(input.ids) || input.ids.length === 0) {
          return sendJson(res, 400, { error: { message: '请提供要删除的资产 ID 列表' } });
        }
        const deleted = await batchDeleteAssets(storage, input.ids, gate.ownerId, adminId);
        return sendJson(res, 200, { ok: true, deleted });
      } catch (error) {
        return sendJson(res, 400, { error: { message: error.message } });
      }
    }
    if (req.method === 'POST' && urlPath === '/api/assets') {
      const gate = requireApproved();
      if (!gate.allowed) return;
      try {
        const asset = await writeAsset(
          storage,
          JSON.parse((await readBody(req)) || '{}'),
          gate.ownerId,
          adminId
        );
        return sendJson(res, 201, { ...asset, url: `/assets/${asset.fileName}` });
      } catch (error) {
        return sendJson(res, 400, { error: { message: error.message } });
      }
    }
    if (req.method === 'GET' && urlPath === '/api/assets') {
      const gate = requireApproved();
      if (!gate.allowed) return;
      const query = new URL(req.url, 'http://localhost').searchParams;
      const type = query.get('type') || 'all';
      const assets = readAssets(storage)
        .filter((asset) => !gate.ownerId || (asset.ownerId || adminId) === gate.ownerId)
        .filter((asset) => type === 'all' || asset.category === type || asset.type === type)
        .map((asset) => ({ ...asset, url: `/assets/${asset.fileName}` }));
      return sendJson(res, 200, assets);
    }
    if (req.method === 'PATCH' && urlPath.startsWith('/api/assets/')) {
      const gate = requireApproved();
      if (!gate.allowed) return;
      try {
        const id = path.basename(urlPath);
        const input = JSON.parse((await readBody(req)) || '{}');
        const asset = await updateAsset(storage, id, input, gate.ownerId, adminId);
        if (!asset) return sendJson(res, 404, { error: { message: '资产不存在' } });
        return sendJson(res, 200, { ...asset, url: `/assets/${asset.fileName}` });
      } catch (error) {
        return sendJson(res, 400, { error: { message: error.message } });
      }
    }
    if (req.method === 'DELETE' && urlPath.startsWith('/api/assets/')) {
      const gate = requireApproved();
      if (!gate.allowed) return;
      try {
        const id = path.basename(urlPath);
        const removed = await deleteAsset(storage, id, gate.ownerId, adminId);
        if (!removed) return sendJson(res, 404, { error: { message: '资产不存在' } });
        return sendJson(res, 200, { ok: true });
      } catch (error) {
        return sendJson(res, 500, { error: { message: error.message } });
      }
    }

    if (req.method === 'GET' && urlPath.startsWith('/assets/')) {
      const distAssetsDir = path.join(root, 'dist', 'assets');
      const distAssetFile = path.resolve(distAssetsDir, path.basename(urlPath));
      if (
        distAssetFile.startsWith(distAssetsDir + path.sep) &&
        fs.existsSync(distAssetFile) &&
        fs.statSync(distAssetFile).isFile()
      ) {
        res.writeHead(200, {
          'Content-Type': mime[path.extname(distAssetFile).toLowerCase()] || 'application/octet-stream',
        });
        return fs.createReadStream(distAssetFile).pipe(res);
      }
      const gate = requireApproved();
      if (!gate.allowed) return;
      const fileName = path.basename(urlPath);
      if (gate.ownerId) {
        const asset = readAssets(storage).find((item) => item.fileName === fileName);
        if (!asset || (asset.ownerId || adminId) !== gate.ownerId) {
          res.writeHead(404);
          return res.end('Not found');
        }
      }
      const file = path.resolve(storage.assetImageRoot, fileName);
      if (!file.startsWith(storage.assetImageRoot + path.sep) || !fs.existsSync(file)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'image/jpeg' });
      return fs.createReadStream(file).pipe(res);
    }

    if (
      req.method === 'POST' &&
      (urlPath === '/api/analyze' || urlPath === '/api/generate' || urlPath === '/api/optimize-prompt')
    ) {
      const gate = requireApproved();
      if (!gate.allowed) return;
      try {
        const input = JSON.parse((await readBody(req)) || '{}');
        const runtimeConfig = getRuntimeConfig(storage);
        if (!runtimeConfig.apiKey) throw new Error('未配置 IMAGE_API_KEY');
        if (urlPath === '/api/analyze' && input.stream) {
          return await analyzeReferenceStream(runtimeConfig, input, res);
        }
        if (urlPath === '/api/optimize-prompt' && input.stream) {
          return await optimizePromptStream(runtimeConfig, input, res);
        }
        const result =
          urlPath === '/api/analyze'
            ? await analyzeReference(runtimeConfig, input)
            : urlPath === '/api/optimize-prompt'
              ? await optimizePrompt(runtimeConfig, input)
              : await generateImage(runtimeConfig, input);
        return sendJson(res, result.status, result.body);
      } catch (error) {
        if (res.headersSent) {
          if (!res.writableEnded) res.end();
          return;
        }
        const tooLarge = error.code === 'BODY_TOO_LARGE';
        return sendJson(res, tooLarge ? 413 : 500, { error: { message: error.message } });
      }
    }

    // --- Static hosting (prefer dist/ with SPA fallback) ---
    const distDir = path.join(root, 'dist');
    const distIndex = path.join(distDir, 'index.html');
    if (fs.existsSync(distIndex)) {
      const requested = urlPath === '/' ? '/index.html' : urlPath;
      const distFile = path.resolve(distDir, `.${requested}`);
      if (
        distFile.startsWith(distDir + path.sep) &&
        fs.existsSync(distFile) &&
        fs.statSync(distFile).isFile()
      ) {
        res.writeHead(200, {
          'Content-Type': mime[path.extname(distFile).toLowerCase()] || 'application/octet-stream',
        });
        return fs.createReadStream(distFile).pipe(res);
      }
      if (!path.extname(urlPath)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return fs.createReadStream(distIndex).pipe(res);
      }
      res.writeHead(404);
      return res.end('Not found');
    }

    const requested = urlPath === '/' ? '/index.html' : urlPath;
    const file = path.resolve(root, `.${requested}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
    });
    fs.createReadStream(file).pipe(res);
  });
}

if (require.main === module) {
  const storage = resolveStorage();
  ensureAssetDirs(storage);
  createServer().listen(port, () => console.log(`MINI FORM running at http://localhost:${port}`));
}

module.exports = { createServer };
