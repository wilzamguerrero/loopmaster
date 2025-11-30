import React, { useState } from 'react';
import VideoSlot from './VideoSlot';
import { generateId } from '../utils';
import { PlusIcon, GridIcon } from './Icons';

const VideoLooper: React.FC = () => {
  const [slots, setSlots] = useState<string[]>([generateId()]);

  const addSlot = () => {
    setSlots(prev => [...prev, generateId()]);
  };

  const removeSlot = (id: string) => {
    if (slots.length > 1) {
        setSlots(prev => prev.filter(s => s !== id));
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col font-sans">
      
      {/* GLOBAL HEADER */}
      <header className="p-4 border-b border-zinc-900 bg-black flex flex-col sm:flex-row justify-between items-center z-20 shadow-md gap-4">
        <div className="flex items-center gap-3">
             <div className="p-2 bg-gradient-to-br from-blue-600 to-cyan-500 rounded-lg shadow-lg shadow-blue-900/20">
                 <GridIcon />
             </div>
             <div>
                <h1 className="text-xl font-black italic tracking-tighter text-white leading-none">
                LOOPMASTER <span className="text-cyan-500">PRO</span>
                </h1>
                <p className="text-[10px] text-zinc-500 font-mono tracking-widest uppercase">Multi-Track Video Dashboard</p>
             </div>
        </div>
        
        <button 
            onClick={addSlot}
            className="flex items-center gap-2 px-6 py-3 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 hover:border-zinc-500 rounded-lg font-bold text-xs transition-all tracking-wide text-white shadow-xl"
        >
            <PlusIcon />
            AGREGAR SLOT DE VIDEO
        </button>
      </header>

      {/* GRID CONTAINER */}
      <main className="flex-1 p-6 overflow-y-auto">
         <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 max-w-[1920px] mx-auto">
            {slots.map(id => (
                <VideoSlot key={id} id={id} onRemove={removeSlot} />
            ))}
         </div>
         
         {slots.length === 0 && (
             <div className="h-full flex flex-col items-center justify-center text-zinc-600">
                 <p>No hay slots activos.</p>
                 <button onClick={addSlot} className="mt-4 text-blue-500 underline">Crear uno nuevo</button>
             </div>
         )}
      </main>

    </div>
  );
};

export default VideoLooper;