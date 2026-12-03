import { Image, Trash2, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { DOLL_TYPES, OUTPUTS } from '../constants/design';

function formatProjectDate(value) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('zh-CN') : '未记录日期';
}

function formatProjectName(value) {
  return typeof value === 'string' && value.trim() ? value : '未命名设计';
}

function formatDollType(project) {
  const legacy = { '1/6': 'female', '1/12': 'female', BJD: 'bjd' };
  const type = legacy[project.doll] || project.doll;
  return type === 'other' && project.customSize?.dollTypeName?.trim()
    ? project.customSize.dollTypeName.trim()
    : DOLL_TYPES[type] || '未指定';
}

export function ProjectModal({
  projects,
  assets = [],
  loading = false,
  onClose,
  onOpen,
  onDelete,
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const assetMap = useMemo(() => {
    const map = new Map();
    for (const asset of assets) {
      if (asset?.id) map.set(asset.id, asset);
    }
    return map;
  }, [assets]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal-card project-modal-card" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>我的设计</strong>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </header>
        {loading ? (
          <div className="empty-modal">正在加载项目…</div>
        ) : (
          <div className="project-modal-list">
            {projects.length ? (
              projects.map((project) => {
                const name = formatProjectName(project.name);
                const coverAsset =
                  assetMap.get(project.fashionReferenceAssetId) ||
                  assetMap.get(project.dollwearReferenceAssetId);
                const outputSummary =
                  (Array.isArray(project.outputTypes) ? project.outputTypes : [])
                    .map((type) => OUTPUTS[type] || type)
                    .join(' + ') || '实穿图';
                const resolution = project.resolution || '1K';
                return (
                  <article
                    className="project-card"
                    key={project.id || `${project.name}-${project.updatedAt}`}
                  >
                    <button
                      type="button"
                      className="project-card-main"
                      onClick={() => onOpen(project)}
                    >
                      <div className={`project-thumb ${coverAsset ? '' : 'placeholder'}`}>
                        {coverAsset ? (
                          <img src={coverAsset.url} alt={`${name} 封面`} />
                        ) : (
                          <Image size={18} />
                        )}
                      </div>
                      <div className="project-card-info">
                        <b>{name}</b>
                        <small>
                          {formatDollType(project)} · {resolution} ·{' '}
                          {formatProjectDate(project.updatedAt)}
                        </small>
                        <span className="project-card-outputs">{outputSummary}</span>
                      </div>
                    </button>
                    {onDelete && project.id && (
                      <button
                        type="button"
                        className="project-delete-btn"
                        aria-label={`删除项目 ${name}`}
                        onClick={() => onDelete(project)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </article>
                );
              })
            ) : (
              <div className="empty-modal">还没有保存的设计</div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
