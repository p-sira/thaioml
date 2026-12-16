export const figureTimeoutMs = 15_000;

/** Start the deadline only when a lazy figure reaches the viewport. */
export function watchFigureImage(frame: HTMLElement) {
  const image = frame.querySelector('img')!;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observer: IntersectionObserver | undefined;
  let disposed = false;
  function stopWaiting() {
    clearTimeout(timer);
    observer?.disconnect();
  }
  function finish(state: 'loaded' | 'failed') {
    stopWaiting();
    frame.dataset.imageState = state;
  }
  const loaded = () => finish('loaded');
  const failed = () => finish('failed');
  image.addEventListener('load', loaded);
  image.addEventListener('error', failed);
  frame.dataset.imageState = 'loading';
  const start = () => {
    if (disposed || timer !== undefined || frame.dataset.imageState !== 'loading') return;
    observer?.disconnect();
    timer = setTimeout(failed, figureTimeoutMs);
  };
  if (image.complete) {
    finish(image.naturalWidth ? 'loaded' : 'failed');
  } else if (image.loading === 'lazy' && typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) start();
    });
    observer.observe(frame);
  } else {
    start();
  }
  return () => {
    disposed = true;
    stopWaiting();
    image.removeEventListener('load', loaded);
    image.removeEventListener('error', failed);
  };
}

/** Place an existing editor image in the same visual frame as React figures. */
export function wrapFigureImage(image: HTMLImageElement, fallback = image.alt || 'Image unavailable') {
  const frame = document.createElement('span');
  frame.className = 'article-image-frame';
  frame.dataset.imageState = 'loading';
  const text = document.createElement('span');
  text.className = 'article-image-fallback';
  text.setAttribute('aria-hidden', 'true');
  text.textContent = fallback;
  image.replaceWith(frame);
  frame.append(image, text);
  return frame;
}
