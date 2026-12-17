import { act, renderHook } from '@testing-library/react';
import { markSnomedRequest, useSnomedWarmup } from '@/components/cms/useSnomedWarmup';

it('warms an editable draft only while visible and recently active', () => {
  jest.useFakeTimers();
  const fetcher = jest.fn().mockResolvedValue({ status: 204 });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetcher;
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');

  function advance(minutes: number) {
    act(() => jest.advanceTimersByTime(minutes * 60_000));
  }

  function interact() {
    act(() => window.dispatchEvent(new Event('keydown')));
  }

  try {
    const { rerender, unmount } = renderHook(({ enabled }) => useSnomedWarmup(enabled), {
      initialProps: { enabled: false },
    });
    expect(fetcher).not.toHaveBeenCalled();

    rerender({ enabled: true });
    expect(fetcher).toHaveBeenCalledTimes(1);

    advance(10);
    expect(fetcher).toHaveBeenCalledTimes(1);
    interact();
    expect(fetcher).toHaveBeenCalledTimes(2);

    advance(8);
    markSnomedRequest();
    advance(1);
    interact();
    advance(1);
    expect(fetcher).toHaveBeenCalledTimes(2);

    visibility.mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    advance(10);
    expect(fetcher).toHaveBeenCalledTimes(2);

    visibility.mockReturnValue('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(fetcher).toHaveBeenCalledTimes(3);

    unmount();
    advance(10);
    interact();
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    visibility.mockRestore();
    globalThis.fetch = originalFetch;
    localStorage.clear();
    jest.useRealTimers();
  }
});
