import React from 'react';

interface TrafficLightsProps {
  onClose: () => void;
  onMinimise: () => void;
  onMaximise: () => void;
  maximiseTitle?: string;
}

export const TrafficLights: React.FC<TrafficLightsProps> = ({
  onClose,
  onMinimise,
  onMaximise,
  maximiseTitle = '最大化',
}) => {
  return (
    <div className="traffic-lights" aria-label="窗口控制">
      <button
        type="button"
        className="tl-btn tl-close"
        onClick={onClose}
        title="关闭"
        aria-label="关闭窗口"
      >
        <svg viewBox="0 0 8 8" width="6" height="6" aria-hidden="true">
          <path d="M1.4 1.4L6.6 6.6M6.6 1.4L1.4 6.6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="tl-btn tl-min"
        onClick={onMinimise}
        title="最小化"
        aria-label="最小化窗口"
      >
        <svg viewBox="0 0 8 8" width="6" height="6" aria-hidden="true">
          <path d="M1.3 4H6.7" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
      </button>
      <button
        type="button"
        className="tl-btn tl-max"
        onClick={onMaximise}
        title={maximiseTitle}
        aria-label={maximiseTitle}
      >
        <svg viewBox="0 0 8 8" width="6" height="6" aria-hidden="true">
          <path d="M1.8 4.8L4.8 1.8M4.8 1.8H2.6M4.8 1.8V4M6.2 3.2L3.2 6.2M3.2 6.2H5.4M3.2 6.2V4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
};
