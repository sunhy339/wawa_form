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
  server = require('../../server.cjs').createServer();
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
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path, method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let responseBody = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { responseBody += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: responseBody }));
    });
    req.on('error', reject);
    req.end(inputBody);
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

  it('rejects non-HTTPS remote asset URLs without fetching them', async () => {
    const response = await postAsset({ url: 'http://127.0.0.1/private' });
    expect(response.status).toBe(400);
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
});
