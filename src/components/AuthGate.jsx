import { useState } from 'react';
import { Clock, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';

export function AuthGate({ user, onAuthSuccess, onRefresh, onLogout }) {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const isRegister = mode === 'register';

  function switchMode(nextMode) {
    setMode(nextMode);
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('请输入用户名');
      return;
    }
    if (!password) {
      setError('请输入密码');
      return;
    }
    if (isRegister) {
      if (password.length < 6) {
        setError('密码长度至少为 6 位');
        return;
      }
      if (password !== confirmPassword) {
        setError('两次输入的密码不一致');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUsername, password }),
      });
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      if (!response.ok || !data?.user) {
        setError(data?.error?.message || (isRegister ? '注册失败，请稍后重试' : '登录失败，请检查账号和密码'));
        return;
      }
      setPassword('');
      setConfirmPassword('');
      onAuthSuccess?.(data.user);
    } catch {
      setError('网络请求失败，请检查服务连接');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRefresh() {
    if (!onRefresh) return;
    setRefreshing(true);
    setError('');
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  const isDisabled = user?.status === 'disabled';

  return (
    <div className="auth-gate">
      <section className="auth-card" aria-label="账号认证">
        <div className="auth-brand">
          <span className="brand-mark">m</span>
          <div>
            <b>MINI FORM</b>
            <small>AI DOLLWEAR LAB</small>
          </div>
        </div>

        {!user ? (
          <>
            <div className="auth-tabs" role="tablist" aria-label="登录或注册">
              <button
                type="button"
                role="tab"
                aria-selected={!isRegister}
                className={`auth-tab ${!isRegister ? 'active' : ''}`}
                onClick={() => switchMode('login')}
              >
                登录
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={isRegister}
                className={`auth-tab ${isRegister ? 'active' : ''}`}
                onClick={() => switchMode('register')}
              >
                注册
              </button>
            </div>

            <form className="auth-form" onSubmit={handleSubmit}>
              <label className="auth-field">
                <span>用户名</span>
                <input
                  type="text"
                  aria-label="用户名"
                  autoComplete="username"
                  placeholder="请输入用户名（2-32 位字母/数字/下划线）"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={submitting}
                />
              </label>

              <label className="auth-field">
                <span>密码</span>
                <input
                  type="password"
                  aria-label="密码"
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder="请输入密码（至少 6 位）"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                />
              </label>

              {isRegister && (
                <>
                  <label className="auth-field">
                    <span>确认密码</span>
                    <input
                      type="password"
                      aria-label="确认密码"
                      autoComplete="new-password"
                      placeholder="请再次输入密码"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={submitting}
                    />
                  </label>
                  <p className="auth-hint">注册后需管理员审核开通权限</p>
                </>
              )}

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              <button type="submit" className="primary auth-submit" disabled={submitting}>
                {submitting
                  ? isRegister
                    ? '正在提交注册...'
                    : '正在登录...'
                  : isRegister
                    ? '创建账号'
                    : '登录工作台'}
              </button>
            </form>
          </>
        ) : (
          <div className="auth-status-panel">
            <div className={`auth-status-badge ${isDisabled ? 'disabled' : 'pending'}`}>
              {isDisabled ? <ShieldAlert size={16} /> : <Clock size={16} />}
              <span>{isDisabled ? '账号已被禁用，请联系管理员' : '账号待管理员审核开通'}</span>
            </div>

            <div className="auth-user-pill">
              <span className="auth-user-avatar">
                {(user.username?.[0] || 'U').toUpperCase()}
              </span>
              <div>
                <strong>{user.username}</strong>
                <small>{isDisabled ? '当前状态：已禁用' : '当前状态：等待审核'}</small>
              </div>
            </div>

            <p className="auth-status-desc">
              {isDisabled
                ? '您的账号访问权限已被管理员停用。如有疑问请联系工作室管理员恢复权限。'
                : '您的账号已注册成功，待管理员在后台审核开通后即可进入 MINI FORM 设计工作台。'}
            </p>

            <div className="auth-status-actions">
              <button
                type="button"
                className="primary"
                onClick={handleRefresh}
                disabled={refreshing}
              >
                <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
                {refreshing ? '正在刷新...' : '刷新权限状态'}
              </button>
              <button type="button" className="secondary" onClick={onLogout}>
                <LogOut size={15} />
                退出登录
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
