import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGeneration } from './useGeneration';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('generation flow', () => {
  it('starts every requested image generation before waiting for any response and preserves result order', async () => {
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
    expect(fetch).toHaveBeenCalledTimes(4);
    const responses = [
      { url: 'data:image/png;base64,MA==' },
      { url: 'data:image/png;base64,MQ==' },
      { url: 'data:image/png;base64,Mg==' },
      { url: 'data:image/png;base64,Mw==' },
    ];
    await act(async () => {
      pending[3].resolve({ ok: true, json: async () => ({ data: [responses[3]] }) });
      await Promise.resolve();
    });
    await act(async () => {
      for (let i = 0; i < pending.length; i++) pending[i].resolve({ ok: true, json: async () => ({ data: [responses[i]] }) });
      await generation;
    });

    expect(result.current.results.map(item => item.url)).toEqual(responses.map(item => item.url));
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
    expect(result.current.results).toEqual([{ url: 'data:image/png;base64,aW1hZ2U=', type: 'wear', saved: true }]);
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

    expect(result.current.results).toEqual([{ url: 'data:image/png;base64,b2xk', type: 'wear', saved: true }]);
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
});
