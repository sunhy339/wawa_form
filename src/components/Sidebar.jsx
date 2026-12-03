import { Archive, Library, LogOut, Ruler, Search, Shield, Sparkles } from 'lucide-react';

export function Sidebar({
  active,
  assetCount,
  user = null,
  onNewProject,
  onProjects,
  onAssets,
  onSearch,
  onTemplates,
  onAdmin,
  onLogout,
}) {
  const isAdmin = user?.role === 'admin';
  const displayName = user?.username || 'Lin Studio';
  const displayRole = user ? (isAdmin ? '系统管理员' : '已认证成员') : '个人工作室';
  const avatarChar = (displayName[0] || 'L').toUpperCase();

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">m</span>
        <div>
          <b>MINI FORM</b>
          <small>AI DOLLWEAR LAB</small>
        </div>
      </div>
      <span className="nav-label">WORKSPACE</span>
      <nav>
        <button className={`nav-item ${active === 'new' ? 'active' : ''}`} onClick={onNewProject}>
          <Sparkles size={16} />
          新建设计
        </button>
        <button
          className={`nav-item ${active === 'projects' ? 'active' : ''}`}
          onClick={onProjects}
        >
          <Library size={16} />
          我的设计
        </button>
        <button className={`nav-item ${active === 'assets' ? 'active' : ''}`} onClick={onAssets}>
          <Archive size={16} />
          资产库 <em>{assetCount}</em>
        </button>
        <button className={`nav-item ${active === 'search' ? 'active' : ''}`} onClick={onSearch}>
          <Search size={16} />
          搜网图
        </button>
        <button
          className={`nav-item ${active === 'templates' ? 'active' : ''}`}
          onClick={onTemplates}
        >
          <Ruler size={16} />
          尺寸模板
        </button>
        {isAdmin && (
          <button
            className={`nav-item ${active === 'admin' ? 'active' : ''}`}
            onClick={onAdmin}
          >
            <Shield size={16} />
            管理后台
          </button>
        )}
      </nav>
      <div className="sidebar-bottom">
        <div className="upgrade">
          <Sparkles size={17} />
          <b>本地工作台</b>
          <p>生成、保存和管理娃衣设计。</p>
        </div>
        <div className="profile">
          <span className="profile-avatar">{avatarChar}</span>
          <div className="profile-info">
            <b>{displayName}</b>
            <small>{displayRole}</small>
          </div>
          {user && onLogout && (
            <button
              type="button"
              className="profile-logout-btn"
              onClick={onLogout}
              aria-label="退出登录"
              title="退出登录"
            >
              <LogOut size={14} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
