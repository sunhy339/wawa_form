import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('doll size template selection', () => {
  it('generates a random blind-box dollwear image purely from selected doll size without references', async () => {
    let generateBody = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, options) => {
        if (url === '/api/generate') {
          generateBody = JSON.parse(options.body);
          return { ok: true, json: async () => ({ data: [{ url: 'data:image/png;base64,cmFuZA==' }] }) };
        }
        if (url === '/api/assets' && options?.method === 'POST') {
          return { ok: true, json: async () => ({ id: 'asset-rand', url: '/assets/rand.png' }) };
        }
        return { ok: true, json: async () => [] };
      })
    );

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '20cm正常体' }));
    fireEvent.click(screen.getByRole('button', { name: '随机盲盒生图' }));

    await waitFor(() => expect(generateBody).toBeTruthy());
    expect(generateBody.referenceImages).toEqual([]);
    expect(generateBody.prompt).toContain('20cm正常体');
    expect(generateBody.prompt).toContain('cotton plush doll');
    expect(generateBody.prompt).toContain('NEVER a BJD');
    expect(generateBody.prompt).not.toContain('fashion doll');
    expect(generateBody.prompt).toContain('height 21cm');
    expect(generateBody.prompt).toContain('head circumference 32.8');
    expect(generateBody.prompt).toMatch(/背景为|场景设在|置身于|画面定格在/);
  });

  it('selects a cotton doll preset pill and updates all size measurements immediately', async () => {
    render(<App />);

    const presetBtn = screen.getByRole('button', { name: '20cm正常体' });
    fireEvent.click(presetBtn);

    await waitFor(() => {
      expect(screen.getByLabelText('模板名称').value).toBe('20cm正常体');
      expect(screen.getByLabelText('身高').value).toBe('21');
      expect(screen.getByLabelText('头围').value).toBe('32.8');
      expect(screen.getByLabelText('脚围').value).toBe('10.3');
      expect(presetBtn.className).toContain('active');
    });
  });

  it('selects a template matching the chosen doll type and syncs the template name input', async () => {
    render(<App />);

    const typeSelect = screen.getByLabelText('娃娃类型');
    fireEvent.change(typeSelect, { target: { value: 'male' } });

    await waitFor(() => {
      expect(screen.getByLabelText('选择尺寸模板').value).toBe('男体模板 1');
      expect(screen.getByLabelText('模板名称').value).toBe('男体模板 1');
    });
  });

  it('allows cancelling an in-flight generation from the preview panel button', async () => {
    let generateSignal;
    vi.stubGlobal(
      'fetch',
      vi.fn((url, options) => {
        if (url === '/api/generate') {
          generateSignal = options.signal;
          return new Promise((_resolve, reject) => {
            options.signal.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError'))
            );
          });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
      })
    );

    const { container } = render(<App />);
    fireEvent.change(container.querySelector('textarea'), { target: { value: 'winter outfit' } });
    fireEvent.click(screen.getAllByRole('button', { name: '生成设计预览' }).slice(-1)[0]);

    const cancelButton = await screen.findByRole('button', { name: /取消生成/ });
    expect(cancelButton.disabled).toBe(false);
    fireEvent.click(cancelButton);

    await waitFor(() => expect(generateSignal?.aborted).toBe(true));
  });
});

