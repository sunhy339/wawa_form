import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import dns from 'node:dns';

const require = createRequire(import.meta.url);
const https = require('node:https');
let server;
let port;
let outbound;
let remoteGet;
let dnsLookup;

beforeEach(async () => {
  process.env.IMAGE_API_KEY = 'test-key';
  outbound = vi.spyOn(https, 'request').mockImplementation((options, callback) => {
    const response = new (require('node:events').EventEmitter)();
    response.statusCode = 200;
    response.setEncoding = () => {};
    process.nextTick(() => {
      callback(response);
      response.emit('data', '{"data":[{"url":"data:image/png;base64,aW1hZ2U="}]}');
      response.emit('end');
    });
    return { on: () => {}, write: (body) => { outbound.lastBody = body; outbound.lastOptions = options; }, end: () => {} };
  });
  remoteGet = vi.spyOn(https, 'get');
  dnsLookup = vi.spyOn(dns.promises, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  server = require('../../server.cjs').createServer({ disableAuth: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = server.address().port;
});

afterEach(async () => {
  outbound.mockRestore();
  remoteGet.mockRestore();
  dnsLookup.mockRestore();
  await new Promise((resolve) => server.close(resolve));
  delete process.env.IMAGE_API_KEY;
});

async function post(input) {
  return postRaw(JSON.stringify(input), '/api/generate');
}

async function postRaw(inputBody, path) {
  return requestRaw('POST', path, inputBody);
}

async function requestRaw(method, path, inputBody) {
  return new Promise((resolve, reject) => {
    const headers = inputBody !== undefined ? { 'Content-Type': 'application/json' } : {};
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
      let responseBody = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { responseBody += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: responseBody }));
    });
    req.on('error', reject);
    if (inputBody !== undefined) req.write(inputBody);
    req.end();
  });
}

async function postAsset(input) {
  const response = await postRaw(JSON.stringify(input), '/api/assets');
  return { ...response, body: JSON.parse(response.body) };
}

describe('/api/assets remote image URL', () => {
  it('pins the HTTPS connection to the validated public DNS address', async () => {
    remoteGet.mockImplementation((target, options, callback) => {
      expect(target.hostname).toBe('images.example');
      options.lookup('images.example', {}, (error, address, family) => {
        expect(error).toBeNull();
        expect(address).toBe('93.184.216.34');
        expect(family).toBe(4);
      });
      const response = new (require('node:events').EventEmitter)();
      response.statusCode = 503;
      response.resume = () => {};
      process.nextTick(() => { callback(response); response.emit('end'); });
      return { on: () => {}, setTimeout: () => {}, destroy: () => {} };
    });
    const response = await postAsset({ url: 'https://images.example/image.png' });
    expect(response.status).toBe(400);
    expect(dnsLookup).toHaveBeenCalledWith('images.example', { all: true });
  });

  it('rejects data URLs whose decoded image bytes exceed the upload limit', async () => {
    const payload = Buffer.alloc(16 * 1024 * 1024 + 1).toString('base64');
    const response = await postAsset({ dataUrl: `data:image/png;base64,${payload}` });
    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('图片过大');
  });


  it('rejects non-HTTPS remote asset URLs without fetching them', async () => {
    const response = await postAsset({ url: 'http://127.0.0.1/private' });
    expect(response.status).toBe(400);
    expect(remoteGet).not.toHaveBeenCalled();
  });

  it('rejects remote asset URLs resolving to IPv6 loopback without fetching them', async () => {
    dnsLookup.mockResolvedValueOnce([{ address: '::1', family: 6 }]);
    const response = await postAsset({ url: 'https://loopback.example/image.png' });
    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain('公网');
    expect(remoteGet).not.toHaveBeenCalled();
  });
});

