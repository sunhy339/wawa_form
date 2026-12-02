import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/assets?type=all') return { ok: true, json: async () => [{ id: 'asset-1', name: '蓝色外套', category: 'reference', type: 'reference', tags: [], createdAt: '2026-01-01T00:00:00.000Z', url: '/assets/blue.png' }, { id: 'asset-2', name: '红色裙子', category: 'reference', type: 'reference', tags: [], createdAt: '2026-01-02T00:00:00.000Z', url: '/assets/red.png' }] };
    if (url === '/assets/blue.png') return { ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) };
    return { ok: true, json: async () => [] };
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('asset library selection', () => {
  it('opens a full-size asset preview and navigates to the next image', async () => {
    const { container } = render(<App />);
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
