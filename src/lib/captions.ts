/** A cross-origin <track> loads only when its <video> is fetched with CORS (WCAG 1.2.2). */
export const captionsCrossOrigin = (captions?: string): "anonymous" | undefined => {
  if (!captions) return undefined;
  try {
    return new URL(captions, window.location.href).origin === window.location.origin ? undefined : "anonymous";
  } catch {
    return undefined;
  }
};
