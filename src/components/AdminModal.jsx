import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  KeyRound,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  UserCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { Modal } from './UI';

const STATUS_LABELS = {
  pending: '待审核',
  approved: '已开通',
  disabled: '已禁用',
};

const FILTER_OPTIONS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已开通' },
  { key: 'disabled', label: '已禁用' },
];

function parseModelList(text) {
  const seen = new Set();
  const result = [];
  for (const raw of String(text || '').split(/[\r\n,，]+/)) {
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function formatDate(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function AdminModal({ currentUser, onClose, requestConfirm, notify, onConfigUpdated }) {
  const [tab, setTab] = useState('users');

  // Users state
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [busyUserId, setBusyUserId] = useState(null);
  const [resetTargetId, setResetTargetId] = useState(null);
  const [resetPasswordDraft, setResetPasswordDraft] = useState('');

  // Config state
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [apiBase, setApiBase] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyMasked, setApiKeyMasked] = useState('');
  const [textModel, setTextModel] = useState('');
  const [imageModelsText, setImageModelsText] = useState('');
  const [defaultImageModel, setDefaultImageModel] = useState('');

  const parsedImageModels = useMemo(() => parseModelList(imageModelsText), [imageModelsText]);

  useEffect(() => {
    if (parsedImageModels.length && !parsedImageModels.includes(defaultImageModel)) {
      setDefaultImageModel(parsedImageModels[0]);
    }
  }, [parsedImageModels, defaultImageModel]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const response = await fetch('/api/admin/users');
      const data = await response.json();
      if (!response.ok || !Array.isArray(data)) {
        throw new Error(data?.error?.message || '用户列表加载失败');
      }
      setUsers(data);
    } catch (error) {
      notify?.(error.message || '用户列表加载失败', 'error');
    } finally {
      setUsersLoading(false);
    }
  }, [notify]);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    try {
      const response = await fetch('/api/admin/config');
      const data = await response.json();
      if (!response.ok || !data || typeof data !== 'object') {
        throw new Error(data?.error?.message || '模型配置加载失败');
      }
      setApiBase(data.apiBase || '');
      setApiKey('');
      setHasApiKey(Boolean(data.hasApiKey));
      setApiKeyMasked(data.apiKeyMasked || '');
      setTextModel(data.textModel || '');
      const models = Array.isArray(data.imageModels) ? data.imageModels : [];
      setImageModelsText(models.join('\n'));
      setDefaultImageModel(data.defaultImageModel || models[0] || '');
    } catch (error) {
      notify?.(error.message || '模型配置加载失败', 'error');
    } finally {
      setConfigLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadUsers();
    loadConfig();
  }, [loadUsers, loadConfig]);

  const counts = useMemo(() => {
    const map = { all: users.length, pending: 0, approved: 0, disabled: 0 };
    for (const user of users) {
      if (Object.prototype.hasOwnProperty.call(map, user.status)) {
        map[user.status] += 1;
      }
    }
    return map;
  }, [users]);

  const filteredUsers = useMemo(() => {
    if (statusFilter === 'all') return users;
    return users.filter((item) => item.status === statusFilter);
  }, [users, statusFilter]);

  async function updateUserStatus(user, nextStatus) {
    if (user.id === currentUser?.id && nextStatus !== 'approved') return;
    setBusyUserId(user.id);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || '更新用户状态失败');
      setUsers((list) =>
        list.map((item) => (item.id === user.id ? { ...item, ...data } : item))
      );
      notify?.(
        nextStatus === 'approved'
          ? `已开通 ${user.username} 的使用权限`
          : `已禁用用户 ${user.username}`,
        'success'
      );
    } catch (error) {
      notify?.(error.message || '更新用户状态失败', 'error');
    } finally {
      setBusyUserId(null);
    }
  }

  async function submitResetPassword(user) {
    if (!resetPasswordDraft || resetPasswordDraft.length < 6) {
      notify?.('新密码至少需要 6 位', 'error');
      return;
    }
    setBusyUserId(user.id);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPasswordDraft }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || '重置密码失败');
      setResetTargetId(null);
      setResetPasswordDraft('');
      notify?.(`已重置 ${user.username} 的密码`, 'success');
    } catch (error) {
      notify?.(error.message || '重置密码失败', 'error');
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleDeleteUser(user) {
    if (user.id === currentUser?.id) return;
    const confirmed = requestConfirm
      ? await requestConfirm({
          title: '删除用户',
          message: `确定要删除用户「${user.username}」吗？该操作无法撤销。`,
          confirmLabel: '确认删除',
          cancelLabel: '取消',
          danger: true,
        })
      : true;
    if (!confirmed) return;

    setBusyUserId(user.id);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || '删除用户失败');
      setUsers((list) => list.filter((item) => item.id !== user.id));
      notify?.(`已删除用户 ${user.username}`, 'success');
    } catch (error) {
      notify?.(error.message || '删除用户失败', 'error');
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleSaveConfig(event) {
    event.preventDefault();
    const models = parseModelList(imageModelsText);
    if (!models.length) {
      notify?.('生图模型列表至少需要配置一个模型', 'error');
      return;
    }
    const nextDefault = models.includes(defaultImageModel) ? defaultImageModel : models[0];
    setConfigSaving(true);
    try {
      const payload = {
        apiBase: apiBase.trim(),
        textModel: textModel.trim(),
        imageModels: models,
        defaultImageModel: nextDefault,
      };
      if (apiKey.trim()) {
        payload.apiKey = apiKey.trim();
      }
      const response = await fetch('/api/admin/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || '保存配置失败');
      setApiBase(data.apiBase || '');
      setApiKey('');
      setHasApiKey(Boolean(data.hasApiKey));
      setApiKeyMasked(data.apiKeyMasked || '');
      setTextModel(data.textModel || '');
      const savedModels = Array.isArray(data.imageModels) ? data.imageModels : models;
      setImageModelsText(savedModels.join('\n'));
      setDefaultImageModel(data.defaultImageModel || savedModels[0] || '');
      notify?.('模型配置已保存并立即生效', 'success');
      onConfigUpdated?.({
        textModel: data.textModel,
        defaultImageModel: data.defaultImageModel,
        imageModels: savedModels,
      });
    } catch (error) {
      notify?.(error.message || '保存配置失败', 'error');
    } finally {
      setConfigSaving(false);
    }
  }

  return (
    <Modal title="管理后台" className="admin-modal-card" onClose={onClose}>
      <div className="admin-tabs" role="tablist" aria-label="管理后台标签页">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'users'}
          className={`admin-tab ${tab === 'users' ? 'active' : ''}`}
          onClick={() => setTab('users')}
        >
          <Users size={15} />
          用户权限管理
          {counts.pending > 0 && <em className="admin-tab-badge">{counts.pending}</em>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'config'}
          className={`admin-tab ${tab === 'config' ? 'active' : ''}`}
          onClick={() => setTab('config')}
        >
          <Sliders size={15} />
          LLM 与生图模型配置
        </button>
      </div>

      {tab === 'users' ? (
        <div className="admin-section">
          <div className="admin-toolbar">
            <div className="admin-filters" role="group" aria-label="按用户状态筛选">
              {FILTER_OPTIONS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`admin-pill ${statusFilter === item.key ? 'active' : ''}`}
                  onClick={() => setStatusFilter(item.key)}
                >
                  {item.label}
                  <span>{counts[item.key]}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="secondary compact-btn"
              onClick={loadUsers}
              disabled={usersLoading}
            >
              <RefreshCw size={13} className={usersLoading ? 'spin' : ''} />
              刷新
            </button>
          </div>

          <div className="admin-user-list">
            {usersLoading && !users.length ? (
              <div className="admin-empty">正在加载用户列表...</div>
            ) : !filteredUsers.length ? (
              <div className="admin-empty">当前筛选条件下暂无用户</div>
            ) : (
              filteredUsers.map((user) => {
                const isSelf = user.id === currentUser?.id;
                const isBusy = busyUserId === user.id;
                const isResetting = resetTargetId === user.id;
                return (
                  <div key={user.id} className="admin-user-row">
                    <div className="admin-user-main">
                      <div className="admin-user-title">
                        <strong>{user.username}</strong>
                        <span className={`admin-badge role-${user.role}`}>
                          {user.role === 'admin' && <Shield size={11} />}
                          {user.role === 'admin' ? '管理员' : '成员'}
                        </span>
                        <span className={`admin-badge status-${user.status}`}>
                          {STATUS_LABELS[user.status] || user.status}
                        </span>
                        {isSelf && <span className="admin-self-tag">当前账号</span>}
                      </div>
                      <div className="admin-user-meta">
                        <span>资产 {user.assetCount ?? 0}</span>
                        <span>项目 {user.projectCount ?? 0}</span>
                        <span>注册于 {formatDate(user.createdAt)}</span>
                      </div>
                    </div>

                    <div className="admin-user-actions">
                      {user.status !== 'approved' ? (
                        <button
                          type="button"
                          className="primary compact-btn"
                          disabled={isBusy}
                          onClick={() => updateUserStatus(user, 'approved')}
                        >
                          <UserCheck size={13} />
                          开通权限
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="secondary compact-btn"
                          disabled={isBusy || isSelf}
                          title={isSelf ? '不能禁用当前管理员账号' : '禁用该用户'}
                          onClick={() => updateUserStatus(user, 'disabled')}
                        >
                          <UserX size={13} />
                          禁用
                        </button>
                      )}

                      <button
                        type="button"
                        className="secondary compact-btn"
                        disabled={isBusy}
                        onClick={() => {
                          if (isResetting) {
                            setResetTargetId(null);
                            setResetPasswordDraft('');
                          } else {
                            setResetTargetId(user.id);
                            setResetPasswordDraft('');
                          }
                        }}
                      >
                        <KeyRound size={13} />
                        重置密码
                      </button>

                      <button
                        type="button"
                        className="secondary compact-btn danger-outline-btn"
                        disabled={isBusy || isSelf}
                        title={isSelf ? '不能删除当前管理员账号' : '删除该用户'}
                        onClick={() => handleDeleteUser(user)}
                      >
                        <Trash2 size={13} />
                        删除
                      </button>
                    </div>

                    {isResetting && (
                      <div className="admin-reset-inline">
                        <input
                          type="password"
                          aria-label={`为 ${user.username} 设置新密码`}
                          placeholder="输入新密码（至少 6 位）"
                          value={resetPasswordDraft}
                          onChange={(e) => setResetPasswordDraft(e.target.value)}
                          disabled={isBusy}
                        />
                        <button
                          type="button"
                          className="primary compact-btn"
                          disabled={isBusy}
                          onClick={() => submitResetPassword(user)}
                        >
                          <Check size={13} />
                          保存
                        </button>
                        <button
                          type="button"
                          className="secondary compact-btn"
                          disabled={isBusy}
                          onClick={() => {
                            setResetTargetId(null);
                            setResetPasswordDraft('');
                          }}
                        >
                          <X size={13} />
                          取消
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <form className="admin-config-form" onSubmit={handleSaveConfig}>
          {configLoading ? (
            <div className="admin-empty">正在加载模型配置...</div>
          ) : (
            <>
              <label className="admin-field">
                <span>API Base URL</span>
                <input
                  type="text"
                  aria-label="API Base URL"
                  placeholder="例如：https://api.example.com/v1"
                  value={apiBase}
                  onChange={(e) => setApiBase(e.target.value)}
                  disabled={configSaving}
                />
              </label>

              <label className="admin-field">
                <div className="admin-field-head">
                  <span>API Key</span>
                  <small className="admin-key-status">
                    {hasApiKey
                      ? `当前已配置：${apiKeyMasked}`
                      : '当前未配置 API Key'}
                  </small>
                </div>
                <input
                  type="password"
                  aria-label="API Key"
                  autoComplete="off"
                  placeholder="留空则保持当前 Key 不变，输入新 Key 将覆盖保存"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  disabled={configSaving}
                />
              </label>

              <label className="admin-field">
                <span>文本模型</span>
                <input
                  type="text"
                  aria-label="文本模型"
                  placeholder="例如：gpt-6-luna"
                  value={textModel}
                  onChange={(e) => setTextModel(e.target.value)}
                  disabled={configSaving}
                />
                <small>用于服装解析与提示词优化</small>
              </label>

              <label className="admin-field">
                <span>生图模型列表</span>
                <textarea
                  aria-label="生图模型列表"
                  rows={5}
                  placeholder={'每行一个模型名称，或用逗号分隔\n例如：\ngpt-image-2\ngpt-image-2.5-flare'}
                  value={imageModelsText}
                  onChange={(e) => setImageModelsText(e.target.value)}
                  disabled={configSaving}
                />
                <small>每行一个或使用逗号分隔，共解析到 {parsedImageModels.length} 个模型</small>
              </label>

              <label className="admin-field">
                <span>默认生图模型</span>
                <select
                  aria-label="默认生图模型"
                  value={defaultImageModel}
                  onChange={(e) => setDefaultImageModel(e.target.value)}
                  disabled={configSaving || !parsedImageModels.length}
                >
                  {parsedImageModels.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <div className="admin-config-actions">
                <button type="button" className="secondary" onClick={onClose} disabled={configSaving}>
                  取消
                </button>
                <button type="submit" className="primary" disabled={configSaving}>
                  {configSaving ? '正在保存...' : '保存配置'}
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </Modal>
  );
}
