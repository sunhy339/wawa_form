import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

let fetchMock;
let generateBodies;
let assetSeq;
beforeEach(() => {
  localStorage.clear();
  generateBodies = [];
  assetSeq = 0;
  fetchMock = vi.fn(async (url, options) => {
    if (url === '/api/generate') {
      fetchMock.generateOptions = options;
      generateBodies.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }) };
    }
    if (url === '/api/assets' && options?.method === 'POST') {
      const id = `asset-${++assetSeq}`;
      return { ok: true, json: async () => ({ id }) };
    }
    return { ok: true, json: async () => [] };
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function generateWithReferences({ fashion, dollwear = 0, dollwearMode }) {
  const dollwearCount = typeof dollwear === 'boolean' ? Number(dollwear) : dollwear;
  const { container } = render(<App />);
  const inputs = container.querySelectorAll('input[type="file"]');
  if (fashion) {
    fireEvent.change(inputs[0], { target: { files: [new File(['fashion'], 'fashion.png', { type: 'image/png' })] } });
    await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());
  }
  if (dollwearCount > 0) {
    const files = Array.from({ length: dollwearCount }, (_, i) =>
      new File([`dollwear-${i + 1}`], `doll-${i + 1}.png`, { type: 'image/png' })
    );
    fireEvent.change(inputs[1], { target: { files } });
    await waitFor(() => expect(screen.getAllByAltText('娃衣实物参考图')).toHaveLength(dollwearCount));
  }
  if (dollwearMode === 'per-doll') {
    fireEvent.click(screen.getByRole('button', { name: /多娃分别试穿/ }));
  } else if (dollwearMode === 'multi-angle' && dollwearCount > 1) {
    fireEvent.click(screen.getByRole('button', { name: /同娃多角度/ }));
  }
  if (!fashion) {
    fireEvent.change(container.querySelector('textarea'), { target: { value: 'winter outfit' } });
  }
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.filter(([url, options]) => url === '/api/assets' && options?.method === 'POST')
    ).toHaveLength(Number(Boolean(fashion)) + dollwearCount)
  );
  const expectedGenerateCount = dollwearMode === 'per-doll' && dollwearCount > 1 ? dollwearCount : 1;
  await act(async () => fireEvent.click(screen.getAllByRole('button', { name: '生成设计预览' }).slice(-1)[0]));
  await waitFor(() => expect(generateBodies).toHaveLength(expectedGenerateCount));
  return {
    body: generateBodies[0],
    bodies: generateBodies,
    container,
  };
}

