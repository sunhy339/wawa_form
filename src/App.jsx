import { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Trash2 } from 'lucide-react';
import JSZip from 'jszip';
import { Toaster, toast } from 'sonner';
import {
  ASPECT_RATIOS,
  COTTON_DOLL_SIZE_TEMPLATES,
  DESIGN_MODES,
  DOLL_TYPES,
  DOLLWEAR_MODES,
  EXTRA_REF_ROLES,
  MAX_DOLLWEAR_REFS,
  MAX_EXTRA_REFS,
  MODELS,
  OUTPUTS,
  RESOLUTIONS,
  generateRandomDollwearConcept,
} from './constants/design';
import './app.css';

import { ConfirmDialog, ImagePreview, Modal, Range } from './components/UI';
import { ImageCropModal } from './components/ImageCropModal';
import { ImageSearchModal } from './components/ImageSearchModal';
import { Sidebar } from './components/Sidebar';
import { ProjectHeader } from './components/ProjectHeader';
import { PreviewPanel } from './components/PreviewPanel';
import { AssetModal } from './components/AssetModal';
import { ProjectModal } from './components/ProjectModal';
import { ReferencePanel } from './components/ReferencePanel';
import { AuthGate } from './components/AuthGate';
import { AdminModal } from './components/AdminModal';
import { useGeneration } from './hooks/useGeneration';

const DEFAULT_SIZE = {
  template: '标准女体模板',
  group: '通用素体',
  dollType: 'female',
  dollTypeName: '',
  height: 15,
  head: 5.8,
  neck: 2.4,
  chest: 14.2,
  waist: 12.5,
  hip: 15.1,
  arm: '',
  hand: 4.2,
  handLength: 5.5,
  bodyLength: 15,
  legLength: 8.5,
  thigh: '',
  leg: 7.2,
  shoulder: 4.8,
  foot: '',
};

const SMALL_FEMALE_SIZE = {
  ...DEFAULT_SIZE,
  template: '小体型女体模板',
  group: '通用素体',
  height: 7.5,
  head: 3.2,
  neck: 1.4,
  chest: 7.1,
  waist: 6.2,
  hip: 7.6,
  hand: 2.1,
  handLength: 2.8,
  bodyLength: 7.5,
  legLength: 4.2,
  leg: 3.6,
  shoulder: 2.4,
  foot: '',
};

const BJD_SIZE = {
  ...DEFAULT_SIZE,
  template: 'BJD 基础模板',
  group: '通用素体',
  dollType: 'bjd',
};

const ALL_BUILTIN_SIZES = [
  DEFAULT_SIZE,
  SMALL_FEMALE_SIZE,
  BJD_SIZE,
  ...COTTON_DOLL_SIZE_TEMPLATES,
];

const BUILTIN_TEMPLATES = new Set(ALL_BUILTIN_SIZES.map((item) => item.template));

const SIZE_DRAFT_KEY = 'mini-form-size-templates';
const MAX_HISTORY_BATCHES = 8;

function inferDollTypeFromTemplate(template) {
  if (template?.includes('男体')) return 'male';
  if (template?.includes('BJD')) return 'bjd';
  if (template?.includes('儿童')) return 'child';
  if (template?.includes('未指定')) return 'unspecified';
  if (template?.includes('其他')) return 'other';
  return 'female';
}

function normalizeSize(size, fallbackTemplate = DEFAULT_SIZE.template) {
  const template =
    typeof size?.template === 'string' && size.template ? size.template : fallbackTemplate;
  const builtinMatch = ALL_BUILTIN_SIZES.find((item) => item.template === template);
  const base = builtinMatch || DEFAULT_SIZE;
  const isBuiltinCotton = builtinMatch?.dollType === 'cotton';
  const dollType = isBuiltinCotton
    ? 'cotton'
    : Object.prototype.hasOwnProperty.call(DOLL_TYPES, size?.dollType)
      ? size.dollType
      : builtinMatch?.dollType || inferDollTypeFromTemplate(template);
  return {
    ...base,
    ...(size || {}),
    template,
    group: size?.group || builtinMatch?.group || '自定义模板',
    dollType,
    dollTypeName:
      typeof size?.dollTypeName === 'string'
        ? size.dollTypeName
        : builtinMatch?.dollTypeName || '',
    height: Number(size?.height) || base.height,
    arm: size?.arm !== undefined ? size.arm : base.arm ?? '',
    thigh: size?.thigh !== undefined ? size.thigh : base.thigh ?? '',
    foot: size?.foot !== undefined ? size.foot : base.foot ?? '',
  };
}

function mergeTemplates(templates, fallbackTemplate = DEFAULT_SIZE.template) {
  const merged = new Map(ALL_BUILTIN_SIZES.map((item) => [item.template, item]));
  (Array.isArray(templates) ? templates : [])
    .map((item) => normalizeSize(item, fallbackTemplate))
    .forEach((item) => merged.set(item.template, item));
  return [...merged.values()];
}

function normalizeDoll(value, fallback = 'female') {
  const legacy = { '1/6': 'female', '1/12': 'female', BJD: 'bjd' };
  const normalized = legacy[value] || value;
  return Object.prototype.hasOwnProperty.call(DOLL_TYPES, normalized) ? normalized : fallback;
}

function normalizeOutputs(value) {
  const list = Array.isArray(value)
    ? value.filter((item) => Object.prototype.hasOwnProperty.call(OUTPUTS, item))
    : [];
  return list.length ? list : ['wear'];
}

function templateToDoll(template) {
  if (template?.startsWith('BJD')) return 'bjd';
  if (template?.includes('男体')) return 'male';
  if (template?.includes('儿童')) return 'child';
  if (template?.includes('未指定')) return 'unspecified';
  if (template?.includes('其他')) return 'other';
  return 'female';
}

function compressImageForAnalysis(dataUrl, maxEdge = 768) {
  if (
    !dataUrl ||
    typeof dataUrl !== 'string' ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return Promise.resolve(dataUrl);
  }
  const canvas = document.createElement('canvas');
  if (typeof canvas?.getContext !== 'function') {
    return Promise.resolve(dataUrl);
  }
  let ctx = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) return Promise.resolve(dataUrl);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(dataUrl), 1500);
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const width = img.naturalWidth || img.width || 0;
          const height = img.naturalHeight || img.height || 0;
          if (!width || !height) return finish(dataUrl);
          const longest = Math.max(width, height);
          const scale = longest > maxEdge ? maxEdge / longest : 1;
          const targetWidth = Math.max(1, Math.round(width * scale));
          const targetHeight = Math.max(1, Math.round(height * scale));
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          const compressed = canvas.toDataURL('image/jpeg', 0.82);
          finish(compressed && compressed.startsWith('data:image/') ? compressed : dataUrl);
        } catch {
          finish(dataUrl);
        }
      };
      img.onerror = () => finish(dataUrl);
      img.src = dataUrl;
    } catch {
      finish(dataUrl);
    }
  });
}

