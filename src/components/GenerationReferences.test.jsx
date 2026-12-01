import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

let fetchMock;
beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn(async (url, options) => {
    if (url === '/api/generate') {
      fetchMock.generateOptions = options;
      return { ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) };
    }
    if (url === '/api/assets' && options?.method === 'POST') return { ok: true, json: async () => ({ id: 'asset-1' }) };
    return { ok: true, json: async () => [] };
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function generateWithReferences({ fashion, dollwear }) {
  const { container } = render(<App />);
  const inputs = container.querySelectorAll('input[type="file"]');
  if (fashion) {
    fireEvent.change(inputs[0], { target: { files: [new File(['fashion'], 'fashion.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());
  }
  if (dollwear) {
    fireEvent.change(inputs[1], { target: { files: [new File(['dollwear'], 'dollwear.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByAltText('娃衣实物参考图')).toBeTruthy());
  }
  if (!fashion && !dollwear) fireEvent.change(container.querySelector('textarea'), { target: { value: 'winter outfit' } });
  if (!fashion && dollwear) fireEvent.change(container.querySelector('textarea'), { target: { value: 'winter outfit' } });
  await waitFor(() => expect(fetchMock.mock.calls.filter(([url, options]) => url === '/api/assets' && options?.method === 'POST')).toHaveLength(Number(fashion) + Number(dollwear)));
  await act(async () => fireEvent.click(screen.getAllByRole('button', { name: '生成设计预览' }).slice(-1)[0]));
  await waitFor(() => expect(fetchMock.generateOptions).toBeTruthy());
  return JSON.parse(fetchMock.generateOptions.body);
}

describe('generation reference roles', () => {
  it('uses fashion first and dollwear second when both images are supplied', async () => {
    const body = await generateWithReferences({ fashion: true, dollwear: true });
    expect(body.referenceImages).toHaveLength(2);
    expect(body.referenceImages[0]).toMatch(/^data:image\/png;base64,/);
    expect(body.referenceImages[1]).toMatch(/^data:image\/png;base64,/);
    expect(body.prompt).toContain('first reference image is the human fashion reference');
    expect(body.prompt).toContain('second reference image is the dollwear reference');
    expect(body.prompt).toContain('head-to-body and limb proportions');
    expect(body.prompt).toContain('Measurements are secondary scale guidance only');
    expect(body.prompt).toContain('torso length');
    expect(body.prompt).toContain('never lengthen the torso');
    expect(body.prompt).toContain('infer cropped areas conservatively');
  });

  it('uses fashion for clothing and measurements for the doll without a dollwear image', async () => {
    const body = await generateWithReferences({ fashion: true, dollwear: false });
    expect(body.referenceImages).toHaveLength(1);
    expect(body.prompt).toContain('fashion reference image is clothing-only');
    expect(body.prompt).toContain('selected doll type and measurements');
    expect(body.prompt).not.toContain('DOLL reference');
  });

  it('uses the dollwear image to guide proportions when fashion is absent', async () => {
    const body = await generateWithReferences({ fashion: false, dollwear: true });
    expect(body.referenceImages).toHaveLength(1);
    expect(body.prompt).toContain('dollwear reference image is authoritative');
    expect(body.prompt).toContain('torso length');
    expect(body.prompt).toContain('never lengthen the torso');
  });

  it('uses generation from selected type and measurements when there are no images', async () => {
    const body = await generateWithReferences({ fashion: false, dollwear: false });
    expect(body.referenceImages).toEqual([]);
    expect(body.prompt).toContain('There are no reference images');
    expect(body.prompt).toContain('selected doll type, measurements');
    expect(body.prompt).not.toContain('fashion reference');
    expect(body.prompt).not.toContain('DOLL reference');
  });
});
