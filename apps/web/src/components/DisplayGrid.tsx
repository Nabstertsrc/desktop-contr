import { useEffect, useMemo, useRef } from 'react';
import type { DisplayInfo } from '@shared/protocol';

/**
 * Renders the remote desktop. For a single monitor it fills the container
 * with one video. For multiple monitors it lays tiles out proportionally to
 * their real positions within the virtual desktop, so the touch surface
 * (overlaid by the parent) lines up with what is shown.
 */
export default function DisplayGrid({
  stream,
  tracks,
  layout,
}: {
  stream: MediaStream;
  tracks: MediaStreamTrack[];
  layout: DisplayInfo[] | null;
}) {
  if (!layout || layout.length <= 1) {
    return <SingleVideo stream={stream} />;
  }
  return <MultiGrid tracks={tracks} layout={layout} />;
}

function SingleVideo({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
    return () => {
      if (ref.current) ref.current.srcObject = null;
    };
  }, [stream]);

  return <video ref={ref} className="video" autoPlay playsInline muted />;
}

function MultiGrid({ tracks, layout }: { tracks: MediaStreamTrack[]; layout: DisplayInfo[] }) {
  const bbox = useMemo(() => {
    const minX = Math.min(...layout.map((d) => d.x));
    const minY = Math.min(...layout.map((d) => d.y));
    const maxX = Math.max(...layout.map((d) => d.x + d.width));
    const maxY = Math.max(...layout.map((d) => d.y + d.height));
    return { minX, minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
  }, [layout]);

  return (
    <div className="grid">
      {layout.map((d, i) => {
        const style: React.CSSProperties = {
          left: `${((d.x - bbox.minX) / bbox.w) * 100}%`,
          top: `${((d.y - bbox.minY) / bbox.h) * 100}%`,
          width: `${(d.width / bbox.w) * 100}%`,
          height: `${(d.height / bbox.h) * 100}%`,
        };
        return <VideoTile key={`${d.x}-${d.y}`} track={tracks[i]} style={style} />;
      })}
    </div>
  );
}

function VideoTile({
  track,
  style,
}: {
  track: MediaStreamTrack | undefined;
  style: React.CSSProperties;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!ref.current || !track) return;
    ref.current.srcObject = new MediaStream([track]);
    return () => {
      if (ref.current) ref.current.srcObject = null;
    };
  }, [track]);

  if (!track) return null;
  return <video ref={ref} className="grid-tile" style={style} autoPlay playsInline muted />;
}