describe('/api/analyze streaming', () => {
  it('relays upstream text deltas and final analysis as SSE', async () => {
    let upstreamResponse;
    outbound.mockImplementationOnce((options, callback) => {
      outbound.lastOptions = options;
      const request = {
        on: () => request,
        write: body => { outbound.lastBody = body; },
        end: () => process.nextTick(() => {
          upstreamResponse = new (require('node:events').EventEmitter)();
          upstreamResponse.setEncoding = () => {};
          upstreamResponse.statusCode = 200;
          upstreamResponse.headers = { 'content-type': 'text/event-stream' };
          callback(upstreamResponse);
          upstreamResponse.emit('data', 'event: response.output_text.delta\ndata: {"delta":"coat"}\n\n');
          upstreamResponse.emit('data', 'event: response.completed\ndata: {"response":{"output_text":"{\\"garments\\":[{\\"name\\":\\"coat\\"}]}"}}\n\n');
          upstreamResponse.emit('end');
        }),
        destroy: () => {},
        setTimeout: () => {},
      };
      return request;
    });
    const response = await postRaw(JSON.stringify({ referenceImage: 'data:image/png;base64,aW1hZ2U=', stream: true }), '/api/analyze');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.body).toContain('event: delta');
    expect(response.body).toContain('coat');
    expect(response.body).toContain('event: complete');
    expect(outbound.lastOptions.path).toBe('/v1/responses');
    expect(JSON.parse(outbound.lastBody).stream).toBe(true);
  });
  it('reports an incomplete upstream stream as an error, not successful completion', async () => {
    outbound.mockImplementationOnce((options, callback) => {
      const request = {
        on: () => request,
        write: () => {},
        end: () => process.nextTick(() => {
          const upstream = new (require('node:events').EventEmitter)();
          upstream.setEncoding = () => {};
          upstream.statusCode = 200;
          upstream.headers = { 'content-type': 'text/event-stream' };
          callback(upstream);
          upstream.emit('data', 'event: response.output_text.delta\\ndata: {"delta":"partial"}\\n\\n');
          upstream.emit('end');
        }),
        destroy: () => {},
        setTimeout: () => {},
      };
      return request;
    });
    const response = await postRaw(JSON.stringify({ referenceImage: 'data:image/png;base64,aW1hZ2U=', stream: true }), '/api/analyze');
    expect(response.body).toContain('event: error');
    expect(response.body).not.toContain('event: complete');
  });

  it('accepts multi-image referenceImages array with roles and notes in POST /api/analyze', async () => {
    outbound.mockImplementationOnce((options, callback) => {
      outbound.lastOptions = options;
      const request = {
        on: () => request,
        write: (body) => { outbound.lastBody = body; },
        end: () => process.nextTick(() => {
          const upstream = new (require('node:events').EventEmitter)();
          upstream.setEncoding = () => {};
          upstream.statusCode = 200;
          upstream.headers = { 'content-type': 'application/json' };
          callback(upstream);
          upstream.emit(
            'data',
            JSON.stringify({
              output_text: JSON.stringify({
                garments: [
                  { category: '服装', name: '针织开衫', color: '米白', material: '羊毛', silhouette: '宽松' },
                  { category: '配饰', name: '贝雷帽', color: '酒红', material: '毛呢', silhouette: '圆顶' },
                ],
                overall_style: '复古学院',
              }),
            })
          );
          upstream.emit('end');
        }),
        destroy: () => {},
        setTimeout: () => {},
      };
      return request;
    });

    const response = await postRaw(
      JSON.stringify({
        referenceImages: [
          { url: 'data:image/png;base64,ZmFzaGlvbg==', role: 'fashion', note: '' },
          { url: 'data:image/png;base64,aGF0', role: 'accessory', note: '只取这顶贝雷帽' },
        ],
      }),
      '/api/analyze'
    );

    expect(response.status).toBe(200);
    const upstreamBody = JSON.parse(outbound.lastBody);
    expect(upstreamBody.reasoning).toEqual({ effort: 'low' });
    const content = upstreamBody.input[0].content;
    expect(content[0].type).toBe('input_text');
    expect(content[0].text).toContain('category');
    expect(content.filter((item) => item.type === 'input_image')).toEqual([
      { type: 'input_image', image_url: 'data:image/png;base64,ZmFzaGlvbg==' },
      { type: 'input_image', image_url: 'data:image/png;base64,aGF0' },
    ]);
    const textEntries = content.filter((item) => item.type === 'input_text').map((item) => item.text);
    expect(textEntries.some((t) => t.includes('配饰参考图') && t.includes('只取这顶贝雷帽'))).toBe(true);
  });

  it('uses JSON image generation when there are no references', async () => {
    const response = await post({ model: 'gpt-image-2', prompt: 'measurements prompt', referenceImages: [] });
    expect(response.status).toBe(200);
    expect(outbound.lastOptions.path).toBe('/v1/images/generations');
    expect(JSON.parse(outbound.lastBody)).toMatchObject({ prompt: 'measurements prompt', model: 'gpt-image-2' });
  });

  it('uses ordered multipart image edits when references are supplied', async () => {
    const first = 'data:image/png;base64,ZmFzaGlvbg==';
    const second = 'data:image/png;base64,ZG9sbA==';
    const response = await post({ model: 'gpt-image-2', prompt: 'role-aware prompt', referenceImages: [first, second] });
    expect(response.status).toBe(200);
    expect(outbound.lastOptions.path).toBe('/v1/images/edits');
    expect(outbound.lastBody.toString()).toContain('filename="reference-1.png"');
    expect(outbound.lastBody.toString()).toContain('filename="reference-2.png"');
    const payload = outbound.lastBody.toString();
    expect(payload.indexOf('filename="reference-1.png"')).toBeLessThan(payload.indexOf('filename="reference-2.png"'));
    expect(payload).toContain('role-aware prompt');
  });

  it('rejects oversized request bodies before contacting the provider', async () => {
    const body = 'x'.repeat(17 * 1024 * 1024);
    const response = await post(body);
    expect(response.status).toBe(413);
    expect(JSON.parse(response.body).error.message).toContain('请求图片过大');
    expect(outbound).not.toHaveBeenCalled();
  });

  it('maps 2K and 4K resolution tiers to 2048x2048 and 4096x4096 sizes', async () => {
    const res2k = await post({ model: 'gpt-image-2', prompt: 'hi-res 2k', resolution: '2K', referenceImages: [] });
    expect(res2k.status).toBe(200);
    expect(JSON.parse(outbound.lastBody)).toMatchObject({ size: '2048x2048' });

    const res4k = await post({
      model: 'gpt-image-2',
      prompt: 'hi-res 4k',
      resolution: '4K',
      referenceImages: ['data:image/png;base64,ZmFzaGlvbg=='],
    });
    expect(res4k.status).toBe(200);
    expect(outbound.lastOptions.path).toBe('/v1/images/edits');
    expect(outbound.lastBody.toString()).toContain('name="size"\r\n\r\n4096x4096');
  });

  it('maps resolution + aspectRatio combinations to exact non-square pixel sizes', async () => {
    const resPortrait = await post({
      model: 'gpt-image-2',
      prompt: 'portrait 2k',
      resolution: '2K',
      aspectRatio: '3:4',
      referenceImages: [],
    });
    expect(resPortrait.status).toBe(200);
    expect(JSON.parse(outbound.lastBody)).toMatchObject({ size: '1536x2048' });

    const resWide4k = await post({
      model: 'gpt-image-2',
      prompt: 'wide 4k',
      resolution: '4K',
      aspectRatio: '16:9',
      referenceImages: ['data:image/png;base64,ZmFzaGlvbg=='],
    });
    expect(resWide4k.status).toBe(200);
    expect(outbound.lastOptions.path).toBe('/v1/images/edits');
    expect(outbound.lastBody.toString()).toContain('name="size"\r\n\r\n5376x3072');
  });
});

