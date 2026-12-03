import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('asset library selection', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/assets?type=all')
          return {
            ok: true,
            json: async () => [
              {
                id: 'asset-1',
                name: '蓝色外套',
                category: 'reference',
                type: 'reference',
                tags: [],
                createdAt: '2026-01-01T00:00:00.000Z',
                url: '/assets/blue.png',
              },
              {
                id: 'asset-2',
                name: '红色裙子',
                category: 'reference',
                type: 'reference',
                tags: [],
                createdAt: '2026-01-02T00:00:00.000Z',
                url: '/assets/red.png',
              },
            ],
          };
        if (url === '/assets/blue.png')
          return { ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) };
        return { ok: true, json: async () => [] };
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('opens a full-size asset preview and navigates to the next image', async () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /资产库/ })[0]);
    await screen.findByText('蓝色外套');
    fireEvent.click(screen.getByRole('button', { name: '查看蓝色外套' }));
    expect(screen.getByAltText('生成结果 1').getAttribute('src')).toBe('/assets/blue.png');
    expect(screen.getByText('1 / 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(screen.getByAltText('生成结果 2').getAttribute('src')).toBe('/assets/red.png');
    expect(screen.getAllByText('资产库')).toHaveLength(2);
  });

  it('keeps the library open after assigning an asset to a reference slot', async () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /资产库/ })[0]);
    await screen.findByText('蓝色外套');
    fireEvent.click(screen.getAllByRole('button', { name: '用作穿搭' })[0]);
    expect(screen.getAllByText('资产库')).toHaveLength(3);
    await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());
  });
});

describe('asset library filtering and inline editing', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('filters assets by category and keyword and edits metadata inline without window.prompt', async () => {
    const promptSpy = vi.spyOn(window, 'prompt');
    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return {
          ok: true,
          json: async () => [
            {
              id: 'asset-f1',
              name: '学院大衣',
              category: 'fashion-reference',
              type: 'fashion-reference',
              tags: ['冬日', '毛呢'],
              createdAt: '2026-01-01T00:00:00.000Z',
              url: '/assets/coat.png',
            },
            {
              id: 'asset-d1',
              name: '娃衣素体',
              category: 'dollwear-reference',
              type: 'dollwear-reference',
              tags: ['素体'],
              createdAt: '2026-01-02T00:00:00.000Z',
              url: '/assets/doll.png',
            },
            {
              id: 'asset-g1',
              name: '实穿成品',
              category: 'generated',
              type: 'generated',
              tags: ['成品'],
              createdAt: '2026-01-03T00:00:00.000Z',
              url: '/assets/gen.png',
            },
          ],
        };
      }
      if (url === '/api/assets/asset-f1' && options?.method === 'PATCH') {
        const patch = JSON.parse(options.body);
        return {
          ok: true,
          json: async () => ({
            id: 'asset-f1',
            name: patch.name,
            tags: patch.tags,
            category: 'fashion-reference',
            type: 'fashion-reference',
            createdAt: '2026-01-01T00:00:00.000Z',
            url: '/assets/coat.png',
          }),
        };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /资产库/ }));
    expect(await screen.findByText('学院大衣')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: '穿搭参考' }));
    expect(screen.getByText('学院大衣')).toBeTruthy();
    expect(screen.queryByText('娃衣素体')).toBeNull();
    expect(screen.queryByText('实穿成品')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: '全部' }));
    fireEvent.change(screen.getByLabelText('搜索资产'), { target: { value: '毛呢' } });
    expect(screen.getByText('学院大衣')).toBeTruthy();
    expect(screen.queryByText('娃衣素体')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByLabelText('编辑资产名称'), { target: { value: '复古学院大衣' } });
    fireEvent.change(screen.getByLabelText('编辑资产标签'), { target: { value: '冬日, 复古' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assets/asset-f1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ name: '复古学院大衣', tags: ['冬日', '复古'] }),
        })
      );
    });
    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it('stars assets, pins favorites to the top, and filters by favorites tab', async () => {
    const initialAssets = [
      {
        id: 'asset-a',
        name: '普通大衣',
        category: 'fashion-reference',
        type: 'fashion-reference',
        tags: [],
        favorite: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        url: '/assets/a.png',
      },
      {
        id: 'asset-b',
        name: '珍藏斗篷',
        category: 'generated',
        type: 'generated',
        tags: [],
        favorite: false,
        createdAt: '2026-01-02T00:00:00.000Z',
        url: '/assets/b.png',
      },
    ];

    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => initialAssets };
      }
      if (url === '/api/assets/asset-b' && options?.method === 'PATCH') {
        const patch = JSON.parse(options.body);
        return {
          ok: true,
          json: async () => ({ ...initialAssets[1], favorite: patch.favorite }),
        };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /资产库/ }));
    expect(await screen.findByText('普通大衣')).toBeTruthy();

    const favButtons = screen.getAllByRole('button', { name: '收藏' });
    fireEvent.click(favButtons[1]);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assets/asset-b',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ favorite: true }),
        })
      );
      const titles = [...container.querySelectorAll('.asset-card .asset-card-body > b')].map(
        (el) => el.textContent
      );
      expect(titles).toEqual(['珍藏斗篷', '普通大衣']);
    });

    fireEvent.click(screen.getByRole('tab', { name: '已收藏' }));
    expect(screen.getByText('珍藏斗篷')).toBeTruthy();
    expect(screen.queryByText('普通大衣')).toBeNull();
  });

  it('batch selects assets and deletes them via custom ConfirmDialog', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const initialAssets = [
      {
        id: 'asset-1',
        name: '资产一',
        category: 'fashion-reference',
        type: 'fashion-reference',
        tags: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        url: '/assets/1.png',
      },
      {
        id: 'asset-2',
        name: '资产二',
        category: 'generated',
        type: 'generated',
        tags: [],
        createdAt: '2026-01-02T00:00:00.000Z',
        url: '/assets/2.png',
      },
      {
        id: 'asset-3',
        name: '资产三',
        category: 'generated',
        type: 'generated',
        tags: [],
        createdAt: '2026-01-03T00:00:00.000Z',
        url: '/assets/3.png',
      },
    ];

    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => initialAssets };
      }
      if (url === '/api/assets/batch-delete' && options?.method === 'POST') {
        const body = JSON.parse(options.body);
        return { ok: true, json: async () => ({ ok: true, deleted: body.ids.length }) };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /资产库/ }));
    expect(await screen.findByText('资产一')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /批量管理/ }));
    fireEvent.click(screen.getByLabelText('选择资产一'));
    fireEvent.click(screen.getByLabelText('选择资产二'));

    const batchDeleteBtn = screen.getByRole('button', { name: /批量删除 \(2\)/ });
    expect(batchDeleteBtn.disabled).toBe(false);
    fireEvent.click(batchDeleteBtn);

    expect(await screen.findByText('批量删除资产')).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '删除 (2)' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assets/batch-delete',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ ids: ['asset-1', 'asset-2'] }),
        })
      );
      expect(screen.queryByText('资产一')).toBeNull();
      expect(screen.queryByText('资产二')).toBeNull();
      expect(screen.getByText('资产三')).toBeTruthy();
    });

    confirmSpy.mockRestore();
  });
});
