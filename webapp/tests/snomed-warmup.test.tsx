import { act, renderHook } from '@testing-library/react';
import { markSnomedRequest, useSnomedWarmup } from '@/components/cms/useSnomedWarmup';

it('retries failed warm-ups and cools down after success while the editor is active', async () => {
  jest.useFakeTimers();
  const fetcher = jest.fn()
    .mockResolvedValueOnce({ status: 503 })
    .mockRejectedValueOnce(new TypeError('Network failure'))
    .mockResolvedValue({ status: 204 });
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

    await act(async () => rerender({ enabled: true }));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('thaioml.snomed.last-request')).toBeNull();
    interact();
    act(() => jest.advanceTimersByTime(29_999));
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTimeAsync(1));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('thaioml.snomed.last-request')).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(30_000));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem('thaioml.snomed.last-request')).toBe(String(Date.now()));

    advance(10);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await act(async () => window.dispatchEvent(new Event('keydown')));
    expect(fetcher).toHaveBeenCalledTimes(4);

    advance(8);
    markSnomedRequest();
    advance(1);
    interact();
    advance(1);
    expect(fetcher).toHaveBeenCalledTimes(4);

    visibility.mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    advance(10);
    expect(fetcher).toHaveBeenCalledTimes(4);

    visibility.mockReturnValue('visible');
    await act(async () => document.dispatchEvent(new Event('visibilitychange')));
    expect(fetcher).toHaveBeenCalledTimes(5);

    unmount();
    advance(10);
    interact();
    expect(fetcher).toHaveBeenCalledTimes(5);
  } finally {
    visibility.mockRestore();
    globalThis.fetch = originalFetch;
    localStorage.clear();
    jest.useRealTimers();
  }
});