describe('/api/projects deletion', () => {
  it('deletes an existing project and returns 404 for missing projects', async () => {
    const createRes = await postRaw(JSON.stringify({ name: 'temp-delete-test' }), '/api/projects');
    expect(createRes.status).toBe(201);
    const created = JSON.parse(createRes.body);
    expect(created.id).toBeTruthy();

    const deleteRes = await requestRaw('DELETE', `/api/projects/${created.id}`);
    expect(deleteRes.status).toBe(200);
    expect(JSON.parse(deleteRes.body)).toEqual({ ok: true });

    const missingRes = await requestRaw('DELETE', `/api/projects/${created.id}`);
    expect(missingRes.status).toBe(404);
  });
});

describe('/api/optimize-prompt streaming', () => {
  it('relays upstream prompt optimization deltas and completion as SSE', async () => {
    outbound.mockImplementationOnce((options, callback) => {
      outbound.lastOptions = options;
      const request = {
        on: () => request,
        write: (body) => { outbound.lastBody = body; },
        end: () => process.nextTick(() => {
          const upstream = new (require('node:events').EventEmitter)();
          upstream.setEncoding = () => {};
          upstream.statusCode = 200;
          upstream.headers = { 'content-type': 'text/event-stream' };
          callback(upstream);
          upstream.emit('data', 'event: response.output_text.delta\ndata: {"delta":"Refined miniature "}\n\n');
          upstream.emit('data', 'event: response.completed\ndata: {"response":{"output_text":"Refined miniature dollwear prompt"}}\n\n');
          upstream.emit('end');
        }),
        destroy: () => {},
        setTimeout: () => {},
      };
      return request;
    });

    const response = await postRaw(
      JSON.stringify({
        prompt: 'winter coat',
        description: 'wool coat',
        dollTypeLabel: '女体',
        designMode: 'faithful',
        hasFashion: true,
        hasDollwear: false,
        stream: true,
      }),
      '/api/optimize-prompt'
    );

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.body).toContain('event: delta');
    expect(response.body).toContain('Refined miniature ');
    expect(response.body).toContain('event: complete');
    expect(response.body).toContain('Refined miniature dollwear prompt');
    expect(outbound.lastOptions.path).toBe('/v1/responses');
    expect(JSON.parse(outbound.lastBody).model).toBe('gpt-6-luna');
    expect(JSON.parse(outbound.lastBody).stream).toBe(true);
  });

  it('reports an incomplete optimize-prompt upstream stream as an error', async () => {
    outbound.mockImplementationOnce((options, callback) => {
      const request = {
        on: () => request,
        write: () => {},
        end: () => process.nextTick(() => {
          const upstream = new (require('node:events').EventEmitter)();
          upstream.setEncoding = () => {};
          upstream.statusCode = 200;
          upstream.headers = { 'content-type': 'text/event-stream' };
          callback(upstream);
          upstream.emit('data', 'event: response.output_text.delta\ndata: {"delta":"partial"}\n\n');
          upstream.emit('end');
        }),
        destroy: () => {},
        setTimeout: () => {},
      };
      return request;
    });

    const response = await postRaw(
      JSON.stringify({ prompt: 'winter coat', stream: true }),
      '/api/optimize-prompt'
    );
    expect(response.body).toContain('event: error');
    expect(response.body).not.toContain('event: complete');
  });
});

