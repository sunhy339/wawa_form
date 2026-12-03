import { useEffect, useMemo, useRef, useState } from 'react';
import { OUTPUTS, getOutputSize } from '../constants/design';

const outputNames = OUTPUTS;

async function readOptimizeStream(response, onDelta) {
  const contentType = response.headers?.get?.('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    const data = await response.json();
    const text = (data?.text || '').trim();
    if (text) onDelta(text, true);
    return text;
  }

  const reader = response.body?.getReader?.();
  if (!reader) throw new Error('优化服务未返回可读取的内容');

  const decoder = new TextDecoder();
  let pending = '';
  let completeText = '';

  const consume = (frame) => {
    const eventName = frame.match(/^event:\s*(.+)$/m)?.[1];
    const data = frame
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n');
    if (!data) return;
    const message = JSON.parse(data);
    if (eventName === 'delta') {
      completeText += message.text || '';
      onDelta(completeText, false);
    } else if (eventName === 'complete') {
      completeText = message.text || completeText;
      onDelta(completeText, true);
    } else if (eventName === 'error') {
      throw new Error(message.error || '提示词优化失败');
    }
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

  return completeText.trim();
}

export function useGeneration({
  prompt,
  model,
  doll,
  outputs,
  count,
  fashion,
  dollwear = null,
  dollwears,
  dollwearMode = 'multi-angle',
  extraRefs = [],
  projectName,
  notify,
  saveAsset,
  resolution = '1K',
  aspectRatio = '1:1',
  autoOptimize = false,
  redesignFromScratch = false,
  maxConcurrency = 3,
  optimizeContext = {},
}) {
  const normalizedDollwears = Array.isArray(dollwears)
    ? dollwears.filter(Boolean)
    : dollwear
      ? [dollwear]
      : [];
  const normalizedExtraRefs = Array.isArray(extraRefs)
    ? extraRefs.filter((item) => Boolean(item?.url))
    : [];
  const [phase, setPhase] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [results, setResults] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizedPrompt, setOptimizedPrompt] = useState('');

  const started = useRef(0);
  const abortRef = useRef(null);
  const optimizeAbortRef = useRef(null);
  const runIdRef = useRef(0);
  const jobsRef = useRef([]);
  const madeRef = useRef([]);
  const lastRunRef = useRef(null);

  useEffect(() => {
    if (phase === 'idle' || phase === 'success' || phase === 'error') return;
    const timer = setInterval(
      () => setElapsed(Math.floor((Date.now() - started.current) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, [phase]);

  const progress = useMemo(() => {
    const counts = {
      total: jobs.length,
      queued: 0,
      generating: 0,
      saving: 0,
      done: 0,
      error: 0,
      completed: 0,
    };
    for (const job of jobs) {
      if (job.status in counts) counts[job.status] += 1;
      if (job.status === 'done' || job.status === 'error') counts.completed += 1;
    }
    return counts;
  }, [jobs]);

  function commitJobs(updater) {
    const next = typeof updater === 'function' ? updater(jobsRef.current) : updater;
    jobsRef.current = next;
    setJobs(next);
  }

  function updateJob(index, patch) {
    commitJobs((current) =>
      current.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  async function toDataUrl(url) {
    if (url.startsWith('data:')) return url;
    const response = await fetch(url);
    if (!response.ok) throw new Error('无法读取生成图片');
    const blob = await response.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function compressForVision(dataUrl, maxEdge = 640, quality = 0.8) {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl;
    if (
      typeof document === 'undefined' ||
      typeof Image === 'undefined' ||
      (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || ''))
    ) {
      return dataUrl;
    }
    return await new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const timer = setTimeout(() => done(dataUrl), 1200);
      const img = new Image();
      img.onload = () => {
        clearTimeout(timer);
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) return done(dataUrl);
          const scale = Math.min(1, maxEdge / Math.max(w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return done(dataUrl);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          done(canvas.toDataURL('image/jpeg', quality));
        } catch {
          done(dataUrl);
        }
      };
      img.onerror = () => {
        clearTimeout(timer);
        done(dataUrl);
      };
      img.src = dataUrl;
    });
  }

  async function runOptimizeRequest(basePrompt, signal) {
    const rawRefs = [
      ...(fashion?.url ? [{ url: fashion.url, role: '服装穿搭参考' }] : []),
      ...normalizedDollwears.slice(0, 2).map((item, idx) => ({
        url: item.url,
        role: normalizedDollwears.length > 1 ? `娃衣实物参考图 ${idx + 1}` : '娃衣实物参考图',
      })),
      ...normalizedExtraRefs.slice(0, 2).map((item) => ({
        url: item.url,
        role: item.role || '扩展参考图',
        note: item.note || '',
      })),
    ];
    const visionRefs = rawRefs.length
      ? await Promise.all(
          rawRefs.map(async (item) => ({
            ...item,
            url: await compressForVision(item.url),
          }))
        )
      : [];

    const response = await fetch('/api/optimize-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: basePrompt,
        description: optimizeContext.description ?? '',
        dollTypeLabel: optimizeContext.dollTypeLabel ?? doll,
        designMode: optimizeContext.designMode ?? 'faithful',
        hasFashion: Boolean(fashion),
        hasDollwear: normalizedDollwears.length > 0,
        dollwearCount: normalizedDollwears.length,
        dollwearMode,
        redesignFromScratch,
        referenceImages: visionRefs,
        stream: true,
      }),
      signal,
    });

    if (!response.ok) {
      let errData = null;
      try {
        errData = await response.json();
      } catch {}
      throw new Error(errData?.error?.message || '提示词优化失败');
    }

    const text = await readOptimizeStream(response, (partial) => {
      if (!signal?.aborted) setOptimizedPrompt(partial);
    });
    if (!text) throw new Error('提示词优化未返回内容');
    return text;
  }

  async function optimizePromptText(overridePrompt) {
    const basePrompt = typeof overridePrompt === 'string' ? overridePrompt : prompt;
    if (!basePrompt && !fashion) {
      notify('请上传穿搭参考图或填写描述');
      return null;
    }

    optimizeAbortRef.current?.abort();
    const controller = new AbortController();
    optimizeAbortRef.current = controller;
    setOptimizing(true);
    setOptimizedPrompt('');

    try {
      const text = await runOptimizeRequest(basePrompt, controller.signal);
      if (controller.signal.aborted) return null;
      setOptimizedPrompt(text);
      return text;
    } catch (error) {
      if (!controller.signal.aborted && error?.name !== 'AbortError') {
        notify(error.message || '提示词优化失败');
      }
      return null;
    } finally {
      if (optimizeAbortRef.current === controller) {
        optimizeAbortRef.current = null;
        setOptimizing(false);
      }
    }
  }

  async function cancel() {
    runIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    optimizeAbortRef.current?.abort();
    optimizeAbortRef.current = null;
    setOptimizing(false);
    setPhase('error');
    notify('已取消生成');
  }

  async function generate(overrideOptions) {
    const opts =
      overrideOptions && typeof overrideOptions === 'object' && !('nativeEvent' in overrideOptions)
        ? overrideOptions
        : {};
    const wantsRedesignRedraw =
      !opts.ignoreReferences &&
      !fashion &&
      normalizedDollwears.length > 0 &&
      (redesignFromScratch ||
        /类似|仿照|不能完全一样|不要一样|改款|新一套|换一套|衍生|重新设计/.test(
          String(optimizeContext.description || '')
        ));
    const ignoreReferences = Boolean(opts.ignoreReferences) || wantsRedesignRedraw;
    const basePrompt = typeof opts.promptOverride === 'string' && opts.promptOverride.trim()
      ? opts.promptOverride.trim()
      : prompt;

    if (!ignoreReferences && !fashion && !basePrompt && !normalizedExtraRefs.length) {
      return notify('请上传穿搭参考图或填写描述');
    }
    const selectedOutputs = outputs.filter((item) => item !== 'selected');
    if (!selectedOutputs.length) return notify('请至少选择一种输出类型');

    const isPerDoll = !ignoreReferences && dollwearMode === 'per-doll' && normalizedDollwears.length > 1;
    const extraRefUrls = ignoreReferences
      ? []
      : normalizedExtraRefs.map((item) => item.url).filter(Boolean);
    const sharedReferenceImages = ignoreReferences
      ? []
      : [
          fashion?.url,
          ...normalizedDollwears.map((item) => item?.url),
          ...extraRefUrls,
        ].filter(Boolean);
    const previousResults = results;
    const runId = ++runIdRef.current;
    abortRef.current?.abort();
    optimizeAbortRef.current?.abort();

    const controller = new AbortController();
    abortRef.current = controller;
    setElapsed(0);
    started.current = Date.now();

    const shouldRunVisionOptimize =
      !opts.skipOptimize &&
      (autoOptimize || (wantsRedesignRedraw && !optimizedPrompt.trim()));

    let activePrompt =
      !opts.promptOverride && !shouldRunVisionOptimize && optimizedPrompt.trim()
        ? optimizedPrompt.trim()
        : basePrompt;
    if (shouldRunVisionOptimize) {
      setPhase('optimizing');
      setOptimizing(true);
      setOptimizedPrompt('');
      try {
        const text = await runOptimizeRequest(basePrompt, controller.signal);
        if (runId !== runIdRef.current || controller.signal.aborted) return;
        activePrompt = text;
        setOptimizedPrompt(text);
      } catch (error) {
        if (runId !== runIdRef.current || controller.signal.aborted || error?.name === 'AbortError') {
          return;
        }
        notify(`提示词优化失败，已使用原始提示词继续：${error.message || '优化失败'}`);
      } finally {
        if (runId === runIdRef.current) setOptimizing(false);
      }
    }

    if (runId !== runIdRef.current || controller.signal.aborted) return;

    const resolvedSize = getOutputSize(resolution, aspectRatio);
    setPhase('preparing');

    const jobSpecs = [];
    if (isPerDoll) {
      for (let dIndex = 0; dIndex < normalizedDollwears.length; dIndex++) {
        const dollItem = normalizedDollwears[dIndex];
        const dollName = dollItem?.name || `娃衣 ${dIndex + 1}`;
        const jobReferenceImages = [fashion?.url, dollItem?.url, ...extraRefUrls].filter(Boolean);
        for (let round = 0; round < count; round++) {
          for (const type of selectedOutputs) {
            const index = jobSpecs.length;
            jobSpecs.push({
              id: `${runId}-${index}-${type}-${dIndex}-${round}`,
              index,
              round,
              type,
              dollIndex: dIndex,
              dollName,
              referenceImages: jobReferenceImages,
              status: 'queued',
              url: '',
              saved: null,
              error: null,
            });
          }
        }
      }
    } else {
      for (let round = 0; round < count; round++) {
        for (const type of selectedOutputs) {
          const index = jobSpecs.length;
          jobSpecs.push({
            id: `${runId}-${index}-${type}-${round}`,
            index,
            round,
            type,
            dollIndex: null,
            dollName: '',
            referenceImages: sharedReferenceImages,
            status: 'queued',
            url: '',
            saved: null,
            error: null,
          });
        }
      }
    }

    const made = Array(jobSpecs.length);
    madeRef.current = made;
    commitJobs(jobSpecs);
    lastRunRef.current = {
      runId,
      prompt: activePrompt,
      model,
      resolution,
      aspectRatio,
      size: resolvedSize,
      count,
      referenceImages: sharedReferenceImages,
      projectName,
    };

    let hasNewResults = false;
    const failures = [];
    const saveTasks = [];
    setPhase('generating');

    const compressedRefCache = new Map();
    const prepareReferenceImages = async (refs) => {
      if (!refs?.length) return [];
      return await Promise.all(
        refs.map(async (refUrl) => {
          if (!refUrl || typeof refUrl !== 'string' || !refUrl.startsWith('data:image/')) {
            return refUrl;
          }
          if (!compressedRefCache.has(refUrl)) {
            compressedRefCache.set(refUrl, await compressForVision(refUrl, 1280, 0.88));
          }
          return compressedRefCache.get(refUrl);
        })
      );
    };

    const isJsdomEnv =
      typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    const runSingleJob = async (index) => {
      const job = jobSpecs[index];
      if (controller.signal.aborted || runId !== runIdRef.current) return;
      updateJob(index, { status: 'generating', error: null });

      try {
        const needsCompression =
          !isJsdomEnv &&
          job.referenceImages.some((u) => typeof u === 'string' && u.startsWith('data:image/'));
        const preparedRefs = needsCompression
          ? await prepareReferenceImages(job.referenceImages)
          : job.referenceImages;
        if (controller.signal.aborted || runId !== runIdRef.current) return;

        const response = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            resolution,
            aspectRatio,
            size: resolvedSize,
            prompt: `${activePrompt} Output type: ${job.type}. Generate variation ${job.round + 1} of ${count} for this output type.`,
            referenceImages: preparedRefs,
          }),
          signal: controller.signal,
        });
        const data = await response.json();
        const item = data?.data?.[0];
        const url = item?.url || (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : '');
        if (!response.ok || !url) throw new Error(data?.error?.message || '生成失败');
        if (controller.signal.aborted || runId !== runIdRef.current) return;

        made[index] = {
          url,
          type: job.type,
          saved: null,
          ...(job.dollName ? { dollName: job.dollName } : {}),
        };
        hasNewResults = true;
        setResults(jobSpecs.map((_, jobIndex) => made[jobIndex]).filter(Boolean));
        updateJob(index, { status: 'saving', url, saved: null, error: null });

        // Persist to asset library in background so the generation worker slot is freed immediately
        const persistTask = (async () => {
          let asset = null;
          try {
            let payloadUrl = url;
            try {
              payloadUrl = await toDataUrl(url);
            } catch {
              payloadUrl = url;
            }
            if (!controller.signal.aborted && runId === runIdRef.current) {
              const assetName = job.dollName
                ? `${projectName} · ${job.dollName} · ${outputNames[job.type]} · 第${job.round + 1}张`
                : `${projectName} · ${outputNames[job.type]} · 第${job.round + 1}张`;
              asset = await saveAsset(payloadUrl, 'generated', assetName);
            }
          } catch {}

          if (controller.signal.aborted || runId !== runIdRef.current) return;
          const isSaved = Boolean(asset);
          made[index].saved = isSaved;
          if (asset?.id) made[index].assetId = asset.id;
          setResults(jobSpecs.map((_, jobIndex) => made[jobIndex]).filter(Boolean));
          updateJob(index, { status: 'done', url, saved: isSaved, error: null });
        })();
        saveTasks.push(persistTask);
      } catch (error) {
        if (controller.signal.aborted || runId !== runIdRef.current || error?.name === 'AbortError') {
          return;
        }
        failures.push(error);
        updateJob(index, { status: 'error', error: error.message || '生成失败' });
      }
    };

    const concurrency = Math.max(1, Number(maxConcurrency) || 3);
    const workerCount = Math.min(concurrency, jobSpecs.length);
    let nextIndex = 0;
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIndex < jobSpecs.length) {
        if (controller.signal.aborted || runId !== runIdRef.current) return;
        const currentIndex = nextIndex++;
        await runSingleJob(currentIndex);
      }
    });

    await Promise.all(workers);
    await Promise.all(saveTasks);

    if (runId !== runIdRef.current || controller.signal.aborted) return;

    if (failures.length && !hasNewResults) setResults(previousResults);
    const ready = made.filter(Boolean);
    const saved = ready.filter((item) => item.saved).length;
    setPhase(failures.length ? 'error' : 'success');

    if (failures.length) {
      notify(
        ready.length
          ? `已生成 ${ready.length}/${jobSpecs.length} 张图片，${saved} 张已保存；${failures[0]?.message || '部分图片生成失败'}`
          : failures[0]?.message || '生成失败'
      );
    } else {
      notify(
        saved === ready.length
          ? `已生成 ${ready.length} 张图片，已保存到资产库`
          : `已生成 ${ready.length} 张图片，其中 ${ready.length - saved} 张未保存到资产库`
      );
    }

    if (abortRef.current === controller) abortRef.current = null;
  }

  async function retryJob(index) {
    const job = jobsRef.current[index];
    const run = lastRunRef.current;
    if (!job || !run || job.status === 'generating' || job.status === 'saving') return;

    const controller = new AbortController();
    abortRef.current = controller;
    const currentRunId = runIdRef.current;
    updateJob(index, { status: 'generating', error: null });

    try {
      const preparedRefs = await Promise.all(
        (job.referenceImages || run.referenceImages || []).map((refUrl) =>
          refUrl && typeof refUrl === 'string' && refUrl.startsWith('data:image/')
            ? compressForVision(refUrl, 1280, 0.88)
            : refUrl
        )
      );
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: run.model,
          resolution: run.resolution,
          aspectRatio: run.aspectRatio,
          size: run.size,
          prompt: `${run.prompt} Output type: ${job.type}. Generate variation ${job.round + 1} of ${run.count} for this output type.`,
          referenceImages: preparedRefs,
        }),
        signal: controller.signal,
      });
      const data = await response.json();
      const item = data?.data?.[0];
      const url = item?.url || (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : '');
      if (!response.ok || !url) throw new Error(data?.error?.message || '生成失败');
      if (controller.signal.aborted || currentRunId !== runIdRef.current) return;

      madeRef.current[index] = {
        url,
        type: job.type,
        saved: null,
        ...(job.dollName ? { dollName: job.dollName } : {}),
      };
      setResults(jobsRef.current.map((_, jobIndex) => madeRef.current[jobIndex]).filter(Boolean));
      updateJob(index, { status: 'saving', url, saved: null, error: null });

      let asset = null;
      try {
        const dataUrl = await toDataUrl(url);
        if (!controller.signal.aborted && currentRunId === runIdRef.current) {
          const assetName = job.dollName
            ? `${run.projectName} · ${job.dollName} · ${outputNames[job.type]} · 第${job.round + 1}张`
            : `${run.projectName} · ${outputNames[job.type]} · 第${job.round + 1}张`;
          asset = await saveAsset(dataUrl, 'generated', assetName);
        }
      } catch {}

      if (controller.signal.aborted || currentRunId !== runIdRef.current) return;
      const isSaved = Boolean(asset);
      madeRef.current[index].saved = isSaved;
      if (asset?.id) madeRef.current[index].assetId = asset.id;
      setResults(jobsRef.current.map((_, jobIndex) => madeRef.current[jobIndex]).filter(Boolean));
      updateJob(index, { status: 'done', url, saved: isSaved, error: null });

      const hasRemainingErrors = jobsRef.current.some((item) => item.status === 'error');
      const hasRunning = jobsRef.current.some(
        (item) => item.status === 'queued' || item.status === 'generating' || item.status === 'saving'
      );
      if (!hasRemainingErrors && !hasRunning) setPhase('success');

      notify(isSaved ? '单张重试成功，已保存到资产库' : '单张重试成功，但未保存到资产库');
    } catch (error) {
      if (controller.signal.aborted || currentRunId !== runIdRef.current || error?.name === 'AbortError') {
        return;
      }
      updateJob(index, { status: 'error', error: error.message || '重试失败' });
      setPhase('error');
      notify(error.message || '重试失败');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  return {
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
  };
}
