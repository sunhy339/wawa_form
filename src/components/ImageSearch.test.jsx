import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('web image search modal flow', () => {
  beforeEach(() => {
    cleanup();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('opens search modal from ReferencePanel, searches images, and imports selected image as fashion reference', async () => {
    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      if (String(url).startsWith('/api/image-search?')) {
        const parsed = new URL(url, 'http://localhost');
        expect(parsed.searchParams.get('q')).toBe('学院风外套');
        return {
          ok: true,
          json: async () => ({
            query: '学院风外套',
            page: 1,
            items: [
              {
                id: 'img-1',
                title: '冬日学院风羊毛大衣',
                url: 'https://img.example.com/coat.jpg',
                thumbUrl: 'https://tse1.mm.bing.net/th?id=OIP.coat',
                width: 800,
                height: 1000,
                source: 'https://shop.example.com/coat',
              },
              {
                id: 'img-2',
                title: '格纹百褶裙搭配',
                url: 'https://img.example.com/skirt.jpg',
                thumbUrl: 'https://tse1.mm.bing.net/th?id=OIP.skirt',
              },
            ],
          }),
        };
      }
      if (url === '/api/assets' && options?.method === 'POST') {
        const body = JSON.parse(options.body);
        expect(body.url).toBe('https://img.example.com/coat.jpg');
        expect(body.fallbackUrl).toBe('https://tse1.mm.bing.net/th?id=OIP.coat');
        expect(body.type).toBe('fashion-reference');
        expect(body.tags).toEqual(['fashion-reference', 'web-search']);
        return {
          ok: true,
          json: async () => ({
            id: 'asset-web-1',
            name: body.name,
            type: body.type,
            category: body.category,
            tags: body.tags,
            url: '/assets/asset-web-1.jpg',
            createdAt: '2026-01-01T00:00:00.000Z',
          }),
        };
      }
      if (url === '/assets/asset-web-1.jpg') {
        return {
          ok: true,
          blob: async () => new Blob(['fake-image'], { type: 'image/jpeg' }),
        };
      }
      return { ok: true, json: async () => [] };
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: '搜索网络穿搭参考图' }));
    const searchInput = await screen.findByLabelText('搜索网络图片');
    fireEvent.change(searchInput, { target: { value: '学院风外套' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));

    await screen.findByText('冬日学院风羊毛大衣');
    expect(screen.getByText('格纹百褶裙搭配')).toBeTruthy();

    const useFashionButtons = screen.getAllByRole('button', { name: '用作穿搭' });
    expect(useFashionButtons[0].className).toContain('primary');
    fireEvent.click(useFashionButtons[0]);

    await waitFor(() => {
      expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy();
    });
    expect(screen.getAllByText('冬日学院风羊毛大衣').length).toBeGreaterThanOrEqual(2);
  });

  it('supports hot keyword pill search and dollwear default role highlighting', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      if (String(url).startsWith('/api/image-search?')) {
        return {
          ok: true,
          json: async () => ({
            query: 'BJD娃衣',
            page: 1,
            items: [
              {
                id: 'doll-1',
                title: 'BJD 四分格纹套装',
                url: 'https://img.example.com/bjd.jpg',
                thumbUrl: 'https://tse1.mm.bing.net/th?id=OIP.bjd',
              },
            ],
          }),
        };
      }
      return { ok: true, json: async () => [] };
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: '搜索网络娃衣参考图' }));
    fireEvent.click(await screen.findByRole('button', { name: 'BJD娃衣' }));

    await screen.findByText('BJD 四分格纹套装');
    const useDollwearBtn = screen.getByRole('button', { name: '用作娃衣' });
    expect(useDollwearBtn.className).toContain('primary');

    fireEvent.click(screen.getByRole('button', { name: '预览BJD 四分格纹套装' }));
    expect(screen.getByText('图片预览')).toBeTruthy();
  });

  it('opens search modal from sidebar 搜网图 nav item and highlights active state', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      return { ok: true, json: async () => [] };
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const sidebarSearchBtn = screen.getByRole('button', { name: '搜网图' });
    fireEvent.click(sidebarSearchBtn);

    expect(await screen.findByLabelText('搜索网络图片')).toBeTruthy();
    expect(sidebarSearchBtn.className).toContain('active');
  });
});
