import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('AuthGate and AdminModal integration', () => {
  it('shows login/register gate when unauthenticated and enters workbench after login', async () => {
    let authedUser = null;
    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          json: async () => ({
            authEnabled: true,
            authenticated: Boolean(authedUser),
            user: authedUser,
            config: {
              textModel: 'gpt-6-luna',
              defaultImageModel: 'gpt-image-2',
              imageModels: ['gpt-image-2', 'gpt-image-2.5-flare'],
            },
          }),
        };
      }
      if (url === '/api/auth/login' && options?.method === 'POST') {
        const body = JSON.parse(options.body);
        if (body.username === 'alice' && body.password === 'secret123') {
          authedUser = { id: 'u-alice', username: 'alice', role: 'user', status: 'approved' };
          return { ok: true, json: async () => ({ user: authedUser }) };
        }
        return { ok: false, json: async () => ({ error: { message: '用户名或密码错误' } }) };
      }
      if (url === '/api/config/public') {
        return {
          ok: true,
          json: async () => ({
            textModel: 'gpt-6-luna',
            defaultImageModel: 'gpt-image-2',
            imageModels: ['gpt-image-2', 'gpt-image-2.5-flare'],
          }),
        };
      }
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    // Unauthenticated gate appears with login & register tabs
    expect(await screen.findByRole('tab', { name: '登录' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '注册' })).toBeTruthy();

    // Switch to register to verify confirm password & hint
    fireEvent.click(screen.getByRole('tab', { name: '注册' }));
    expect(screen.getByLabelText('确认密码')).toBeTruthy();
    expect(screen.getByText('注册后需管理员审核开通权限')).toBeTruthy();

    // Switch back to login and submit credentials
    fireEvent.click(screen.getByRole('tab', { name: '登录' }));
    fireEvent.change(screen.getByLabelText('用户名'), { target: { value: 'alice' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: '登录工作台' }));

    // Workbench loads, user profile shows alice, and no admin menu for normal user
    expect(await screen.findByLabelText('娃娃类型')).toBeTruthy();
    expect(screen.getByText('alice')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '管理后台' })).toBeNull();
  });

  it('shows pending approval interception page for pending user and allows refreshing status', async () => {
    let pendingUser = { id: 'u-bob', username: 'bob', role: 'user', status: 'pending' };
    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          json: async () => ({
            authEnabled: true,
            authenticated: true,
            user: pendingUser,
            config: {
              textModel: 'gpt-6-luna',
              defaultImageModel: 'gpt-image-2',
              imageModels: ['gpt-image-2'],
            },
          }),
        };
      }
      if (url === '/api/auth/logout' && options?.method === 'POST') {
        pendingUser = null;
        return { ok: true, json: async () => ({ ok: true }) };
      }
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(await screen.findByText('账号待管理员审核开通')).toBeTruthy();
    expect(screen.getByText('bob')).toBeTruthy();
    expect(screen.queryByLabelText('娃娃类型')).toBeNull();

    // Simulate admin approving bob, then user clicks refresh
    pendingUser = { ...pendingUser, status: 'approved' };
    fireEvent.click(screen.getByRole('button', { name: /刷新权限状态/ }));

    expect(await screen.findByLabelText('娃娃类型')).toBeTruthy();
  });

  it('allows admin to open AdminModal, approve pending user, and save LLM/image model config', async () => {
    const adminUser = { id: 'u-admin', username: 'admin', role: 'admin', status: 'approved' };
    let usersDb = [
      {
        id: 'u-admin',
        username: 'admin',
        role: 'admin',
        status: 'approved',
        assetCount: 2,
        projectCount: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'u-carol',
        username: 'carol',
        role: 'user',
        status: 'pending',
        assetCount: 0,
        projectCount: 0,
        createdAt: '2026-01-02T00:00:00.000Z',
      },
    ];
    let configDb = {
      apiBase: 'https://api.example.com/v1',
      hasApiKey: true,
      apiKeyMasked: 'sk-demo...test',
      textModel: 'gpt-6-luna',
      defaultImageModel: 'gpt-image-2',
      imageModels: ['gpt-image-2', 'gpt-image-2.5-flare'],
    };

    let patchedUserBody = null;
    let patchedConfigBody = null;

    const fetchMock = vi.fn(async (url, options) => {
      if (url === '/api/auth/me') {
        return {
          ok: true,
          json: async () => ({
            authEnabled: true,
            authenticated: true,
            user: adminUser,
            config: {
              textModel: configDb.textModel,
              defaultImageModel: configDb.defaultImageModel,
              imageModels: configDb.imageModels,
            },
          }),
        };
      }
      if (url === '/api/assets?type=all') {
        return { ok: true, json: async () => [] };
      }
      if (url === '/api/admin/users' && !options?.method) {
        return { ok: true, json: async () => usersDb };
      }
      if (url === '/api/admin/users/u-carol' && options?.method === 'PATCH') {
        patchedUserBody = JSON.parse(options.body);
        usersDb = usersDb.map((u) => (u.id === 'u-carol' ? { ...u, ...patchedUserBody } : u));
        return { ok: true, json: async () => usersDb.find((u) => u.id === 'u-carol') };
      }
      if (url === '/api/admin/config' && !options?.method) {
        return { ok: true, json: async () => configDb };
      }
      if (url === '/api/admin/config' && options?.method === 'PATCH') {
        patchedConfigBody = JSON.parse(options.body);
        configDb = {
          ...configDb,
          apiBase: patchedConfigBody.apiBase || configDb.apiBase,
          textModel: patchedConfigBody.textModel || configDb.textModel,
          imageModels: patchedConfigBody.imageModels || configDb.imageModels,
          defaultImageModel: patchedConfigBody.defaultImageModel || configDb.defaultImageModel,
          apiKeyMasked: patchedConfigBody.apiKey ? 'sk-new...9999' : configDb.apiKeyMasked,
          hasApiKey: true,
        };
        return { ok: true, json: async () => configDb };
      }
      return { ok: true, json: async () => [] };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    // Admin entry is visible in sidebar
    const adminBtn = await screen.findByRole('button', { name: '管理后台' });
    fireEvent.click(adminBtn);

    // User list loads and shows pending user carol
    expect(await screen.findByText('carol')).toBeTruthy();
    const approveBtn = screen.getByRole('button', { name: '开通权限' });
    fireEvent.click(approveBtn);

    await waitFor(() => {
      expect(patchedUserBody).toEqual({ status: 'approved' });
    });

    // Switch to LLM & image model config tab
    fireEvent.click(screen.getByRole('tab', { name: 'LLM 与生图模型配置' }));

    const baseInput = await screen.findByLabelText('API Base URL');
    expect(baseInput.value).toBe('https://api.example.com/v1');
    expect(screen.getByText('当前已配置：sk-demo...test')).toBeTruthy();

    fireEvent.change(baseInput, { target: { value: 'https://custom-llm.example.com/v2' } });
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-new-secret-9999' } });
    fireEvent.change(screen.getByLabelText('文本模型'), { target: { value: 'gpt-7-custom' } });
    fireEvent.change(screen.getByLabelText('生图模型列表'), {
      target: { value: 'img-pro-3\nimg-fast-3' },
    });

    await waitFor(() => {
      expect(screen.getByLabelText('默认生图模型').value).toBe('img-pro-3');
    });

    fireEvent.click(screen.getByRole('button', { name: '保存配置' }));

    await waitFor(() => {
      expect(patchedConfigBody).toEqual({
        apiBase: 'https://custom-llm.example.com/v2',
        apiKey: 'sk-new-secret-9999',
        textModel: 'gpt-7-custom',
        imageModels: ['img-pro-3', 'img-fast-3'],
        defaultImageModel: 'img-pro-3',
      });
    });

    // Close modal and verify workbench model selector was dynamically updated
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => {
      const modelSelect = screen.getByLabelText('选择生图模型');
      expect(modelSelect.value).toBe('img-pro-3');
      expect(Array.from(modelSelect.options).map((o) => o.value)).toEqual([
        'img-pro-3',
        'img-fast-3',
      ]);
    });
  });
});
