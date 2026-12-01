import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/assets?type=all') return { ok: true, json: async () => [{ id: 'asset-1', name: '蓝色外套', category: 'reference', type: 'reference', tags: [], createdAt: '2026-01-01T00:00:00.000Z', url: '/assets/blue.png' }] };
    if (url === '/assets/blue.png') return { ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) };
    return { ok: true, json: async () => [] };
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('asset library selection', () => {
  it('keeps the library open after assigning an asset to a reference slot', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /资产库/ }));
    await screen.findByText('蓝色外套');

    fireEvent.click(screen.getByRole('button', { name: '用作穿搭' }));

    expect(screen.getAllByText('资产库')).toHaveLength(2);
    await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());
  });
});