export default function App() {
  const [projectName, setProjectName] = useState('冬日学院娃衣设计');
  const [description, setDescription] = useState('');
  const [fashion, setFashion] = useState(null);
  const fashionRef = useRef(null);
  fashionRef.current = fashion;
  const [dollwears, setDollwears] = useState([]);
  const [dollwearMode, setDollwearMode] = useState('multi-angle');
  const [useMeasurementsWithDollwear, setUseMeasurementsWithDollwear] = useState(false);
  const dollwearsRef = useRef([]);
  dollwearsRef.current = dollwears;
  const [extraRefs, setExtraRefs] = useState([]);
  const extraRefsRef = useRef([]);
  extraRefsRef.current = extraRefs;
  const [doll, setDoll] = useState('female');
  const [availableModels, setAvailableModels] = useState(MODELS);
  const [model, setModel] = useState(MODELS[0]);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [resolution, setResolution] = useState('1K');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [autoOptimize, setAutoOptimize] = useState(false);
  const [redesignFromScratch, setRedesignFromScratch] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [posterPrompt, setPosterPrompt] = useState('');
  const [designMode, setDesignMode] = useState('faithful');
  const [dirty, setDirty] = useState(false);

  const [customSize, setCustomSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIZE_DRAFT_KEY) || 'null');
      return saved?.customSize ? normalizeSize(saved.customSize) : DEFAULT_SIZE;
    } catch {
      return DEFAULT_SIZE;
    }
  });
  const [sizeTemplates, setSizeTemplates] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SIZE_DRAFT_KEY) || 'null');
      return saved?.sizeTemplates?.length ? mergeTemplates(saved.sizeTemplates) : mergeTemplates();
    } catch {
      return mergeTemplates();
    }
  });

  const [outputs, setOutputs] = useState(['wear']);
  const [count, setCount] = useState(1);
  const [fidelity, setFidelity] = useState(80);
  const [structure, setStructure] = useState(80);
  const [realism, setRealism] = useState(90);
  const [confirmState, setConfirmState] = useState(null);
  const confirmResolverRef = useRef(null);
  const [projectId, setProjectId] = useState(null);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [templateDraft, setTemplateDraft] = useState(DEFAULT_SIZE.template);
  const [activeNav, setActiveNav] = useState('new');
  const [modal, setModal] = useState(null);
  const [searchRole, setSearchRole] = useState(null);
  const [cropTarget, setCropTarget] = useState(null);
  const [historyBatches, setHistoryBatches] = useState([]);
  const [activeBatchId, setActiveBatchId] = useState(null);
  const batchCounterRef = useRef(0);
  const prevPhaseRef = useRef('idle');
  const runBaselineResultsRef = useRef(null);
  const switchingBatchRef = useRef(false);
  const [assets, setAssets] = useState([]);
  const [projects, setProjects] = useState([]);
  const [projectLoading, setProjectLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisText, setAnalysisText] = useState('');
  const analysisRequest = useRef(null);
  const analysisVersion = useRef(0);

  useEffect(() => {
    return () => {
      analysisVersion.current += 1;
      analysisRequest.current?.abort();
      analysisRequest.current = null;
      if (confirmResolverRef.current) {
        confirmResolverRef.current(false);
        confirmResolverRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setTemplateDraft(customSize.template);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIZE_DRAFT_KEY, JSON.stringify({ customSize, sizeTemplates }));
    } catch {}
  }, [customSize, sizeTemplates]);

  function applyPublicConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    const nextModels =
      Array.isArray(cfg.imageModels) && cfg.imageModels.length
        ? cfg.imageModels.filter((item) => typeof item === 'string' && item.trim())
        : null;
    if (nextModels && nextModels.length) {
      setAvailableModels(nextModels);
      const fallbackModel =
        cfg.defaultImageModel && nextModels.includes(cfg.defaultImageModel)
          ? cfg.defaultImageModel
          : nextModels[0];
      setModel((current) => (nextModels.includes(current) ? current : fallbackModel));
    }
  }

  async function loadAssets() {
    try {
      const response = await fetch('/api/assets?type=all');
      const data = await response.json();
      if (response.ok && Array.isArray(data)) setAssets(data);
    } catch {}
  }

  async function checkAuth() {
    try {
      const response = await fetch('/api/auth/me');
      const data = await response.json();
      if (response.ok && data && !Array.isArray(data) && data.authEnabled === true) {
        setAuthEnabled(true);
        applyPublicConfig(data.config);
        const nextUser = data.authenticated ? data.user || null : null;
        setCurrentUser(nextUser);
        if (nextUser?.status === 'approved') {
          await loadAssets();
        }
        return nextUser;
      }
    } catch {}
    setAuthEnabled(false);
    setCurrentUser(null);
    await loadAssets();
    return null;
  }

  async function handleAuthSuccess(nextUser) {
    setCurrentUser(nextUser || null);
    if (nextUser?.status === 'approved') {
      await loadAssets();
      try {
        const res = await fetch('/api/config/public');
        const cfg = await res.json();
        if (res.ok && cfg && !Array.isArray(cfg)) {
          applyPublicConfig(cfg);
        }
      } catch {}
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {}
    setCurrentUser(null);
    setAssets([]);
    setProjects([]);
    setModal(null);
    setActiveNav('new');
    notify('已退出登录', 'info');
  }

  useEffect(() => {
    checkAuth();
  }, []);

  const notify = (message, tone) => {
    if (!message) return;
    const text = String(message);
    if (tone === 'error') {
      toast.error(text);
      return;
    }
    if (tone === 'success') {
      toast.success(text);
      return;
    }
    if (tone === 'info') {
      toast(text);
      return;
    }
    if (/失败|错误|无法|不能|已存在/.test(text)) {
      toast.error(text);
    } else if (/已完成|完成|已保存|已创建|已删除|已设为|已打包|已收藏|已更新|已从链接导入|已粘贴|已添加|已将生成图/.test(text)) {
      toast.success(text);
    } else {
      toast(text);
    }
  };

  function requestConfirm({
    title = '请确认',
    message,
    confirmLabel = '确认',
    cancelLabel = '取消',
    danger = false,
  }) {
    return new Promise((resolve) => {
      if (confirmResolverRef.current) {
        confirmResolverRef.current(false);
      }
      confirmResolverRef.current = resolve;
      setConfirmState({ title, message, confirmLabel, cancelLabel, danger });
    });
  }

  function resolveConfirm(accepted) {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmState(null);
    resolver?.(accepted);
  }
  const dollTypeLabel = DOLL_TYPES[doll] === '其他' ? customSize.dollTypeName || '其他' : DOLL_TYPES[doll];
  const hasDollwear = dollwears.length > 0;
  const suppressMeasurements = hasDollwear && !useMeasurementsWithDollwear;
  const isPerDollMode = dollwearMode === 'per-doll' && dollwears.length > 1;
  const totalOutputCount = (isPerDollMode ? dollwears.length : 1) * count * Math.max(1, outputs.length);
  const dollSummaryLabel = suppressMeasurements
    ? `参考图定比例（${dollwears.length} 张）`
    : `${dollTypeLabel} · ${customSize.height} cm`;

  function renameSizeTemplate(name) {
    const template = name.trim();
    if (!template) {
      setTemplateDraft(customSize.template);
      notify('模板名称不能为空');
      return;
    }
    if (template === customSize.template) {
      setTemplateDraft(template);
      return;
    }
    if (
      template !== customSize.template &&
      sizeTemplates.some((item) => item.template === template)
    ) {
      setTemplateDraft(customSize.template);
      notify('模板名称已存在');
      return;
    }
    const oldName = customSize.template;
    const next = { ...customSize, template };
    setCustomSize(next);
    setTemplateDraft(template);
    setSizeTemplates((list) => list.map((item) => (item.template === oldName ? next : item)));
    setDirty(true);
  }

  function updateSize(patch) {
    const next = normalizeSize({ ...customSize, ...patch }, customSize.template);
    setCustomSize(next);
    setSizeTemplates((list) =>
      list.map((item) => (item.template === customSize.template ? next : item))
    );
    setDirty(true);
  }

  function selectSizeTemplate(template) {
    const selected =
      sizeTemplates.find((item) => item.template === template) ||
      ALL_BUILTIN_SIZES.find((item) => item.template === template);
    if (selected) {
      const normalized = normalizeSize(selected, selected.template);
      setCustomSize(normalized);
      setTemplateDraft(normalized.template);
      setDoll(normalizeDoll(normalized.dollType));
      setSizeTemplates((list) =>
        list.some((item) => item.template === normalized.template) ? list : [...list, normalized]
      );
      setDirty(true);
    }
  }

  function selectDoll(key) {
    setDoll(key);
    setDirty(true);
    const selected = sizeTemplates.find((item) => item.dollType === key);
    if (selected) {
      setCustomSize({ ...selected });
      setTemplateDraft(selected.template);
      return;
    }
    const base = normalizeSize({
      ...customSize,
      template: `${DOLL_TYPES[key]}模板 1`,
      dollType: key,
    });
    setCustomSize(base);
    setTemplateDraft(base.template);
    setSizeTemplates((list) => [...list, base]);
  }

  function createSizeTemplate() {
    const base = {
      ...customSize,
      template: `${DOLL_TYPES[doll]}模板 ${sizeTemplates.filter((item) => item.dollType === doll).length + 1}`,
      dollType: doll,
    };
    setSizeTemplates((list) => [...list, base]);
    setCustomSize(base);
    setTemplateDraft(base.template);
    setDirty(true);
    notify(`已创建${base.template}`);
  }

  const canDeleteTemplate =
    sizeTemplates.length > 1 && !BUILTIN_TEMPLATES.has(customSize.template);

  function deleteSizeTemplate() {
    if (!canDeleteTemplate) {
      notify('内置模板或最后一个模板不能删除');
      return;
    }
    const targetName = customSize.template;
    const remaining = sizeTemplates.filter((item) => item.template !== targetName);
    const fallback = remaining[0] || DEFAULT_SIZE;
    setSizeTemplates(remaining);
    setCustomSize({ ...fallback });
    setTemplateDraft(fallback.template);
    setDoll(normalizeDoll(fallback.dollType));
    setDirty(true);
    notify(`已删除模板：${targetName}`);
  }

  function updateGarment(index, patch) {
    setAnalysis((current) => {
      if (!current || !Array.isArray(current.garments)) return current;
      const nextGarments = current.garments.map((item, idx) =>
        idx === index ? { ...item, ...patch } : item
      );
      return { ...current, garments: nextGarments };
    });
    setDirty(true);
  }

  function removeGarment(index) {
    setAnalysis((current) => {
      if (!current || !Array.isArray(current.garments)) return current;
      const nextGarments = current.garments.filter((_, idx) => idx !== index);
      return { ...current, garments: nextGarments };
    });
    setDirty(true);
  }

  function addGarment() {
    setAnalysis((current) => {
      const base =
        current && typeof current === 'object' ? current : { garments: [], overall_style: '' };
      const list = Array.isArray(base.garments) ? base.garments : [];
      return {
        ...base,
        garments: [...list, { name: '', summary: '' }],
      };
    });
    setDirty(true);
  }

  const prompt = useMemo(() => {
    const isMultiAngle = dollwears.length > 1 && dollwearMode === 'multi-angle';
    const hasSingleDollwearPrompt =
      dollwears.length === 1 || (dollwears.length > 1 && dollwearMode === 'per-doll');
    const secondaryMeasurementNote = useMeasurementsWithDollwear
      ? ' Measurements are secondary scale guidance only and must not lengthen or reshape the doll.'
      : '';
    const fashionScopeNote =
      'The fashion reference may be a human outfit photo, a dollwear style photo, or a flat-lay garment image: extract only the garment design and ignore the original model or subject.';
    const referenceGuidance =
      fashion && isMultiAngle
        ? `The first reference image is the human fashion reference and is clothing-only: extract its garments, colors, materials, silhouette and styling, while ignoring the person. ${fashionScopeNote} ${
            extraRefs.length
              ? `Reference images 2 to ${1 + dollwears.length}`
              : `The remaining ${dollwears.length} reference images`
          } are multi-angle dollwear references of the same single doll: combine all angles together as the sole authoritative reference for this doll’s visible identity, head-to-body and limb proportions, torso length, miniature construction and scale. Preserve those visible proportions exactly; never lengthen the torso or limbs.${secondaryMeasurementNote} For cropped or unseen areas, infer cropped areas conservatively from the dollwear references, never from human anatomy or fashion proportions.`
        : !fashion && isMultiAngle
          ? `${
              extraRefs.length
                ? `Reference images 1 to ${dollwears.length}`
                : `All ${dollwears.length} reference images`
            } are multi-angle dollwear references of the same single doll: combine all angles together as the sole authoritative reference for this doll’s visible identity, pose, head-to-body and limb proportions, torso length, miniature construction and scale. Preserve those visible proportions exactly; never lengthen the torso or limbs.${secondaryMeasurementNote} For cropped or unseen areas, infer cropped areas conservatively from the dollwear references.`
          : fashion && hasSingleDollwearPrompt
            ? `The first reference image is the human fashion reference and is clothing-only: extract its garments, colors, materials, silhouette and styling, while ignoring the person. ${fashionScopeNote} The second reference image is the dollwear reference and is the sole authoritative reference for the doll’s visible identity, pose, framing, camera angle, head-to-body and limb proportions, torso length, miniature construction and scale. Preserve those visible proportions exactly; never lengthen the torso or limbs.${secondaryMeasurementNote} For cropped or unseen areas, infer cropped areas conservatively from the dollwear reference, never from human anatomy or fashion proportions.`
            : !fashion && hasSingleDollwearPrompt
              ? `The dollwear reference image is the sole authoritative reference for visible head-to-body and limb proportions, torso length, miniature construction and scale. Preserve those visible proportions exactly; never lengthen the torso or limbs.${
                  designMode === 'creative' ||
                  /类似|仿照|不能完全一样|不要一样|改款|新一套|换一套|衍生|重新设计/.test(description || '')
                    ? ' Redesign a visibly distinct new dollwear outfit (different garment silhouettes, new motifs, different hat/accessories and updated colorway) and a fresh background scene rather than copying the reference photo verbatim; do NOT duplicate the original outfit pattern or background props.'
                    : ` Keep doll appearance, pose, framing and camera angle consistent.${secondaryMeasurementNote} For cropped or unseen areas, infer cropped areas conservatively from the dollwear reference.`
                }`
              : fashion
                ? `The fashion reference image is clothing-only: extract its garments, colors, materials, silhouette and styling, while ignoring the person. ${fashionScopeNote} Use the selected doll type and measurements to create the doll subject and its proportions.`
                : extraRefs.length
                  ? 'Use the selected doll type, measurements and design description to create the doll subject and outfit, incorporating the additional reference images described below.'
                  : 'There are no reference images. Create the doll subject and outfit from the selected doll type, measurements and design description.';
    const extraRoleInstructions = {
      accessory: 'incorporate the referenced accessory or prop design scaled realistically to doll size',
      background: 'use this scene, background atmosphere and lighting as the photography setting',
      detail: 'apply this fabric texture, pattern, trim or craftsmanship detail',
      edit: 'apply the requested local modification or adjustment based on this reference',
    };
    const baseRefCount =
      (fashion ? 1 : 0) + (isPerDollMode ? 1 : dollwears.length);
    const extraGuidance = extraRefs.length
      ? ` Additional references: ${extraRefs
          .map((item, idx) => {
            const refNum = baseRefCount + idx + 1;
            const roleKey = EXTRA_REF_ROLES[item.role] ? item.role : 'accessory';
            const roleLabel = EXTRA_REF_ROLES[roleKey];
            const instruction = extraRoleInstructions[roleKey] || extraRoleInstructions.accessory;
            const noteText = item.note?.trim() ? ` (User note: ${item.note.trim()})` : '';
            return `Reference image ${refNum} [${roleLabel}]: ${instruction}${noteText}.`;
          })
          .join(' ')}`
      : '';
    const garmentBreakdown = analysis?.garments?.length
      ? `Garment breakdown: ${analysis.garments
          .map((g) => {
            const detail =
              g.summary !== undefined
                ? g.summary
                : [g.color, g.material, g.silhouette].filter(Boolean).join(' ');
            const prefix = g.category ? `[${g.category}] ` : '';
            return `${prefix}${g.name}: ${detail}`;
          })
          .join('; ')}. Style context: ${analysis.overall_style || ''}.`
      : '';
    const isCottonDoll =
      doll === 'cotton' ||
      customSize.dollType === 'cotton' ||
      COTTON_DOLL_SIZE_TEMPLATES.some((item) => item.template === customSize.template);
    const isChibiStarfish = /努努|海星体/.test(customSize.template || '');
    const subjectNoun = isCottonDoll
      ? `adorable Chinese cotton plush doll (棉花娃娃, ${customSize.template}, soft minky plush fabric skin, oversized round plush head with embroidered anime eyes and soft plush hair, ${isChibiStarfish ? 'ultra-chibi stubby starfish/nunu plush body with tiny short limbs' : 'chubby stubby plush body and short plush limbs'}, NEVER a BJD, ball-jointed resin doll, Barbie, or slender human-proportioned doll)`
      : `${dollTypeLabel} fashion doll`;
    const subjectIntro = suppressMeasurements
      ? 'Create a highly realistic photograph of exactly one fashion doll wearing a miniature dollwear outfit.'
      : `Create a highly realistic photograph of exactly one ${customSize.height}cm ${subjectNoun} wearing a miniature dollwear outfit.`;
    const measurementPairs = [
      ['head circumference', customSize.head],
      ['neck circumference', customSize.neck],
      ['chest', customSize.chest],
      ['waist', customSize.waist],
      ['hip', customSize.hip],
      ['upper arm circumference', customSize.arm],
      ['hand circumference', customSize.hand],
      ['hand length', customSize.handLength],
      ['body length', customSize.bodyLength],
      ['leg length', customSize.legLength],
      ['thigh circumference', customSize.thigh],
      ['leg circumference', customSize.leg],
      ['shoulder width', customSize.shoulder],
      ['foot circumference', customSize.foot],
    ]
      .filter(([, val]) => val !== '' && val !== null && val !== undefined && Number(val) > 0)
      .map(([label, val]) => `${label} ${val}`);
    const measurementDetails = suppressMeasurements
      ? ''
      : ` Doll measurements template ${customSize.template}, doll type ${dollTypeLabel}, height ${customSize.height}cm.${measurementPairs.length ? ` Measurements in cm: ${measurementPairs.join(', ')}.` : ''}`;
    return `${subjectIntro} ${referenceGuidance}${extraGuidance} ${fashion ? 'Never turn the human into the subject. Never use adult human proportions, a human body, a human face or human-length limbs.' : ''} ${description || 'Create a refined winter dollwear outfit'}. Design mode: ${designMode}. Target aspect ratio: ${aspectRatio}. ${garmentBreakdown} ${posterPrompt ? `Poster direction: ${posterPrompt}.` : ''} Show clear miniature scale, doll-sized seams, closures and fabric construction. Never show reference images, collage, split screen or duplicate subjects. Exactly one coherent final photograph. Outfit fidelity ${fidelity}%. Doll reference proportion fidelity 100%. Dollwear structure reference ${structure}%. Photographic realism ${realism}%.${measurementDetails}`;
  }, [
    description,
    doll,
    dollTypeLabel,
    fidelity,
    structure,
    realism,
    analysis,
    posterPrompt,
    designMode,
    aspectRatio,
    customSize,
    fashion,
    dollwears,
    dollwearMode,
    isPerDollMode,
    extraRefs,
    useMeasurementsWithDollwear,
    suppressMeasurements,
  ]);

  async function saveAsset(dataUrl, type, name) {
    try {
      const payload =
        typeof dataUrl === 'string' && /^https?:\/\//i.test(dataUrl)
          ? {
              url: dataUrl,
              type,
              category: type,
              tags: [type, doll, model],
              name,
              metadata: { projectName },
            }
          : {
              dataUrl,
              type,
              category: type,
              tags: [type, doll, model],
              name,
              metadata: { projectName },
            };
      const response = await fetch('/api/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const asset = await response.json();
      if (!response.ok) throw new Error(asset?.error?.message || 'asset save failed');
      setAssets((list) => [asset, ...list.filter((item) => item.id !== asset.id)]);
      return asset;
    } catch {
      notify('图片保存到资产库失败');
      return null;
    }
  }

  const generation = useGeneration({
    prompt,
    model,
    doll,
    outputs,
    count,
    fashion,
    dollwears,
    dollwearMode,
    extraRefs,
    projectName,
    notify,
    saveAsset,
    resolution,
    aspectRatio,
    autoOptimize,
    redesignFromScratch,
    optimizeContext: {
      description,
      dollTypeLabel,
      designMode,
    },
  });

  const {
    phase,
    elapsed,
    results,
    setResults,
    generate,
    cancel,
    jobs,
    progress,
    optimizing,
    optimizedPrompt,
    setOptimizedPrompt,
    optimizePromptText,
    retryJob,
  } = generation;

  useEffect(() => {
    const prevPhase = prevPhaseRef.current;
    const wasActive =
      prevPhase === 'optimizing' || prevPhase === 'preparing' || prevPhase === 'generating';
    const isActive =
      phase === 'optimizing' || phase === 'preparing' || phase === 'generating';

    if (!wasActive && isActive) {
      runBaselineResultsRef.current = results;
    }

    if (wasActive && (phase === 'success' || phase === 'error')) {
      const producedNewResults =
        results.length > 0 && (phase === 'success' || results !== runBaselineResultsRef.current);
      if (producedNewResults) {
        batchCounterRef.current += 1;
        const batchId = `batch-${Date.now()}-${batchCounterRef.current}`;
        const nextBatch = {
          id: batchId,
          label: `第 ${batchCounterRef.current} 轮`,
          results: [...results],
          createdAt: new Date().toISOString(),
          model,
          resolution,
          aspectRatio,
        };
        setHistoryBatches((prev) => [...prev, nextBatch].slice(-MAX_HISTORY_BATCHES));
        setActiveBatchId(batchId);
      }
      runBaselineResultsRef.current = null;
    }

    prevPhaseRef.current = phase;
  }, [phase, results, model, resolution, aspectRatio]);

  useEffect(() => {
    if (switchingBatchRef.current) {
      switchingBatchRef.current = false;
      return;
    }
    if (!activeBatchId || !results.length) return;
    if (phase === 'optimizing' || phase === 'preparing' || phase === 'generating') return;
    setHistoryBatches((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.id !== activeBatchId || last.results === results) return prev;
      return prev.map((batch) =>
        batch.id === activeBatchId ? { ...batch, results: [...results] } : batch
      );
    });
  }, [results, activeBatchId, phase]);

  function selectHistoryBatch(batchId) {
    const target = historyBatches.find((item) => item.id === batchId);
    if (!target) return;
    switchingBatchRef.current = true;
    setActiveBatchId(target.id);
    setResults(target.results);
    setPreviewIndex(0);
  }

  async function analyzeClothing() {
    const rawRefs = [
      ...(fashion?.url ? [{ url: fashion.url, role: 'fashion', note: '' }] : []),
      ...extraRefs
        .filter((item) => Boolean(item?.url))
        .map((item) => ({
          url: item.url,
          role: EXTRA_REF_ROLES[item.role] ? item.role : 'accessory',
          note: item.note || '',
        })),
    ];
    if (!rawRefs.length) return notify('请先上传参考图');
    analysisRequest.current?.abort();
    const version = ++analysisVersion.current;
    const controller = new AbortController();
    analysisRequest.current = controller;
    setAnalyzing(true);
    setAnalysisText('');
    try {
      const compressedRefs = await Promise.all(
        rawRefs.map(async (item) => ({
          ...item,
          url: await compressImageForAnalysis(item.url),
        }))
      );
      if (version !== analysisVersion.current || controller.signal.aborted) return;
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceImage: compressedRefs[0]?.url,
          referenceImages: compressedRefs,
          stream: true,
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error((await response.json()).error?.message || '解析失败');
      let completeText = '';
      if (!response.headers.get('content-type')?.includes('text/event-stream')) {
        let data;
        try {
          data = await response.json();
        } catch {
          throw new Error('解析失败');
        }
        completeText = data.text || '';
        setAnalysisText(completeText);
      } else {
        const reader = response.body?.getReader();
        if (!reader) throw new Error('分析服务未返回可读取的内容');
        const decoder = new TextDecoder();
        let pending = '';
        const consume = (event) => {
          const eventName = event.match(/^event:\s*(.+)$/m)?.[1];
          const data = event
            .split(/\r?\n/)
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim())
            .join('\n');
          if (!data) return;
          const message = JSON.parse(data);
          if (eventName === 'delta') {
            completeText += message.text || '';
            setAnalysisText(completeText);
          }
          if (eventName === 'complete') completeText = message.text || completeText;
          if (eventName === 'error') throw new Error(message.error || '解析失败');
        };
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          pending += decoder.decode(value, { stream: true });
          const events = pending.split(/\r?\n\r?\n/);
          pending = events.pop() || '';
          events.forEach(consume);
        }
        pending += decoder.decode();
        if (pending.trim()) consume(pending);
      }
      if (version !== analysisVersion.current) return;
      const text = completeText.replace(/^```json\s*|\s*```$/g, '').trim();
      setAnalysis(JSON.parse(text));
      setDirty(true);
      notify('服装解析完成');
    } catch (e) {
      if (version === analysisVersion.current && !controller.signal.aborted) {
        notify(e.message || '解析失败');
      }
    } finally {
      if (version === analysisVersion.current) {
        analysisRequest.current = null;
        setAnalyzing(false);
      }
    }
  }

  function cancelAnalysis() {
    analysisVersion.current += 1;
    analysisRequest.current?.abort();
    analysisRequest.current = null;
    setAnalyzing(false);
  }

  async function openAssets() {
    try {
      const response = await fetch('/api/assets?type=all');
      const data = await response.json();
      if (!response.ok || !Array.isArray(data)) throw new Error('资产库数据格式错误');
      setAssets(data);
      setModal('assets');
    } catch (error) {
      notify(
        error.message === '资产库数据格式错误'
          ? '资产库数据格式错误，请检查后端服务'
          : '资产库加载失败'
      );
    }
  }

  async function addDollwearItems(items, { persist = true, markAsDirty = true, silent = false } = {}) {
    const incoming = Array.isArray(items) ? items.filter(Boolean) : [items].filter(Boolean);
    if (!incoming.length) return [];

    const current = dollwearsRef.current;
    if (current.length >= MAX_DOLLWEAR_REFS) {
      if (!silent) notify(`最多支持添加 ${MAX_DOLLWEAR_REFS} 张娃衣实物参考图`);
      return [];
    }

    const accepted = [];
    let skippedDuplicate = 0;
    let skippedOverflow = 0;
    for (const item of incoming) {
      const exists = [...current, ...accepted].some(
        (existing) =>
          (item.assetId && existing.assetId && existing.assetId === item.assetId) ||
          (item.url && existing.url === item.url)
      );
      if (exists) {
        skippedDuplicate += 1;
        continue;
      }
      if (current.length + accepted.length >= MAX_DOLLWEAR_REFS) {
        skippedOverflow += 1;
        continue;
      }
      accepted.push(item);
    }

    if (!accepted.length) {
      if (!silent && skippedDuplicate) notify('该娃衣参考图已在列表中');
      return [];
    }

    const nextList = [...current, ...accepted];
    dollwearsRef.current = nextList;
    setDollwears(nextList);
    if (markAsDirty) setDirty(true);

    if (!silent && skippedOverflow) {
      notify(`最多支持 ${MAX_DOLLWEAR_REFS} 张娃衣参考图，已添加前 ${accepted.length} 张`);
    }

    if (persist) {
      await Promise.all(
        accepted.map(async (item) => {
          const asset = await saveAsset(item.url, 'dollwear-reference', item.name);
          if (asset) {
            setDollwears((list) => {
              const updated = list.map((entry) =>
                entry.url === item.url && !entry.assetId ? { ...entry, assetId: asset.id } : entry
              );
              dollwearsRef.current = updated;
              return updated;
            });
          }
        })
      );
    }

    return accepted;
  }

  function removeDollwear(index) {
    setDollwears((list) => {
      const next = list.filter((_, idx) => idx !== index);
      dollwearsRef.current = next;
      return next;
    });
    setDirty(true);
  }

  async function addExtraRefItems(
    items,
    { persist = true, markAsDirty = true, silent = false } = {}
  ) {
    const incoming = Array.isArray(items) ? items.filter(Boolean) : [items].filter(Boolean);
    if (!incoming.length) return [];

    const current = extraRefsRef.current;
    if (current.length >= MAX_EXTRA_REFS) {
      if (!silent) notify(`最多支持添加 ${MAX_EXTRA_REFS} 张扩展参考图`);
      return [];
    }

    const accepted = [];
    let skippedDuplicate = 0;
    let skippedOverflow = 0;
    for (const rawItem of incoming) {
      const item = {
        url: rawItem.url,
        name: rawItem.name || '扩展参考图',
        role: EXTRA_REF_ROLES[rawItem.role] ? rawItem.role : 'accessory',
        note: typeof rawItem.note === 'string' ? rawItem.note : '',
        ...(rawItem.assetId ? { assetId: rawItem.assetId } : {}),
      };
      const exists = [...current, ...accepted].some(
        (existing) =>
          (item.assetId && existing.assetId && existing.assetId === item.assetId) ||
          (item.url && existing.url === item.url)
      );
      if (exists) {
        skippedDuplicate += 1;
        continue;
      }
      if (current.length + accepted.length >= MAX_EXTRA_REFS) {
        skippedOverflow += 1;
        continue;
      }
      accepted.push(item);
    }

    if (!accepted.length) {
      if (!silent && skippedDuplicate) notify('该扩展参考图已在列表中');
      return [];
    }

    const nextList = [...current, ...accepted];
    extraRefsRef.current = nextList;
    setExtraRefs(nextList);
    if (markAsDirty) setDirty(true);

    if (!silent && skippedOverflow) {
      notify(`最多支持 ${MAX_EXTRA_REFS} 张扩展参考图，已添加前 ${accepted.length} 张`);
    }

    if (persist) {
      await Promise.all(
        accepted.map(async (item) => {
          const asset = await saveAsset(item.url, 'extra-reference', item.name);
          if (asset) {
            setExtraRefs((list) => {
              const updated = list.map((entry) =>
                entry.url === item.url && !entry.assetId ? { ...entry, assetId: asset.id } : entry
              );
              extraRefsRef.current = updated;
              return updated;
            });
          }
        })
      );
    }

    return accepted;
  }

  function updateExtraRef(index, patch) {
    setExtraRefs((list) => {
      const next = list.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
      extraRefsRef.current = next;
      return next;
    });
    setDirty(true);
  }

  function removeExtraRef(index) {
    setExtraRefs((list) => {
      const next = list.filter((_, idx) => idx !== index);
      extraRefsRef.current = next;
      return next;
    });
    setDirty(true);
  }

  async function useAsset(asset, role, { markAsDirty = true, silent = false } = {}) {
    try {
      const response = await fetch(asset.url);
      if (!response.ok) throw new Error('资产图片读取失败');
      const blob = await response.blob();
      const value = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ url: reader.result, name: asset.name, assetId: asset.id });
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      if (role === 'fashion-reference') {
        setFashion(value);
        if (markAsDirty) setDirty(true);
        if (!silent) notify('已设为穿搭参考图');
      } else if (role === 'extra-reference') {
        const added = await addExtraRefItems([{ ...value, role: 'accessory', note: '' }], {
          persist: false,
          markAsDirty,
          silent,
        });
        if (added.length && !silent) notify('已添加到配饰/扩展参考');
      } else {
        const added = await addDollwearItems([value], {
          persist: false,
          markAsDirty,
          silent,
        });
        if (added.length && !silent) notify('已添加到娃衣参考图');
      }
    } catch {
      if (!silent) notify('资产图片读取失败');
    }
  }

  async function resolveAssetPreviewUrl(assetUrl) {
    if (!assetUrl || assetUrl.startsWith('data:')) return assetUrl;
    try {
      const response = await fetch(assetUrl);
      if (!response.ok || typeof response.blob !== 'function') return assetUrl;
      const blob = await response.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result || assetUrl);
        reader.onerror = () => resolve(assetUrl);
        reader.readAsDataURL(blob);
      });
    } catch {
      return assetUrl;
    }
  }

  async function importImageFromUrl(url, role) {
    const response = await fetch('/api/assets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        type: role,
        category: role,
        tags: [role, doll, model],
        metadata: { projectName, sourceUrl: url },
      }),
    });
    const asset = await response.json();
    if (!response.ok) {
      const message = asset?.error?.message || '链接导入失败';
      notify(message);
      throw new Error(message);
    }
    setAssets((list) => [asset, ...list.filter((item) => item.id !== asset.id)]);
    const previewUrl = await resolveAssetPreviewUrl(asset.url);
    const value = {
      url: previewUrl || asset.url,
      name: asset.name || 'remote-image.png',
      assetId: asset.id,
    };
    if (role === 'fashion-reference') {
      setFashion(value);
      setDirty(true);
      notify('已从链接导入现实穿搭参考图');
    } else {
      const added = await addDollwearItems([value], { persist: false, markAsDirty: true });
      if (added.length) notify('已从链接导入娃衣实物参考图');
    }
  }

  async function importSearchImage(item, role) {
    const response = await fetch('/api/assets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: item.url,
        fallbackUrl: item.thumbUrl,
        type: role,
        category: role,
        name: item.title || '网络搜索图片',
        tags: [role, 'web-search'],
        metadata: { projectName, sourceUrl: item.source || item.url },
      }),
    });
    const asset = await response.json();
    if (!response.ok) {
      const message = asset?.error?.message || '网络图片导入失败';
      notify(message, 'error');
      throw new Error(message);
    }
    setAssets((list) => [asset, ...list.filter((entry) => entry.id !== asset.id)]);
    const previewUrl = await resolveAssetPreviewUrl(asset.url);
    const value = {
      url: previewUrl || asset.url,
      name: asset.name || '网络搜索图片',
      assetId: asset.id,
    };
    if (role === 'fashion-reference') {
      setFashion(value);
      setDirty(true);
      notify('已设为穿搭参考图', 'success');
    } else if (role === 'extra-reference') {
      const added = await addExtraRefItems([{ ...value, role: 'accessory', note: '' }], {
        persist: false,
        markAsDirty: true,
      });
      if (added.length) notify('已添加到扩展参考图', 'success');
    } else {
      const added = await addDollwearItems([value], { persist: false, markAsDirty: true });
      if (added.length) notify('已设为娃衣参考图', 'success');
    }
  }

  async function handleCropConfirm(croppedDataUrl) {
    if (!cropTarget) return;
    const baseName = String(cropTarget.name || 'image').replace(/\.[^.]+$/, '');
    const croppedName = `${baseName}-cropped.png`;
    const target = cropTarget;
    setCropTarget(null);

    if (target.role === 'fashion') {
      setFashion({ url: croppedDataUrl, name: croppedName });
      setDirty(true);
      notify('已更新裁剪后的穿搭参考图');
      const asset = await saveAsset(croppedDataUrl, 'fashion-reference', croppedName);
      if (asset) {
        setFashion((current) =>
          current?.url === croppedDataUrl ? { ...current, assetId: asset.id } : current
        );
      }
      return;
    }

    if (target.role === 'dollwear' && typeof target.index === 'number') {
      setDollwears((list) => {
        const next = list.map((item, idx) =>
          idx === target.index ? { url: croppedDataUrl, name: croppedName } : item
        );
        dollwearsRef.current = next;
        return next;
      });
      setDirty(true);
      notify('已更新裁剪后的娃衣参考图');
      const asset = await saveAsset(croppedDataUrl, 'dollwear-reference', croppedName);
      if (asset) {
        setDollwears((list) => {
          const next = list.map((item) =>
            item.url === croppedDataUrl && !item.assetId ? { ...item, assetId: asset.id } : item
          );
          dollwearsRef.current = next;
          return next;
        });
      }
      return;
    }

    if (target.role === 'extra' && typeof target.index === 'number') {
      setExtraRefs((list) => {
        const next = list.map((item, idx) =>
          idx === target.index
            ? { ...item, url: croppedDataUrl, name: croppedName, assetId: undefined }
            : item
        );
        extraRefsRef.current = next;
        return next;
      });
      setDirty(true);
      notify('已更新裁剪后的扩展参考图');
      const asset = await saveAsset(croppedDataUrl, 'extra-reference', croppedName);
      if (asset) {
        setExtraRefs((list) => {
          const next = list.map((item) =>
            item.url === croppedDataUrl && !item.assetId ? { ...item, assetId: asset.id } : item
          );
          extraRefsRef.current = next;
          return next;
        });
      }
    }
  }

  useEffect(() => {
    const handlePaste = async (event) => {
      const clipboard = event.clipboardData;
      if (!clipboard) return;
      const files = [];
      for (const item of Array.from(clipboard.items || [])) {
        if (item.kind === 'file' && item.type?.startsWith('image/')) {
          const file = item.getAsFile?.();
          if (file) files.push(file);
        }
      }
      if (!files.length) {
        for (const file of Array.from(clipboard.files || [])) {
          if (file?.type?.startsWith('image/')) files.push(file);
        }
      }
      if (!files.length) return;

      event.preventDefault();
      const loaded = await Promise.all(
        files.map(
          (file, idx) =>
            new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = (ev) =>
                resolve({
                  url: ev.target.result,
                  name: file.name || `pasted-image-${Date.now()}-${idx + 1}.png`,
                });
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(file);
            })
        )
      );
      const valid = loaded.filter(Boolean);
      if (!valid.length) return;

      if (!fashionRef.current) {
        const [first, ...rest] = valid;
        setFashion(first);
        setDirty(true);
        notify('已粘贴图片到现实穿搭参考图');
        const asset = await saveAsset(first.url, 'fashion-reference', first.name);
        if (asset) {
          setFashion((current) =>
            current?.url === first.url ? { ...current, assetId: asset.id } : current
          );
        }
        if (rest.length) {
          await addDollwearItems(rest, { persist: true, markAsDirty: true });
        }
      } else {
        const added = await addDollwearItems(valid, { persist: true, markAsDirty: true });
        if (added.length) notify('已粘贴图片到娃衣实物参考图');
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  async function useGeneratedAsDollwear(item, index) {
    try {
      let dataUrl = item.url;
      if (!dataUrl.startsWith('data:')) {
        const response = await fetch(item.url);
        if (!response.ok) throw new Error('图片读取失败');
        const blob = await response.blob();
        dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }
      const name = `${projectName}-生成参考-${index + 1}.png`;
      const added = await addDollwearItems([{ url: dataUrl, name }], {
        persist: false,
        markAsDirty: true,
      });
      if (added.length) notify('已将生成图添加到娃衣参考图');
    } catch {
      notify('设为娃衣参考图失败');
    }
  }

  async function deleteAsset(asset) {
    const ok = await requestConfirm({
      title: '删除资产',
      message: `确定要删除资产「${asset.name}」吗？删除后无法恢复。`,
      confirmLabel: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      const response = await fetch(`/api/assets/${asset.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('删除失败');
      setAssets((v) => v.filter((x) => x.id !== asset.id));
      notify('资产已删除', 'success');
    } catch {
      notify('资产删除失败', 'error');
    }
  }

  async function toggleFavoriteAsset(asset) {
    const nextFavorite = !asset.favorite;
    try {
      const response = await fetch(`/api/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorite: nextFavorite }),
      });
      const updated = await response.json();
      if (!response.ok) throw new Error(updated?.error?.message || '更新失败');
      setAssets((v) => v.map((x) => (x.id === asset.id ? updated : x)));
      notify(nextFavorite ? '已收藏资产' : '已取消收藏', nextFavorite ? 'success' : 'info');
    } catch {
      notify('收藏状态更新失败', 'error');
    }
  }

  async function batchDeleteAssets(ids) {
    if (!Array.isArray(ids) || !ids.length) return false;
    const ok = await requestConfirm({
      title: '批量删除资产',
      message: `确定要删除选中的 ${ids.length} 个资产吗？删除后无法恢复。`,
      confirmLabel: `删除 (${ids.length})`,
      danger: true,
    });
    if (!ok) return false;
    try {
      const response = await fetch('/api/assets/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || '批量删除失败');
      const idSet = new Set(ids);
      setAssets((v) => v.filter((x) => !idSet.has(x.id)));
      notify(`已删除 ${data.deleted ?? ids.length} 个资产`, 'success');
      return true;
    } catch {
      notify('批量删除资产失败', 'error');
      return false;
    }
  }

  async function editAsset(asset, patch) {
    const name = typeof patch?.name === 'string' ? patch.name.trim() : asset.name;
    const tags = Array.isArray(patch?.tags) ? patch.tags : asset.tags || [];
    if (!name) return;
    try {
      const response = await fetch(`/api/assets/${asset.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, tags }),
      });
      const updated = await response.json();
      if (!response.ok) throw new Error(updated?.error?.message || '更新失败');
      setAssets((v) => v.map((x) => (x.id === asset.id ? updated : x)));
      notify('资产信息已更新', 'success');
    } catch {
      notify('资产信息更新失败', 'error');
    }
  }

  async function downloadAsset(asset) {
    try {
      const response = await fetch(asset.url);
      if (!response.ok) throw new Error('下载失败');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      download(objectUrl, asset.name);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
      notify('资产下载失败', 'error');
    }
  }

  async function downloadAll() {
    if (!results.length) {
      notify('请先生成图片');
      return;
    }
    try {
      const zip = new JSZip();
      for (let index = 0; index < results.length; index += 1) {
        const item = results[index];
        const outputLabel = OUTPUTS[item.type] || item.type || 'output';
        const safeBase = `${projectName || 'mini-form'}-${outputLabel}-${index + 1}`.replace(
          /[\\/:*?"<>|]+/g,
          '_'
        );
        if (typeof item.url === 'string' && item.url.startsWith('data:')) {
          const match = item.url.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (match) {
            const ext = match[1].replace('jpeg', 'jpg').split('+')[0];
            zip.file(`${safeBase}.${ext}`, match[2], { base64: true });
            continue;
          }
        }
        const response = await fetch(item.url);
        if (!response.ok) throw new Error(`第 ${index + 1} 张图片读取失败`);
        const blob = await response.blob();
        const mimeExt = (blob.type?.split('/')[1] || 'png').replace('jpeg', 'jpg').split(';')[0];
        zip.file(`${safeBase}.${mimeExt}`, blob);
      }

      const spec = {
        projectName,
        model,
        resolution,
        aspectRatio,
        designMode,
        description,
        prompt: optimizedPrompt || prompt,
        outputs,
        dollwearMode,
        exportedAt: new Date().toISOString(),
      };
      zip.file('design-spec.json', JSON.stringify(spec, null, 2));

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const zipUrl = URL.createObjectURL(zipBlob);
      const zipName = `${(projectName || 'mini-form').trim() || 'mini-form'}.zip`;
      download(zipUrl, zipName);
      setTimeout(() => URL.revokeObjectURL(zipUrl), 1000);
      notify(`已打包导出 ${results.length} 张图片与设计说明`, 'success');
    } catch (error) {
      notify(error?.message ? `打包导出失败：${error.message}` : '打包导出失败', 'error');
    }
  }

  function templatesForSave() {
    const current = normalizeSize(customSize, customSize.template);
    const merged = new Map(
      sizeTemplates.map((item) => {
        const normalized = normalizeSize(item, item.template);
        return [normalized.template, normalized];
      })
    );
    merged.set(current.template, current);
    return [...merged.values()];
  }

  function handleRandomConcept() {
    const concept = generateRandomDollwearConcept(customSize.template);
    setDescription(concept);
    setDirty(true);
    notify('已随机生成一套娃衣灵感');
  }

  function handleRandomGenerate() {
    const concept = generateRandomDollwearConcept(customSize.template);
    setDescription(concept);
    setDirty(true);
    const pairs = [
      ['head circumference', customSize.head],
      ['neck circumference', customSize.neck],
      ['chest', customSize.chest],
      ['waist', customSize.waist],
      ['hip', customSize.hip],
      ['upper arm circumference', customSize.arm],
      ['hand circumference', customSize.hand],
      ['hand length', customSize.handLength],
      ['body length', customSize.bodyLength],
      ['leg length', customSize.legLength],
      ['thigh circumference', customSize.thigh],
      ['leg circumference', customSize.leg],
      ['shoulder width', customSize.shoulder],
      ['foot circumference', customSize.foot],
    ]
      .filter(([, val]) => val !== '' && val !== null && val !== undefined && Number(val) > 0)
      .map(([label, val]) => `${label} ${val}`);
    const isCottonDoll =
      doll === 'cotton' ||
      customSize.dollType === 'cotton' ||
      COTTON_DOLL_SIZE_TEMPLATES.some((item) => item.template === customSize.template);
    const isChibiStarfish = /努努|海星体/.test(customSize.template || '');
    const randomSubject = isCottonDoll
      ? `adorable Chinese cotton plush doll (棉花娃娃, ${customSize.template}, soft minky plush fabric skin, oversized round plush head with embroidered anime eyes and soft plush hair, ${isChibiStarfish ? 'ultra-chibi stubby starfish/nunu plush body with tiny short limbs' : 'chubby stubby plush body and short plush limbs'}, NEVER a BJD, ball-jointed resin doll, Barbie, or slender human-proportioned doll)`
      : `${dollTypeLabel} (${customSize.template}) fashion doll`;
    const randomPrompt = `Create a highly realistic photograph of exactly one ${customSize.height}cm ${randomSubject} wearing a miniature dollwear outfit. There are no reference images; generate the doll subject, outfit, accessories, and background scene purely from the selected doll measurements and creative concept below. ${concept} Show clear miniature scale, doll-sized seams, closures, buttons, lace and fabric construction. Never show collage, split screen, text or duplicate subjects. Exactly one coherent final photograph. Target aspect ratio: ${aspectRatio}. Photographic realism ${realism}%. Doll measurements template ${customSize.template}, doll type ${dollTypeLabel}, height ${customSize.height}cm.${pairs.length ? ` Measurements in cm: ${pairs.join(', ')}.` : ''}`;
    notify(`随机盲盒：正在按「${customSize.template}」尺寸生图…`);
    generate({ promptOverride: randomPrompt, ignoreReferences: true });
  }

  async function saveProject() {
    try {
      const persistedTemplates = templatesForSave();
      const persistedSize =
        persistedTemplates.find((item) => item.template === customSize.template) ||
        normalizeSize(customSize, customSize.template);
      const response = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: projectId || undefined,
          name: projectName,
          description,
          doll,
          model,
          resolution,
          aspectRatio,
          designMode,
          outputTypes: outputs,
          count,
          outfitFidelity: fidelity,
          dollwearStructure: structure,
          realism,
          posterPrompt,
          customSize: persistedSize,
          sizeTemplates: persistedTemplates,
          fashionReferenceAssetId: fashion?.assetId,
          dollwearReferenceAssetId: dollwears[0]?.assetId,
          dollwearReferenceAssetIds: dollwears.map((item) => item.assetId).filter(Boolean),
          extraReferenceAssets: extraRefs
            .filter((item) => item?.assetId)
            .map((item) => ({
              assetId: item.assetId,
              role: EXTRA_REF_ROLES[item.role] ? item.role : 'accessory',
              note: item.note || '',
            })),
          dollwearMode,
          useMeasurementsWithDollwear,
          analysis: analysis || null,
          optimizedPrompt: optimizedPrompt || '',
          autoOptimize: Boolean(autoOptimize),
          resultAssets: results
            .filter((item) => item?.assetId)
            .map((item) => ({
              assetId: item.assetId,
              type: item.type || 'wear',
              ...(item.dollName ? { dollName: item.dollName } : {}),
            })),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.error?.message || '项目保存失败');
      setProjectId(data.id);
      setCustomSize(persistedSize);
      setSizeTemplates(persistedTemplates);
      setProjects((list) =>
        list.some((item) => item.id === data.id)
          ? list.map((item) => (item.id === data.id ? data : item))
          : [data, ...list]
      );
      setDirty(false);
      notify(`项目已保存：${data.name}`);
    } catch (error) {
      notify(error.message || '项目保存失败');
    }
  }

  async function confirmDiscardChanges() {
    if (!dirty) return true;
    return requestConfirm({
      title: '放弃未保存改动',
      message: '当前设计有未保存的改动，确定要切换并放弃未保存内容吗？',
      confirmLabel: '放弃并继续',
      danger: true,
    });
  }

  async function openProject(project) {
    if (!(await confirmDiscardChanges())) return;
    cancelAnalysis();
    setActiveNav('new');
    setProjectId(project.id || null);
    setProjectName(project.name || '');
    setDescription(project.description || '');
    setFashion(null);
    dollwearsRef.current = [];
    setDollwears([]);
    extraRefsRef.current = [];
    setExtraRefs([]);
    setDollwearMode(DOLLWEAR_MODES[project.dollwearMode] ? project.dollwearMode : 'multi-angle');
    setUseMeasurementsWithDollwear(Boolean(project.useMeasurementsWithDollwear));
    setAnalysis(project.analysis || null);
    setOptimizedPrompt(project.optimizedPrompt || '');
    setAutoOptimize(Boolean(project.autoOptimize));
    setResults([]);
    batchCounterRef.current = 0;
    setHistoryBatches([]);
    setActiveBatchId(null);
    setModel(project.model || MODELS[0]);
    setResolution(RESOLUTIONS[project.resolution] ? project.resolution : '1K');
    setAspectRatio(ASPECT_RATIOS[project.aspectRatio] ? project.aspectRatio : '1:1');
    setDesignMode(project.designMode || 'faithful');
    setOutputs(normalizeOutputs(project.outputTypes));
    setCount([1, 2, 3, 4].includes(project.count) ? project.count : 1);
    setFidelity(project.outfitFidelity || 80);
    setStructure(project.dollwearStructure || 80);
    setRealism(project.realism || 90);
    setPosterPrompt(project.posterPrompt || '');
    const restoredDoll = normalizeDoll(project.doll, templateToDoll(project.customSize?.template));
    const inferredTemplate = restoredDoll === 'bjd' ? BJD_SIZE.template : DEFAULT_SIZE.template;
    const loadedSize = normalizeSize(
      { ...project.customSize, dollType: project.customSize?.dollType || restoredDoll },
      inferredTemplate
    );
    const loadedTemplates = mergeTemplates(
      [...sizeTemplates, ...(Array.isArray(project.sizeTemplates) ? project.sizeTemplates : [])],
      loadedSize.template
    );
    setCustomSize(loadedSize);
    setTemplateDraft(loadedSize.template);
    setSizeTemplates(loadedTemplates);
    setDoll(restoredDoll);
    const dollAssetIds =
      Array.isArray(project.dollwearReferenceAssetIds) && project.dollwearReferenceAssetIds.length
        ? project.dollwearReferenceAssetIds.slice(0, MAX_DOLLWEAR_REFS)
        : project.dollwearReferenceAssetId
          ? [project.dollwearReferenceAssetId]
          : [];
    const savedExtraAssets = Array.isArray(project.extraReferenceAssets)
      ? project.extraReferenceAssets.filter((item) => item?.assetId).slice(0, MAX_EXTRA_REFS)
      : [];
    const savedResultAssets = Array.isArray(project.resultAssets)
      ? project.resultAssets.filter((item) => item?.assetId)
      : [];
    if (
      project.fashionReferenceAssetId ||
      dollAssetIds.length ||
      savedExtraAssets.length ||
      savedResultAssets.length
    ) {
      try {
        const response = await fetch('/api/assets?type=all');
        const saved = await response.json();
        if (!response.ok || !Array.isArray(saved)) throw new Error('资产列表读取失败');
        setAssets(saved);
        const fashionAsset = saved.find((x) => x.id === project.fashionReferenceAssetId);
        if (fashionAsset) {
          await useAsset(fashionAsset, 'fashion-reference', { markAsDirty: false, silent: true });
        }
        for (const assetId of dollAssetIds) {
          const dollAsset = saved.find((x) => x.id === assetId);
          if (dollAsset) {
            await useAsset(dollAsset, 'dollwear-reference', { markAsDirty: false, silent: true });
          }
        }
        for (const entry of savedExtraAssets) {
          const extraAsset = saved.find((x) => x.id === entry.assetId);
          if (extraAsset) {
            const previewUrl = await resolveAssetPreviewUrl(extraAsset.url);
            await addExtraRefItems(
              [
                {
                  url: previewUrl || extraAsset.url,
                  name: extraAsset.name || '扩展参考图',
                  assetId: extraAsset.id,
                  role: EXTRA_REF_ROLES[entry.role] ? entry.role : 'accessory',
                  note: entry.note || '',
                },
              ],
              { persist: false, markAsDirty: false, silent: true }
            );
          }
        }
        if (savedResultAssets.length) {
          const assetMap = new Map(saved.map((item) => [item.id, item]));
          const restoredResults = savedResultAssets
            .map((entry) => {
              const matched = assetMap.get(entry.assetId);
              if (!matched?.url) return null;
              return {
                url: matched.url,
                type: entry.type || 'wear',
                saved: true,
                assetId: entry.assetId,
                ...(entry.dollName ? { dollName: entry.dollName } : {}),
              };
            })
            .filter(Boolean);
          if (restoredResults.length) {
            setResults(restoredResults);
          }
        }
      } catch {
        notify('项目参数已恢复，参考图恢复失败');
      }
    }
    setDirty(false);
    setModal(null);
    notify('项目已打开');
  }

  async function deleteProject(project) {
    const label = project.name?.trim() || '未命名设计';
    const ok = await requestConfirm({
      title: '删除项目',
      message: `确定要删除项目「${label}」吗？删除后无法恢复。`,
      confirmLabel: '删除',
      danger: true,
    });
    if (!ok) return;
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('删除失败');
      setProjects((list) => list.filter((item) => item.id !== project.id));
      if (projectId === project.id) setProjectId(null);
      notify(`已删除项目：${label}`, 'success');
    } catch {
      notify('项目删除失败', 'error');
    }
  }

  async function startNewProject() {
    if (!(await confirmDiscardChanges())) return;
    cancelAnalysis();
    setActiveNav('new');
    setProjectId(null);
    setProjectName('冬日学院娃衣设计');
    setDescription('');
    setFashion(null);
    dollwearsRef.current = [];
    setDollwears([]);
    extraRefsRef.current = [];
    setExtraRefs([]);
    setDollwearMode('multi-angle');
    setUseMeasurementsWithDollwear(false);
    setAnalysis(null);
    setOptimizedPrompt('');
    setAutoOptimize(false);
    setPosterPrompt('');
    setDoll('female');
    setModel(availableModels[0] || MODELS[0]);
    setResolution('1K');
    setAspectRatio('1:1');
    setDesignMode('faithful');
    setOutputs(['wear']);
    setCount(1);
    setFidelity(80);
    setStructure(80);
    setRealism(90);
    const defaultTpl =
      sizeTemplates.find((item) => item.template === DEFAULT_SIZE.template) || DEFAULT_SIZE;
    setCustomSize({ ...defaultTpl });
    setTemplateDraft(defaultTpl.template);
    setResults([]);
    batchCounterRef.current = 0;
    setHistoryBatches([]);
    setActiveBatchId(null);
    setDirty(false);
    setModal(null);
    notify('已开始新建设计');
  }

  if (authEnabled && (!currentUser || currentUser.status !== 'approved')) {
    return (
      <>
        <AuthGate
          user={currentUser}
          onAuthSuccess={handleAuthSuccess}
          onRefresh={async () => {
            const nextUser = await checkAuth();
            if (nextUser?.status === 'approved') {
              notify('账号已开通，欢迎进入工作台', 'success');
            } else if (nextUser?.status === 'disabled') {
              notify('账号已被禁用，请联系管理员', 'error');
            } else if (nextUser) {
              notify('账号仍在审核中，请稍后再试', 'info');
            }
          }}
          onLogout={handleLogout}
        />
        <Toaster position="bottom-center" richColors closeButton />
      </>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        active={activeNav}
        assetCount={assets.length}
        user={currentUser}
        onNewProject={startNewProject}
        onProjects={async () => {
          setActiveNav('projects');
          setProjectLoading(true);
          setModal('projects');
          try {
            const response = await fetch('/api/projects');
            const data = await response.json();
            if (!response.ok || !Array.isArray(data)) throw new Error('项目列表数据格式错误');
            setProjects(data);
          } catch {
            setProjects([]);
            notify('项目列表加载失败');
          } finally {
            setProjectLoading(false);
          }
        }}
        onAssets={openAssets}
        onSearch={() => {
          setActiveNav('search');
          setSearchRole('fashion-reference');
        }}
        onTemplates={() => {
          setActiveNav('templates');
          document.getElementById('doll-section')?.scrollIntoView({ behavior: 'smooth' });
        }}
        onAdmin={() => {
          if (currentUser?.role !== 'admin') return;
          setActiveNav('admin');
          setModal('admin');
        }}
        onLogout={handleLogout}
      />

      <main className="workspace">
        <ProjectHeader
          name={projectName}
          onNameChange={(value) => {
            setProjectName(value);
            setDirty(true);
          }}
          onSave={saveProject}
          onExport={() => (results.length ? download(results[0].url) : notify('请先生成图片'))}
          onHelp={() => setModal('help')}
        />

        <div className="work-grid">
          <section className="editor">
            <ReferencePanel
              fashion={fashion}
              dollwears={dollwears}
              dollwearMode={dollwearMode}
              extraRefs={extraRefs}
              onFashion={async (value) => {
                setFashion(value);
                setDirty(true);
                const asset = await saveAsset(value.url, 'fashion-reference', value.name);
                if (asset) setFashion((current) => ({ ...current, assetId: asset.id }));
              }}
              onAddDollwears={(items) => addDollwearItems(items, { persist: true, markAsDirty: true })}
              onAddExtraRefs={(items) => addExtraRefItems(items, { persist: true, markAsDirty: true })}
              onUpdateExtraRef={updateExtraRef}
              onRemoveFashion={() => {
                cancelAnalysis();
                setFashion(null);
                setDirty(true);
              }}
              onRemoveDollwear={removeDollwear}
              onRemoveExtraRef={removeExtraRef}
              onCropFashion={
                fashion
                  ? () => setCropTarget({ role: 'fashion', url: fashion.url, name: fashion.name })
                  : undefined
              }
              onCropDollwear={(index) => {
                const item = dollwears[index];
                if (item) {
                  setCropTarget({ role: 'dollwear', index, url: item.url, name: item.name });
                }
              }}
              onCropExtraRef={(index) => {
                const item = extraRefs[index];
                if (item) {
                  setCropTarget({ role: 'extra', index, url: item.url, name: item.name });
                }
              }}
              onOpenAssets={() => openAssets()}
              onOpenSearch={(role) => setSearchRole(role)}
              onImportUrl={importImageFromUrl}
              onDollwearModeChange={(mode) => {
                setDollwearMode(mode);
                setDirty(true);
              }}
              description={description}
              onDescription={(value) => {
                setDescription(value);
                setDirty(true);
              }}
              onRandomConcept={handleRandomConcept}
              analysis={analysis}
              analyzing={analyzing}
              analysisText={analysisText}
              onAnalyze={analyzeClothing}
              onCancelAnalysis={cancelAnalysis}
              onUpdateGarment={updateGarment}
              onRemoveGarment={removeGarment}
              onAddGarment={addGarment}
              optimizing={optimizing}
              optimizedPrompt={optimizedPrompt}
              autoOptimize={autoOptimize}
              onAutoOptimizeChange={setAutoOptimize}
              redesignFromScratch={redesignFromScratch}
              onRedesignFromScratchChange={setRedesignFromScratch}
              onOptimizePrompt={() => optimizePromptText(prompt)}
              onCancelOptimize={cancel}
              onOptimizedPromptChange={setOptimizedPrompt}
              resolution={resolution}
              onResolutionChange={(value) => {
                setResolution(value);
                setDirty(true);
              }}
              aspectRatio={aspectRatio}
              onAspectRatioChange={(value) => {
                setAspectRatio(value);
                setDirty(true);
              }}
              outputs={{ ...OUTPUTS, selected: outputs }}
              count={count}
              onCount={(value) => {
                setCount(value);
                setDirty(true);
              }}
              onOutput={(key) => {
                setOutputs((v) =>
                  v.includes(key) ? (v.length === 1 ? v : v.filter((x) => x !== key)) : [...v, key]
                );
                setDirty(true);
              }}
              posterPrompt={posterPrompt}
              onPosterPrompt={(value) => {
                setPosterPrompt(value);
                setDirty(true);
              }}
            />

            <div id="doll-section" className="section-title compact">
              <div>
                <span>03</span>
                <h2>娃娃尺寸</h2>
              </div>
              <small>
                {suppressMeasurements
                  ? '已自动切换为参考图定比例'
                  : '选择模板，或建立自己的测量模板'}
              </small>
            </div>

            {hasDollwear && (
              <div className="size-priority-hint" role="note">
                <div className="size-priority-text">
                  <Info size={14} />
                  <span>
                    {suppressMeasurements
                      ? `当前已添加 ${dollwears.length} 张娃衣实物参考图，将完全以参考图比例为准（已自动停用手动数值以避免冲突）`
                      : `已手动叠加文字尺寸：生成时仍以 ${dollwears.length} 张娃衣参考图为主，同时附带下方尺寸数值`}
                  </span>
                </div>
                <button
                  type="button"
                  className="secondary size-override-btn"
                  onClick={() => {
                    setUseMeasurementsWithDollwear((current) => !current);
                    setDirty(true);
                  }}
                >
                  {suppressMeasurements ? '仍手动叠加文字尺寸' : '恢复仅以参考图定比例'}
                </button>
              </div>
            )}

            {!suppressMeasurements && (
              <div className="custom-size-row">
              <div className="cotton-size-presets" role="group" aria-label="棉花娃常用体型快捷选择">
                <span className="cotton-size-presets-label">常用娃体</span>
                {COTTON_DOLL_SIZE_TEMPLATES.map((preset) => (
                  <button
                    key={preset.template}
                    type="button"
                    className={`preset-pill ${customSize.template === preset.template ? 'active' : ''}`}
                    onClick={() => selectSizeTemplate(preset.template)}
                  >
                    {preset.template}
                  </button>
                ))}
              </div>
              <div className="custom-size-heading">
                <label className="template-name-field">
                  <span>模板名称</span>
                  <input
                    aria-label="模板名称"
                    value={templateDraft}
                    onChange={(e) => setTemplateDraft(e.target.value)}
                    onBlur={(e) => renameSizeTemplate(e.target.value)}
                  />
                </label>
                <div>
                  <select
                    aria-label="选择尺寸模板"
                    value={customSize.template}
                    onChange={(e) => selectSizeTemplate(e.target.value)}
                  >
                    {['40cm / 20cm 棉花娃', '10cm / 欧呦体', '努努 / 海星体', '通用素体', '自定义模板'].map(
                      (groupName) => {
                        const groupItems = sizeTemplates.filter(
                          (item) => (item.group || '自定义模板') === groupName
                        );
                        if (!groupItems.length) return null;
                        return (
                          <optgroup key={groupName} label={groupName}>
                            {groupItems.map((template) => (
                              <option key={template.template} value={template.template}>
                                {template.template}
                              </option>
                            ))}
                          </optgroup>
                        );
                      }
                    )}
                  </select>
                  <button className="secondary" onClick={createSizeTemplate}>
                    新建模板
                  </button>
                  <button
                    className="secondary delete-template-btn"
                    onClick={deleteSizeTemplate}
                    disabled={!canDeleteTemplate}
                    title={canDeleteTemplate ? '删除当前自定义模板' : '内置模板不可删除'}
                    aria-label="删除模板"
                  >
                    <Trash2 size={13} />
                    删除模板
                  </button>
                </div>
              </div>

              <div className="custom-size-meta">
                <label>
                  娃娃类型
                  <select
                    value={customSize.dollType}
                    onChange={(e) => selectDoll(e.target.value)}
                  >
                    {Object.entries(DOLL_TYPES).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {customSize.dollType === 'other' && (
                  <label>
                    类型名称
                    <input
                      aria-label="自定义娃娃类型"
                      value={customSize.dollTypeName || ''}
                      onChange={(e) => updateSize({ dollTypeName: e.target.value })}
                      placeholder="例如：复古关节体"
                    />
                  </label>
                )}
                <label>
                  身高（cm）
                  <input
                    aria-label="身高"
                    type="number"
                    min="0"
                    step=".1"
                    value={customSize.height}
                    onChange={(e) => updateSize({ height: e.target.value })}
                  />
                </label>
                <small>实际尺寸 · 全局模板跨项目共享</small>
              </div>

              <div className="custom-size-fields full">
                <label>
                  头围
                  <input
                    aria-label="头围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.head ?? ''}
                    onChange={(e) => updateSize({ head: e.target.value })}
                  />
                </label>
                <label>
                  脖围
                  <input
                    aria-label="脖围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.neck ?? ''}
                    onChange={(e) => updateSize({ neck: e.target.value })}
                  />
                </label>
                <label>
                  胸围
                  <input
                    aria-label="胸围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.chest ?? ''}
                    onChange={(e) => updateSize({ chest: e.target.value })}
                  />
                </label>
                <label>
                  腰/肚围
                  <input
                    aria-label="腰围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.waist ?? ''}
                    onChange={(e) => updateSize({ waist: e.target.value })}
                  />
                </label>
                <label>
                  臀围
                  <input
                    aria-label="臀围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.hip ?? ''}
                    onChange={(e) => updateSize({ hip: e.target.value })}
                  />
                </label>
                <label>
                  身长
                  <input
                    aria-label="身长"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.bodyLength ?? ''}
                    onChange={(e) => updateSize({ bodyLength: e.target.value })}
                  />
                </label>
                <label>
                  臂长/手长
                  <input
                    aria-label="手长"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.handLength ?? ''}
                    onChange={(e) => updateSize({ handLength: e.target.value })}
                  />
                </label>
                <label>
                  上臂围
                  <input
                    aria-label="上臂围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.arm ?? ''}
                    onChange={(e) => updateSize({ arm: e.target.value })}
                  />
                </label>
                <label>
                  手围/腕围
                  <input
                    aria-label="手围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.hand ?? ''}
                    onChange={(e) => updateSize({ hand: e.target.value })}
                  />
                </label>
                <label>
                  腿长
                  <input
                    aria-label="腿长"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.legLength ?? ''}
                    onChange={(e) => updateSize({ legLength: e.target.value })}
                  />
                </label>
                <label>
                  大腿围
                  <input
                    aria-label="大腿围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.thigh ?? ''}
                    onChange={(e) => updateSize({ thigh: e.target.value })}
                  />
                </label>
                <label>
                  小腿/腿围
                  <input
                    aria-label="腿围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.leg ?? ''}
                    onChange={(e) => updateSize({ leg: e.target.value })}
                  />
                </label>
                <label>
                  肩宽/展臂
                  <input
                    aria-label="肩宽"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.shoulder ?? ''}
                    onChange={(e) => updateSize({ shoulder: e.target.value })}
                  />
                </label>
                <label>
                  脚围
                  <input
                    aria-label="脚围"
                    type="number"
                    step=".1"
                    placeholder="-"
                    value={customSize.foot ?? ''}
                    onChange={(e) => updateSize({ foot: e.target.value })}
                  />
                </label>
              </div>
            </div>
            )}

            <details className="advanced">
              <summary>高级设计参数</summary>
              <div className="advanced-body">
                <div className="mode-row" role="group" aria-label="设计模式">
                  {Object.entries(DESIGN_MODES).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`choice ${designMode === key ? 'selected' : ''}`}
                      onClick={() => {
                        setDesignMode(key);
                        setDirty(true);
                      }}
                    >
                      <b>{label}</b>
                      <small>
                        {key === 'faithful' ? '严格贴合参考图款式与配色' : '保留核心元素并适度拓展细节'}
                      </small>
                    </button>
                  ))}
                </div>
                <Range
                  label="款式还原度"
                  value={fidelity}
                  setValue={(value) => {
                    setFidelity(value);
                    setDirty(true);
                  }}
                />
                <Range
                  label="娃衣结构参考度"
                  value={structure}
                  setValue={(value) => {
                    setStructure(value);
                    setDirty(true);
                  }}
                />
                <Range
                  label="摄影真实感"
                  value={realism}
                  setValue={(value) => {
                    setRealism(value);
                    setDirty(true);
                  }}
                />
              </div>
            </details>
          </section>

          <PreviewPanel
            phase={phase}
            elapsed={elapsed}
            model={model}
            models={availableModels}
            resolution={resolution}
            onResolutionChange={(value) => {
              setResolution(value);
              setDirty(true);
            }}
            aspectRatio={aspectRatio}
            onAspectRatioChange={(value) => {
              setAspectRatio(value);
              setDirty(true);
            }}
            results={results}
            jobs={jobs}
            progress={progress}
            optimizedPrompt={optimizedPrompt}
            onGenerate={generate}
            onRandomGenerate={handleRandomGenerate}
            onModelChange={(value) => {
              setModel(value);
              setDirty(true);
            }}
            onCancel={cancel}
            onOpen={(index) => {
              setPreviewIndex(index);
              setModal('preview');
            }}
            onRetryJob={retryJob}
            onUseAsDollwear={useGeneratedAsDollwear}
            onDownloadAll={downloadAll}
            outputCount={totalOutputCount}
            doll={dollSummaryLabel}
            notify={notify}
            historyBatches={historyBatches}
            activeBatchId={activeBatchId}
            onSelectBatch={selectHistoryBatch}
          />
        </div>
      </main>

      <Toaster position="bottom-center" richColors closeButton />

      {modal === 'help' && (
        <Modal title="使用说明" onClose={() => setModal(null)}>
          <ol className="help-list">
            <li>上传现实穿搭图和娃衣实物图。</li>
            <li>选择输出类型、分辨率和数量。</li>
            <li>按需展开高级设计参数微调还原度与真实感。</li>
            <li>点击生成并在结果组中查看，支持一键设为娃衣参考继续迭代。</li>
          </ol>
        </Modal>
      )}

      {modal === 'preview' && results[previewIndex] && (
        <Modal title="效果预览" className="preview-modal" onClose={() => setModal(null)}>
          <ImagePreview
            results={results}
            index={previewIndex}
            onSelect={setPreviewIndex}
            compareUrl={dollwears[0]?.url || null}
            compareLabel="原娃参考"
            actions={
              <>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => useGeneratedAsDollwear(results[previewIndex], previewIndex)}
                >
                  设为娃衣参考
                </button>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() =>
                    download(
                      results[previewIndex].url,
                      `${projectName}-${OUTPUTS[results[previewIndex].type] || results[previewIndex].type}-${previewIndex + 1}.png`
                    )
                  }
                >
                  下载当前图片
                </button>
              </>
            }
          />
        </Modal>
      )}

      {cropTarget && (
        <ImageCropModal
          image={cropTarget.url}
          title={
            cropTarget.role === 'fashion'
              ? '裁剪现实穿搭参考图'
              : cropTarget.role === 'extra'
                ? '裁剪扩展参考图'
                : '裁剪娃衣实物参考图'
          }
          onCancel={() => setCropTarget(null)}
          onConfirm={handleCropConfirm}
        />
      )}

      {modal === 'assets' && (
        <AssetModal
          assets={assets}
          onClose={() => setModal(null)}
          onUse={useAsset}
          onDelete={deleteAsset}
          onEdit={editAsset}
          onDownload={downloadAsset}
          onToggleFavorite={toggleFavoriteAsset}
          onBatchDelete={batchDeleteAssets}
        />
      )}

      {modal === 'projects' && (
        <ProjectModal
          projects={projects}
          assets={assets}
          loading={projectLoading}
          onClose={() => setModal(null)}
          onOpen={openProject}
          onDelete={deleteProject}
        />
      )}

      {modal === 'admin' && currentUser?.role === 'admin' && (
        <AdminModal
          currentUser={currentUser}
          onClose={() => {
            setModal(null);
            setActiveNav((prev) => (prev === 'admin' ? 'new' : prev));
          }}
          requestConfirm={requestConfirm}
          notify={notify}
          onConfigUpdated={applyPublicConfig}
        />
      )}

      {searchRole && (
        <ImageSearchModal
          defaultRole={searchRole}
          onClose={() => {
            setSearchRole(null);
            setActiveNav((prev) => (prev === 'search' ? 'new' : prev));
          }}
          onSelect={importSearchImage}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        cancelLabel={confirmState?.cancelLabel}
        danger={Boolean(confirmState?.danger)}
        onConfirm={() => resolveConfirm(true)}
        onCancel={() => resolveConfirm(false)}
      />
    </div>
  );
}

function download(url, name = `mini-form-${Date.now()}.png`) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}