describe('workbench controls, templates, and project management', () => {
  it('keeps advanced design parameters collapsed by default and applies edits to generation prompt', async () => {
    let capturedBody = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, options) => {
        if (url === '/api/generate') {
          capturedBody = JSON.parse(options.body);
          return {
            ok: true,
            json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }),
          };
        }
        if (url === '/api/assets' && options?.method === 'POST') {
          return { ok: true, json: async () => ({ id: 'asset-gen-1' }) };
        }
        return { ok: true, json: async () => [] };
      })
    );

    const { container } = render(<App />);
    const details = container.querySelector('details.advanced');
    expect(details).toBeTruthy();
    expect(details.open).toBe(false);

    fireEvent.click(screen.getByText('高级设计参数'));
    fireEvent.click(screen.getByRole('button', { name: /创意改编/ }));
    const ranges = details.querySelectorAll('input[type="range"]');
    fireEvent.change(ranges[0], { target: { value: '65' } });
    fireEvent.change(ranges[1], { target: { value: '70' } });
    fireEvent.change(ranges[2], { target: { value: '95' } });

    fireEvent.change(screen.getByLabelText('选择分辨率'), { target: { value: '2K' } });
    fireEvent.change(container.querySelector('#description'), { target: { value: '学院风外套' } });
    fireEvent.click(screen.getByRole('button', { name: '生成设计预览' }));

    await waitFor(() => expect(capturedBody).toBeTruthy());
    expect(capturedBody.resolution).toBe('2K');
    expect(capturedBody.size).toBe('2048x2048');
    expect(capturedBody.prompt).toContain('Design mode: creative');
    expect(capturedBody.prompt).toContain('Outfit fidelity 65%');
    expect(capturedBody.prompt).toContain('Dollwear structure reference 70%');
    expect(capturedBody.prompt).toContain('Photographic realism 95%');
  });

  it('updates live pixel size and forwards aspectRatio + resolution to /api/generate', async () => {
    let capturedBody = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, options) => {
        if (url === '/api/generate') {
          capturedBody = JSON.parse(options.body);
          return {
            ok: true,
            json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }),
          };
        }
        if (url === '/api/assets' && options?.method === 'POST') {
          return { ok: true, json: async () => ({ id: 'asset-gen-2' }) };
        }
        return { ok: true, json: async () => [] };
      })
    );

    const { container } = render(<App />);
    fireEvent.change(screen.getByLabelText('选择画幅比例'), { target: { value: '3:4' } });
    fireEvent.change(screen.getByLabelText('选择分辨率'), { target: { value: '2K' } });

    expect(screen.getByText(/当前尺寸：1536 × 2048/)).toBeTruthy();

    fireEvent.change(container.querySelector('#description'), { target: { value: '竖版全身娃衣' } });
    fireEvent.click(screen.getByRole('button', { name: '生成设计预览' }));

    await waitFor(() => expect(capturedBody).toBeTruthy());
    expect(capturedBody.resolution).toBe('2K');
    expect(capturedBody.aspectRatio).toBe('3:4');
    expect(capturedBody.size).toBe('1536x2048');
    expect(capturedBody.prompt).toContain('Target aspect ratio: 3:4');
  });

  it('persists custom size templates across new projects and supports deleting custom templates', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    render(<App />);

    expect(screen.getByRole('button', { name: '删除模板' }).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '新建模板' }));
    const templateSelect = screen.getByLabelText('选择尺寸模板');
    const createdName = templateSelect.value;
    expect(screen.getByRole('button', { name: '删除模板' }).disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '新建设计' }));
    expect(await screen.findByText('放弃未保存改动')).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '放弃并继续' }));

    await waitFor(() => {
      expect(screen.queryByText('放弃未保存改动')).toBeNull();
    });
    const optionsAfterNew = [...screen.getByLabelText('选择尺寸模板').options].map(
      (opt) => opt.value
    );
    expect(optionsAfterNew).toContain(createdName);

    fireEvent.change(screen.getByLabelText('选择尺寸模板'), { target: { value: createdName } });
    fireEvent.click(screen.getByRole('button', { name: '删除模板' }));
    const optionsAfterDelete = [...screen.getByLabelText('选择尺寸模板').options].map(
      (opt) => opt.value
    );
    expect(optionsAfterDelete).not.toContain(createdName);
    confirmSpy.mockRestore();
  });

  it('deletes a project from ProjectModal via DELETE /api/projects/:id', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return {
          ok: true,
          json: async () => [
            {
              id: 'asset-cover',
              name: 'cover.png',
              category: 'fashion-reference',
              url: '/assets/cover.png',
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        };
      }
      if (url === '/api/projects' && !options?.method) {
        return {
          ok: true,
          json: async () => [
            {
              id: 'proj-1',
              name: '冬日大衣',
              doll: 'female',
              resolution: '2K',
              outputTypes: ['wear'],
              fashionReferenceAssetId: 'asset-cover',
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
        };
      }
      if (url === '/api/projects/proj-1' && options?.method === 'DELETE') {
        return { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '我的设计' }));
    expect(await screen.findByText('冬日大衣')).toBeTruthy();
    expect(screen.getByAltText('冬日大衣 封面').getAttribute('src')).toBe('/assets/cover.png');

    fireEvent.click(screen.getByRole('button', { name: '删除项目 冬日大衣' }));
    expect(await screen.findByText('删除项目')).toBeTruthy();
    expect(confirmSpy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '删除' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/projects/proj-1', { method: 'DELETE' });
      expect(screen.queryByText('冬日大衣')).toBeNull();
    });
    confirmSpy.mockRestore();
  });

  it('replaces design description when switching prompt preset pills and toggles off on repeat click', () => {
    const { container } = render(<App />);
    const textarea = container.querySelector('#description');
    expect(textarea.value).toBe('');

    const academyBtn = screen.getByRole('button', { name: '冬日学院' });
    const tweedBtn = screen.getByRole('button', { name: '复古粗花呢' });

    fireEvent.click(academyBtn);
    expect(textarea.value).toContain('牛角扣短大衣');
    expect(academyBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(tweedBtn);
    expect(textarea.value).not.toContain('牛角扣短大衣');
    expect(textarea.value).toContain('粗花呢短外套');
    expect(tweedBtn.getAttribute('aria-pressed')).toBe('true');
    expect(academyBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(tweedBtn);
    expect(textarea.value).toBe('');
    expect(tweedBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('imports a reference image from an HTTPS URL via POST /api/assets', async () => {
    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      if (url === '/api/assets' && options?.method === 'POST') {
        const body = JSON.parse(options.body);
        return {
          ok: true,
          json: async () => ({
            id: 'asset-url-1',
            name: 'remote-look.png',
            type: body.type,
            category: body.type,
            url: '/assets/remote-look.png',
            createdAt: '2026-01-01T00:00:00.000Z',
          }),
        };
      }
      if (url === '/assets/remote-look.png') {
        return { ok: true, blob: async () => new Blob(['img'], { type: 'image/png' }) };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '粘贴穿搭参考图链接' }));
    const urlInput = screen.getByLabelText('穿搭参考图链接');
    fireEvent.change(urlInput, { target: { value: 'https://example.com/look.png' } });
    fireEvent.click(screen.getByRole('button', { name: '导入' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assets',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"url":"https://example.com/look.png"'),
        })
      );
      expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy();
    });
  });

  it('saves and restores analysis garments, optimizedPrompt, autoOptimize, and resultAssets across projects', async () => {
    let savedProjectPayload = null;
    const storedAssets = [
      {
        id: 'asset-fashion-1',
        name: 'fashion.png',
        category: 'fashion-reference',
        url: '/assets/fashion.png',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'asset-gen-result-1',
        name: '冬日学院娃衣设计 · 实穿图 · 第1张',
        category: 'generated',
        url: '/assets/generated-1.png',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => storedAssets };
      }
      if (url === '/api/assets' && options?.method === 'POST') {
        const body = JSON.parse(options.body);
        if (body.type === 'generated') {
          return { ok: true, json: async () => storedAssets[1] };
        }
        return { ok: true, json: async () => storedAssets[0] };
      }
      if (url === '/assets/fashion.png') {
        return { ok: true, blob: async () => new Blob(['img'], { type: 'image/png' }) };
      }
      if (url === '/api/analyze') {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({
            text: JSON.stringify({
              garments: [
                { name: '牛角扣大衣', color: '深藏青', material: '厚羊毛呢', silhouette: '短款宽松' },
              ],
              overall_style: '冬日学院风',
            }),
          }),
        };
      }
      if (url === '/api/optimize-prompt') {
        return {
          ok: true,
          headers: { get: () => 'application/json' },
          json: async () => ({ text: '精修简体中文娃衣摄影提示词：深藏青短款牛角扣羊毛呢大衣' }),
        };
      }
      if (url === '/api/generate') {
        return {
          ok: true,
          json: async () => ({ data: [{ url: 'data:image/png;base64,aW1hZ2U=' }] }),
        };
      }
      if (url === '/api/projects' && options?.method === 'POST') {
        savedProjectPayload = JSON.parse(options.body);
        return {
          ok: true,
          json: async () => ({
            ...savedProjectPayload,
            id: 'proj-full-1',
            updatedAt: '2026-01-02T00:00:00.000Z',
          }),
        };
      }
      if (url === '/api/projects' && !options?.method) {
        return {
          ok: true,
          json: async () => [
            {
              ...savedProjectPayload,
              id: 'proj-full-1',
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
          ],
        };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(<App />);

    // 1. Upload fashion reference & run analysis
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [new File(['fashion'], 'fashion.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(screen.getByAltText('现实穿搭参考图')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '解析服装' }));
    expect(await screen.findByText('已解析 1 个组件')).toBeTruthy();

    // Verify multiline textarea for garment detail and "+ 添加组件" button
    const detailField = screen.getByLabelText('组件描述 1');
    expect(detailField.tagName).toBe('TEXTAREA');
    fireEvent.click(screen.getByRole('button', { name: '添加组件' }));
    expect(screen.getByText('已解析 2 个组件')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('组件名称 2'), { target: { value: '贝雷帽' } });
    fireEvent.change(screen.getByLabelText('组件描述 2'), { target: { value: '酒红羊毛毡' } });

    // 2. Optimize prompt & toggle autoOptimize
    fireEvent.click(screen.getByRole('button', { name: 'AI 优化提示词' }));
    const optimizedInput = await screen.findByLabelText('优化后的提示词');
    await waitFor(() =>
      expect(optimizedInput.value).toContain('精修简体中文娃衣摄影提示词')
    );
    const autoOptimizeCheckbox = screen.getByLabelText('生图前自动优化');
    fireEvent.click(autoOptimizeCheckbox);
    expect(autoOptimizeCheckbox.checked).toBe(true);

    // 3. Generate an image so resultAssets gets populated
    fireEvent.click(screen.getByRole('button', { name: '生成设计预览' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/assets',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"type":"generated"'),
        })
      )
    );

    // 4. Save project
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));
    await waitFor(() => expect(savedProjectPayload).toBeTruthy());
    expect(savedProjectPayload.analysis.garments).toHaveLength(2);
    expect(savedProjectPayload.optimizedPrompt).toContain('精修简体中文娃衣摄影提示词');
    expect(savedProjectPayload.autoOptimize).toBe(true);
    expect(savedProjectPayload.resultAssets).toEqual([
      { assetId: 'asset-gen-result-1', type: 'wear' },
    ]);

    // 5. Start new project to clear all fields
    fireEvent.click(screen.getByRole('button', { name: '新建设计' }));
    await waitFor(() => expect(screen.queryByText('已解析 2 个组件')).toBeNull());
    expect(screen.queryByLabelText('优化后的提示词')).toBeNull();
    expect(screen.getByLabelText('生图前自动优化').checked).toBe(false);

    // 6. Reopen saved project from ProjectModal and verify full restoration
    fireEvent.click(screen.getByRole('button', { name: '我的设计' }));
    const projectCardTitle = await screen.findByText('冬日学院娃衣设计');
    fireEvent.click(projectCardTitle);

    expect(await screen.findByText('已解析 2 个组件')).toBeTruthy();
    expect(screen.getByLabelText('组件名称 1').value).toBe('牛角扣大衣');
    expect(screen.getByLabelText('组件名称 2').value).toBe('贝雷帽');
    expect(screen.getByLabelText('组件描述 2').value).toBe('酒红羊毛毡');
    expect(screen.getByLabelText('优化后的提示词').value).toContain('精修简体中文娃衣摄影提示词');
    expect(screen.getByLabelText('生图前自动优化').checked).toBe(true);
    await waitFor(() => {
      const imgs = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'));
      expect(imgs).toContain('/assets/generated-1.png');
    });
  });
});
