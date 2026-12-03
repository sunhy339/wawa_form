import { Check, CheckSquare, Download, Edit3, Search, Star, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ImagePreview, Modal } from './UI';

const ASSET_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'favorites', label: '已收藏' },
  { key: 'fashion-reference', label: '穿搭参考' },
  { key: 'dollwear-reference', label: '娃衣参考' },
  { key: 'extra-reference', label: '配饰/扩展' },
  { key: 'generated', label: '生成结果' },
];

export function AssetModal({
  assets,
  onClose,
  onUse,
  onDelete,
  onEdit,
  onDownload,
  onToggleFavorite,
  onBatchDelete,
}) {
  const [previewIndex, setPreviewIndex] = useState(null);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editTags, setEditTags] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);

  useEffect(() => {
    const validIds = new Set(assets.map((item) => item.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [assets]);

  useEffect(() => {
    if (previewIndex !== null) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (editingId) {
          setEditingId(null);
          return;
        }
        if (batchMode) {
          setBatchMode(false);
          setSelectedIds([]);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewIndex, editingId, batchMode, onClose]);

  const filteredAssets = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return assets
      .filter((asset) => {
        if (category === 'favorites') {
          if (!asset.favorite) return false;
        } else if (category !== 'all' && asset.category !== category && asset.type !== category) {
          return false;
        }
        if (!keyword) return true;
        const inName = String(asset.name || '').toLowerCase().includes(keyword);
        const inTags = (asset.tags || []).some((tag) => String(tag).toLowerCase().includes(keyword));
        return inName || inTags;
      })
      .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));
  }, [assets, category, query]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    filteredAssets.length > 0 && filteredAssets.every((asset) => selectedSet.has(asset.id));

  function toggleSelect(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredAssets.map((item) => item.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredAssets.forEach((item) => next.add(item.id));
        return [...next];
      });
    }
  }

  function exitBatchMode() {
    setBatchMode(false);
    setSelectedIds([]);
  }

  async function handleBatchDelete() {
    if (!selectedIds.length || !onBatchDelete) return;
    const deleted = await onBatchDelete(selectedIds);
    if (deleted) {
      setSelectedIds([]);
    }
  }

  function startEdit(asset) {
    setEditingId(asset.id);
    setEditName(asset.name || '');
    setEditTags((asset.tags || []).join(', '));
  }

  function cancelEdit() {
    setEditingId(null);
    setEditName('');
    setEditTags('');
  }

  async function submitEdit(asset) {
    const name = editName.trim();
    if (!name) return;
    const tags = editTags
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean);
    setSavingEdit(true);
    try {
      await onEdit(asset, { name, tags });
      cancelEdit();
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <>
      <div className="modal-backdrop" onClick={onClose}>
        <section className="modal-card asset-modal-card" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>资产库</strong>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>

        <div className="asset-filter-row">
          <div className="asset-filter-tabs" role="tablist" aria-label="资产分类筛选">
            {ASSET_FILTERS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={category === item.key}
                className={`filter-chip ${category === item.key ? 'active' : ''}`}
                onClick={() => {
                  setCategory(item.key);
                  setPreviewIndex(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="asset-filter-right">
            <label className="asset-search">
              <Search size={13} />
              <input
                type="search"
                aria-label="搜索资产"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPreviewIndex(null);
                }}
                placeholder="搜索名称或标签…"
              />
            </label>
            <button
              type="button"
              className={`secondary compact-btn ${batchMode ? 'active-toggle' : ''}`}
              onClick={() => (batchMode ? exitBatchMode() : setBatchMode(true))}
            >
              <CheckSquare size={13} />
              批量管理
            </button>
            <span className="asset-count">{filteredAssets.length} 个资产</span>
          </div>
        </div>

        {batchMode && (
          <div className="asset-batch-bar" role="region" aria-label="批量管理操作栏">
            <div className="asset-batch-info">
              <span>已选 {selectedIds.length} 项</span>
              <button
                type="button"
                className="secondary compact-btn"
                disabled={!filteredAssets.length}
                onClick={toggleSelectAllVisible}
              >
                {allVisibleSelected ? '取消全选' : '全选'}
              </button>
            </div>
            <div className="asset-batch-actions">
              <button
                type="button"
                className="danger-btn compact-btn"
                disabled={!selectedIds.length}
                onClick={handleBatchDelete}
              >
                <Trash2 size={13} />
                批量删除 ({selectedIds.length})
              </button>
              <button type="button" className="secondary compact-btn" onClick={exitBatchMode}>
                退出
              </button>
            </div>
          </div>
        )}

        <div className="asset-modal-scroll">
          <div className="asset-modal-list">
            {filteredAssets.length ? (
              filteredAssets.map((asset, index) => {
                const isEditing = editingId === asset.id;
                const isSelected = selectedSet.has(asset.id);
                return (
                  <article
                    className={`asset-card ${isSelected ? 'selected' : ''}`}
                    key={asset.id}
                  >
                    {batchMode && (
                      <label
                        className="asset-select-check"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          aria-label={`选择${asset.name}`}
                          onChange={() => toggleSelect(asset.id)}
                        />
                      </label>
                    )}
                    {onToggleFavorite && (
                      <button
                        type="button"
                        className={`favorite-btn ${asset.favorite ? 'active' : ''}`}
                        aria-label={asset.favorite ? '取消收藏' : '收藏'}
                        aria-pressed={Boolean(asset.favorite)}
                        title={asset.favorite ? '取消收藏' : '收藏'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(asset);
                        }}
                      >
                        <Star size={14} fill={asset.favorite ? 'currentColor' : 'none'} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="asset-image-button"
                      onClick={() => (batchMode ? toggleSelect(asset.id) : setPreviewIndex(index))}
                      aria-label={batchMode ? `切换选择${asset.name}` : `查看${asset.name}`}
                    >
                      <img src={asset.url} alt={asset.name} />
                    </button>
                    <div className="asset-card-body">
                      {isEditing ? (
                        <div className="asset-edit-form">
                          <input
                            aria-label="编辑资产名称"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="资产名称"
                          />
                          <input
                            aria-label="编辑资产标签"
                            value={editTags}
                            onChange={(e) => setEditTags(e.target.value)}
                            placeholder="标签（逗号分隔）"
                          />
                          <div className="asset-edit-actions">
                            <button
                              type="button"
                              className="primary compact-btn"
                              disabled={savingEdit || !editName.trim()}
                              onClick={() => submitEdit(asset)}
                            >
                              <Check size={13} />
                              保存
                            </button>
                            <button type="button" className="secondary compact-btn" onClick={cancelEdit}>
                              取消
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <b>{asset.name}</b>
                          <small>
                            {asset.category || asset.type} ·{' '}
                            {new Date(asset.createdAt).toLocaleDateString('zh-CN')}
                          </small>
                          <div className="asset-tags">
                            {(asset.tags || []).map((tag) => (
                              <span key={tag}>{tag}</span>
                            ))}
                          </div>
                          <div className="asset-actions">
                            <button onClick={() => onUse(asset, 'fashion-reference')}>用作穿搭</button>
                            <button onClick={() => onUse(asset, 'dollwear-reference')}>用作娃衣</button>
                            <button onClick={() => onUse(asset, 'extra-reference')}>用作配饰</button>
                            <button onClick={() => onDownload(asset)} aria-label="下载">
                              <Download size={14} />
                            </button>
                            <button onClick={() => startEdit(asset)} aria-label="编辑">
                              <Edit3 size={14} />
                            </button>
                            <button onClick={() => onDelete(asset)} aria-label="删除">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="empty-modal">
                {assets.length ? '没有匹配的资产' : '还没有保存的资产'}
              </div>
            )}
          </div>
        </div>

        </section>
      </div>

      {previewIndex !== null && filteredAssets[previewIndex] && (
        <Modal title="资产预览" className="preview-modal" onClose={() => setPreviewIndex(null)}>
          <ImagePreview
            results={filteredAssets}
            index={previewIndex}
            onSelect={setPreviewIndex}
            actions={
              <>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => onUse(filteredAssets[previewIndex], 'fashion-reference')}
                >
                  用作穿搭
                </button>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => onUse(filteredAssets[previewIndex], 'dollwear-reference')}
                >
                  用作娃衣
                </button>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => onUse(filteredAssets[previewIndex], 'extra-reference')}
                >
                  用作配饰
                </button>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => onDownload(filteredAssets[previewIndex])}
                >
                  <Download size={14} />
                  下载
                </button>
              </>
            }
          />
        </Modal>
      )}
    </>
  );
}
