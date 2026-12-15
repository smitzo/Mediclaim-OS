"use client";

import { useEffect, useRef } from "react";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

/**
 * Muted, looping product tour. It starts on its own only when it scrolls into
 * view and the visitor has not asked for reduced motion; otherwise the poster
 * stays up until the visitor presses play. Native controls stay visible.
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
      className="block aspect-video w-full bg-[#070b1a]"
      poster="/media/intro.jpg"
      preload="metadata"
      muted
      loop
      playsInline
      controls
      aria-describedby="intro-video-description"
    >
      <source src="/media/intro.mp4" type="video/mp4" />
    </video>
  );
}
