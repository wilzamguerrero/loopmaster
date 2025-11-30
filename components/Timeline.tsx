import React, { useRef, useState, useEffect } from 'react';
import { LoopRegion } from '../types';
import { formatTime } from '../utils';

interface TimelineProps {
  duration: number;
  currentTime: number;
  regions: LoopRegion[];
  onSeek: (time: number) => void;
  onUpdateRegion: (id: string, start: number, end: number) => void;
  onSelectRegion: (id: string) => void;
  activeLoopId?: string | null;
  // Global Loop Props
  isGlobalLoop: boolean;
  globalRange: { start: number; end: number };
  onUpdateGlobalRange: (start: number, end: number) => void;
  // Scrubbing callbacks
  onScrubStart: () => void;
  onScrubEnd: () => void;
}

interface DragState {
  id: string; // 'global', 'scrubber', or region ID
  type: 'start' | 'end' | 'move' | 'global-start' | 'global-end' | 'global-move' | 'scrub';
  initialX: number;
  initialTime: number;
  originalStart: number;
  originalEnd: number;
}

const Timeline: React.FC<TimelineProps> = ({
  duration,
  currentTime,
  regions,
  onSeek,
  onUpdateRegion,
  onSelectRegion,
  activeLoopId,
  isGlobalLoop,
  globalRange,
  onUpdateGlobalRange,
  onScrubStart,
  onScrubEnd
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<DragState | null>(null);

  const getPercentage = (time: number) => {
    if (duration === 0) return 0;
    return Math.max(0, Math.min(100, (time / duration) * 100));
  };

  const getTimeFromClientX = (clientX: number) => {
    if (!containerRef.current || duration === 0) return 0;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(clientX - rect.left, rect.width));
    return (x / rect.width) * duration;
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    // Start scrubbing interaction
    e.preventDefault();
    e.stopPropagation(); // Stop propagation to prevent triggering region drags underneath
    onScrubStart();
    
    const time = getTimeFromClientX(e.clientX);
    onSeek(time);

    setDragging({
      id: 'scrubber',
      type: 'scrub',
      initialX: e.clientX,
      initialTime: time,
      originalStart: 0,
      originalEnd: 0
    });
  };

  // Handle pointer events for dragging handles
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!dragging || !containerRef.current) return;

      const currentMouseTime = getTimeFromClientX(e.clientX);
      
      // Scrubbing Logic
      if (dragging.type === 'scrub') {
        onSeek(currentMouseTime);
        return;
      }
      
      // Global Range Logic
      if (dragging.type.startsWith('global')) {
         let newStart = globalRange.start;
         let newEnd = globalRange.end;

         if (dragging.type === 'global-start') {
             newStart = Math.min(currentMouseTime, dragging.originalEnd - 1);
             newStart = Math.max(0, newStart);
             newEnd = dragging.originalEnd;
         } else if (dragging.type === 'global-end') {
             newEnd = Math.max(currentMouseTime, dragging.originalStart + 1);
             newEnd = Math.min(duration, newEnd);
             newStart = dragging.originalStart;
         } else if (dragging.type === 'global-move') {
             const delta = currentMouseTime - dragging.initialTime;
             newStart = dragging.originalStart + delta;
             newEnd = dragging.originalEnd + delta;
             
             if (newStart < 0) {
                 newStart = 0;
                 newEnd = dragging.originalEnd - dragging.originalStart;
             }
             if (newEnd > duration) {
                 newEnd = duration;
                 newStart = duration - (dragging.originalEnd - dragging.originalStart);
             }
         }
         onUpdateGlobalRange(newStart, newEnd);
         return;
      }

      // Standard Loop Region Logic
      const region = regions.find(r => r.id === dragging.id);
      if (!region) return;

      let newStart = region.start;
      let newEnd = region.end;

      if (dragging.type === 'start') {
        newStart = Math.min(currentMouseTime, dragging.originalEnd - 0.2); 
        newStart = Math.max(0, newStart);
        newEnd = dragging.originalEnd;
      } else if (dragging.type === 'end') {
        newEnd = Math.max(currentMouseTime, dragging.originalStart + 0.2);
        newEnd = Math.min(duration, newEnd);
        newStart = dragging.originalStart;
      } else if (dragging.type === 'move') {
        const delta = currentMouseTime - dragging.initialTime;
        newStart = dragging.originalStart + delta;
        newEnd = dragging.originalEnd + delta;
        
        if (newStart < 0) {
            newStart = 0;
            newEnd = dragging.originalEnd - dragging.originalStart;
        }
        if (newEnd > duration) {
            newEnd = duration;
            newStart = duration - (dragging.originalEnd - dragging.originalStart);
        }
      }
      
      onUpdateRegion(dragging.id, newStart, newEnd);
    };

    const handlePointerUp = () => {
      if (dragging?.type === 'scrub') {
        onScrubEnd();
      }
      setDragging(null);
    };

    if (dragging) {
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [dragging, duration, regions, onUpdateRegion, globalRange, onUpdateGlobalRange, onSeek, onScrubEnd]);


  const startDrag = (e: React.PointerEvent, id: string, type: DragState['type']) => {
    e.stopPropagation();
    e.preventDefault();
    
    let originalStart = 0;
    let originalEnd = 0;

    if (type.startsWith('global')) {
        originalStart = globalRange.start;
        originalEnd = globalRange.end;
    } else {
        const region = regions.find(r => r.id === id);
        if (!region) return;
        originalStart = region.start;
        originalEnd = region.end;
        onSelectRegion(id);
    }
    
    setDragging({ 
      id, 
      type, 
      initialX: e.clientX, 
      initialTime: getTimeFromClientX(e.clientX),
      originalStart,
      originalEnd
    });
  };

  return (
    <div className="flex flex-col w-full h-32 bg-gray-900 rounded-lg select-none group border border-zinc-800">
      
      {/* --- UPPER RULER TRACK (Seek Safe Zone) --- */}
      <div 
        ref={containerRef}
        className="relative h-8 bg-zinc-800 rounded-t-lg border-b border-zinc-700 cursor-pointer z-20 hover:bg-zinc-750 transition-colors"
        onPointerDown={handlePointerDown}
        title="Haz click o arrastra aquí para mover la reproducción"
      >
          {/* Time Labels */}
          <div className="absolute inset-0 flex justify-between px-2 items-center text-[10px] font-mono text-zinc-500 pointer-events-none">
            <span>00:00</span>
            <span>{formatTime(duration)}</span>
          </div>

          {/* Tick Marks */}
          <div className="absolute bottom-0 left-0 right-0 h-2 opacity-20 pointer-events-none" 
              style={{ backgroundImage: 'linear-gradient(to right, white 1px, transparent 1px)', backgroundSize: '10px 100%' }}
          />

          {/* Scrubber Thumb (Moved here) */}
          <div 
            className="absolute top-1/2 -translate-y-1/2 w-4 h-4 -ml-2 z-50 cursor-grab active:cursor-grabbing group/thumb flex items-center justify-center pointer-events-auto hover:scale-125 transition-transform"
            style={{ left: `${getPercentage(currentTime)}%` }}
            onPointerDown={handlePointerDown}
          >
             <div className="w-full h-full bg-red-500 rounded-full shadow-lg border-2 border-white"></div>
          </div>
      </div>


      {/* --- LOWER REGIONS TRACK --- */}
      <div 
        className="relative flex-1 bg-zinc-900/50 rounded-b-lg overflow-hidden group/track"
      >
         {/* Background Grid */}
         <div className="absolute inset-0 opacity-5 pointer-events-none" 
             style={{ backgroundImage: 'linear-gradient(to right, transparent 95%, white 5%)', backgroundSize: '5% 100%' }} 
         />

         {/* Guide Line (Extends through track) */}
         <div 
            className="absolute top-0 bottom-0 w-px bg-red-500/50 z-0 pointer-events-none"
            style={{ left: `${getPercentage(currentTime)}%` }}
         />

         {/* Background Seek Trigger (Secondary) */}
         <div className="absolute inset-0 z-0 cursor-crosshair" onPointerDown={handlePointerDown} />

         {/* Global Loop Zone */}
         {isGlobalLoop && (
            <>
                <div 
                    className="absolute top-0 bottom-0 bg-amber-500/10 border-l border-r border-amber-500/30 cursor-grab active:cursor-grabbing z-10 hover:bg-amber-500/20 transition-colors"
                    style={{ 
                        left: `${getPercentage(globalRange.start)}%`, 
                        width: `${getPercentage(globalRange.end) - getPercentage(globalRange.start)}%` 
                    }}
                    onPointerDown={(e) => startDrag(e, 'global', 'global-move')}
                />
                
                {/* Global Handles */}
                <div 
                    className="absolute top-0 bottom-0 w-8 -ml-4 cursor-ew-resize z-30 flex items-center justify-center pointer-events-auto group/g-start"
                    style={{ left: `${getPercentage(globalRange.start)}%` }}
                    onPointerDown={(e) => startDrag(e, 'global', 'global-start')}
                >
                    <div className="text-amber-500 font-bold text-xl drop-shadow-md hover:scale-110 transition-transform">[</div>
                </div>

                 <div 
                    className="absolute top-0 bottom-0 w-8 -ml-4 cursor-ew-resize z-30 flex items-center justify-center pointer-events-auto group/g-end"
                    style={{ left: `${getPercentage(globalRange.end)}%` }}
                    onPointerDown={(e) => startDrag(e, 'global', 'global-end')}
                >
                    <div className="text-amber-500 font-bold text-xl drop-shadow-md hover:scale-110 transition-transform">]</div>
                </div>
            </>
         )}

         {/* Loop Regions */}
         {regions.map((region) => {
            const left = getPercentage(region.start);
            const width = getPercentage(region.end) - left;
            const isActive = activeLoopId === region.id;
            
            return (
                <div
                key={region.id}
                className={`absolute top-2 bottom-2 pointer-events-none group/region
                    ${isActive ? 'z-40' : 'z-20'}
                `}
                style={{ left: `${left}%`, width: `${width}%` }}
                >
                    {/* Visual Bar */}
                    <div 
                        className={`
                            absolute inset-0 rounded-md border border-white/20
                            ${region.color} ${isActive ? 'brightness-125 ring-1 ring-white shadow-lg opacity-90' : 'opacity-70 hover:opacity-90'}
                            transition-all cursor-move pointer-events-auto backdrop-blur-sm
                        `}
                        onPointerDown={(e) => startDrag(e, region.id, 'move')}
                    >
                        <div className={`absolute -top-6 left-1/2 -translate-x-1/2 bg-zinc-900 text-[9px] px-1.5 py-0.5 rounded text-zinc-300 border border-zinc-700 pointer-events-none whitespace-nowrap ${isActive ? 'text-white border-cyan-500 bg-cyan-900/50' : 'opacity-0 group-hover/region:opacity-100 transition-opacity'}`}>
                            {`x${region.targetLoops}`}
                        </div>
                    </div>

                    {/* Resize Handles */}
                    <div 
                        className="absolute left-0 top-0 bottom-0 w-6 -ml-3 z-50 cursor-ew-resize flex items-center justify-center group/start pointer-events-auto"
                        onPointerDown={(e) => startDrag(e, region.id, 'start')}
                    >
                        <div className="text-white font-bold text-lg drop-shadow-md opacity-0 group-hover/region:opacity-100 transition-opacity select-none">[</div>
                    </div>

                    <div 
                        className="absolute right-0 top-0 bottom-0 w-6 -mr-3 z-50 cursor-ew-resize flex items-center justify-center group/end pointer-events-auto"
                        onPointerDown={(e) => startDrag(e, region.id, 'end')}
                    >
                        <div className="text-white font-bold text-lg drop-shadow-md opacity-0 group-hover/region:opacity-100 transition-opacity select-none">]</div>
                    </div>
                </div>
            );
         })}
      </div>
    </div>
  );
};

export default Timeline;