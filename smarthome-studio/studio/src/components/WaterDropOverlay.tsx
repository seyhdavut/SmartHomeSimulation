import React, { useEffect, useRef, useState } from 'react';

interface WaterDropInstance {
  id: number;
  x: number;
  y: number;
}

const DROP_LIFETIME_MS = 780;

export const WaterDropOverlay: React.FC = () => {
  const [drops, setDrops] = useState<WaterDropInstance[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const spawnDrop = (x: number, y: number) => {
      const id = nextIdRef.current++;
      setDrops((prev) => [...prev.slice(-10), { id, x, y }]);
      const timerId = window.setTimeout(() => {
        setDrops((prev) => prev.filter((d) => d.id !== id));
      }, DROP_LIFETIME_MS);
      timersRef.current.push(timerId);
    };

    const handleClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest(
        'button, [role="tab"], [role="button"], [role="switch"], a'
      ) as HTMLElement | null;
      if (!interactive) return;

      let x = ev.clientX;
      let y = ev.clientY;
      if (x === 0 && y === 0) {
        const rect = interactive.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
      spawnDrop(x, y);
    };

    document.addEventListener('click', handleClick, true);
    return () => {
      document.removeEventListener('click', handleClick, true);
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      data-testid="water-drop-overlay"
      className="fixed inset-0 z-[90] pointer-events-none overflow-hidden"
    >
      {drops.map((drop) => (
        <div
          key={drop.id}
          data-testid="water-drop-ripple"
          className="water-drop-cluster"
          style={{ left: `${drop.x}px`, top: `${drop.y}px` }}
        >
          <span className="water-drop-core" />
          <span className="water-drop-ring water-drop-ring-1" />
          <span className="water-drop-ring water-drop-ring-2" />
          <span className="water-drop-ring water-drop-ring-3" />
        </div>
      ))}
    </div>
  );
};
