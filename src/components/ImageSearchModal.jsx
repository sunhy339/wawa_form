import { Loader2, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePreview, Modal } from './UI';

const HOT_KEYWORDS = [
  '学院风女生穿搭',
  '甜美洛丽塔裙',
  '复古粗花呢外套穿搭',
  '日系针织开衫穿搭',
  '棉花娃娃20cm',
  'BJD娃衣',
];

const IMAGE_SOURCES = [
  { id: 'huaban', label: '花瓣高清' },
  { id: 'bing', label: '必应实拍' },
  { id: 'xhs', label: '小红书索引' },
];

const PAGE_SIZE = 24;

export function ImageSearchModal({
  defaultRole = 'fashion-reference',
  onClose,
  onSelect,
}) {
  const [keyword, setKeyword] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [source, setSource] = useState('huaban');
  const [actualSource, setActualSource] = useState('huaban');
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [importingKey, setImportingKey] = useState(null);
  const [previewIndex, setPreviewIndex] = useState(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  async function runSearch(queryText, nextPage = 1, append = false, targetSource = source) {
    const trimmed = String(queryText || '').trim();
    if (!trimmed) {
      setError('请输入搜索关键词');
      return;
    }
    const reqId = ++requestIdRef.current;
    setError('');
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setActiveQuery(trimmed);
      setPreviewIndex(null);
    }
    try {
      const response = await fetch(
        `/api/image-search?q=${encodeURIComponent(trimmed)}&page=${nextPage}&count=${PAGE_SIZE}&source=${encodeURIComponent(targetSource)}`
      );
      const data = await response.json();
      if (reqId !== requestIdRef.current) return;
      if (!response.ok) {
        throw new Error(data?.error?.message || '网络图片搜索失败');
      }
      const incoming = Array.isArray(data?.items) ? data.items : [];
      if (data?.source) {
        setActualSource(data.source);
      } else {
        setActualSource(targetSource);
      }
      if (append) {
        setItems((prev) => {
          const seen = new Set(prev.map((entry) => entry.url));
          const merged = [...prev];
          for (const item of incoming) {
            if (item?.url && !seen.has(item.url)) {
              seen.add(item.url);
              merged.push(item);
            }
          }
          return merged;
        });
      } else {
        setItems(incoming);
      }
      setPage(nextPage);
      setHasMore(incoming.length > 0);
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      setError(err?.message || '网络图片搜索失败');
      if (!append) {
        setItems([]);
        setHasMore(false);
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    runSearch(keyword, 1, false, source);
  }

  function handlePresetClick(preset) {
    setKeyword(preset);
    runSearch(preset, 1, false, source);
  }

  function handleSourceChange(nextSource) {
    if (nextSource === source) return;
    setSource(nextSource);
    const queryToRun = (activeQuery || keyword).trim();
    if (queryToRun) {
      setKeyword(queryToRun);
      runSearch(queryToRun, 1, false, nextSource);
    }
  }

  function handleLoadMore() {
    if (!activeQuery || loading || loadingMore) return;
    runSearch(activeQuery, page + 1, true, actualSource || source);
  }

  async function handleSelectItem(item, role) {
    if (!onSelect || importingKey) return;
    const key = `${item.id || item.url}:${role}`;
    setImportingKey(key);
    try {
      await onSelect(item, role);
    } catch {
      // Error toast is handled by caller
    } finally {
      setImportingKey((current) => (current === key ? null : current));
    }
  }

  const previewResults = useMemo(
    () =>
      items.map((item) => ({
        ...item,
        url: item.url || item.thumbUrl,
        fallbackUrl: item.thumbUrl && item.thumbUrl !== item.url ? item.thumbUrl : undefined,
      })),
    [items]
  );

  const isFashionDefault = defaultRole === 'fashion-reference';
  const isExtraDefault = defaultRole === 'extra-reference';
  const roleHint = isFashionDefault
    ? '默认导入为现实穿搭参考图'
    : isExtraDefault
      ? '默认导入为扩展参考图（配饰 / 背景 / 细节）'
      : '默认导入为娃衣实物参考图';

  return (
    <>
      <Modal
        title="网络搜图"
        className="search-modal-card"
        onClose={previewIndex !== null ? () => setPreviewIndex(null) : onClose}
      >
        <div className="search-modal-toolbar">
          <form className="search-modal-form" onSubmit={handleSubmit}>
            <label className="search-modal-input-wrap">
              <Search size={15} />
              <input
                type="search"
                aria-label="搜索网络图片"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="输入服装款式、面料或娃衣关键词，例如：学院风女生穿搭…"
                autoFocus
              />
            </label>
            <button type="submit" className="primary search-submit-btn" disabled={loading}>
              {loading ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
              {loading ? '搜索中…' : '搜索'}
            </button>
            <div className="search-source-pills" role="group" aria-label="切换图源">
              {IMAGE_SOURCES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={`search-source-pill ${source === entry.id ? 'active' : ''}`}
                  aria-pressed={source === entry.id}
                  onClick={() => handleSourceChange(entry.id)}
                  disabled={loading}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </form>

          <div className="search-hot-row" role="group" aria-label="热门搜索关键词">
            <span className="search-hot-label">热门推荐</span>
            {HOT_KEYWORDS.map((term) => (
              <button
                key={term}
                type="button"
                className={`preset-pill ${activeQuery === term ? 'active' : ''}`}
                onClick={() => handlePresetClick(term)}
                disabled={loading}
              >
                {term}
              </button>
            ))}
            <span className="search-role-hint">{roleHint}</span>
          </div>
        </div>

        <div className="asset-modal-scroll">
          {loading ? (
            <div className="search-status-box" role="status">
              <Loader2 size={22} className="spin" />
              <span>正在搜索「{activeQuery}」相关图片…</span>
            </div>
          ) : error && !items.length ? (
            <div className="search-status-box is-error" role="alert">
              <span>{error}</span>
              {activeQuery && (
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => runSearch(activeQuery, 1, false, source)}
                >
                  重试
                </button>
              )}
            </div>
          ) : items.length ? (
            <>
              <div className="search-modal-list">
                {items.map((item, index) => {
                  const itemId = item.id || item.url;
                  const fashionKey = `${itemId}:fashion-reference`;
                  const dollwearKey = `${itemId}:dollwear-reference`;
                  const extraKey = `${itemId}:extra-reference`;
                  const isItemBusy =
                    importingKey === fashionKey ||
                    importingKey === dollwearKey ||
                    importingKey === extraKey;
                  const isAnyBusy = Boolean(importingKey);
                  const displayTitle = item.title || '网络搜索图片';

                  return (
                    <article
                      className={`search-result-card ${isItemBusy ? 'is-importing' : ''}`}
                      key={item.url}
                    >
                      <button
                        type="button"
                        className="search-thumb-btn"
                        onClick={() => setPreviewIndex(index)}
                        aria-label={`预览${displayTitle}`}
                      >
                        <img
                          src={item.thumbUrl || item.url}
                          alt={displayTitle}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={(event) => {
                            if (
                              item.url &&
                              event.currentTarget.src !== item.url &&
                              event.currentTarget.dataset.fallbackApplied !== '1'
                            ) {
                              event.currentTarget.dataset.fallbackApplied = '1';
                              event.currentTarget.src = item.url;
                            }
                          }}
                        />
                        {item.width && item.height ? (
                          <span className="search-res-badge">
                            {item.width}×{item.height}
                          </span>
                        ) : null}
                      </button>
                      <div className="search-card-body">
                        <b className="search-card-title" title={displayTitle}>
                          {displayTitle}
                        </b>
                        <div className="search-card-actions">
                          {isExtraDefault ? (
                            <>
                              <button
                                type="button"
                                className="compact-btn primary"
                                disabled={isAnyBusy}
                                onClick={() => handleSelectItem(item, 'extra-reference')}
                              >
                                {importingKey === extraKey ? (
                                  <>
                                    <Loader2 size={12} className="spin" />
                                    导入中…
                                  </>
                                ) : (
                                  '加为扩展参考'
                                )}
                              </button>
                              <button
                                type="button"
                                className="compact-btn secondary"
                                disabled={isAnyBusy}
                                onClick={() => handleSelectItem(item, 'fashion-reference')}
                              >
                                {importingKey === fashionKey ? (
                                  <>
                                    <Loader2 size={12} className="spin" />
                                    导入中…
                                  </>
                                ) : (
                                  '用作穿搭'
                                )}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className={`compact-btn ${isFashionDefault ? 'primary' : 'secondary'}`}
                                disabled={isAnyBusy}
                                onClick={() => handleSelectItem(item, 'fashion-reference')}
                              >
                                {importingKey === fashionKey ? (
                                  <>
                                    <Loader2 size={12} className="spin" />
                                    导入中…
                                  </>
                                ) : (
                                  '用作穿搭'
                                )}
                              </button>
                              <button
                                type="button"
                                className={`compact-btn ${!isFashionDefault ? 'primary' : 'secondary'}`}
                                disabled={isAnyBusy}
                                onClick={() => handleSelectItem(item, 'dollwear-reference')}
                              >
                                {importingKey === dollwearKey ? (
                                  <>
                                    <Loader2 size={12} className="spin" />
                                    导入中…
                                  </>
                                ) : (
                                  '用作娃衣'
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {error && (
                <div className="search-inline-error" role="alert">
                  {error}
                </div>
              )}

              {hasMore && (
                <div className="search-load-more">
                  <button
                    type="button"
                    className="secondary"
                    disabled={loadingMore}
                    onClick={handleLoadMore}
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 size={14} className="spin" />
                        加载中…
                      </>
                    ) : (
                      '加载更多'
                    )}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="empty-modal">
              {activeQuery
                ? `未找到与「${activeQuery}」相关的图片，换个关键词试试`
                : '输入关键词或点击上方推荐词开始搜图'}
            </div>
          )}
        </div>
      </Modal>

      {previewIndex !== null && items[previewIndex] && (
        <Modal
          title="图片预览"
          className="preview-modal"
          onClose={() => setPreviewIndex(null)}
        >
          <ImagePreview
            results={previewResults}
            index={previewIndex}
            onSelect={setPreviewIndex}
            actions={
              <>
                {isExtraDefault && (
                  <button
                    type="button"
                    className="compact-btn primary"
                    disabled={Boolean(importingKey)}
                    onClick={() => handleSelectItem(items[previewIndex], 'extra-reference')}
                  >
                    {importingKey ===
                    `${items[previewIndex].id || items[previewIndex].url}:extra-reference`
                      ? '导入中…'
                      : '加为扩展参考'}
                  </button>
                )}
                <button
                  type="button"
                  className={`compact-btn ${isFashionDefault ? 'primary' : 'secondary'}`}
                  disabled={Boolean(importingKey)}
                  onClick={() => handleSelectItem(items[previewIndex], 'fashion-reference')}
                >
                  {importingKey ===
                  `${items[previewIndex].id || items[previewIndex].url}:fashion-reference`
                    ? '导入中…'
                    : '用作穿搭'}
                </button>
                <button
                  type="button"
                  className={`compact-btn ${!isFashionDefault && !isExtraDefault ? 'primary' : 'secondary'}`}
                  disabled={Boolean(importingKey)}
                  onClick={() => handleSelectItem(items[previewIndex], 'dollwear-reference')}
                >
                  {importingKey ===
                  `${items[previewIndex].id || items[previewIndex].url}:dollwear-reference`
                    ? '导入中…'
                    : '用作娃衣'}
                </button>
              </>
            }
          />
        </Modal>
      )}
    </>
  );
}
