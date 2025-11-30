export interface LoopRegion {
  id: string;
  start: number; // Start time in seconds
  end: number;   // End time in seconds
  targetLoops: number; // How many times to loop before proceeding
  playbackRate: number; // Speed of playback for this region
  color: string; // Visual color for the region
}

export interface VideoState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playbackRate: number;
}