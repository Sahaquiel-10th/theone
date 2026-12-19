import {useLayoutEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import {mountWake} from './mountWake';
import './one-wake.css';

function WakeEye() {
  return (
    <div className="one-wake-friend" aria-hidden="true">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
        <defs>
         <clipPath id="one-wake-lid"><path className="one-wake-aperture" d="M12 50H88Z"/></clipPath>
         <radialGradient id="one-wake-ink" cx=".34" cy="0" r="1.08">
          <stop stopColor="#33373b"/><stop offset=".26" stopColor="#161a1e"/><stop offset=".68" stopColor="#0d1013"/><stop offset=".91" stopColor="#090b0d"/><stop offset="1" stopColor="#202326"/>
         </radialGradient>
         <linearGradient id="one-wake-seam" x1=".17" x2=".67" y1="0" y2="1"><stop stopColor="#fff" stopOpacity=".9"/><stop offset=".27" stopColor="#6a7580"/><stop offset=".63" stopColor="#15181c"/><stop offset="1" stopColor="#f1f6fa" stopOpacity=".93"/></linearGradient>
         <radialGradient id="one-wake-lemon" cx=".36" cy=".21" r=".82">
          <stop stopColor="#ffe892"/><stop offset=".57" stopColor="#f5d65c"/><stop offset="1" stopColor="#e7ba3d"/>
         </radialGradient>
         <radialGradient id="one-wake-sleep" cx=".5" cy=".5" r=".5"><stop stopColor="#ffc842" stopOpacity=".22"/><stop offset="1" stopColor="#ffb122" stopOpacity="0"/></radialGradient>
        </defs>
        <circle cx="50" cy="50" r="50" fill="#111110"/>
        <g className="one-wake-glass">
         <circle cx="50" cy="50" r="49.65" fill="url(#one-wake-ink)" stroke="url(#one-wake-seam)" strokeWidth=".7"/>
         <circle cx="50" cy="50" r="47.9" fill="none" stroke="#08090a" strokeWidth="1.45"/>
         <path d="M11 26A46 46 0 0 1 82 17" fill="none" stroke="white" opacity=".23" strokeWidth=".69" strokeLinecap="round"/>
        </g>
        <g clipPath="url(#one-wake-lid)">
         <path fill="#f3d75e" d="M9 8H91V92H9Z"/>
         <path className="one-wake-shine" fill="url(#one-wake-lemon)" d="M9 8H91V92H9Z"/>
         <g className="one-wake-pupil"><path d="M53 26C49.3 40.2 47.9 57.7 48.9 75" stroke="#111110" strokeWidth="6" strokeLinecap="round" fill="none"/></g>
        </g>
        <ellipse className="one-wake-warm" cx="50" cy="53" rx="42" ry="11" fill="url(#one-wake-sleep)"/>
        <path className="one-wake-slit" d="M21 50Q50 61.3 79 50" fill="none" stroke="#ffe18a" strokeWidth="1" strokeLinecap="round"/>
      </svg>
    </div>
  );
}

export default function OneWake({onDone}: {onDone: () => void}) {
  const root = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useLayoutEffect(() => { done.current = onDone; }, [onDone]);
  useLayoutEffect(() => {
    if (root.current) return mountWake(root.current, () => done.current());
  }, []);

  return createPortal(
    <div className="one-wake" data-phase="ready" tabIndex={-1} role="dialog" aria-modal="true" aria-label="唤醒 ONE" ref={root}>
      <div className="one-wake-matte"/>
      <canvas className="one-wake-world" aria-hidden="true"/>
      <div className="one-wake-metal" hidden/>
      <WakeEye/>
      <button type="button" className="one-wake-lens" tabIndex={-1} aria-label="轻触猫眼，唤醒 ONE"/>
      <div className="one-wake-mast">
        <svg viewBox="0 0 81 27" fill="currentColor" aria-label="ONE" role="img">
          <path fillRule="evenodd" d="M13.8.6C5.9.6.5 6.1.5 13.5s5.4 12.9 13.3 12.9c8 0 13.3-5.5 13.3-12.9S21.8.6 13.8.6Zm0 5.5c4.1 0 6.9 3.2 6.9 7.4 0 4.3-2.8 7.4-6.9 7.4s-6.9-3.1-6.9-7.4c0-4.2 2.8-7.4 6.9-7.4Z"/>
          <path d="M30 1.1h5.7l11.5 14.8V1.1h6.1v24.8h-5.6L36.1 11.1v14.8H30ZM58 1.1h21.5v5.2H64.1v4.5h13.2v5.1H64.1v4.8h15.6v5.2H58Z"/>
        </svg>
      </div>
      <div className="one-wake-launch">
        <button type="button" className="one-wake-run">
          <b className="one-wake-line"/>
          <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
            <path d="M2 2.15q0-1.9 1.75-.97l8.42 4.86q1.67.96 0 1.92l-8.42 4.86Q2 13.77 2 11.85Z"/>
          </svg>
          <span>唤醒 ONE</span>
        </button>
        <div className="one-wake-timing">
          <span className="one-wake-count" role="timer">5 秒后自动唤醒</span>
          <i/>
          <button type="button" className="one-wake-direct">直接进入</button>
        </div>
      </div>
      <div className="one-wake-controls">
        <button type="button" className="one-wake-pause" aria-label="暂停自动唤醒" title="暂停自动唤醒">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4v12M13 4v12"/></svg>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 3 10 7-10 7z"/></svg>
        </button>
        <button type="button" className="one-wake-skip">跳过</button>
      </div>
    </div>,
    document.body,
  );
}