describe('generation reference roles', () => {
  it('uses fashion first and dollwear second when both images are supplied, suppressing manual measurements by default', async () => {
    const { body } = await generateWithReferences({ fashion: true, dollwear: true });
    expect(body.referenceImages).toHaveLength(2);
    expect(body.referenceImages[0]).toMatch(/^data:image\/png;base64,/);
    expect(body.referenceImages[1]).toMatch(/^data:image\/png;base64,/);
    expect(body.prompt).toContain('first reference image is the human fashion reference');
    expect(body.prompt).toContain('second reference image is the dollwear reference');
    expect(body.prompt).toContain('head-to-body and limb proportions');
    expect(body.prompt).toContain('torso length');
    expect(body.prompt).toContain('never lengthen the torso');
    expect(body.prompt).toContain('infer cropped areas conservatively');
    expect(body.prompt).not.toContain('15cm');
    expect(body.prompt).not.toContain('Doll measurements template');
    expect(body.prompt).not.toContain('head circumference');
    expect(screen.queryByLabelText('身高')).toBeNull();
    expect(screen.getAllByText(/参考图定比例（1 张）/).length).toBeGreaterThanOrEqual(1);
  });

  it('uses fashion for clothing and measurements for the doll without a dollwear image', async () => {
    const { body } = await generateWithReferences({ fashion: true, dollwear: false });
    expect(body.referenceImages).toHaveLength(1);
    expect(body.prompt).toContain('fashion reference image is clothing-only');
    expect(body.prompt).toContain('selected doll type and measurements');
    expect(body.prompt).toContain('15cm');
    expect(body.prompt).toContain('head circumference 5.8');
    expect(body.prompt).not.toContain('DOLL reference');
    expect(screen.getByLabelText('身高')).toBeTruthy();
  });

  it('uses the dollwear image to guide proportions when fashion is absent', async () => {
    const { body } = await generateWithReferences({ fashion: false, dollwear: true });
    expect(body.referenceImages).toHaveLength(1);
    expect(body.prompt).toContain('sole authoritative reference');
    expect(body.prompt).toContain('torso length');
    expect(body.prompt).toContain('never lengthen the torso');
    expect(body.prompt).not.toContain('15cm');
    expect(body.prompt).not.toContain('Doll measurements template');
    expect(body.prompt).not.toContain('head circumference');
    expect(screen.queryByLabelText('身高')).toBeNull();
  });

  it('uses generation from selected type and measurements when there are no images', async () => {
    const { body } = await generateWithReferences({ fashion: false, dollwear: false });
    expect(body.referenceImages).toEqual([]);
    expect(body.prompt).toContain('There are no reference images');
    expect(body.prompt).toContain('selected doll type, measurements');
    expect(body.prompt).toContain('15cm');
    expect(body.prompt).toContain('head circumference 5.8');
    expect(body.prompt).not.toContain('${customSize.');
    expect(body.prompt).not.toContain('fashion reference');
    expect(body.prompt).not.toContain('DOLL reference');
    expect(screen.getByLabelText('身高')).toBeTruthy();
  });

  it('sends all 3 images in one request with multi-angle guidance when 2 dollwear refs are in multi-angle mode', async () => {
    const { bodies, body } = await generateWithReferences({
      fashion: true,
      dollwear: 2,
      dollwearMode: 'multi-angle',
    });
    expect(bodies).toHaveLength(1);
    expect(body.referenceImages).toHaveLength(3);
    expect(body.prompt).toContain('multi-angle dollwear references of the same single doll');
    expect(body.prompt).not.toContain('15cm');
    expect(body.prompt).not.toContain('Doll measurements template');
  });

  it('dispatches 2 separate /api/generate requests paired with each dollwear image in per-doll mode', async () => {
    const { bodies } = await generateWithReferences({
      fashion: true,
      dollwear: 2,
      dollwearMode: 'per-doll',
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[0].referenceImages).toHaveLength(2);
    expect(bodies[1].referenceImages).toHaveLength(2);
    expect(bodies[0].referenceImages[0]).toBe(bodies[1].referenceImages[0]);
    expect(bodies[0].referenceImages[1]).not.toBe(bodies[1].referenceImages[1]);
    expect(bodies[0].prompt).toContain('second reference image is the dollwear reference');
    expect(bodies[0].prompt).not.toContain('multi-angle dollwear references');
  });

  it('appends extra references in order and includes role label and note in the generation prompt', async () => {
    const { container } = render(<App />);
    const inputs = container.querySelectorAll('input[type="file"]');
    fireEvent.change(inputs[0], {
      target: { files: [new File(['fashion'], 'fashion.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());

    fireEvent.change(inputs[1], {
      target: { files: [new File(['dollwear'], 'doll.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(screen.getByAltText('娃衣实物参考图')).toBeTruthy());

    fireEvent.change(inputs[2], {
      target: { files: [new File(['beret'], 'beret.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(screen.getByAltText('扩展参考图 1')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('扩展参考角色 1'), { target: { value: 'accessory' } });
    fireEvent.change(screen.getByLabelText('扩展参考备注 1'), {
      target: { value: '只取这顶酒红贝雷帽' },
    });

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([url, options]) => url === '/api/assets' && options?.method === 'POST')
      ).toHaveLength(3)
    );

    await act(async () =>
      fireEvent.click(screen.getAllByRole('button', { name: '生成设计预览' }).slice(-1)[0])
    );
    await waitFor(() => expect(generateBodies).toHaveLength(1));

    const body = generateBodies[0];
    expect(body.referenceImages).toHaveLength(3);
    expect(body.referenceImages[2]).toMatch(/^data:image\/png;base64,/);
    expect(body.prompt).toContain('Reference image 3 [配饰参考]');
    expect(body.prompt).toContain('只取这顶酒红贝雷帽');
  });
});
