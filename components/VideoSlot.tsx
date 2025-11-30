import React, { useState, useRef, useEffect } from 'react';
import { LoopRegion } from '../types';
import { generateId, getRandomColor, formatTime } from '../utils';
import Timeline from './Timeline';
import { PlayIcon, PauseIcon, UploadIcon, PlusIcon, TrashIcon, VolumeIcon, VolumeMuteIcon, LoopIcon, RepeatIcon, PipIcon, ResizeIcon, DownloadIcon, CodeIcon, XIcon, CloseIcon, RefreshIcon } from './Icons';

interface VideoSlotProps {
    id: string;
    onRemove: (id: string) => void;
}

const VideoSlot: React.FC<VideoSlotProps> = ({ id, onRemove }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Estado
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  
  const [regions, setRegions] = useState<LoopRegion[]>([]);
  const [activeLoopId, setActiveLoopId] = useState<string | null>(null);
  
  // Estado Loop Global
  const [isGlobalLoop, setIsGlobalLoop] = useState(false); 
  const [globalRange, setGlobalRange] = useState({ start: 0, end: 0 });

  // Estados para Video Flotante (PiP)
  const [isFloating, setIsFloating] = useState(false);
  const [floatPosition, setFloatPosition] = useState({ x: 40, y: 40 });
  const [floatSize, setFloatSize] = useState({ width: 400, height: 225 });

  // Estado Modal Exportar
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportScript, setExportScript] = useState('');

  // Refs para lógica de loop
  const regionsRef = useRef<LoopRegion[]>([]);
  const activeLoopIdRef = useRef<string | null>(null); 
  const isReversingRef = useRef(false);
  const completedRegionsRef = useRef<Set<string>>(new Set());
  const loopCountRef = useRef<number>(0);
  const virtualTimeRef = useRef<number>(0);
  const globalRangeRef = useRef({ start: 0, end: 0 });

  // Ref para interacción de drag/resize
  const dragRef = useRef<{ 
    isDragging: boolean; 
    isResizing: boolean; 
    startX: number; 
    startY: number; 
    initialPos: { x: number; y: number }; 
    initialSize: { width: number; height: number };
  }>({ 
    isDragging: false, 
    isResizing: false, 
    startX: 0, 
    startY: 0, 
    initialPos: { x: 0, y: 0 }, 
    initialSize: { width: 0, height: 0 } 
  });

  // Sincronizar referencias
  useEffect(() => {
    regionsRef.current = regions;
  }, [regions]);
  
  useEffect(() => {
    globalRangeRef.current = globalRange;
  }, [globalRange]);

  // Manejo de eventos globales para Drag & Resize (PiP)
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (dragRef.current.isDragging) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        setFloatPosition({
          x: dragRef.current.initialPos.x + dx,
          y: dragRef.current.initialPos.y + dy
        });
      }
      if (dragRef.current.isResizing) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        setFloatSize({
          width: Math.max(200, dragRef.current.initialSize.width + dx),
          height: Math.max(150, dragRef.current.initialSize.height + dy)
        });
      }
    };

    const handlePointerUp = () => {
      dragRef.current.isDragging = false;
      dragRef.current.isResizing = false;
    };

    if (isFloating) {
        window.addEventListener('pointermove', handlePointerMove);
        window.addEventListener('pointerup', handlePointerUp);
    }
    return () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isFloating]);

  const setSyncedActiveLoopId = (id: string | null) => {
      setActiveLoopId(id);
      activeLoopIdRef.current = id;
  };

  const handleGlobalLoopReset = () => {
      if (!videoRef.current) return;
      const startPos = globalRangeRef.current.start;
      completedRegionsRef.current.clear();
      loopCountRef.current = 0;
      setSyncedActiveLoopId(null);
      isReversingRef.current = false;
      
      videoRef.current.currentTime = startPos;
      videoRef.current.muted = false;
      videoRef.current.playbackRate = 1;
      
      setCurrentTime(startPos);
      virtualTimeRef.current = startPos;
      videoRef.current.play().catch(console.error);
      setIsPlaying(true);
  };

  // EXPORT LOGIC
  const generateFFmpegScript = () => {
    const inputFilename = videoFile ? videoFile.name : 'video.mp4';
    const outputFilename = `loopmaster_export_${id.substring(0,4)}_${Date.now()}.mp4`;
    const gStart = isGlobalLoop ? globalRange.start : 0;
    const gEnd = isGlobalLoop ? globalRange.end : duration;

    const sortedRegions = [...regions]
        .filter(r => r.end > gStart && r.start < gEnd)
        .sort((a, b) => a.start - b.start);

    interface Segment { type: 'normal' | 'loop_fwd' | 'loop_rev'; start: number; end: number; speed?: number; }
    let timelineSegments: Segment[] = [];
    let cursor = gStart;

    sortedRegions.forEach(region => {
        if (region.start > cursor) {
            timelineSegments.push({ type: 'normal', start: cursor, end: region.start });
        }
        const loopSpeed = region.playbackRate || 1.0;
        for (let i = 0; i < region.targetLoops; i++) {
            timelineSegments.push({ type: 'loop_fwd', start: region.start, end: region.end, speed: loopSpeed });
            timelineSegments.push({ type: 'loop_rev', start: region.start, end: region.end, speed: loopSpeed });
        }
        cursor = region.start;
    });

    if (cursor < gEnd) {
        timelineSegments.push({ type: 'normal', start: cursor, end: gEnd });
    }

    let filterComplex = '';
    let concatInputs = '';
    timelineSegments.forEach((seg, i) => {
        let vFilter = `[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS`;
        if (seg.speed && seg.speed !== 1) vFilter += `,setpts=(1/${seg.speed})*PTS`;
        if (seg.type === 'loop_rev') vFilter += `,reverse`;
        filterComplex += `${vFilter}[v${i}];`;

        let aFilter = `[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS`;
        if (seg.speed && seg.speed !== 1) aFilter += `,atempo=${seg.speed}`;
        if (seg.type === 'loop_rev') aFilter += `,volume=0`;
        filterComplex += `${aFilter}[a${i}];`;
        
        concatInputs += `[v${i}][a${i}]`;
    });
    filterComplex += `${concatInputs}concat=n=${timelineSegments.length}:v=1:a=1[outv][outa]`;

    const scriptContent = `ffmpeg -i "${inputFilename}" -filter_complex "${filterComplex}" -map "[outv]" -map "[outa]" "${outputFilename}"`;
    setExportScript(scriptContent);
    setShowExportModal(true);
  };

  const downloadScript = (ext: 'bat' | 'sh') => {
      const blob = new Blob([exportScript], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `render_video_${id}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
  };

  // Lógica de Bucle
  useEffect(() => {
    let rafId: number;
    let lastFrameTime = performance.now();
    let lastVideoUpdateTime = 0;

    const loop = () => {
      const now = performance.now();
      const dt = (now - lastFrameTime) / 1000;
      lastFrameTime = now;

      if (!videoRef.current) return;
      if (isScrubbing) {
          if (isPlaying) rafId = requestAnimationFrame(loop);
          return;
      }

      const currentRealTime = videoRef.current.currentTime;
      const displayTime = isReversingRef.current ? virtualTimeRef.current : currentRealTime;
      setCurrentTime(displayTime);
      const timeToCheck = displayTime;
      const sortedRegions = [...regionsRef.current].sort((a, b) => a.start - b.start);

      // Limpieza
      completedRegionsRef.current.forEach(id => {
        const r = sortedRegions.find(reg => reg.id === id);
        if (r) {
            if (timeToCheck < r.start - 2 || timeToCheck > r.end + 2) completedRegionsRef.current.delete(id);
        } else {
            completedRegionsRef.current.delete(id);
        }
      });

      // Detectar Región
      let activeRegion: LoopRegion | undefined = undefined;
      if (activeLoopIdRef.current) activeRegion = sortedRegions.find(r => r.id === activeLoopIdRef.current);
      if (!activeRegion) activeRegion = sortedRegions.find(r => timeToCheck >= r.start && timeToCheck <= r.end && !completedRegionsRef.current.has(r.id));
      if (!activeRegion && !isReversingRef.current) activeRegion = sortedRegions.find(r => timeToCheck > r.end && timeToCheck < (r.end + 0.5) && !completedRegionsRef.current.has(r.id));

      if (activeRegion) {
        const currentSpeed = activeRegion.playbackRate || 1;
        if (!isReversingRef.current && !videoRef.current.paused) {
            if (videoRef.current.playbackRate !== currentSpeed) videoRef.current.playbackRate = currentSpeed;
        }

        if (activeLoopIdRef.current !== activeRegion.id) {
            setSyncedActiveLoopId(activeRegion.id);
            loopCountRef.current = 0;
            isReversingRef.current = false;
        }

        if (isReversingRef.current) {
            virtualTimeRef.current = Math.max(0, virtualTimeRef.current - (dt * currentSpeed));
            if (now - lastVideoUpdateTime > 60) {
                if (!videoRef.current.seeking) {
                    videoRef.current.currentTime = virtualTimeRef.current;
                    lastVideoUpdateTime = now;
                }
            }

            if (virtualTimeRef.current <= activeRegion.start) {
                loopCountRef.current += 1;
                if (loopCountRef.current >= activeRegion.targetLoops) {
                    completedRegionsRef.current.add(activeRegion.id);
                    setSyncedActiveLoopId(null);
                    isReversingRef.current = false;
                    videoRef.current.muted = false;
                    videoRef.current.playbackRate = 1; 
                    videoRef.current.currentTime = activeRegion.start; 
                    videoRef.current.play().catch(() => {});
                } else {
                    isReversingRef.current = false;
                    videoRef.current.muted = false;
                    videoRef.current.currentTime = activeRegion.start;
                    videoRef.current.play().catch(() => {});
                }
            }
        } else {
            if (timeToCheck >= activeRegion.end) {
                if (!completedRegionsRef.current.has(activeRegion.id)) {
                    isReversingRef.current = true;
                    virtualTimeRef.current = activeRegion.end;
                    videoRef.current.pause(); 
                    videoRef.current.muted = true;
                    lastVideoUpdateTime = now; 
                }
            } else {
                if (videoRef.current.paused && isPlaying && !isReversingRef.current && !videoRef.current.ended) {
                    videoRef.current.play().catch(() => {});
                }
            }
        }
      } else {
          if (videoRef.current.playbackRate !== 1) videoRef.current.playbackRate = 1;
          if (activeLoopIdRef.current) setSyncedActiveLoopId(null);
          if (isReversingRef.current) {
              isReversingRef.current = false;
              videoRef.current.muted = false;
          }
          if (isGlobalLoop) {
              if (timeToCheck >= globalRangeRef.current.end - 0.05) {
                 handleGlobalLoopReset();
                 rafId = requestAnimationFrame(loop);
                 return; 
              }
              if (timeToCheck < globalRangeRef.current.start - 0.5) {
                   handleGlobalLoopReset();
                   rafId = requestAnimationFrame(loop);
                   return;
              }
          }
      }

      if (isPlaying) rafId = requestAnimationFrame(loop);
    };

    if (isPlaying) rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isGlobalLoop, isScrubbing]); 

  const loadVideoFromFile = (file: File) => {
    setVideoFile(file);
    const url = URL.createObjectURL(file);
    setVideoSrc(url);
    setRegions([]);
    completedRegionsRef.current.clear();
    loopCountRef.current = 0;
    setCurrentTime(0);
    setIsPlaying(false);
    setSyncedActiveLoopId(null);
    isReversingRef.current = false;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadVideoFromFile(file);
  };

  const clearVideo = () => {
    setVideoSrc(null);
    setVideoFile(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setRegions([]);
    setSyncedActiveLoopId(null);
    setIsGlobalLoop(false);
    setIsFloating(false);
    
    // Reset refs
    completedRegionsRef.current.clear();
    loopCountRef.current = 0;
    activeLoopIdRef.current = null;
    isReversingRef.current = false;
    virtualTimeRef.current = 0;
    
    if (fileInputRef.current) {
        fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => { e.preventDefault(); setIsDraggingFile(true); };
  const handleDragLeave = (e: React.DragEvent) => { e.preventDefault(); setIsDraggingFile(false); };
  const handleDrop = (e: React.DragEvent) => {
      e.preventDefault();
      setIsDraggingFile(false);
      const file = e.dataTransfer.files?.[0];
      if (file && file.type.startsWith('video/')) loadVideoFromFile(file);
  };

  const onPlay = () => setIsPlaying(true);
  const onPause = () => {
    if (isReversingRef.current) return;
    if (videoRef.current && videoRef.current.ended && isGlobalLoop) return;
    setIsPlaying(false);
  };
  const onLoadedMetadata = () => {
    if (videoRef.current) {
        const d = videoRef.current.duration;
        setDuration(d);
        setGlobalRange({ start: 0, end: d });
    }
  };
  const onEnded = () => {
    if (isGlobalLoop) { handleGlobalLoopReset(); return; }
    setIsPlaying(false);
    setSyncedActiveLoopId(null);
    isReversingRef.current = false;
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
        setIsPlaying(false);
        videoRef.current.pause();
        isReversingRef.current = false;
        videoRef.current.muted = false;
    } else {
        setIsPlaying(true);
        videoRef.current.play().catch(() => {});
    }
  };

  const handleSeek = (time: number) => {
    if (videoRef.current) {
      let targetTime = time;
      if (isGlobalLoop) {
          if (time < globalRange.start) targetTime = globalRange.start;
          if (time > globalRange.end) targetTime = globalRange.end;
      }
      videoRef.current.currentTime = targetTime;
      setCurrentTime(targetTime);
      virtualTimeRef.current = targetTime;
      isReversingRef.current = false;
      videoRef.current.muted = false;
      loopCountRef.current = 0;
      completedRegionsRef.current.forEach(id => {
          const region = regionsRef.current.find(r => r.id === id);
          if (region && (targetTime < region.start || targetTime > region.end)) completedRegionsRef.current.delete(id);
      });
      setSyncedActiveLoopId(null);
    }
  };

  const addRegion = () => {
    if (!videoRef.current) return;
    const start = Math.max(0, currentTime);
    const end = Math.min(duration, start + 3); 
    if (start >= duration) return;
    const newRegion: LoopRegion = {
      id: generateId(),
      start,
      end,
      targetLoops: 1, 
      playbackRate: 1.0, 
      color: getRandomColor()
    };
    setRegions(prev => [...prev, newRegion]);
    setSyncedActiveLoopId(newRegion.id);
  };

  const updateRegion = (id: string, start: number, end: number) => {
    setRegions(prev => prev.map(r => r.id === id ? { ...r, start, end } : r));
    completedRegionsRef.current.delete(id);
  };
  const updateGlobalRange = (start: number, end: number) => setGlobalRange({ start, end });
  const updateRegionLoops = (id: string, count: number) => {
    setRegions(prev => prev.map(r => r.id === id ? { ...r, targetLoops: count } : r));
    completedRegionsRef.current.delete(id);
  };
  const updateRegionSpeed = (id: string, speed: number) => setRegions(prev => prev.map(r => r.id === id ? { ...r, playbackRate: speed } : r));
  const removeRegion = (id: string) => {
    setRegions(prev => prev.filter(r => r.id !== id));
    completedRegionsRef.current.delete(id);
    if (activeLoopId === id) setSyncedActiveLoopId(null);
  };

  const handleDragStart = (e: React.PointerEvent) => {
    if (!isFloating) return;
    e.preventDefault();
    dragRef.current = {
        isDragging: true, isResizing: false, startX: e.clientX, startY: e.clientY,
        initialPos: { ...floatPosition }, initialSize: { ...floatSize }
    };
  };
  const handleResizeStart = (e: React.PointerEvent) => {
    if (!isFloating) return;
    e.preventDefault(); e.stopPropagation();
    dragRef.current = {
        isDragging: false, isResizing: true, startX: e.clientX, startY: e.clientY,
        initialPos: { ...floatPosition }, initialSize: { ...floatSize }
    };
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVolume = parseFloat(e.target.value);
    setVolume(newVolume);
    if (videoRef.current) videoRef.current.volume = newVolume;
  };

  return (
    <div className="flex flex-col h-[750px] bg-black border border-zinc-800 rounded-2xl overflow-hidden relative shadow-2xl">
      {/* EXPORT MODAL */}
      {showExportModal && (
          <div className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl max-w-2xl w-full flex flex-col max-h-[90vh]">
                  <div className="flex justify-between items-center p-4 border-b border-zinc-800">
                      <h3 className="text-xl font-bold text-white flex items-center gap-2">
                          <CodeIcon /> Exportar Script FFmpeg
                      </h3>
                      <button onClick={() => setShowExportModal(false)} className="text-gray-400 hover:text-white">
                          <XIcon />
                      </button>
                  </div>
                  <div className="p-6 flex-1 overflow-y-auto">
                      <p className="text-sm text-gray-400 mb-4">Descarga el script para generar el video final.</p>
                      <div className="bg-black p-4 rounded-lg border border-zinc-800 font-mono text-xs text-green-400 overflow-x-auto whitespace-pre-wrap">
                          {exportScript}
                      </div>
                  </div>
                  <div className="p-4 border-t border-zinc-800 flex justify-end gap-3 bg-zinc-950/50 rounded-b-xl">
                      <button onClick={() => downloadScript('bat')} className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-md text-sm font-medium transition-colors flex items-center gap-2"><DownloadIcon /> Windows (.bat)</button>
                      <button onClick={() => downloadScript('sh')} className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-md text-sm font-medium transition-colors flex items-center gap-2"><DownloadIcon /> Mac/Linux (.sh)</button>
                  </div>
              </div>
          </div>
      )}

      {/* SLOT HEADER */}
      <div className="p-3 bg-zinc-950 border-b border-zinc-900 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
              <span className="text-xs font-mono font-bold text-zinc-600 bg-zinc-900 px-2 py-1 rounded">SLOT {id.toUpperCase().substring(0,4)}</span>
              {videoSrc && <span className="text-xs font-bold text-cyan-500 truncate max-w-[200px]">{videoFile?.name}</span>}
          </div>
          <div className="flex items-center gap-2">
            {!videoSrc ? (
                 <button onClick={() => fileInputRef.current?.click()} className="text-[10px] font-bold bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-500 flex items-center gap-1">
                     <UploadIcon /> CARGAR VIDEO
                 </button>
            ) : (
                 <>
                    <button onClick={generateFFmpegScript} className="text-[10px] font-bold bg-zinc-800 text-cyan-400 border border-zinc-700 px-3 py-1 rounded hover:bg-zinc-700 flex items-center gap-1">
                        <DownloadIcon /> EXPORTAR
                    </button>
                    <button onClick={clearVideo} className="text-[10px] font-bold bg-zinc-800 text-zinc-400 border border-zinc-700 px-3 py-1 rounded hover:bg-zinc-700 hover:text-white flex items-center gap-1" title="Limpiar y cargar nuevo video">
                        <RefreshIcon /> LIMPIAR
                    </button>
                 </>
            )}
            <button onClick={() => onRemove(id)} className="text-zinc-500 hover:text-red-500 transition"><CloseIcon /></button>
          </div>
          <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept="video/*" className="hidden" />
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative bg-black">
        {/* Left: Player Area */}
        <div className="flex-1 flex flex-col relative p-4 overflow-y-auto custom-scrollbar">
          <div className="relative">
              {isFloating && (
                  <div className="w-full aspect-video bg-zinc-900/30 rounded-xl border-2 border-dashed border-zinc-800 flex items-center justify-center mb-6">
                      <span className="text-zinc-600 text-sm flex items-center gap-2 font-mono"><PipIcon /> FLOTANTE</span>
                  </div>
              )}
              <div 
                className={`bg-black rounded-xl overflow-hidden shadow-2xl ring-1 ring-zinc-800 group transition-shadow ${isFloating ? 'fixed z-50 cursor-move border border-zinc-600 shadow-blue-900/20' : 'relative w-full aspect-video mb-6'} ${isDraggingFile ? 'ring-4 ring-blue-500' : ''}`}
                style={isFloating ? { left: floatPosition.x, top: floatPosition.y, width: floatSize.width, height: floatSize.height } : {}}
                onPointerDown={handleDragStart}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                {videoSrc ? (
                <video ref={videoRef} src={videoSrc} className="w-full h-full object-contain pointer-events-none bg-zinc-950" onPlay={onPlay} onPause={onPause} onLoadedMetadata={onLoadedMetadata} onEnded={onEnded} />
                ) : (
                <div className={`absolute inset-0 flex flex-col items-center justify-center pointer-events-auto transition-colors ${isDraggingFile ? 'bg-blue-900/20 text-blue-400' : 'bg-zinc-900/20 text-zinc-600'}`}>
                    <UploadIcon />
                    <p className="mt-4 font-mono text-sm">{isDraggingFile ? 'SUELTA AQUÍ' : 'ARRASTRA UN VIDEO'}</p>
                </div>
                )}
                {videoSrc && <div className="absolute inset-0 z-10" onPointerUp={() => { if (!dragRef.current.isDragging && !dragRef.current.isResizing) togglePlay(); }} />}
                {activeLoopId && isPlaying && <div className="absolute top-4 right-4 z-20 bg-black/80 backdrop-blur-md px-3 py-1 rounded-full text-[10px] font-bold font-mono border border-cyan-500/50 text-cyan-400 shadow-cyan-500/20">{isReversingRef.current ? '↺ REVERSA' : '↻ LOOP'}</div>}
                {isGlobalLoop && isPlaying && !activeLoopId && <div className="absolute top-4 right-4 z-20 bg-amber-950/80 backdrop-blur-md px-3 py-1 rounded-full text-[10px] font-bold font-mono border border-amber-500/50 text-amber-500">∞ GLOBAL</div>}
                {videoSrc && !isPlaying && <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none"><div className="p-4 bg-white/5 rounded-full backdrop-blur-md border border-white/10 shadow-2xl group-hover:scale-110 transition-transform"><PlayIcon /></div></div>}
                {isFloating && <div className="absolute bottom-0 right-0 w-8 h-8 z-30 cursor-se-resize flex items-end justify-end p-1 text-white/50 hover:text-white" onPointerDown={handleResizeStart}><ResizeIcon /></div>}
            </div>
          </div>

          <div className="space-y-4 pb-12">
             <div className="bg-zinc-900/50 p-1 rounded-2xl border border-zinc-800 shadow-xl">
                <div className="bg-zinc-950/80 p-3 rounded-xl border border-zinc-800/50">
                    <div className="flex justify-between items-end mb-2">
                        <span className="text-[10px] font-mono text-cyan-500/80 font-bold">{formatTime(currentTime)} / {formatTime(duration)}</span>
                        <button onClick={addRegion} disabled={!videoSrc} className="text-[10px] font-bold flex items-center gap-1 bg-zinc-800 hover:bg-zinc-700 px-2 py-1 rounded-full text-cyan-400 transition disabled:opacity-50 border border-cyan-900/30"><PlusIcon /> MARCADOR</button>
                    </div>
                    <Timeline duration={duration} currentTime={currentTime} regions={regions} onSeek={handleSeek} onUpdateRegion={updateRegion} onSelectRegion={(id) => handleSeek(regions.find(r => r.id === id)?.start || 0)} activeLoopId={activeLoopId} isGlobalLoop={isGlobalLoop} globalRange={globalRange} onUpdateGlobalRange={updateGlobalRange} onScrubStart={() => setIsScrubbing(true)} onScrubEnd={() => setIsScrubbing(false)} />
                </div>
             </div>

             <div className="flex items-center justify-between bg-zinc-900/50 p-3 rounded-2xl border border-zinc-800 flex-wrap gap-3 shadow-lg">
                <div className="flex items-center gap-3">
                    <button onClick={togglePlay} disabled={!videoSrc} className="p-3 bg-blue-600 hover:bg-blue-500 rounded-full text-white shadow-lg disabled:opacity-50 active:scale-95"><PlayIcon /></button>
                    <div className="h-6 w-px bg-zinc-800"></div>
                    <button onClick={() => setIsGlobalLoop(!isGlobalLoop)} disabled={!videoSrc} className={`p-2 rounded-lg transition-all flex items-center gap-2 border ${isGlobalLoop ? 'text-amber-400 bg-amber-950/40 border-amber-500/30' : 'text-zinc-500 border-transparent hover:text-zinc-300'}`}><RepeatIcon /></button>
                     <button onClick={() => setIsFloating(!isFloating)} disabled={!videoSrc} className={`p-2 rounded-lg transition-all flex items-center gap-2 border ${isFloating ? 'text-cyan-400 bg-cyan-950/40 border-cyan-500/30' : 'text-zinc-500 border-transparent hover:text-zinc-300'}`}><PipIcon /></button>
                    <div className="h-6 w-px bg-zinc-800"></div>
                    <div className="flex items-center gap-2 group bg-zinc-950 p-1.5 rounded-lg border border-zinc-800">
                        <button onClick={() => { const v = volume === 0 ? 1 : 0; if(videoRef.current) videoRef.current.volume = v; setVolume(v); }} className="text-zinc-500 group-hover:text-white"><VolumeIcon /></button>
                        <input type="range" min="0" max="1" step="0.05" value={volume} onChange={handleVolumeChange} className="w-16 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer range-thumb-reset" />
                    </div>
                </div>
             </div>
          </div>
        </div>

        {/* Right: Regions Sidebar */}
        <div className="w-full md:w-64 bg-zinc-950 border-l border-zinc-900 p-4 overflow-y-auto min-h-[150px] shrink-0">
            <h2 className="text-[10px] font-bold mb-4 text-zinc-500 uppercase tracking-widest flex items-center gap-2 border-b border-zinc-900 pb-2"><LoopIcon /> LOOPS</h2>
            {regions.length === 0 ? (
                <div className="text-center py-8 text-zinc-700 border-2 border-dashed border-zinc-900 rounded-xl bg-zinc-900/20"><span className="text-xs font-medium">VACÍO</span></div>
            ) : (
                <div className="space-y-3">
                    {regions.map((region, index) => {
                        const isCompleted = completedRegionsRef.current.has(region.id);
                        return (
                        <div key={region.id} className={`p-3 rounded-xl border transition-all cursor-pointer relative overflow-hidden group ${activeLoopId === region.id ? 'bg-zinc-900 border-cyan-500/50' : 'bg-zinc-900/40 border-zinc-800 hover:border-zinc-700'}`} onClick={() => handleSeek(region.start)}>
                            <div className={`absolute left-0 top-0 bottom-0 w-1 ${region.color} opacity-80`}></div>
                            <div className="flex justify-between items-start mb-2 pl-2">
                                <span className="text-[10px] font-bold text-gray-300 font-mono">{formatTime(region.start)} - {formatTime(region.end)}</span>
                                <button onClick={(e) => { e.stopPropagation(); removeRegion(region.id); }} className="text-zinc-600 hover:text-red-500 p-1"><TrashIcon /></button>
                            </div>
                            <div className="flex items-center gap-2 pl-2">
                                <div className="flex flex-col gap-0.5 bg-black/50 p-1 rounded border border-zinc-800/50 flex-1">
                                    <span className="text-[8px] text-zinc-500 uppercase font-bold text-center">Vueltas</span>
                                    <input type="number" min="1" max="99" value={region.targetLoops} onClick={(e) => e.stopPropagation()} onChange={(e) => updateRegionLoops(region.id, Math.max(1, parseInt(e.target.value) || 1))} className="w-full bg-transparent text-xs font-mono font-bold text-center focus:outline-none text-white appearance-none" />
                                </div>
                                <div className="flex flex-col gap-0.5 bg-black/50 p-1 rounded border border-zinc-800/50 flex-1">
                                    <span className="text-[8px] text-zinc-500 uppercase font-bold text-center">Vel</span>
                                    <select value={region.playbackRate || 1} onClick={(e) => e.stopPropagation()} onChange={(e) => updateRegionSpeed(region.id, parseFloat(e.target.value))} className="w-full bg-transparent text-xs font-mono font-bold text-center focus:outline-none text-cyan-400 appearance-none cursor-pointer">
                                        <option value="0.25">0.25</option><option value="0.5">0.5</option><option value="1">1.0</option><option value="1.5">1.5</option><option value="2">2.0</option><option value="4">4.0</option>
                                    </select>
                                </div>
                            </div>
                            {isCompleted && <div className="absolute top-1 right-8 text-[8px] font-bold text-green-500">✓</div>}
                        </div>
                    )})}
                </div>
            )}
        </div>
      </div>
    </div>
  );
};

export default VideoSlot;