describe('/api/assets favorite and batch-delete', () => {
  it('persists favorite flag updates via PATCH /api/assets/:id', async () => {
    const created = await postAsset({
      dataUrl: 'data:image/png;base64,aW1hZ2U=',
      name: 'fav-test.png',
      type: 'fashion-reference',
    });
    expect(created.status).toBe(201);
    const id = created.body.id;

    try {
      const patchRes = await requestRaw(
        'PATCH',
        `/api/assets/${id}`,
        JSON.stringify({ favorite: true })
      );
      expect(patchRes.status).toBe(200);
      expect(JSON.parse(patchRes.body).favorite).toBe(true);

      const listRes = await requestRaw('GET', '/api/assets?type=all');
      expect(listRes.status).toBe(200);
      const found = JSON.parse(listRes.body).find((item) => item.id === id);
      expect(found?.favorite).toBe(true);

      const unfavRes = await requestRaw(
        'PATCH',
        `/api/assets/${id}`,
        JSON.stringify({ favorite: false })
      );
      expect(unfavRes.status).toBe(200);
      expect(JSON.parse(unfavRes.body).favorite).toBe(false);
    } finally {
      await requestRaw('DELETE', `/api/assets/${id}`);
    }
  });

  it('batch deletes assets via POST /api/assets/batch-delete and rejects invalid ids', async () => {
    const badRes = await postRaw(JSON.stringify({ ids: [] }), '/api/assets/batch-delete');
    expect(badRes.status).toBe(400);

    const a1 = await postAsset({
      dataUrl: 'data:image/png;base64,aW1hZ2U=',
      name: 'batch-1.png',
      type: 'generated',
    });
    const a2 = await postAsset({
      dataUrl: 'data:image/png;base64,aW1hZ2U=',
      name: 'batch-2.png',
      type: 'generated',
    });
    expect(a1.status).toBe(201);
    expect(a2.status).toBe(201);

    const deleteRes = await postRaw(
      JSON.stringify({ ids: [a1.body.id, a2.body.id] }),
      '/api/assets/batch-delete'
    );
    expect(deleteRes.status).toBe(200);
    expect(JSON.parse(deleteRes.body)).toEqual({ ok: true, deleted: 2 });

    const listRes = await requestRaw('GET', '/api/assets?type=all');
    const remainingIds = JSON.parse(listRes.body).map((item) => item.id);
    expect(remainingIds).not.toContain(a1.body.id);
    expect(remainingIds).not.toContain(a2.body.id);
  });
});

