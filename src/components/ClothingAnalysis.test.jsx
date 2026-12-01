import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

let fetchMock;
let analysisController;
let analysisBody;
function makeStream() {
  return new ReadableStream({ start(controller) { analysisController = controller; } });
}
beforeEach(() => {
  localStorage.clear();
  analysisBody = makeStream();
  fetchMock = vi.fn((url) => {
    if (url === '/api/assets?type=all') return Promise.resolve({ ok: true, json: async () => [] });
    if (url === '/api/assets') return Promise.resolve({ ok: true, json: async () => ({ id: 'asset-1' }) });
    if (url === '/api/analyze') return Promise.resolve({ ok: true, headers: { get: () => 'text/event-stream' }, body: analysisBody });
    return Promise.resolve({ ok: true, json: async () => [] });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  localStorage.clear();
});
async function uploadFashionReference(container) {
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [new File(['fashion'], 'fashion.png', { type: 'image/png' })] } });
  await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());
}
describe('clothing analysis progress', () => {
  it('shows that clothing analysis is running and disables duplicate clicks', async () => {
    const { container } = render(<App />);
    await uploadFashionReference(container);
    fireEvent.click(screen.getAllByRole('button', { name: '解析服装' }).slice(-1)[0]);
    expect(await screen.findByRole('button', { name: '正在解析服装…' })).toHaveProperty('disabled', true);
  });
  it('accepts complete JSON responses from providers without SSE support', async () => {
    const { container } = render(<App />);
    await uploadFashionReference(container);
    fetchMock.mockImplementation((url) => {
      if (url === '/api/assets?type=all') return Promise.resolve({ ok: true, json: async () => [] });
      if (url === '/api/assets') return Promise.resolve({ ok: true, json: async () => ({ id: 'asset-1' }) });
      if (url === '/api/analyze') return Promise.resolve({ ok: true, headers: { get: () => 'application/json' }, json: async () => ({ text: JSON.stringify({ garments: [{ name: '衬衫' }], overall_style: '简约' }) }) });
      return Promise.resolve({ ok: true, json: async () => [] });
    });
    fireEvent.click(screen.getAllByRole('button', { name: '解析服装' }).slice(-1)[0]);
    expect(await screen.findByText('已解析 1 个组件')).toBeTruthy();
  });
  it('cancels an active analysis without accepting its late response', async () => {
    const { container } = render(<App />);
    await uploadFashionReference(container);
    fireEvent.click(screen.getAllByRole('button', { name: '解析服装' }).slice(-1)[0]);
    expect(await screen.findByRole('button', { name: '正在解析服装…' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '取消解析' }));
    expect(screen.getByRole('button', { name: '解析服装' })).toBeTruthy();
    await act(async () => {
      analysisController.enqueue(new TextEncoder().encode(`event: complete\ndata: ${JSON.stringify({ text: JSON.stringify({ garments: [{ name: '迟到结果' }] }) })}\n\n`));
      analysisController.close();
    });
    expect(screen.queryByText('已解析 1 个组件')).toBeNull();
  });
  it('displays streamed analysis text before presenting the final garment breakdown', async () => {
    const { container } = render(<App />);
    await uploadFashionReference(container);
    fireEvent.click(screen.getAllByRole('button', { name: '解析服装' }).slice(-1)[0]);
    expect(await screen.findByText('正在读取服装信息…')).toBeTruthy();
    await act(async () => analysisController.enqueue(new TextEncoder().encode(`event: delta\ndata: ${JSON.stringify({ text: '外套' })}\n\n`)));
    expect(await screen.findByText('外套')).toBeTruthy();
    const finalText = JSON.stringify({ garments: [{ name: '外套', color: '蓝色' }], overall_style: '学院风' });
    await act(async () => {
      analysisController.enqueue(new TextEncoder().encode(`event: complete\ndata: ${JSON.stringify({ text: finalText })}\n\n`));
      analysisController.close();
    });
    expect(await screen.findByText('已解析 1 个组件')).toBeTruthy();
  });
});
