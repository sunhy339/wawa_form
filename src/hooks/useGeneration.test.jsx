import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGeneration } from './useGeneration';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('generation flow', () => {
  it('caps concurrent image generations at 3 by default, starts the 4th once a slot frees, and preserves result order', async () => {
    const pending = [];
    const fetch = vi.fn((url, options) => new Promise((resolve) => pending.push({ resolve, options })));
    vi.stubGlobal('fetch', fetch);
    const saveAsset = vi.fn().mockResolvedValue({ id: 'asset' });
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear', 'detail'], count: 2,
      fashion: null, dollwear: null, projectName: 'winter', notify: vi.fn(), saveAsset,
    }));

    let generation;
    act(() => { generation = result.current.generate(); });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(result.current.jobs.map((job) => job.status)).toEqual([
      'generating', 'generating', 'generating', 'queued',
    ]);

    const responses = [
      { url: 'data:image/png;base64,MA==' },
      { url: 'data:image/png;base64,MQ==' },
      { url: 'data:image/png;base64,Mg==' },
      { url: 'data:image/png;base64,Mw==' },
    ];
    await act(async () => {
      pending[2].resolve({ ok: true, json: async () => ({ data: [responses[2]] }) });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetch).toHaveBeenCalledTimes(4);

    await act(async () => {
      pending[3].resolve({ ok: true, json: async () => ({ data: [responses[3]] }) });
      pending[0].resolve({ ok: true, json: async () => ({ data: [responses[0]] }) });
      pending[1].resolve({ ok: true, json: async () => ({ data: [responses[1]] }) });
      await generation;
    });

    expect(result.current.results.map(item => item.url)).toEqual(responses.map(item => item.url));
    expect(result.current.jobs.every((job) => job.status === 'done')).toBe(true);
    expect(saveAsset.mock.calls.map(([, , name]) => name).sort()).toEqual([
      'winter · 实穿图 · 第1张', 'winter · 细节图 · 第1张', 'winter · 实穿图 · 第2张', 'winter · 细节图 · 第2张',
    ].sort());
  });

  it('keeps successful images when another concurrent image request fails', async () => {
    const pending = [];
    const fetch = vi.fn(() => new Promise((resolve) => pending.push(resolve)));
    vi.stubGlobal('fetch', fetch);
    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear', 'detail'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset: vi.fn().mockResolvedValue({ id: 'asset' }),
    }));

    let generation;
    act(() => { generation = result.current.generate(); });
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[0]({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,b2s=' }] }) });
      pending[1]({ ok: false, json: async () => ({ error: { message: 'provider unavailable' } }) });
      await generation;
    });

    expect(result.current.results).toHaveLength(1);
    expect(result.current.phase).toBe('error');
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('provider unavailable'));
  });

  it('cancels every pending concurrent request', async () => {
    const pending = [];
    const fetch = vi.fn((url, options) => new Promise((resolve, reject) => {
      pending.push({ resolve, reject, signal: options.signal });
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetch);
    const saveAsset = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear', 'detail'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify: vi.fn(), saveAsset,
    }));
    let generation;
    act(() => { generation = result.current.generate(); });
    expect(pending).toHaveLength(2);
    await act(async () => result.current.cancel());
    await act(async () => generation);
    expect(pending.every(item => item.signal.aborted)).toBe(true);
    expect(result.current.phase).toBe('error');
    expect(saveAsset).not.toHaveBeenCalled();
  });

  it('shows generated results, saves each image, and notifies on completion', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) });
    vi.stubGlobal('fetch', fetch);
    const notify = vi.fn();
    const saveAsset = vi.fn().mockResolvedValue({ id: 'asset-1' });
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset,
    }));
    await act(async () => result.current.generate());
    expect(result.current.phase).toBe('success');
    expect(result.current.results).toEqual([
      { url: 'data:image/png;base64,aW1hZ2U=', type: 'wear', saved: true, assetId: 'asset-1' },
    ]);
    expect(saveAsset).toHaveBeenCalledWith('data:image/png;base64,aW1hZ2U=', 'generated', 'winter · 实穿图 · 第1张');
    expect(notify).toHaveBeenCalledWith('已生成 1 张图片，已保存到资产库');
  });

  it('keeps generated images when asset persistence fails and reports that they were not saved', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) }));
    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset: vi.fn().mockResolvedValue(null),
    }));

    await act(async () => result.current.generate());

    expect(result.current.results).toEqual([{ url: 'data:image/png;base64,aW1hZ2U=', type: 'wear', saved: false }]);
    expect(notify).toHaveBeenCalledWith('已生成 1 张图片，其中 1 张未保存到资产库');
  });

  it('preserves the last successful results when a retry fails', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,b2xk' }] }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: { message: 'provider unavailable' } }) });
    vi.stubGlobal('fetch', fetch);
    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset: vi.fn().mockResolvedValue({ id: 'asset' }),
    }));

    await act(async () => result.current.generate());
    await act(async () => result.current.generate());

    expect(result.current.results).toEqual([
      { url: 'data:image/png;base64,b2xk', type: 'wear', saved: true, assetId: 'asset' },
    ]);
  });

  it('keeps generated image when asset saving throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) }));
    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset: vi.fn().mockRejectedValue(new Error('disk full')),
    }));

    await act(async () => result.current.generate());

    expect(result.current.phase).toBe('success');
    expect(result.current.results).toEqual([{ url: 'data:image/png;base64,aW1hZ2U=', type: 'wear', saved: false }]);
    expect(notify).toHaveBeenCalledWith('已生成 1 张图片，其中 1 张未保存到资产库');
  });

  it('does not save a result when the request resolves after cancellation', async () => {
    let resolveFetch;
    const fetch = vi.fn(() => new Promise((resolve) => { resolveFetch = resolve; }));
    vi.stubGlobal('fetch', fetch);
    const saveAsset = vi.fn();
    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset,
    }));

    let pending;
    act(() => { pending = result.current.generate(); });
    await act(async () => result.current.cancel());
    await act(async () => {
      resolveFetch({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) });
      await pending;
    });

    expect(result.current.results).toEqual([]);
    expect(saveAsset).not.toHaveBeenCalled();
    expect(result.current.phase).toBe('error');
  });

  it('keeps cancellation state when cancellation happens during asset persistence', async () => {
    let resolveSave;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) }));
    const notify = vi.fn();
    const saveAsset = vi.fn(() => new Promise((resolve) => { resolveSave = resolve; }));
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat', model: 'image-model', doll: 'female', outputs: ['wear'], count: 1,
      fashion: null, dollwear: null, projectName: 'winter', notify, saveAsset,
    }));

    let pending;
    act(() => { pending = result.current.generate(); });
    await act(async () => { await Promise.resolve(); });
    await act(async () => result.current.cancel());
    await act(async () => { resolveSave({ id: 'asset' }); await pending; });

    expect(result.current.phase).toBe('error');
    expect(notify).toHaveBeenLastCalledWith('已取消生成');
  });

  it('streams prompt optimization before generating when autoOptimize is enabled', async () => {
    const encoder = new TextEncoder();
    const sseChunks = [
      encoder.encode('event: delta\ndata: {"text":"Refined dollwear "}\n\n'),
      encoder.encode('event: complete\ndata: {"text":"Refined dollwear studio photo"}\n\n'),
    ];
    let chunkIndex = 0;

    const fetch = vi.fn((url) => {
      if (url === '/api/optimize-prompt') {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'text/event-stream; charset=utf-8' },
          body: {
            getReader: () => ({
              read: async () => {
                if (chunkIndex < sseChunks.length) {
                  return { value: sseChunks[chunkIndex++], done: false };
                }
                return { value: undefined, done: true };
              },
            }),
          },
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ data: [{ url: 'data:image/png;base64,b3B0' }] }),
      });
    });
    vi.stubGlobal('fetch', fetch);

    const saveAsset = vi.fn().mockResolvedValue({ id: 'asset-opt' });
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat',
      model: 'gpt-image-2',
      doll: 'female',
      outputs: ['wear'],
      count: 1,
      fashion: null,
      dollwear: null,
      projectName: 'winter',
      notify: vi.fn(),
      saveAsset,
      resolution: '2K',
      autoOptimize: true,
      optimizeContext: { description: 'wool coat', dollTypeLabel: '女体', designMode: 'faithful' },
    }));

    await act(async () => result.current.generate());

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][0]).toBe('/api/optimize-prompt');
    expect(fetch.mock.calls[1][0]).toBe('/api/generate');
    const generatePayload = JSON.parse(fetch.mock.calls[1][1].body);
    expect(generatePayload.prompt).toContain('Refined dollwear studio photo');
    expect(generatePayload.resolution).toBe('2K');
    expect(generatePayload.size).toBe('2048x2048');
    expect(result.current.optimizedPrompt).toBe('Refined dollwear studio photo');
    expect(result.current.phase).toBe('success');
  });

  it('cancels cleanly during the optimizing phase without calling /api/generate', async () => {
    let optimizeSignal;
    const fetch = vi.fn((url, options) => {
      optimizeSignal = options.signal;
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    vi.stubGlobal('fetch', fetch);

    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat',
      model: 'gpt-image-2',
      doll: 'female',
      outputs: ['wear'],
      count: 1,
      fashion: null,
      dollwear: null,
      projectName: 'winter',
      notify,
      saveAsset: vi.fn(),
      autoOptimize: true,
    }));

    let pending;
    act(() => { pending = result.current.generate(); });
    expect(result.current.phase).toBe('optimizing');
    expect(result.current.optimizing).toBe(true);

    await act(async () => result.current.cancel());
    await act(async () => pending);

    expect(optimizeSignal.aborted).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/api/optimize-prompt');
    expect(result.current.optimizing).toBe(false);
    expect(result.current.phase).toBe('error');
    expect(notify).toHaveBeenLastCalledWith('已取消生成');
  });

  it('retries a single failed job, preserves position, saves asset, and updates phase to success', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,MQ==' }] }) })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: { message: 'temporary error' } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,Mg==' }] }) });
    vi.stubGlobal('fetch', fetch);

    const saveAsset = vi.fn().mockResolvedValue({ id: 'asset' });
    const notify = vi.fn();
    const { result } = renderHook(() => useGeneration({
      prompt: 'winter coat',
      model: 'gpt-image-2',
      doll: 'female',
      outputs: ['wear', 'detail'],
      count: 1,
      fashion: null,
      dollwear: null,
      projectName: 'winter',
      notify,
      saveAsset,
    }));

    await act(async () => result.current.generate());
    expect(result.current.phase).toBe('error');
    expect(result.current.results).toEqual([
      { url: 'data:image/png;base64,MQ==', type: 'wear', saved: true, assetId: 'asset' },
    ]);
    expect(result.current.jobs.map((job) => job.status)).toEqual(['done', 'error']);

    await act(async () => result.current.retryJob(1));

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(result.current.phase).toBe('success');
    expect(result.current.jobs.map((job) => job.status)).toEqual(['done', 'done']);
    expect(result.current.results).toEqual([
      { url: 'data:image/png;base64,MQ==', type: 'wear', saved: true, assetId: 'asset' },
      { url: 'data:image/png;base64,Mg==', type: 'detail', saved: true, assetId: 'asset' },
    ]);
    expect(saveAsset).toHaveBeenCalledWith('data:image/png;base64,Mg==', 'generated', 'winter · 细节图 · 第1张');
  });

  it('splits jobs per dollwear reference in per-doll mode and tags saved assets with dollName', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }),
    });
    vi.stubGlobal('fetch', fetch);

    const saveAsset = vi.fn().mockResolvedValue({ id: 'asset-doll' });
    const { result } = renderHook(() =>
      useGeneration({
        prompt: 'winter coat',
        model: 'gpt-image-2',
        doll: 'female',
        outputs: ['wear'],
        count: 1,
        fashion: { url: 'data:image/png;base64,ZmFzaGlvbg==', name: 'fashion.png' },
        dollwears: [
          { url: 'data:image/png;base64,ZG9sbDE=', name: '娃A.png' },
          { url: 'data:image/png;base64,ZG9sbDI=', name: '娃B.png' },
        ],
        dollwearMode: 'per-doll',
        projectName: 'winter',
        notify: vi.fn(),
        saveAsset,
      })
    );

    await act(async () => result.current.generate());

    expect(fetch).toHaveBeenCalledTimes(2);
    const req1 = JSON.parse(fetch.mock.calls[0][1].body);
    const req2 = JSON.parse(fetch.mock.calls[1][1].body);
    expect(req1.referenceImages).toEqual([
      'data:image/png;base64,ZmFzaGlvbg==',
      'data:image/png;base64,ZG9sbDE=',
    ]);
    expect(req2.referenceImages).toEqual([
      'data:image/png;base64,ZmFzaGlvbg==',
      'data:image/png;base64,ZG9sbDI=',
    ]);
    expect(result.current.results.map((item) => item.dollName)).toEqual(['娃A.png', '娃B.png']);
    expect(saveAsset).toHaveBeenCalledWith(
      'data:image/png;base64,aW1hZ2U=',
      'generated',
      'winter · 娃A.png · 实穿图 · 第1张'
    );
    expect(saveAsset).toHaveBeenCalledWith(
      'data:image/png;base64,aW1hZ2U=',
      'generated',
      'winter · 娃B.png · 实穿图 · 第1张'
    );
  });
});