describe('/api/image-search and remote fallbackUrl', () => {
  it('returns 400 when search query q is missing or blank', async () => {
    const emptyRes = await requestRaw('GET', '/api/image-search?q=%20%20');
    expect(emptyRes.status).toBe(400);
    expect(JSON.parse(emptyRes.body)).toEqual({ error: { message: '请输入搜索关键词' } });
    expect(remoteGet).not.toHaveBeenCalled();
  });

  it('parses Bing async HTML m attributes, filters non-HTTPS and watermark domains, and deduplicates by URL', async () => {
    remoteGet.mockImplementationOnce((url, options, callback) => {
      expect(String(url)).toContain('https://cn.bing.com/images/async?q=');
      expect(String(url)).toContain('first=1&count=24&mmasync=1');
      expect(String(url)).toContain('qft=+filterui:imagesize-large+filterui:photo-photo');
      expect(options.headers['Accept-Language']).toContain('zh-CN');
      const response = new (require('node:events').EventEmitter)();
      response.statusCode = 200;
      response.setEncoding = () => {};
      const html = [
        '<a class="iusc" m="{&quot;cid&quot;:&quot;c1&quot;,&quot;t&quot;:&quot;学院风外套&quot;,&quot;murl&quot;:&quot;https://img.example.com/a.jpg?x=1&amp;y=2&quot;,&quot;turl&quot;:&quot;https://tse1.mm.bing.net/th?id=OIP.1&amp;pid=Api&quot;,&quot;purl&quot;:&quot;https://page.example.com/1&quot;,&quot;w&quot;:800,&quot;h&quot;:1200}"></a>',
        '<a class="iusc" m="{&quot;cid&quot;:&quot;c1-dup&quot;,&quot;t&quot;:&quot;重复图片&quot;,&quot;murl&quot;:&quot;https://img.example.com/a.jpg?x=1&amp;y=2&quot;,&quot;turl&quot;:&quot;https://tse1.mm.bing.net/th?id=OIP.1&amp;pid=Api&quot;}"></a>',
        '<a class="iusc" m="{&quot;cid&quot;:&quot;c-http&quot;,&quot;t&quot;:&quot;非HTTPS&quot;,&quot;murl&quot;:&quot;http://insecure.example.com/b.jpg&quot;,&quot;turl&quot;:&quot;http://insecure.example.com/t.jpg&quot;}"></a>',
        '<a class="iusc" m="{&quot;cid&quot;:&quot;c-wm&quot;,&quot;t&quot;:&quot;水印图库&quot;,&quot;murl&quot;:&quot;https://img.699pic.com/photo/123.jpg&quot;,&quot;turl&quot;:&quot;https://tse3.mm.bing.net/th?id=OIP.3&quot;}"></a>',
        '<a class="iusc" m="{&quot;cid&quot;:&quot;c2&quot;,&quot;t&quot;:&quot;格纹百褶裙&quot;,&quot;murl&quot;:&quot;https://img.example.com/b.jpg&quot;,&quot;turl&quot;:&quot;https://tse2.mm.bing.net/th?id=OIP.2&quot;}"></a>',
      ].join('\n');
      process.nextTick(() => {
        callback(response);
        response.emit('data', html);
        response.emit('end');
      });
      return { on: () => {}, destroy: () => {} };
    });

    const res = await requestRaw('GET', '/api/image-search?q=%E5%AD%A6%E9%99%A2%E9%A3%8E&page=1&source=bing');
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body);
    expect(parsed.query).toBe('学院风');
    expect(parsed.page).toBe(1);
    expect(parsed.source).toBe('bing');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      id: 'c1',
      title: '学院风外套',
      url: 'https://img.example.com/a.jpg?x=1&y=2',
      thumbUrl: 'https://tse1.mm.bing.net/th?id=OIP.1&pid=Api',
      source: 'https://page.example.com/1',
      width: 800,
      height: 1200,
    });
    expect(parsed.items[1]).toMatchObject({
      id: 'c2',
      title: '格纹百褶裙',
      url: 'https://img.example.com/b.jpg',
      thumbUrl: 'https://tse2.mm.bing.net/th?id=OIP.2',
    });
  });

  it('prefixes 小红书 on Bing search for source=xhs and returns source xhs', async () => {
    remoteGet.mockImplementationOnce((url, _options, callback) => {
      const targetUrl = String(url);
      expect(targetUrl).toContain('https://cn.bing.com/images/async?q=');
      expect(decodeURIComponent(targetUrl)).toContain('q=小红书 学院风穿搭&');
      expect(targetUrl).toContain('qft=+filterui:imagesize-large+filterui:photo-photo');
      const response = new (require('node:events').EventEmitter)();
      response.statusCode = 200;
      response.setEncoding = () => {};
      const html = [
        '<a class="iusc" m="{&quot;cid&quot;:&quot;xhs1&quot;,&quot;t&quot;:&quot;小红书学院风&quot;,&quot;murl&quot;:&quot;https://sns-img.example.com/1.jpg&quot;,&quot;turl&quot;:&quot;https://tse1.mm.bing.net/th?id=OIP.x1&quot;,&quot;w&quot;:1080,&quot;h&quot;:1440}"></a>',
        '<a class="iusc" m="{&quot;cid&quot;:&quot;xhs-wm&quot;,&quot;t&quot;:&quot;水印图&quot;,&quot;murl&quot;:&quot;https://img.699pic.com/photo/999.jpg&quot;,&quot;turl&quot;:&quot;https://tse1.mm.bing.net/th?id=OIP.wm&quot;}"></a>',
      ].join('\n');
      process.nextTick(() => {
        callback(response);
        response.emit('data', html);
        response.emit('end');
      });
      return { on: () => {}, destroy: () => {} };
    });

    const res = await requestRaw(
      'GET',
      `/api/image-search?q=${encodeURIComponent('学院风穿搭')}&page=1&source=xhs`
    );
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body);
    expect(parsed.source).toBe('xhs');
    expect(parsed.query).toBe('学院风穿搭');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      id: 'xhs1',
      title: '小红书学院风',
      url: 'https://sns-img.example.com/1.jpg',
    });
  });

  it('parses Huaban search JSON by default, filters small images and GIFs, and deduplicates by URL', async () => {
    remoteGet.mockImplementationOnce((url, options, callback) => {
      expect(String(url)).toContain('https://api.huaban.com/search/file?text=');
      expect(String(url)).toContain('page=1&per_page=24&sort=all');
      expect(options.headers.Referer).toBe('https://huaban.com/');
      const response = new (require('node:events').EventEmitter)();
      response.statusCode = 200;
      response.setEncoding = () => {};
      const payload = JSON.stringify({
        pins: [
          {
            pin_id: 1001,
            raw_text: '法式复古连衣裙',
            file: { key: 'abc123key', type: 'image/jpeg', width: 1080, height: 1528 },
          },
          {
            pin_id: 1002,
            raw_text: '重复图片',
            file: { key: 'abc123key', type: 'image/jpeg', width: 1080, height: 1528 },
          },
          {
            pin_id: 1003,
            raw_text: '极小缩略图',
            file: { key: 'tinykey', type: 'image/png', width: 320, height: 480 },
          },
          {
            pin_id: 1004,
            raw_text: '动图GIF',
            file: { key: 'animkey', type: 'image/gif', width: 800, height: 800 },
          },
          {
            pin_id: 1005,
            raw_text: '',
            board: { title: '学院风穿搭参考' },
            file: { key: 'def456key', type: 'image/webp', width: 900, height: 1200 },
          },
        ],
      });
      process.nextTick(() => {
        callback(response);
        response.emit('data', payload);
        response.emit('end');
      });
      return { on: () => {}, destroy: () => {} };
    });

    const res = await requestRaw('GET', '/api/image-search?q=%E6%B3%95%E5%BC%8F%E8%BF%9E%E8%A1%A3%E8%A3%99&page=1');
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body);
    expect(parsed.source).toBe('huaban');
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toEqual({
      id: '1001',
      title: '法式复古连衣裙',
      url: 'https://gd-hbimg.huaban.com/abc123key',
      thumbUrl: 'https://gd-hbimg.huaban.com/abc123key_fw658',
      width: 1080,
      height: 1528,
      source: 'huaban',
    });
    expect(parsed.items[1]).toEqual({
      id: '1005',
      title: '学院风穿搭参考',
      url: 'https://gd-hbimg.huaban.com/def456key',
      thumbUrl: 'https://gd-hbimg.huaban.com/def456key_fw658',
      width: 900,
      height: 1200,
      source: 'huaban',
    });
  });

  it('automatically falls back to Bing when Huaban returns empty results', async () => {
    const requestedUrls = [];
    remoteGet.mockImplementation((url, _options, callback) => {
      const targetUrl = String(url);
      requestedUrls.push(targetUrl);
      const response = new (require('node:events').EventEmitter)();
      response.statusCode = 200;
      response.setEncoding = () => {};
      if (targetUrl.startsWith('https://api.huaban.com/')) {
        process.nextTick(() => {
          callback(response);
          response.emit('data', JSON.stringify({ pins: [] }));
          response.emit('end');
        });
      } else {
        const html =
          '<a class="iusc" m="{&quot;cid&quot;:&quot;fb1&quot;,&quot;t&quot;:&quot;回退实拍图&quot;,&quot;murl&quot;:&quot;https://img.example.com/fallback.jpg&quot;,&quot;turl&quot;:&quot;https://tse1.mm.bing.net/th?id=OIP.fb&quot;,&quot;w&quot;:1200,&quot;h&quot;:1600}"></a>';
        process.nextTick(() => {
          callback(response);
          response.emit('data', html);
          response.emit('end');
        });
      }
      return { on: () => {}, destroy: () => {} };
    });

    const res = await requestRaw('GET', '/api/image-search?q=%E7%A8%80%E6%9C%89%E6%AC%BE%E5%BC%8F&source=huaban');
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body);
    expect(parsed.source).toBe('bing');
    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls[0]).toContain('api.huaban.com');
    expect(requestedUrls[1]).toContain('cn.bing.com/images/async');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      id: 'fb1',
      title: '回退实拍图',
      url: 'https://img.example.com/fallback.jpg',
    });
  });

  it('falls back to fallbackUrl when primary remote image download fails with 403', async () => {
    const requestedHosts = [];
    remoteGet.mockImplementation((target, _options, callback) => {
      const host = target.hostname;
      requestedHosts.push(host);
      const response = new (require('node:events').EventEmitter)();
      response.resume = () => {};
      if (host === 'blocked.example') {
        response.statusCode = 403;
        response.headers = {};
        process.nextTick(() => {
          callback(response);
          response.emit('end');
        });
      } else {
        response.statusCode = 200;
        response.headers = { 'content-type': 'image/jpeg' };
        process.nextTick(() => {
          callback(response);
          response.emit('data', Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
          response.emit('end');
        });
      }
      return { on: () => {}, destroy: () => {} };
    });

    const response = await postAsset({
      url: 'https://blocked.example/protected.jpg',
      fallbackUrl: 'https://tse1.mm.bing.net/th?id=OIP.fallback',
      type: 'fashion-reference',
      name: '防盗链测试图',
    });

    expect(response.status).toBe(201);
    expect(requestedHosts).toEqual(['blocked.example', 'tse1.mm.bing.net']);
    expect(dnsLookup).toHaveBeenCalledWith('blocked.example', { all: true });
    expect(dnsLookup).toHaveBeenCalledWith('tse1.mm.bing.net', { all: true });

    if (response.body?.id) {
      await requestRaw('DELETE', `/api/assets/${response.body.id}`);
    }
  });

  it('requests response_format=url and upgrades upstream http image URLs to https', async () => {
    outbound.mockImplementationOnce((options, callback) => {
      outbound.lastOptions = options;
      const request = {
        on: () => request,
        write: (body) => {
          outbound.lastBody = body;
        },
        end: () =>
          process.nextTick(() => {
            const response = new (require('node:events').EventEmitter)();
            response.setEncoding = () => {};
            response.statusCode = 200;
            callback(response);
            response.emit(
              'data',
              JSON.stringify({ data: [{ url: 'http://st.xmzapi.com/images/test.png' }] })
            );
            response.emit('end');
          }),
      };
      return request;
    });

    const response = await post({
      model: 'gpt-image-2.6-sunburst',
      prompt: 'cotton doll sweater',
      referenceImages: [],
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(outbound.lastBody)).toMatchObject({ response_format: 'url' });
    expect(JSON.parse(response.body).data[0].url).toBe('https://st.xmzapi.com/images/test.png');
  });

  it('follows validated HTTPS redirects when downloading remote asset images', async () => {
    const requestedHosts = [];
    remoteGet.mockImplementation((target, _options, callback) => {
      requestedHosts.push(target.hostname);
      const response = new (require('node:events').EventEmitter)();
      response.resume = () => {};
      if (target.hostname === 'cdn-old.example') {
        response.statusCode = 308;
        response.headers = { location: 'https://cdn-new.example/final.png' };
        process.nextTick(() => {
          callback(response);
          response.emit('end');
        });
      } else {
        response.statusCode = 200;
        response.headers = { 'content-type': 'image/png' };
        process.nextTick(() => {
          callback(response);
          response.emit('data', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
          response.emit('end');
        });
      }
      return { on: () => {}, destroy: () => {} };
    });

    const response = await postAsset({
      url: 'https://cdn-old.example/pic.png',
      type: 'generated',
      name: '重定向保存测试',
    });
    expect(response.status).toBe(201);
    expect(requestedHosts).toEqual(['cdn-old.example', 'cdn-new.example']);

    if (response.body?.id) {
      await requestRaw('DELETE', `/api/assets/${response.body.id}`);
    }
  });

  it('generates rich non-repeating random dollwear concepts', async () => {
    const { generateRandomDollwearConcept } = await import('../constants/design.js');
    const batch = Array.from({ length: 20 }, () => generateRandomDollwearConcept('20cm正常体'));
    const unique = new Set(batch);
    expect(unique.size).toBe(20);
    for (const item of batch) {
      expect(item).toContain('20cm正常体');
      expect(item.length).toBeGreaterThan(55);
    }
  });
});
