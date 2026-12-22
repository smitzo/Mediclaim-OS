"use client";

import { useEffect, useRef } from "react";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

/**
 * The product video. It starts muted when it scrolls into view, unless the visitor
 * asked for reduced motion; then the poster stays until they press play.
 */
export function IntroVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const motion = window.matchMedia(reducedMotionQuery);
    let started = false;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (started || motion.matches || !entry?.isIntersecting) return;
        started = true;
        observer.disconnect();
        video.play().catch(() => {
          // Autoplay can be refused by the browser; the poster and controls remain.
        });
      },
      { threshold: 0.5 },
    );
    observer.observe(video);

    const onMotionChange = () => {
      if (motion.matches) video.pause();
    };
    motion.addEventListener("change", onMotionChange);
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <video
      ref={videoRef}
      className="block aspect-video w-full rounded-[18px] bg-ink-950"
      poster="/media/intro.jpg"
      preload="metadata"
      muted
      loop
      playsInline
      controls
      aria-label="A reviewer finds a missing ₹1,500 ambulance charge in the demo workspace, adds it from the bill and approves the claim"
    >
      <source src="/media/intro.mp4" type="video/mp4" />
    </video>
  );
}
